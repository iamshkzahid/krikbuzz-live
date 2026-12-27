import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// Allow tests to use an isolated database via KRIK_DB_PATH
const dbPath = process.env.KRIK_DB_PATH || path.join(process.cwd(), 'data', 'krikbuzz.db');
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'fan',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    team1 TEXT NOT NULL,
    team2 TEXT NOT NULL,
    status TEXT DEFAULT 'live',
    current_runs INTEGER DEFAULT 0,
    current_wickets INTEGER DEFAULT 0,
    current_overs REAL DEFAULT 0.0,
    legal_balls INTEGER DEFAULT 0,
    current_innings INTEGER DEFAULT 1,
    target INTEGER,
    run_rate REAL DEFAULT 0.0,
    batting_team TEXT NOT NULL,
    bowling_team TEXT NOT NULL,
    winner TEXT,
    match_result TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS balls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    innings INTEGER NOT NULL,
    over_num INTEGER NOT NULL,
    ball_num INTEGER NOT NULL,
    runs_off_bat INTEGER NOT NULL DEFAULT 0,
    extras INTEGER NOT NULL DEFAULT 0,
    extra_type TEXT,
    total_runs INTEGER NOT NULL DEFAULT 0,
    is_wicket BOOLEAN NOT NULL DEFAULT 0,
    wicket_type TEXT,
    batsman TEXT NOT NULL,
    bowler TEXT NOT NULL,
    commentary TEXT NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(match_id, seq)
  );
  CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
  CREATE INDEX IF NOT EXISTS idx_balls_match_innings_over ON balls(match_id, innings, over_num);

  CREATE TABLE IF NOT EXISTS predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    innings INTEGER NOT NULL,
    over_num INTEGER NOT NULL,
    bucket TEXT NOT NULL,
    points INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(match_id, user_id, innings, over_num)
  );

  CREATE TABLE IF NOT EXISTS chat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    text TEXT NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_chat_match ON chat(match_id, id);
`);

// Ensure current_innings exists for older DBs (migration-safe)
try {
  db.prepare("SELECT current_innings FROM matches LIMIT 1").get();
} catch {
  db.exec("ALTER TABLE matches ADD COLUMN current_innings INTEGER DEFAULT 1");
}

// Ensure winner exists for older DBs (migration-safe)
try {
  db.prepare("SELECT winner FROM matches LIMIT 1").get();
} catch {
  db.exec("ALTER TABLE matches ADD COLUMN winner TEXT");
}

// Ensure match_result exists for older DBs (migration-safe)
try {
  db.prepare("SELECT match_result FROM matches LIMIT 1").get();
} catch {
  db.exec("ALTER TABLE matches ADD COLUMN match_result TEXT");
}

/**
 * Seed the demo match with a coherent state: the persisted ball history
 * EXACTLY matches the persisted aggregate score. No fabricated totals.
 */
export function seedDemoMatch() {
  const existing = db.prepare('SELECT id FROM matches WHERE id = ?').get('demo');
  if (existing) return;

  const seedBalls = [
    { seq: 1, over_num: 1, ball_num: 1, runs_off_bat: 4, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Rohit Sharma', bowler: 'Mitchell Starc', commentary: 'Glorious cover drive! Rohit finds the boundary for FOUR.' },
    { seq: 2, over_num: 1, ball_num: 2, runs_off_bat: 1, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Rohit Sharma', bowler: 'Mitchell Starc', commentary: 'Pushed to mid-on for a quick single.' },
    { seq: 3, over_num: 1, ball_num: 3, runs_off_bat: 0, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', commentary: 'Defended solidly back to the bowler.' },
    { seq: 4, over_num: 1, ball_num: 4, runs_off_bat: 6, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', commentary: 'MASSIVE! Jaiswal pulls it over deep square leg for SIX!' },
    { seq: 5, over_num: 1, ball_num: 5, runs_off_bat: 1, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Yashasvi Jaiswal', bowler: 'Mitchell Starc', commentary: 'Worked away to leg for one.' },
    { seq: 6, over_num: 1, ball_num: 6, runs_off_bat: 0, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Rohit Sharma', bowler: 'Mitchell Starc', commentary: 'Dot ball to finish the over. 12 runs off it.' },
    { seq: 7, over_num: 2, ball_num: 1, runs_off_bat: 1, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Rohit Sharma', bowler: 'Pat Cummins', commentary: 'Nudged into the leg side for a single.' },
    { seq: 8, over_num: 2, ball_num: 2, runs_off_bat: 4, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Yashasvi Jaiswal', bowler: 'Pat Cummins', commentary: 'Cracked through the covers for FOUR!' },
    { seq: 9, over_num: 2, ball_num: 3, runs_off_bat: 0, extras: 1, extra_type: 'wide', is_wicket: 0, wicket_type: null, batsman: 'Yashasvi Jaiswal', bowler: 'Pat Cummins', commentary: 'WIDE! Sprayed down the leg side.' },
    { seq: 10, over_num: 2, ball_num: 3, runs_off_bat: 0, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Yashasvi Jaiswal', bowler: 'Pat Cummins', commentary: 'Good length, defended.' },
    { seq: 11, over_num: 2, ball_num: 4, runs_off_bat: 2, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Rohit Sharma', bowler: 'Pat Cummins', commentary: 'Two runs worked into the gap.' },
    { seq: 12, over_num: 2, ball_num: 5, runs_off_bat: 0, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Rohit Sharma', bowler: 'Pat Cummins', commentary: 'Beaten outside off!' },
    { seq: 13, over_num: 2, ball_num: 6, runs_off_bat: 1, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: 'Rohit Sharma', bowler: 'Pat Cummins', commentary: 'Tucked to fine leg for one.' },
  ];

  const insert = db.prepare(`
    INSERT INTO balls (match_id, seq, innings, over_num, ball_num, runs_off_bat, extras, extra_type, total_runs,
                       is_wicket, wicket_type, batsman, bowler, commentary)
    VALUES ('demo', @seq, 1, @over_num, @ball_num, @runs_off_bat, @extras, @extra_type, @total_runs,
            @is_wicket, @wicket_type, @batsman, @bowler, @commentary)
  `);

  const seedTx = db.transaction(() => {
    let totalRuns = 0, wickets = 0, legalBalls = 0;
    for (const b of seedBalls) {
      const total = b.runs_off_bat + b.extras;
      totalRuns += total;
      if (b.is_wicket) wickets += 1;
      if (b.extra_type === null) legalBalls += 1;
      insert.run({ ...b, total_runs: total });
    }
    const overs = parseFloat((Math.floor(legalBalls / 6) + (legalBalls % 6) / 10).toFixed(1));
    const runRate = legalBalls > 0 ? parseFloat((totalRuns / (legalBalls / 6)).toFixed(2)) : 0;

    db.prepare(`
      INSERT INTO matches (id, title, team1, team2, status, current_runs, current_wickets, current_overs,
                           legal_balls, current_innings, run_rate, batting_team, bowling_team)
      VALUES ('demo', ?, ?, ?, 'live', ?, ?, ?, ?, 1, ?, ?, ?)
    `).run('India vs Australia, 1st T20I', 'India', 'Australia', totalRuns, wickets, overs, legalBalls, runRate, 'India', 'Australia');
  });

  seedTx();
}

seedDemoMatch();
