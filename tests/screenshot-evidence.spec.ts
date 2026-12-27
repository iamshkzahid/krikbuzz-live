import { test, expect } from '@playwright/test';

test('capture visual evidence of running application', async ({ page, context }) => {
  // Navigate to the live application (already running on port 3000)
  await page.goto('http://localhost:3000');
  await expect(page.locator('h1', { hasText: 'KRIKBUZZ LIVE' })).toBeVisible({ timeout: 10000 });

  // Desktop layout screenshot
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.screenshot({ path: '/Users/zahidshaikh/Desktop/GitHub/PROJECT KRikBUZZ/evidence/iteration-16/screenshots/desktop-1366x768.png', fullPage: true });

  // Mobile layout screenshot
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({ path: '/Users/zahidshaikh/Desktop/GitHub/PROJECT KRikBUZZ/evidence/iteration-16/screenshots/mobile-375x812.png', fullPage: true });

  // Another mobile size
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: '/Users/zahidshaikh/Desktop/GitHub/PROJECT KRikBUZZ/evidence/iteration-16/screenshots/mobile-390x844.png', fullPage: true });

  // Tablet
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.screenshot({ path: '/Users/zahidshaikh/Desktop/GitHub/PROJECT KRikBUZZ/evidence/iteration-16/screenshots/tablet-768x1024.png', fullPage: true });

  // Full HD desktop
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: '/Users/zahidshaikh/Desktop/GitHub/PROJECT KRikBUZZ/evidence/iteration-16/screenshots/desktop-1920x1080.png', fullPage: true });

  // Verify key UI elements exist
  await expect(page.locator('h1', { hasText: 'KRIKBUZZ LIVE' })).toBeVisible();
  await expect(page.locator('text=LIVE WS')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('button:has-text("Live Commentary")')).toBeVisible();
  await expect(page.locator('button:has-text("Predictions & Leaderboard")')).toBeVisible();
  await expect(page.locator('button:has-text("Fan Chat")')).toBeVisible();
  await expect(page.locator('button:has-text("Ask the Match (AI)")')).toBeVisible();
  await expect(page.locator('button:has-text("AI Momentum & What-If")')).toBeVisible();
});
