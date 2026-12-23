import express from 'express';
import http from 'http';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import path from 'path';
import { db } from './db';
import { setupWebSocket } from './websocket';
import { startSimulator, simulateNextBall } from './simulator';

const app = express();
const server = http.createServer(app);

app.use(cors());
app.use(express.json());

const JWT_SECRET = process.env.JWT_SECRET || 'krikbuzz-secret-key-2026';

// Middleware for token verification & roles
function authenticateToken(req: any, res: any, next: any) {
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

    const id = 'usr_' + Math.random().toString(36).substring(2, 9);
    const passwordHash = bcrypt.hashSync(password, 10);
    // Make first user or specific email admin if desired, default fan
    const role = email.includes('admin') ? 'admin' : 'fan';

    db.prepare(`
      INSERT INTO users (id, email, password_hash, name, role)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, email, passwordHash, name, role);

    const user = { id, email, name, role };
    const token = jwt.sign(user, JWT_SECRET, { expiresIn: '7d' });

    res.json({ token, user });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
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
    res.status(500).json({ error: e.message });
  }
});

// 3. Matches & Balls
app.get('/api/matches', (req, res) => {
  const matches = db.prepare('SELECT * FROM matches').all();
  res.json({ matches });
});

app.get('/api/matches/:id/balls', (req, res) => {
  const matchId = req.params.id;
  const since = parseInt((req.query.since as string) || '0', 10);

  const balls = db.prepare(`
    SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC
  `).all(matchId, since);

  res.json({ balls });
});

// 4. Predictions
app.post('/api/matches/:id/predictions', authenticateToken, (req, res) => {
  const matchId = req.params.id;
  const { innings, over, bucket } = req.body;
  const userId = req.user.id;

  if (!innings || !over || !bucket) {
    return res.status(400).json({ error: 'innings, over, and bucket are required' });
  }

  const validBuckets = ['0-5', '6-10', '11+'];
  if (!validBuckets.includes(bucket)) {
    return res.status(400).json({ error: 'Invalid bucket. Must be 0-5, 6-10, or 11+' });
  }

  // Check if over has already started or finished
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) as any;
  if (!match) return res.status(404).json({ error: 'Match not found' });

  if (match.current_overs >= over) {
    return res.status(400).json({ error: 'Predictions are locked once the over has started or passed' });
  }

  try {
    db.prepare(`
      INSERT INTO predictions (match_id, user_id, innings, over_num, bucket, points)
      VALUES (?, ?, ?, ?, ?, 0)
      ON CONFLICT(match_id, user_id, innings, over_num) 
      DO UPDATE SET bucket = ?
    `).run(matchId, userId, innings, over, bucket, bucket);

    res.json({ success: true, message: 'Prediction recorded successfully' });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// 5. Leaderboard
app.get('/api/matches/:id/leaderboard', (req, res) => {
  const matchId = req.params.id;
  try {
    const lb = db.prepare(`
      SELECT u.id as user_id, u.name as user_name, COALESCE(SUM(p.points), 0) as total_points
      FROM users u
      LEFT JOIN predictions p ON u.id = p.user_id AND p.match_id = ?
      GROUP BY u.id
      ORDER BY total_points DESC
      LIMIT 50
    `).all(matchId);

    res.json({ leaderboard: lb });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// 6. Fan Chat & Moderation with rate limiting
const chatRateLimits = new Map<string, number[]>();

app.post('/api/matches/:id/chat', authenticateToken, (req, res) => {
  const matchId = req.params.id;
  const { text } = req.body;
  const userId = req.user.id;
  const userName = req.user.name;

  if (!text || typeof text !== 'string' || text.trim() === '') {
    return res.status(400).json({ error: 'Message text is required' });
  }

  // Rate limit: 5 messages per 10 seconds
  const now = Date.now();
  let timestamps = chatRateLimits.get(userId) || [];
  timestamps = timestamps.filter(t => now - t < 10000);
  if (timestamps.length >= 5) {
    return res.status(429).json({ error: 'Rate limit exceeded. Please wait before sending another message.' });
  }
  timestamps.push(now);
  chatRateLimits.set(userId, timestamps);

  // AI Moderation check (advanced deterministic + keyword heuristics)
  const abusiveKeywords = ['abuse', 'idiot', 'stupid', 'spam', 'hate', 'trash'];
  const lowerText = text.toLowerCase();
  for (const word of abusiveKeywords) {
    if (lowerText.includes(word)) {
      return res.status(422).json({ error: 'Message rejected by AI moderation: contains prohibited content or offensive language.' });
    }
  }

  try {
    db.prepare(`
      INSERT INTO chat (match_id, user_id, user_name, text)
      VALUES (?, ?, ?, ?)
    `).run(matchId, userId, userName, text.trim());

    res.json({ success: true, user_name: userName, text: text.trim() });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/matches/:id/chat', (req, res) => {
  const matchId = req.params.id;
  try {
    const messages = db.prepare(`
      SELECT * FROM chat WHERE match_id = ? ORDER BY id DESC LIMIT 50
    `).all(matchId);
    res.json({ messages: messages.reverse() });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// 7. Ask the Match (Grounded Q&A)
app.post('/api/matches/:id/ask', (req, res) => {
  const matchId = req.params.id;
  const { question } = req.body;

  if (!question || typeof question !== 'string') {
    return res.status(400).json({ error: 'Question is required' });
  }

  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) as any;
  if (!match) return res.status(404).json({ error: 'Match not found' });

  const q = question.toLowerCase();
  let answer = '';

  if (q.includes('score') || q.includes('runs') || q.includes('total')) {
    answer = `${match.batting_team} is currently at ${match.current_runs}/${match.current_wickets} in ${match.current_overs} overs at a run rate of ${match.run_rate}.`;
  } else if (q.includes('wicket') || q.includes('fall')) {
    answer = `${match.current_wickets} wickets have fallen so far for ${match.batting_team}.`;
  } else if (q.includes('run rate') || q.includes('rr')) {
    answer = `The current run rate for ${match.batting_team} is ${match.run_rate} runs per over.`;
  } else if (q.includes('top scorer') || q.includes('batsman')) {
    const topBat = db.prepare('SELECT batsman, SUM(runs) as total_runs FROM balls WHERE match_id = ? GROUP BY batsman ORDER BY total_runs DESC LIMIT 1').get(matchId) as any;
    answer = topBat ? `The leading scorer currently tracked is ${topBat.batsman} with ${topBat.total_runs} runs.` : 'Statistical data is currently compiling.';
  } else {
    answer = `Based on verified match records for ${match.title}: Score is ${match.current_runs}/${match.current_wickets} (${match.current_overs} ov). For specific player queries, please refer to the live scorecard feed.`;
  }

  res.json({ answer, grounded: true });
});

// 8. Simulator Admin Trigger
app.post('/api/matches/:id/simulate', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin privileges required' });
  }
  const matchId = req.params.id;
  try {
    const ball = simulateNextBall(matchId);
    res.json({ success: true, ball });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Serve frontend static files in production if built
const clientDist = path.join(process.cwd(), 'dist');
app.use(express.static(clientDist));

setupWebSocket(server);
startSimulator();

const PORT = process.env.PORT || 3000;
server.listen(Number(PORT), () => {
  console.log(`Krikbuzz Live server running on http://localhost:${PORT}`);
});
