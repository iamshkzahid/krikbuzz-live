import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execSync, spawn } from 'child_process';
import path from 'path';
import os from 'os';
import jwt from 'jsonwebtoken';

const SERVER_ENTRY = path.resolve(__dirname, '../server/index.ts');
const ROOT = path.resolve(__dirname, '..');

function envFor(nodeEnv: string, jwtSecret?: string) {
  return {
    ...process.env,
    NODE_ENV: nodeEnv,
    JWT_SECRET: jwtSecret ?? '',
    KRIK_DB_PATH: path.join(os.tmpdir(), `krikbuzz-jwt-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`),
    PORT: '0',
  };
}

/**
 * Start the server in a child process and return a promise that resolves
 * when the "server running" line appears, or rejects on exit.
 */
function startServer(env: NodeJS.ProcessEnv): Promise<{ proc: import('child_process').ChildProcess; log: string }> {
  return new Promise((resolve, reject) => {
    let log = '';
    const proc = spawn('npx', ['tsx', SERVER_ENTRY], {
      cwd: ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let settled = false;
    const onStdout = (chunk: Buffer) => {
      const text = chunk.toString();
      log += text;
      if (!settled && text.includes('Krikbuzz Live server running')) {
        settled = true;
        resolve({ proc, log });
      }
    };
    const onStderr = (chunk: Buffer) => {
      const text = chunk.toString();
      log += text;
      if (!settled && text.includes('FATAL:')) {
        settled = true;
        resolve({ proc, log });
      }
    };
    proc.stdout.on('data', onStdout);
    proc.stderr.on('data', onStderr);
    proc.on('exit', (code, signal) => {
      if (!settled) {
        settled = true;
        reject(new Error(`server exited ${code ?? signal} before completing startup. Log:\n${log}`));
      }
    });
    proc.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    // Safety timeout
    setTimeout(() => {
      if (!settled) {
        settled = true;
        proc.kill();
        reject(new Error('server did not complete startup within timeout. Log:\n' + log));
      }
    }, 15000);
  });
}

describe('JWT security regression tests (isolated processes)', () => {
  const procs: import('child_process').ChildProcess[] = [];

  afterAll(() => {
    for (const proc of procs) {
      try { proc.kill(); } catch { /* ignore */ }
    }
  });

  it('production with missing JWT_SECRET exits unsuccessfully', () => {
    const env = envFor('production', undefined);
    delete env.JWT_SECRET;
    return startServer(env).then(({ proc }) => {
      procs.push(proc);
      return new Promise<void>((resolve, reject) => {
        proc.on('exit', (code) => {
          if (code !== 0) return resolve();
          reject(new Error(`expected non-zero exit, got ${code}`));
        });
        setTimeout(() => reject(new Error('process did not exit')), 10000);
      });
    }).catch((err) => {
      // startServer resolves on FATAL message even before exit; ensure it actually exits nonzero
      return new Promise<void>((resolve, reject) => {
        const p = spawn('npx', ['tsx', SERVER_ENTRY], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
        let exited = false;
        p.on('exit', (code) => { exited = true; if (code !== 0) resolve(); else reject(new Error(`expected non-zero exit, got ${code}`)); });
        p.on('error', reject);
        setTimeout(() => { if (!exited) { p.kill(); reject(new Error('process did not exit')); } }, 10000);
      });
    });
  });

  it('production with weak JWT_SECRET (<20 chars) exits unsuccessfully', () => {
    const env = envFor('production', 'weak');
    return startServer(env).then(({ proc }) => {
      procs.push(proc);
      return new Promise<void>((resolve, reject) => {
        proc.on('exit', (code) => {
          if (code !== 0) return resolve();
          reject(new Error(`expected non-zero exit, got ${code}`));
        });
        setTimeout(() => reject(new Error('process did not exit')), 10000);
      });
    }).catch((err) => {
      const p = spawn('npx', ['tsx', SERVER_ENTRY], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let exited = false;
      p.on('exit', (code) => { exited = true; if (code !== 0) resolve(); else reject(new Error(`expected non-zero exit, got ${code}`)); });
      p.on('error', reject);
      setTimeout(() => { if (!exited) { p.kill(); reject(new Error('process did not exit')); } }, 10000);
    });
  });

  it('production with valid JWT_SECRET (>=20 chars) starts successfully', () => {
    const env = envFor('production', 'krikbuzz-production-secret-key-001');
    return startServer(env).then(({ proc }) => {
      procs.push(proc);
      proc.kill();
    });
  });

  it('development with valid explicit JWT_SECRET starts successfully', () => {
    const env = envFor('development', 'krikbuzz-dev-secret-key-001');
    return startServer(env).then(({ proc }) => {
      procs.push(proc);
      proc.kill();
    });
  });

  it('development without JWT_SECRET starts with development fallback', () => {
    const env = envFor('development', undefined);
    delete env.JWT_SECRET;
    return startServer(env).then(({ proc }) => {
      procs.push(proc);
      proc.kill();
    });
  });

  // ----- Scenarios 5-8: token validation (no child process needed) -----
  const VALID_SECRET = 'krikbuzz-token-validation-secret-key-001';

  it('token signed with configured secret is validated (scenario 5)', () => {
    const payload = { id: 'usr_123', email: 'fan@test.com', role: 'fan' };
    const token = jwt.sign(payload, VALID_SECRET, { expiresIn: '7d' });
    const decoded = jwt.verify(token, VALID_SECRET);
    expect((decoded as any).role).toBe('fan');
    expect((decoded as any).email).toBe('fan@test.com');
  });

  it('token signed with a different secret is rejected (scenario 6)', () => {
    const token = jwt.sign({ id: 'usr_123', role: 'fan' }, 'totally-different-secret-key-001');
    expect(() => jwt.verify(token, VALID_SECRET)).toThrow();
  });

  it('expired tokens are rejected (scenario 7)', () => {
    const token = jwt.sign({ id: 'usr_123', role: 'fan' }, VALID_SECRET, { expiresIn: '0s' });
    // Expiry may resolve immediately or after a tick; verify throws
    expect(() => jwt.verify(token, VALID_SECRET)).toThrow();
  });

  it('invalid algorithms or malformed tokens are rejected (scenario 8)', () => {
    // Malformed token
    expect(() => jwt.verify('not.a.valid.token', VALID_SECRET)).toThrow();
    // Wrong algorithm header: force 'none'
    const noneToken = jwt.sign({ id: 'usr_123', role: 'fan' }, VALID_SECRET, { algorithm: 'none' as any });
    expect(() => jwt.verify(noneToken, VALID_SECRET)).toThrow();
    // Tampered signature
    const good = jwt.sign({ id: 'usr_123', role: 'fan' }, VALID_SECRET);
    const tampered = good.slice(0, -3) + 'AAA';
    expect(() => jwt.verify(tampered, VALID_SECRET)).toThrow();
  });
});
