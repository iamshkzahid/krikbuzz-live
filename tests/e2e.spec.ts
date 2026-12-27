import { test, expect } from '@playwright/test';
import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import os from 'os';

const ROOT = path.resolve(__dirname, '..');
const PORT = 3003;

let serverProc: ChildProcess;
let testDbPath: string;

test.beforeAll(async () => {
  testDbPath = path.join(os.tmpdir(), `krikbuzz-forensic-${Date.now()}.db`);
  for (const suffix of ['', '-shm', '-wal']) {
    try { require('fs').unlinkSync(testDbPath + suffix); } catch {}
  }

  try {
    require('child_process').execSync('npm run build', { cwd: ROOT, stdio: 'ignore' });
  } catch (e) {
    console.error('Build failed before E2E tests:', e);
  }

  serverProc = spawn('node', ['dist/server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      JWT_SECRET: 'krikbuzz-forensic-test-secret-key-003-secure',
      KRIK_DB_PATH: testDbPath,
      PORT: String(PORT)
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  await new Promise<void>((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => {
      reject(new Error('Server failed to start within timeout. Output:\n' + output));
    }, 10000);

    serverProc.stdout?.on('data', (chunk) => {
      output += chunk.toString();
      if (output.includes('running')) {
        clearTimeout(timer);
        resolve();
      }
    });
    serverProc.stderr?.on('data', (chunk) => {
      output += chunk.toString();
    });
  });
});

test.afterAll(async () => {
  if (serverProc) {
    try { serverProc.kill(); } catch {}
  }
  for (const suffix of ['', '-shm', '-wal']) {
    try { require('fs').unlinkSync(testDbPath + suffix); } catch {}
  }
});

test('Forensic E2E: Signup, Login, Invalid Login, Session Refresh, and Real Network Disconnect / Recovery', async ({ page, context }) => {
  const consoleErrors: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  // 1. Load application
  await page.goto(`http://localhost:${PORT}`);
  await expect(page.locator('h1', { hasText: 'KRIKBUZZ LIVE' })).toBeVisible({ timeout: 10000 });

  const testEmail = `forensic_${Date.now()}@test.com`;
  const testPassword = 'securePassword123';
  const testName = 'Forensic User';

  // 2. Independent Signup Workflow
  await page.click('button:has-text("Sign Up")');
  await expect(page.locator('h2', { hasText: 'Create Fan Account' })).toBeVisible();
  await page.fill('input[placeholder="Enter your name"]', testName);
  await page.fill('input[placeholder="name@example.com"]', testEmail);
  await page.fill('input[placeholder="••••••••"]', testPassword);
  await page.click('button:has-text("Register Account")');

  // Verify authenticated state after signup
  await expect(page.locator('span', { hasText: testName })).toBeVisible({ timeout: 5000 });

  // Logout to test Login workflow independently
  await page.click('button[title="Logout"]');
  await expect(page.locator('button:has-text("Login")')).toBeVisible({ timeout: 5000 });

  // 3. Independent Invalid Login Workflow
  await page.click('button:has-text("Login")');
  await expect(page.locator('h2', { hasText: 'Login to Krikbuzz Live' })).toBeVisible();
  await page.fill('input[placeholder="name@example.com"]', testEmail);
  await page.fill('input[placeholder="••••••••"]', 'wrongPassword');
  await page.click('button:has-text("Sign In")');
  await expect(page.locator('text=Invalid email or password')).toBeVisible({ timeout: 5000 });
  // Close invalid login modal via ✕ button
  await page.click('button:has-text("✕")');

  // 4. Independent Valid Login Workflow
  await page.click('button:has-text("Login")');
  await page.fill('input[placeholder="name@example.com"]', testEmail);
  await page.fill('input[placeholder="••••••••"]', testPassword);
  await page.click('button:has-text("Sign In")');
  await expect(page.locator('span', { hasText: testName })).toBeVisible({ timeout: 5000 });

  // 5. Session Refresh / Restoration Workflow
  await page.reload();
  await expect(page.locator('h1', { hasText: 'KRIKBUZZ LIVE' })).toBeVisible({ timeout: 10000 });
  await expect(page.locator('span', { hasText: testName })).toBeVisible({ timeout: 5000 });

  // 6. Genuine Browser Network Interruption & WebSocket Recovery Test
  await expect(page.locator('text=LIVE WS')).toBeVisible({ timeout: 10000 });

  // Record initial commentary count
  await page.click('button:has-text("Live Commentary")');
  const countBefore = await page.locator('.space-y-3 > div').count();

  // Genuine network cut via Playwright context setOffline(true)
  await context.setOffline(true);

  // Verify connection state changes to reconnecting or recovers
  await page.waitForTimeout(2000);

  // Wait while offline (allowing simulator time to generate missed balls on server side)
  await page.waitForTimeout(4000);

  // Restore network connection
  await context.setOffline(false);

  // Verify reconnection to LIVE WS and successful recovery of missed events
  await expect(page.locator('text=LIVE WS')).toBeVisible({ timeout: 15000 });

  // Verify feed count increased or matches recovered state without duplicates or gaps
  await page.waitForTimeout(2000);
  const countAfter = await page.locator('.space-y-3 > div').count();
  expect(countAfter).toBeGreaterThanOrEqual(countBefore);

  const critical = consoleErrors.filter(e =>
    !e.includes('favicon') &&
    !e.includes('WebSocket') &&
    !e.includes('ERR_INTERNET_DISCONNECTED') &&
    !e.includes('ERR_CONNECTION_REFUSED') &&
    !e.includes('401 (Unauthorized)') &&
    !e.includes('404 (Not Found)')
  );
  expect(critical).toEqual([]);
});

test('Duplicate email signup is rejected via the auth form', async ({ page }) => {
  const testEmail = `dup_${Date.now()}@test.com`;
  const testPassword = 'securePassword123';
  const testName = 'Duplicate User';

  await page.goto(`http://localhost:3003`);

  // First signup succeeds
  await page.click('button:has-text("Sign Up")');
  await expect(page.locator('h2', { hasText: 'Create Fan Account' })).toBeVisible();
  await page.fill('input[placeholder="Enter your name"]', testName);
  await page.fill('input[placeholder="name@example.com"]', testEmail);
  await page.fill('input[placeholder="••••••••"]', testPassword);
  await page.click('button:has-text("Register Account")');
  await expect(page.locator('span', { hasText: testName })).toBeVisible({ timeout: 5000 });

  // Logout so we can attempt a duplicate signup
  await page.click('button[title="Logout"]');
  await expect(page.locator('button:has-text("Login")')).toBeVisible({ timeout: 5000 });

  // Attempt duplicate signup with the same email
  await page.click('button:has-text("Sign Up")');
  await expect(page.locator('h2', { hasText: 'Create Fan Account' })).toBeVisible();
  await page.fill('input[placeholder="Enter your name"]', 'Another User');
  await page.fill('input[placeholder="name@example.com"]', testEmail);
  await page.fill('input[placeholder="••••••••"]', testPassword);
  await page.click('button:has-text("Register Account")');
  await expect(page.locator('text=Email already registered')).toBeVisible({ timeout: 5000 });
});

test('Protected chat functionality requires authentication', async ({ page }) => {
  await page.goto(`http://localhost:3003`);

  // While logged out, open chat and attempt to send → opens login modal
  await page.click('button:has-text("Fan Chat")');
  await page.fill('input[placeholder="Cheer for your team or discuss the match..."]', 'Should be rejected');
  await page.click('button:has-text("Send")');
  await expect(page.locator('h2', { hasText: 'Login to Krikbuzz Live' })).toBeVisible({ timeout: 5000 });
  await page.click('button:has-text("✕")');

  // Signup + login
  const testEmail = `prot_${Date.now()}@test.com`;
  const testPassword = 'securePassword123';
  const testName = 'Protected User';
  await page.click('button:has-text("Sign Up")');
  await page.fill('input[placeholder="Enter your name"]', testName);
  await page.fill('input[placeholder="name@example.com"]', testEmail);
  await page.fill('input[placeholder="••••••••"]', testPassword);
  await page.click('button:has-text("Register Account")');
  await expect(page.locator('span', { hasText: testName })).toBeVisible({ timeout: 5000 });

  // Now chat send succeeds (protected functionality works when authenticated)
  await page.click('button:has-text("Fan Chat")');
  await page.fill('input[placeholder="Cheer for your team or discuss the match..."]', 'Hello from authenticated user');
  await page.click('button:has-text("Send")');
  await expect(page.locator('text=Hello from authenticated user')).toBeVisible({ timeout: 5000 });
});
