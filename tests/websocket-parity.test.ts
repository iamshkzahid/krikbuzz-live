import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { WebSocket } from 'ws';
import http from 'http';
import path from 'path';
import os from 'os';
import fs from 'fs';

let db: any;
let setupWebSocket: any;
let simulateNextBall: any;
let stopSimulator: any;
let createApp: any;

const JWT_SECRET = process.env.JWT_SECRET || 'krikbuzz-development-secret-key-change-in-prod-999';

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('WebSocket two-client parity (deterministic)', () => {
  const testDbPath = path.join(os.tmpdir(), `krikbuzz-ws-parity-${Date.now()}.db`);
  let serverInstance: http.Server;
  let baseURL: string;
  let wsUrl: string;

  // Raw TCP/WebSocket client helper
  class WsClient {
    ws: WebSocket;
    events: any[] = [];
    connected = false;
    closed = false;
    error: any = null;
    ready: Promise<void>;

    constructor(url: string) {
      this.ws = new WebSocket(url);
      this.ready = new Promise((resolve, reject) => {
        this.ws.onopen = () => {
          this.connected = true;
          resolve();
        };
        this.ws.onerror = (err) => {
          this.error = err;
          reject(err);
        };
        this.ws.onclose = () => {
          this.closed = true;
        };
        this.ws.onmessage = (event) => {
          try {
            const parsed = JSON.parse(event.data.toString());
            this.events.push(parsed);
          } catch {
            // ignore non-JSON frames
          }
        };
      });
    }

    close() {
      if (this.ws.readyState === WebSocket.OPEN) this.ws.close();
    }

    get seqs() {
      return this.events
        .filter((e) => e.type === 'ball')
        .map((e) => e.seq)
        .sort((a, b) => a - b);
    }

    get lastSeq() {
      const s = this.seqs;
      return s.length ? s[s.length - 1] : 0;
    }
  }

  beforeAll(async () => {
    process.env.KRIK_DB_PATH = testDbPath;
    for (const suffix of ['', '-shm', '-wal']) {
      try { fs.unlinkSync(testDbPath + suffix); } catch { /* ignore */ }
    }

    const appModule = await import('../server/app');
    createApp = appModule.createApp;
    const dbModule = await import('../server/db');
    db = dbModule.db;
    const wsModule = await import('../server/websocket');
    setupWebSocket = wsModule.setupWebSocket;
    const simModule = await import('../server/simulator');
    simulateNextBall = simModule.simulateNextBall;
    stopSimulator = simModule.stopSimulator;

    const app = createApp();
    serverInstance = http.createServer(app);
    setupWebSocket(serverInstance);

    await new Promise<void>((resolve) => {
      serverInstance.listen(0, () => {
        const addr = serverInstance.address() as any;
        baseURL = `http://localhost:${addr.port}`;
        wsUrl = `ws://localhost:${addr.port}/ws?matchId=demo`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (stopSimulator) stopSimulator();
    await new Promise<void>((resolve) => serverInstance.close(() => resolve()));
    for (const suffix of ['', '-shm', '-wal']) {
      try { fs.unlinkSync(testDbPath + suffix); } catch { /* ignore */ }
    }
  });

  beforeEach(async () => {
    // Reset the match to a known empty state so each test counts only its own deliveries.
    db.prepare('DELETE FROM balls WHERE match_id = ?').run('demo');
    db.prepare(`UPDATE matches SET current_runs = 0, current_wickets = 0, current_overs = 0.0,
                 legal_balls = 0, run_rate = 0.0, current_innings = 1, status = 'live',
                 updated_at = CURRENT_TIMESTAMP WHERE id = 'demo'`).run();
  });

  it('delivers identical ordered ball sequences to two connected clients', async () => {
    const clientA = new WsClient(wsUrl);
    const clientB = new WsClient(wsUrl);
    await Promise.all([clientA.ready, clientB.ready]);

    // Generate 8 deliveries through the controlled simulator (not the 3s interval)
    for (let i = 0; i < 8; i++) {
      simulateNextBall('demo');
      await wait(50); // let broadcasts fan out
    }

    await wait(200);

    const seqsA = clientA.seqs;
    const seqsB = clientB.seqs;

    // Both clients must receive the same sequence, in order, no duplicates
    expect(seqsA).toEqual(seqsB);
    expect(seqsA.length).toBe(8);
    // Strictly increasing (no duplicates, no out-of-order)
    for (let i = 1; i < seqsA.length; i++) {
      expect(seqsA[i]).toBe(seqsA[i - 1] + 1);
    }

    clientA.close();
    clientB.close();
  });

  it('replays missed events to a reconnecting client using its last known sequence', async () => {
    const clientA = new WsClient(wsUrl);
    const clientB = new WsClient(wsUrl);
    await Promise.all([clientA.ready, clientB.ready]);

    // Phase 1: 4 deliveries, both clients receive them
    for (let i = 0; i < 4; i++) {
      simulateNextBall('demo');
      await wait(50);
    }
    await wait(200);
    const seqsA1 = clientA.seqs;
    const seqsB1 = clientB.seqs;
    expect(seqsA1).toEqual(seqsB1);
    expect(seqsA1.length).toBe(4);

    // Disconnect client B while A stays connected
    clientB.close();
    await wait(100);

    // Phase 2: 4 more deliveries while B is disconnected (A receives them)
    for (let i = 0; i < 4; i++) {
      simulateNextBall('demo');
      await wait(50);
    }
    await wait(200);
    const seqsA2 = clientA.seqs;
    expect(seqsA2.length).toBe(8);

    // B reconnects with since = its last known seq (4). It should receive only the
    // missed events (5-8), not re-deliver 1-4.
    const lastB = clientB.lastSeq;
    expect(lastB).toBe(4);
    const clientBReconnected = new WsClient(`${wsUrl}&since=${lastB}`);
    await clientBReconnected.ready;
    await wait(300); // allow replay handoff

    const seqsBReplay = clientBReconnected.seqs;

    // B should receive exactly the missed events 5-8, in order, no duplicates
    expect(seqsBReplay.length).toBe(4);
    expect(seqsBReplay[0]).toBe(5);
    expect(seqsBReplay[3]).toBe(8);
    for (let i = 1; i < seqsBReplay.length; i++) {
      expect(seqsBReplay[i]).toBe(seqsBReplay[i - 1] + 1);
    }

    // Combined view: B saw 1-4 originally, then 5-8 on replay = full 1-8, no gaps/dups
    const combinedB = [...clientB.seqs, ...seqsBReplay].sort((a, b) => a - b);
    expect(combinedB).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(new Set(combinedB).size).toBe(8); // no duplicates across the reconnect

    // A's full sequence must equal B's combined full sequence
    expect(seqsA2).toEqual(combinedB);

    clientA.close();
    clientBReconnected.close();
  });

  it('detects parity break as a regression (sequences diverge)', async () => {
    const clientA = new WsClient(wsUrl);
    const clientB = new WsClient(wsUrl);
    await Promise.all([clientA.ready, clientB.ready]);

    for (let i = 0; i < 6; i++) {
      simulateNextBall('demo');
      await wait(50);
    }
    await wait(200);

    const seqsA = clientA.seqs;
    const seqsB = clientB.seqs;

    // Regression assertion: this must hold; if the WebSocket layer ever drops
    // or duplicates events for one client, this test fails.
    expect(seqsA).toEqual(seqsB);
    expect(new Set(seqsA).size).toBe(seqsA.length); // no duplicates within a client

    clientA.close();
    clientB.close();
  });
});
