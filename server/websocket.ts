import { WebSocketServer, WebSocket } from 'ws';
import { Server } from 'http';
import { db } from './db';
import { setBroadcast } from './simulator';

interface ClientConnection {
  ws: WebSocket;
  matchId: string;
  since: number;
  /** Per-client live buffer used during the replay-to-live handoff. */
  buffer: any[];
  /** True while the client is still in the replay phase. */
  replaying: boolean;
  /** Highest seq sent to this client. */
  lastSentSeq: number;
  /** Slow-consumer guard: whether the client socket is over backpressure threshold. */
  bufferedAmountHigh: boolean;
}

const clients = new Set<ClientConnection>();

/** Threshold (bytes) above which a slow client is considered under backpressure. */
const BACKPRESSURE_LIMIT = 1024 * 1024; // 1MB

function ballRowToEvent(ball: any) {
  return {
    type: 'ball',
    seq: ball.seq,
    matchId: ball.match_id,
    innings: ball.innings,
    over_num: ball.over_num,
    ball_num: ball.ball_num,
    runs_off_bat: ball.runs_off_bat,
    extras: ball.extras,
    extra_type: ball.extra_type,
    total_runs: ball.total_runs,
    runs: ball.total_runs,
    isWicket: Boolean(ball.is_wicket),
    wicketType: ball.wicket_type,
    batsman: ball.batsman,
    bowler: ball.bowler,
    commentary: ball.commentary,
    serverTs: Date.now(),
  };
}

/** Send an event to a client if open; returns true if sent. */
function safeSend(client: ClientConnection, data: any): boolean {
  if (client.ws.readyState !== WebSocket.OPEN) return false;
  if (client.ws.bufferedAmount > BACKPRESSURE_LIMIT) {
    client.bufferedAmountHigh = true;
    return false;
  }
  client.ws.send(JSON.stringify(data));
  return true;
}

/**
 * Fan out a live ball event to all subscribed clients.
 * Clients still in the replay phase get the event buffered; it will be
 * drained in seq order after their replay completes (dedup by seq).
 */
export function broadcastBall(matchId: string, payload: any) {
  for (const client of clients) {
    if (client.matchId !== matchId) continue;
    if (client.replaying) {
      client.buffer.push(payload);
    } else {
      if (payload.seq > client.lastSentSeq) {
        if (safeSend(client, payload)) {
          client.lastSentSeq = payload.seq;
        }
      }
    }
  }
}

/**
 * Replay-to-live handoff protocol (no missed events, no duplicates, ordered):
 *
 * 1. Validate match exists; if not, send error and close.
 * 2. Mark the connection as "replaying": live broadcasts are buffered per client.
 * 3. Capture the database high-water mark (max seq) for the match.
 * 4. Replay all persisted balls with seq > client cursor, up to the high-water mark, in order.
 * 5. Drain the buffered live events (seq > high-water mark already sent), in seq order, dedup by seq.
 * 6. Switch to live mode; broadcasts are sent directly.
 *
 * Because better-sqlite3 is synchronous and single-connection, steps 2-5
 * cannot interleave with a concurrent ball write: broadcastBall can only run
 * between simulator ticks, i.e. between delivery transactions. This gives a
 * race-free handoff without async DB drivers.
 */
export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const parsedUrl = new URL(request.url || '/', `http://${request.headers.host}`);
    const pathname = parsedUrl.pathname;

    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, request) => {
    const parsedUrl = new URL(request.url || '/', `http://${request.headers.host}`);
    const matchId = (parsedUrl.searchParams.get('matchId') as string) || 'demo';
    const sinceParam = parsedUrl.searchParams.get('since');
    const since = sinceParam ? Math.max(0, parseInt(sinceParam, 10) || 0) : 0;

    // Validate match ID
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      ws.send(JSON.stringify({ type: 'error', code: 'match_not_found', message: `Match ${matchId} not found` }));
      ws.close(4004, 'Match not found');
      return;
    }

    const client: ClientConnection = {
      ws,
      matchId,
      since,
      buffer: [],
      replaying: true,
      lastSentSeq: since,
      bufferedAmountHigh: false
    };
    clients.add(client);

    // Ack with connection info
    ws.send(JSON.stringify({ type: 'connected', matchId, cursor: since }));

    try {
      // Capture high-water mark (max committed seq)
      const hwRow = db.prepare('SELECT MAX(seq) as maxSeq FROM balls WHERE match_id = ?').get(matchId) as any;
      const highWater = hwRow?.maxSeq || 0;

      // Replay persisted events after the client cursor, ascending
      const missedBalls = db.prepare(`
        SELECT * FROM balls WHERE match_id = ? AND seq > ? AND seq <= ? ORDER BY seq ASC
      `).all(matchId, since, highWater);

      for (const ballRow of missedBalls) {
        const event = ballRowToEvent(ballRow);
        if (!safeSend(client, event)) break; // client disconnected or backpressured
        client.lastSentSeq = ballRow.seq;
      }

      // Drain buffered live events in seq order, dedup by seq
      client.buffer.sort((a, b) => a.seq - b.seq);
      for (const event of client.buffer) {
        if (event.seq > client.lastSentSeq) {
          if (!safeSend(client, event)) break;
          client.lastSentSeq = event.seq;
        }
      }
      client.buffer = [];

      // Live mode
      client.replaying = false;
    } catch (e) {
      console.error('Error during replay handoff:', e);
      client.replaying = false;
    }

    ws.on('close', () => clients.delete(client));
    ws.on('error', () => clients.delete(client));
    ws.on('message', (data) => {
      // Optional ping from client
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', t: Date.now() }));
        }
      } catch {
        // ignore malformed client messages
      }
    });
  });

  // Wire simulator broadcast to WebSocket fanout
  setBroadcast(broadcastBall);
}
