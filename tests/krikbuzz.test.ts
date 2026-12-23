import { describe, it, expect } from 'vitest';
import { processPredictionScoring } from '../server/simulator';
import { db } from '../server/db';

describe('Krikbuzz Live Scoring & Prediction Tests', () => {
  it('correctly calculates exact and adjacent prediction points', () => {
    // Insert a test user and prediction
    const testUserId = 'usr_test_' + Math.random();
    db.prepare(`
      INSERT OR IGNORE INTO users (id, email, password_hash, name, role)
      VALUES (?, ?, 'hash', 'Test Fan', 'fan')
    `).run(testUserId, `test_${Math.random()}@example.com`);

    // Insert prediction for over 5, bucket '6-10'
    db.prepare(`
      INSERT OR REPLACE INTO predictions (match_id, user_id, innings, over_num, bucket, points)
      VALUES ('demo', ?, 1, 5, '6-10', 0)
    `).run(testUserId);

    // Process scoring with actual runs = 8 (exact match '6-10')
    processPredictionScoring('demo', 1, 5, 8);

    const pred = db.prepare(`
      SELECT points FROM predictions WHERE match_id = 'demo' AND user_id = ? AND over_num = 5
    `).get(testUserId) as any;

    expect(pred.points).toBe(10);

    // Test adjacent prediction ('0-5' when actual is 6-10 is distance 1 -> 3 points)
    db.prepare(`
      UPDATE predictions SET bucket = '0-5' WHERE match_id = 'demo' AND user_id = ? AND over_num = 5
    `).run(testUserId);

    processPredictionScoring('demo', 1, 5, 8);

    const predAdjacent = db.prepare(`
      SELECT points FROM predictions WHERE match_id = 'demo' AND user_id = ? AND over_num = 5
    `).get(testUserId) as any;

    expect(predAdjacent.points).toBe(3);
  });

  it('verifies database health and schema integrity', () => {
    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get('demo') as any;
    expect(match).toBeDefined();
    expect(match.title).toContain('India vs Australia');
    expect(match.status).toBe('live');
  });
});
