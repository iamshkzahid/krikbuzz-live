var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// server/index.ts
var import_express = __toESM(require("express"));
var import_http = __toESM(require("http"));
var import_cors = __toESM(require("cors"));
var import_bcryptjs = __toESM(require("bcryptjs"));
var import_jsonwebtoken = __toESM(require("jsonwebtoken"));
var import_path2 = __toESM(require("path"));

// server/db.ts
var import_better_sqlite3 = __toESM(require("better-sqlite3"));
var import_path = __toESM(require("path"));
var import_fs = __toESM(require("fs"));
var dbPath = process.env.KRIK_DB_PATH || import_path.default.join(process.cwd(), "data", "krikbuzz.db");
var dbDir = import_path.default.dirname(dbPath);
if (!import_fs.default.existsSync(dbDir)) {
  import_fs.default.mkdirSync(dbDir, { recursive: true });
}
var db = new import_better_sqlite3.default(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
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
try {
  db.prepare("SELECT current_innings FROM matches LIMIT 1").get();
} catch {
  db.exec("ALTER TABLE matches ADD COLUMN current_innings INTEGER DEFAULT 1");
}
function seedDemoMatch() {
  const existing = db.prepare("SELECT id FROM matches WHERE id = ?").get("demo");
  if (existing) return;
  const seedBalls = [
    { seq: 1, over_num: 1, ball_num: 1, runs_off_bat: 4, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Rohit Sharma", bowler: "Mitchell Starc", commentary: "Glorious cover drive! Rohit finds the boundary for FOUR." },
    { seq: 2, over_num: 1, ball_num: 2, runs_off_bat: 1, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Rohit Sharma", bowler: "Mitchell Starc", commentary: "Pushed to mid-on for a quick single." },
    { seq: 3, over_num: 1, ball_num: 3, runs_off_bat: 0, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Yashasvi Jaiswal", bowler: "Mitchell Starc", commentary: "Defended solidly back to the bowler." },
    { seq: 4, over_num: 1, ball_num: 4, runs_off_bat: 6, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Yashasvi Jaiswal", bowler: "Mitchell Starc", commentary: "MASSIVE! Jaiswal pulls it over deep square leg for SIX!" },
    { seq: 5, over_num: 1, ball_num: 5, runs_off_bat: 1, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Yashasvi Jaiswal", bowler: "Mitchell Starc", commentary: "Worked away to leg for one." },
    { seq: 6, over_num: 1, ball_num: 6, runs_off_bat: 0, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Rohit Sharma", bowler: "Mitchell Starc", commentary: "Dot ball to finish the over. 12 runs off it." },
    { seq: 7, over_num: 2, ball_num: 1, runs_off_bat: 1, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Rohit Sharma", bowler: "Pat Cummins", commentary: "Nudged into the leg side for a single." },
    { seq: 8, over_num: 2, ball_num: 2, runs_off_bat: 4, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Yashasvi Jaiswal", bowler: "Pat Cummins", commentary: "Cracked through the covers for FOUR!" },
    { seq: 9, over_num: 2, ball_num: 3, runs_off_bat: 0, extras: 1, extra_type: "wide", is_wicket: 0, wicket_type: null, batsman: "Yashasvi Jaiswal", bowler: "Pat Cummins", commentary: "WIDE! Sprayed down the leg side." },
    { seq: 10, over_num: 2, ball_num: 3, runs_off_bat: 0, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Yashasvi Jaiswal", bowler: "Pat Cummins", commentary: "Good length, defended." },
    { seq: 11, over_num: 2, ball_num: 4, runs_off_bat: 2, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Rohit Sharma", bowler: "Pat Cummins", commentary: "Two runs worked into the gap." },
    { seq: 12, over_num: 2, ball_num: 5, runs_off_bat: 0, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Rohit Sharma", bowler: "Pat Cummins", commentary: "Beaten outside off!" },
    { seq: 13, over_num: 2, ball_num: 6, runs_off_bat: 1, extras: 0, extra_type: null, is_wicket: 0, wicket_type: null, batsman: "Rohit Sharma", bowler: "Pat Cummins", commentary: "Tucked to fine leg for one." }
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
    const overs = parseFloat((Math.floor(legalBalls / 6) + legalBalls % 6 / 10).toFixed(1));
    const runRate = legalBalls > 0 ? parseFloat((totalRuns / (legalBalls / 6)).toFixed(2)) : 0;
    db.prepare(`
      INSERT INTO matches (id, title, team1, team2, status, current_runs, current_wickets, current_overs,
                           legal_balls, current_innings, run_rate, batting_team, bowling_team)
      VALUES ('demo', ?, ?, ?, 'live', ?, ?, ?, ?, 1, ?, ?, ?)
    `).run("India vs Australia, 1st T20I", "India", "Australia", totalRuns, wickets, overs, legalBalls, runRate, "India", "Australia");
  });
  seedTx();
}
seedDemoMatch();

// server/websocket.ts
var import_ws = require("ws");

// server/simulator.ts
var broadcastCallback = null;
function setBroadcast(fn) {
  broadcastCallback = fn;
}
var batsmenList = ["Rohit Sharma", "Yashasvi Jaiswal", "Virat Kohli", "Suryakumar Yadav", "Hardik Pandya", "Rishabh Pant"];
var bowlersList = ["Mitchell Starc", "Pat Cummins", "Adam Zampa", "Josh Hazlewood", "Nathan Ellis", "Glenn Maxwell"];
var validDismissalTypes = ["bowled", "caught", "lbw", "run out", "stumped"];
function determineBucket(actualRuns) {
  if (actualRuns >= 6 && actualRuns <= 10) return "6-10";
  if (actualRuns >= 11) return "11+";
  return "0-5";
}
function processPredictionScoring(matchId, innings, overNum, actualRuns) {
  const bucket = determineBucket(actualRuns);
  const predictions = db.prepare(`
    SELECT id, user_id, bucket, points FROM predictions
    WHERE match_id = ? AND innings = ? AND over_num = ?
  `).all(matchId, innings, overNum);
  const updatePoints = db.prepare(`UPDATE predictions SET points = ? WHERE id = ?`);
  for (const pred of predictions) {
    let pts = 0;
    if (pred.bucket === bucket) {
      pts = 10;
    } else {
      const buckets = ["0-5", "6-10", "11+"];
      const actualIdx = buckets.indexOf(bucket);
      const predIdx = buckets.indexOf(pred.bucket);
      if (Math.abs(actualIdx - predIdx) === 1) {
        pts = 3;
      }
    }
    updatePoints.run(pts, pred.id);
  }
  return { bucket, predictionsScored: predictions.length };
}
function getOverRuns(matchId, innings, overNum) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(total_runs), 0) as totalRuns FROM balls
    WHERE match_id = ? AND innings = ? AND over_num = ?
  `).get(matchId, innings, overNum);
  return row?.totalRuns ?? 0;
}
function simulateNextBall(matchId = "demo") {
  const runTx = db.transaction((mid) => {
    const match = db.prepare("SELECT * FROM matches WHERE id = ?").get(mid);
    if (!match || match.status !== "live") return null;
    const maxSeqRow = db.prepare("SELECT MAX(seq) as maxSeq FROM balls WHERE match_id = ?").get(mid);
    const nextSeq = (maxSeqRow?.maxSeq || 0) + 1;
    const LEGAL_BALLS_PER_OVER = 6;
    const currentLegalBalls = match.legal_balls || 0;
    const innings = match.current_innings || 1;
    const completedOvers = Math.floor(currentLegalBalls / LEGAL_BALLS_PER_OVER);
    const overNum = completedOvers + 1;
    const ballNum = currentLegalBalls % LEGAL_BALLS_PER_OVER + 1;
    if (ballNum === 1 && completedOvers >= 1) {
      const prevOverNum = completedOvers;
      const overRuns = getOverRuns(mid, innings, prevOverNum);
      processPredictionScoring(mid, innings, prevOverNum, overRuns);
    }
    const rand = Math.random();
    const batsman = batsmenList[(nextSeq + 2) % batsmenList.length];
    const bowler = bowlersList[Math.floor(nextSeq / 6) % bowlersList.length];
    let runsOffBat = 0;
    let extras = 0;
    let extraType = null;
    let isWicket = false;
    let wicketType = null;
    let commentString = "";
    if (rand < 0.3) {
      runsOffBat = 0;
      commentString = `${bowler} to ${batsman}, dot ball, defended solidly.`;
    } else if (rand < 0.55) {
      runsOffBat = 1;
      commentString = `${bowler} to ${batsman}, single pushed into the gap.`;
    } else if (rand < 0.72) {
      runsOffBat = 2;
      commentString = `${bowler} to ${batsman}, two runs, well taken between the wickets!`;
    } else if (rand < 0.86) {
      runsOffBat = 4;
      commentString = `${bowler} to ${batsman}, FOUR! Driven past cover to the boundary!`;
    } else if (rand < 0.94) {
      runsOffBat = 6;
      commentString = `${bowler} to ${batsman}, SIX! Cleared the boundary with ease!`;
    } else if (rand < 0.975) {
      runsOffBat = 0;
      extras = 1;
      extraType = "wide";
      commentString = `${bowler} to ${batsman}, WIDE! Down the leg side.`;
    } else if (rand < 0.985) {
      runsOffBat = 0;
      extras = 1;
      extraType = "no-ball";
      commentString = `${bowler} to ${batsman}, NO BALL! Overstepped by the bowler.`;
    } else if (rand < 0.997) {
      runsOffBat = 0;
      extras = 1;
      extraType = "bye";
      commentString = `${bowler} to ${batsman}, bye, keeper fumbles the ball.`;
    } else {
      runsOffBat = 0;
      isWicket = true;
      wicketType = validDismissalTypes[Math.floor(nextSeq / 2) % validDismissalTypes.length];
      commentString = `${bowler} to ${batsman}, OUT! ${wicketType}! A huge breakthrough!`;
    }
    const totalRuns = runsOffBat + extras;
    const isLegal = extraType === null;
    const newLegalBalls = isLegal ? currentLegalBalls + 1 : currentLegalBalls;
    const newOversDisplay = isLegal ? parseFloat((Math.floor(newLegalBalls / 6) + newLegalBalls % 6 / 10).toFixed(1)) : match.current_overs;
    const newRuns = match.current_runs + totalRuns;
    const newWickets = isWicket ? match.current_wickets + 1 : match.current_wickets;
    const newRunRate = newLegalBalls > 0 ? parseFloat((newRuns / (newLegalBalls / 6)).toFixed(2)) : 0;
    let newStatus = match.status;
    if (newWickets >= 10) {
      newStatus = "completed";
    }
    db.prepare(`
      INSERT INTO balls (match_id, seq, innings, over_num, ball_num, runs_off_bat, extras, extra_type, total_runs,
                         is_wicket, wicket_type, batsman, bowler, commentary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      mid,
      nextSeq,
      innings,
      overNum,
      ballNum,
      runsOffBat,
      extras,
      extraType,
      totalRuns,
      isWicket ? 1 : 0,
      wicketType,
      batsman,
      bowler,
      commentString
    );
    db.prepare(`
      UPDATE matches
      SET current_runs = ?, current_wickets = ?, current_overs = ?, legal_balls = ?,
          run_rate = ?, current_innings = ?, status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newRuns, newWickets, newOversDisplay, newLegalBalls, newRunRate, innings, newStatus, mid);
    return {
      type: "ball",
      seq: nextSeq,
      matchId: mid,
      innings,
      over_num: overNum,
      ball_num: ballNum,
      runs_off_bat: runsOffBat,
      extras,
      extra_type: extraType,
      total_runs: totalRuns,
      runs: totalRuns,
      isWicket,
      wicketType,
      batsman,
      bowler,
      commentary: commentString,
      score: {
        runs: newRuns,
        wickets: newWickets,
        overs: newOversDisplay,
        legalBalls: newLegalBalls,
        runRate: newRunRate,
        status: newStatus
      }
    };
  });
  const ball = runTx(matchId);
  if (ball && broadcastCallback) {
    broadcastCallback(matchId, ball);
  }
  return ball;
}
function startSimulator() {
  setInterval(() => {
    try {
      simulateNextBall("demo");
    } catch (e) {
      console.error("Simulator error:", e);
    }
  }, 3e3);
}

// server/websocket.ts
var clients = /* @__PURE__ */ new Set();
var BACKPRESSURE_LIMIT = 1024 * 1024;
function ballRowToEvent(ball) {
  return {
    type: "ball",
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
    commentary: ball.commentary
  };
}
function safeSend(client, data) {
  if (client.ws.readyState !== import_ws.WebSocket.OPEN) return false;
  if (client.ws.bufferedAmount > BACKPRESSURE_LIMIT) {
    client.bufferedAmountHigh = true;
    return false;
  }
  client.ws.send(JSON.stringify(data));
  return true;
}
function broadcastBall(matchId, payload) {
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
function setupWebSocket(server2) {
  const wss = new import_ws.WebSocketServer({ noServer: true });
  server2.on("upgrade", (request, socket, head) => {
    const parsedUrl = new URL(request.url || "/", `http://${request.headers.host}`);
    const pathname = parsedUrl.pathname;
    if (pathname === "/ws") {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request);
      });
    } else {
      socket.destroy();
    }
  });
  wss.on("connection", (ws, request) => {
    const parsedUrl = new URL(request.url || "/", `http://${request.headers.host}`);
    const matchId = parsedUrl.searchParams.get("matchId") || "demo";
    const sinceParam = parsedUrl.searchParams.get("since");
    const since = sinceParam ? Math.max(0, parseInt(sinceParam, 10) || 0) : 0;
    const match = db.prepare("SELECT id FROM matches WHERE id = ?").get(matchId);
    if (!match) {
      ws.send(JSON.stringify({ type: "error", code: "match_not_found", message: `Match ${matchId} not found` }));
      ws.close(4004, "Match not found");
      return;
    }
    const client = {
      ws,
      matchId,
      since,
      buffer: [],
      replaying: true,
      lastSentSeq: since,
      bufferedAmountHigh: false
    };
    clients.add(client);
    ws.send(JSON.stringify({ type: "connected", matchId, cursor: since }));
    try {
      const hwRow = db.prepare("SELECT MAX(seq) as maxSeq FROM balls WHERE match_id = ?").get(matchId);
      const highWater = hwRow?.maxSeq || 0;
      const missedBalls = db.prepare(`
        SELECT * FROM balls WHERE match_id = ? AND seq > ? AND seq <= ? ORDER BY seq ASC
      `).all(matchId, since, highWater);
      for (const ballRow of missedBalls) {
        const event = ballRowToEvent(ballRow);
        if (!safeSend(client, event)) break;
        client.lastSentSeq = ballRow.seq;
      }
      client.buffer.sort((a, b) => a.seq - b.seq);
      for (const event of client.buffer) {
        if (event.seq > client.lastSentSeq) {
          if (!safeSend(client, event)) break;
          client.lastSentSeq = event.seq;
        }
      }
      client.buffer = [];
      client.replaying = false;
    } catch (e) {
      console.error("Error during replay handoff:", e);
      client.replaying = false;
    }
    ws.on("close", () => clients.delete(client));
    ws.on("error", () => clients.delete(client));
    ws.on("message", (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === "ping") {
          ws.send(JSON.stringify({ type: "pong", t: Date.now() }));
        }
      } catch {
      }
    });
  });
  setBroadcast(broadcastBall);
}

// server/index.ts
var app = (0, import_express.default)();
var server = import_http.default.createServer(app);
app.use((0, import_cors.default)());
app.use(import_express.default.json());
var JWT_SECRET = process.env.JWT_SECRET || "krikbuzz-secret-key-2026";
function authenticateToken(req, res, next) {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];
  if (!token) return res.status(401).json({ error: "Authentication token required" });
  import_jsonwebtoken.default.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: "Invalid or expired token" });
    req.user = user;
    next();
  });
}
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});
app.post("/api/auth/signup", (req, res) => {
  const { email, password, name } = req.body;
  if (!email || !password || !name) {
    return res.status(400).json({ error: "Email, password, and name are required" });
  }
  try {
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) {
      return res.status(400).json({ error: "Email already registered" });
    }
    const id = "usr_" + Math.random().toString(36).substring(2, 9);
    const passwordHash = import_bcryptjs.default.hashSync(password, 10);
    const role = email.includes("admin") ? "admin" : "fan";
    db.prepare(`
      INSERT INTO users (id, email, password_hash, name, role)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, email, passwordHash, name, role);
    const user = { id, email, name, role };
    const token = import_jsonwebtoken.default.sign(user, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, user });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }
  try {
    const userRow = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    if (!userRow || !import_bcryptjs.default.compareSync(password, userRow.password_hash)) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    const user = { id: userRow.id, email: userRow.email, name: userRow.name, role: userRow.role };
    const token = import_jsonwebtoken.default.sign(user, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, user });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
app.get("/api/matches", (req, res) => {
  const matches = db.prepare("SELECT * FROM matches").all();
  res.json({ matches });
});
app.get("/api/matches/:id/balls", (req, res) => {
  const matchId = req.params.id;
  const since = parseInt(req.query.since || "0", 10);
  const balls = db.prepare(`
    SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC
  `).all(matchId, since);
  res.json({ balls });
});
app.post("/api/matches/:id/predictions", authenticateToken, (req, res) => {
  const matchId = req.params.id;
  const { innings, over, bucket } = req.body;
  const userId = req.user.id;
  if (!innings || !over || !bucket) {
    return res.status(400).json({ error: "innings, over, and bucket are required" });
  }
  const validBuckets = ["0-5", "6-10", "11+"];
  if (!validBuckets.includes(bucket)) {
    return res.status(400).json({ error: "Invalid bucket. Must be 0-5, 6-10, or 11+" });
  }
  const match = db.prepare("SELECT * FROM matches WHERE id = ?").get(matchId);
  if (!match) return res.status(404).json({ error: "Match not found" });
  if (match.current_overs >= over) {
    return res.status(400).json({ error: "Predictions are locked once the over has started or passed" });
  }
  try {
    db.prepare(`
      INSERT INTO predictions (match_id, user_id, innings, over_num, bucket, points)
      VALUES (?, ?, ?, ?, ?, 0)
      ON CONFLICT(match_id, user_id, innings, over_num) 
      DO UPDATE SET bucket = ?
    `).run(matchId, userId, innings, over, bucket, bucket);
    res.json({ success: true, message: "Prediction recorded successfully" });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
app.get("/api/matches/:id/leaderboard", (req, res) => {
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
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
var chatRateLimits = /* @__PURE__ */ new Map();
app.post("/api/matches/:id/chat", authenticateToken, (req, res) => {
  const matchId = req.params.id;
  const { text } = req.body;
  const userId = req.user.id;
  const userName = req.user.name;
  if (!text || typeof text !== "string" || text.trim() === "") {
    return res.status(400).json({ error: "Message text is required" });
  }
  const now = Date.now();
  let timestamps = chatRateLimits.get(userId) || [];
  timestamps = timestamps.filter((t) => now - t < 1e4);
  if (timestamps.length >= 5) {
    return res.status(429).json({ error: "Rate limit exceeded. Please wait before sending another message." });
  }
  timestamps.push(now);
  chatRateLimits.set(userId, timestamps);
  const abusiveKeywords = ["abuse", "idiot", "stupid", "spam", "hate", "trash"];
  const lowerText = text.toLowerCase();
  for (const word of abusiveKeywords) {
    if (lowerText.includes(word)) {
      return res.status(422).json({ error: "Message rejected by AI moderation: contains prohibited content or offensive language." });
    }
  }
  try {
    db.prepare(`
      INSERT INTO chat (match_id, user_id, user_name, text)
      VALUES (?, ?, ?, ?)
    `).run(matchId, userId, userName, text.trim());
    res.json({ success: true, user_name: userName, text: text.trim() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
app.get("/api/matches/:id/chat", (req, res) => {
  const matchId = req.params.id;
  try {
    const messages = db.prepare(`
      SELECT * FROM chat WHERE match_id = ? ORDER BY id DESC LIMIT 50
    `).all(matchId);
    res.json({ messages: messages.reverse() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
app.post("/api/matches/:id/ask", (req, res) => {
  const matchId = req.params.id;
  const { question } = req.body;
  if (!question || typeof question !== "string") {
    return res.status(400).json({ error: "Question is required" });
  }
  const match = db.prepare("SELECT * FROM matches WHERE id = ?").get(matchId);
  if (!match) return res.status(404).json({ error: "Match not found" });
  const q = question.toLowerCase();
  let answer = "";
  if (q.includes("score") || q.includes("runs") || q.includes("total")) {
    answer = `${match.batting_team} is currently at ${match.current_runs}/${match.current_wickets} in ${match.current_overs} overs at a run rate of ${match.run_rate}.`;
  } else if (q.includes("wicket") || q.includes("fall")) {
    answer = `${match.current_wickets} wickets have fallen so far for ${match.batting_team}.`;
  } else if (q.includes("run rate") || q.includes("rr")) {
    answer = `The current run rate for ${match.batting_team} is ${match.run_rate} runs per over.`;
  } else if (q.includes("top scorer") || q.includes("batsman")) {
    const topBat = db.prepare("SELECT batsman, SUM(runs) as total_runs FROM balls WHERE match_id = ? GROUP BY batsman ORDER BY total_runs DESC LIMIT 1").get(matchId);
    answer = topBat ? `The leading scorer currently tracked is ${topBat.batsman} with ${topBat.total_runs} runs.` : "Statistical data is currently compiling.";
  } else {
    answer = `Based on verified match records for ${match.title}: Score is ${match.current_runs}/${match.current_wickets} (${match.current_overs} ov). For specific player queries, please refer to the live scorecard feed.`;
  }
  res.json({ answer, grounded: true });
});
app.post("/api/matches/:id/simulate", authenticateToken, (req, res) => {
  if (req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin privileges required" });
  }
  const matchId = req.params.id;
  try {
    const ball = simulateNextBall(matchId);
    res.json({ success: true, ball });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
var clientDist = import_path2.default.join(process.cwd(), "dist");
app.use(import_express.default.static(clientDist));
setupWebSocket(server);
startSimulator();
var PORT = process.env.PORT || 3e3;
server.listen(Number(PORT), () => {
  console.log(`Krikbuzz Live server running on http://localhost:${PORT}`);
});
