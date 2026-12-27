import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import path from 'path';
import { randomBytes } from 'crypto';
import { db } from './db';
import { getMatchStats, LEGAL_DELIVERY, NON_BOWLER_DISMISSALS } from './cricket-stats';
import { answerQuestion } from './ask-service';
import { simulateNextBall } from './simulator';

export function createApp() {
  const app = express();

  // CORS: restrict to explicitly allowed origins in production; permissive only in development.
  const allowedOrigins = process.env.CORS_ALLOWED_ORIGINS
    ? process.env.CORS_ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
    : ['http://localhost:3000', 'http://127.0.0.1:3000'];
  const isProduction = process.env.NODE_ENV === 'production';
  app.use(
    cors({
      origin: isProduction
        ? allowedOrigins
        : (origin: any, callback: (err: Error | null, allow?: boolean) => void) => {
            callback(null, true);
          },
      credentials: true,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json());

  const JWT_SECRET =
    process.env.JWT_SECRET || (isProduction ? undefined : 'krikbuzz-development-secret-key-change-in-prod-999');

  if (isProduction && (!JWT_SECRET || JWT_SECRET.length < 20)) {
    console.error('FATAL: JWT_SECRET environment variable is missing or insecure in production.');
    process.exit(1);
  }

  function requireJwt(req: any, res: any, next: any) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Authentication token required' });

    jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
      if (err) return res.status(403).json({ error: 'Invalid or expired token' });
      req.user = user;
      next();
    });
  }

  // 1. Health
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // 2. Authentication
  app.post('/api/auth/signup', (req, res) => {
    const { email, password, name } = req.body;
    if (!email || !password || !name) {
      return res.status(400).json({ error: 'Email, password, and name are required' });
    }

    try {
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        return res.status(400).json({ error: 'Email already registered' });
      }

      const id = 'usr_' + randomBytes(6).toString('hex');
      const passwordHash = bcrypt.hashSync(password, 10);
      const role = 'fan'; // Default to fan for everyone

      db.prepare(
        `INSERT INTO users (id, email, password_hash, name, role)
         VALUES (?, ?, ?, ?, ?)`
      ).run(id, email, passwordHash, name, role);

      const user = { id, email, name, role };
      const token = jwt.sign(user, JWT_SECRET, { expiresIn: '7d' });

      res.json({ token, user });
    } catch (e: any) {
      console.error('Signup error:', e);
      res.status(500).json({ error: 'Unable to create account. Please try again.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    try {
      const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as any;
      if (!userRow || !bcrypt.compareSync(password, userRow.password_hash)) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const user = { id: userRow.id, email: userRow.email, name: userRow.name, role: userRow.role };
      const token = jwt.sign(user, JWT_SECRET, { expiresIn: '7d' });

      res.json({ token, user });
    } catch (e: any) {
      console.error('Login error:', e);
      res.status(500).json({ error: 'Unable to sign in. Please try again.' });
    }
  });

  // 4. Matches & Balls
  app.get('/api/matches', (req, res) => {
    const matches = db.prepare('SELECT * FROM matches').all();
    res.json({ matches });
  });

  app.get('/api/matches/:id/balls', (req, res) => {
    try {
      const matchId = req.params.id;
      const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
      if (!match) return res.status(404).json({ error: 'Match not found' });

      const since = req.query.since ? Math.max(0, parseInt(req.query.since as string, 10)) : 0;
      const limit = req.query.limit ? Math.max(1, Math.min(500, parseInt(req.query.limit as string, 10))) : 200;

      const rows = db.prepare(`
        SELECT * FROM balls
        WHERE match_id = ? AND seq > ?
        ORDER BY seq ASC
        LIMIT ?
      `).all(matchId, since, limit);

      // Normalise snake_case DB columns to camelCase so the frontend can render
      // every ball without undefined fields (isWicket, runs, etc.).
      const balls = rows.map((row: any) => ({
        seq: row.seq,
        innings: row.innings,
        over_num: row.over_num,
        ball_num: row.ball_num,
        runs_off_bat: row.runs_off_bat,
        extras: row.extras,
        extra_type: row.extra_type,
        total_runs: row.total_runs,
        runs: row.total_runs,
        is_wicket: Boolean(row.is_wicket),
        isWicket: Boolean(row.is_wicket),
        wicket_type: row.wicket_type,
        wicketType: row.wicketType ?? row.wicket_type,
        batsman: row.batsman,
        bowler: row.bowler,
        commentary: row.commentary,
      }));

      res.json({ matchId, balls, count: balls.length });
    } catch (err: any) {
      console.error('Error in /api/matches/:id/balls:', err);
      res.status(500).json({ error: 'Unable to load ball-by-ball data.' });
    }
  });

  app.get('/api/matches/:id/insights', (req, res) => {
    try {
      const matchId = req.params.id;
      const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) as any;
      if (!match) return res.status(404).json({ error: 'Match not found' });

      // Optional innings filter so statistics are never misleadingly combined across innings.
      const innings = req.query.innings ? parseInt(req.query.innings as string, 10) : undefined;
      const stats = getMatchStats({ matchId, innings });

      const wicketsLeft = 10 - (match.current_wickets || 0);
      const oversRemaining = Math.max(0, 20 - (match.current_overs || 0));
      const rr = match.run_rate || 7.0;

      let winProb;
      let rationale;
      if (match.status === 'completed') {
        // A completed match must report its actual result, not an invented probability
        // derived from the final score alone (a score alone cannot determine the winner).
        if (match.winner && match.match_result) {
          const battingWon = match.winner === match.batting_team;
          winProb = battingWon ? 100 : 0;
          rationale = `Match completed — ${match.match_result}. Winner: ${match.winner}. Final score ${match.current_runs}/${match.current_wickets}.`;
        } else {
          // Result data not yet populated; cannot fabricate a winner.
          winProb = null;
          rationale = 'Match completed but result not yet recorded. Winner cannot be determined from score alone.';
        }
      } else {
        winProb = Math.round(50 + (rr - 8.0) * 5 + (wicketsLeft - 5) * 3);
        winProb = Math.max(5, Math.min(95, winProb));
        rationale = `Based on current run rate (${rr} RPO), ${wicketsLeft} wickets in hand, and ${oversRemaining} overs remaining.`;
      }

      res.json({
        matchId,
        winProbability: {
          battingTeam: winProb,
          bowlingTeam: winProb === null ? null : 100 - winProb,
          rationale
        },
        recentFormLast6Balls: stats.recentFormLast6Balls,
        topBatsmen: stats.topBatsmen,
        topBowlers: stats.topBowlers
      });
    } catch (err: any) {
      console.error('Error in /api/matches/:id/insights:', err);
      res.status(500).json({ error: 'Unable to load match insights.' });
    }
  });

  // 5. Predictions
  app.post('/api/matches/:id/predictions', requireJwt, (req, res) => {
    const matchId = req.params.id;
    const { innings, over, bucket } = req.body;
    const userId = req.user.id;

    // Validate input: innings and over must be positive integers (cricket over numbers are integers,
    // not decimal arithmetic). Reject negative, non-integer, and malformed input.
    if (!Number.isInteger(innings) || innings < 1) {
      return res.status(400).json({ error: 'innings must be a positive integer' });
    }
    if (!Number.isInteger(over) || over < 1) {
      return res.status(400).json({ error: 'over must be a positive integer' });
    }
    if (!bucket) {
      return res.status(400).json({ error: 'innings, over, and bucket are required' });
    }

    const validBuckets = ['0-5', '6-10', '11+'];
    if (!validBuckets.includes(bucket)) {
      return res.status(400).json({ error: 'Invalid bucket. Must be 0-5, 6-10, or 11+' });
    }

    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) as any;
    if (!match) return res.status(404).json({ error: 'Match not found' });

    if (match.status === 'completed') {
      return res.status(400).json({ error: 'Predictions are closed for completed matches' });
    }

    // Locking: a prediction on over `over` is allowed only until the first ball of that over is bowled.
    // Once legal_balls > (over - 1) * 6, at least one ball of that over has been delivered, so the
    // prediction is locked. Uses integer legal_balls (NOT cricket decimal current_overs) to avoid
    // decimal-notation bugs such as 33.5 >= 34 being false.
    if (match.legal_balls > (over - 1) * 6) {
      return res.status(400).json({ error: 'Predictions are locked once the over has started or passed' });
    }

    try {
      db.prepare(
        `INSERT INTO predictions (match_id, user_id, innings, over_num, bucket, points)
         VALUES (?, ?, ?, ?, ?, 0)
      ON CONFLICT(match_id, user_id, innings, over_num)
        DO UPDATE SET bucket = excluded.bucket, points = excluded.points
    `).run(matchId, userId, innings, over, bucket);

      res.json({ success: true, message: 'Prediction recorded successfully' });
    } catch (e: any) {
      console.error('Error saving prediction:', e);
      res.status(500).json({ error: 'Unable to record prediction. Please try again.' });
    }
  });

  // 6. Leaderboard
  app.get('/api/matches/:id/leaderboard', (req, res) => {
    const matchId = req.params.id;
    try {
      const lb = db.prepare(
        `
        SELECT u.id AS user_id, u.name AS user_name,
               COALESCE(SUM(p.points), 0) AS total_points
        FROM users u
        LEFT JOIN predictions p ON u.id = p.user_id AND p.match_id = ?
        GROUP BY u.id
        ORDER BY total_points DESC
        LIMIT 50
      `
      ).all(matchId);

      res.json({ leaderboard: lb });
    } catch (e: any) {
      console.error('Error loading leaderboard:', e);
      res.status(500).json({ error: 'Unable to load leaderboard. Please try again.' });
    }
  });

  // 7. Fan Chat & Moderation
  const chatRateLimits = new Map<string, number[]>();
  const abusiveKeywords = ['abuse', 'idiot', 'stupid', 'spam', 'hate', 'trash'];

  app.post('/api/matches/:id/chat', requireJwt, (req, res) => {
    const matchId = req.params.id;
    const { text } = req.body;
    const userId = req.user.id;
    const userName = req.user.name;

    if (!text || typeof text !== 'string' || text.trim() === '') {
      return res.status(400).json({ error: 'Message text is required' });
    }

    const MAX_CHAT_LENGTH = 500;
    if (text.trim().length > MAX_CHAT_LENGTH) {
      return res.status(400).json({
        error: `Message is too long. Maximum ${MAX_CHAT_LENGTH} characters allowed.`
      });
    }

    const now = Date.now();
    let timestamps = chatRateLimits.get(userId) || [];
    timestamps = timestamps.filter(t => now - t < 10000);
    if (timestamps.length >= 5) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please wait before sending another message.' });
    }
    timestamps.push(now);
    chatRateLimits.set(userId, timestamps);

    const lowerText = text.toLowerCase();
    for (const word of abusiveKeywords) {
      if (lowerText.includes(word)) {
        return res.status(422).json({
          error: 'Message rejected by rule-based moderation: contains prohibited content or offensive language.'
        });
      }
    }

    try {
      db.prepare(
        `INSERT INTO chat (match_id, user_id, user_name, text)
         VALUES (?, ?, ?, ?)`
      ).run(matchId, userId, userName, text.trim());

      res.json({ success: true, user_name: userName, text: text.trim() });
    } catch (e: any) {
      console.error('Error sending chat message:', e);
      res.status(500).json({ error: 'Unable to send message. Please try again.' });
    }
  });

  app.get('/api/matches/:id/chat', (req, res) => {
    const matchId = req.params.id;
    try {
      const messages = db.prepare(
        `SELECT * FROM chat WHERE match_id = ? ORDER BY id DESC LIMIT 50`
      ).all(matchId);
      res.json({ messages: messages.reverse() });
    } catch (e: any) {
      console.error('Error loading chat messages:', e);
      res.status(500).json({ error: 'Unable to load chat messages.' });
    }
  });

  // 8. Ask the Match (Grounded Q&A)
  app.post('/api/matches/:id/ask', requireJwt, (req, res) => {
    const matchId = req.params.id;
    const { question } = req.body;

    if (!question || typeof question !== 'string') {
      return res.status(400).json({ error: 'Question is required' });
    }

    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) as any;
    if (!match) return res.status(404).json({ error: 'Match not found' });

    try {
      const result = answerQuestion(matchId, question);
      res.json(result);
    } catch (e: any) {
      console.error('Error answering question:', e);
      res.status(500).json({ error: 'Unable to answer question. Please try again.' });
    }
  });

  // 9. Simulator (Admin-only)
  app.post('/api/matches/:id/simulate', requireJwt, (req, res) => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin privileges required' });
    }
    const matchId = req.params.id;
    try {
      const ball = simulateNextBall(matchId);
      res.json({ success: true, ball });
    } catch (e: any) {
      console.error('Error simulating ball:', e);
      res.status(500).json({ error: 'Unable to simulate ball. Please try again.' });
    }
  });

  // Serve static files in production
  const clientDist = path.join(process.cwd(), 'client', 'dist');
  app.use(express.static(clientDist));

  return app;
}
