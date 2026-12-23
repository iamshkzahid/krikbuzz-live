import { db } from './db';

type BroadcastFn = (matchId: string, data: any) => void;

let broadcastCallback: BroadcastFn | null = null;

export function setBroadcast(fn: BroadcastFn) {
  broadcastCallback = fn;
}

const batsmenList = ['Rohit Sharma', 'Yashasvi Jaiswal', 'Virat Kohli', 'Suryakumar Yadav', 'Hardik Pandya', 'Rishabh Pant'];
const bowlersList = ['Mitchell Starc', 'Pat Cummins', 'Adam Zampa', 'Josh Hazlewood', 'Nathan Ellis', 'Glenn Maxwell'];

const validDismissalTypes = ['bowled', 'caught', 'lbw', 'run out', 'stumped'];

function determineBucket(actualRuns: number): '0-5' | '6-10' | '11+' {
  if (actualRuns >= 6 && actualRuns <= 10) return '6-10';
  if (actualRuns >= 11) return '11+';
  return '0-5';
}

/**
 * Process prediction scoring for a completed over.
 * Safe to call repeatedly; points are recomputed each time (idempotent).
 */
export function processPredictionScoring(matchId: string, innings: number, overNum: number, actualRuns: number) {
  const bucket = determineBucket(actualRuns);

  const predictions = db.prepare(`
    SELECT id, user_id, bucket, points FROM predictions
    WHERE match_id = ? AND innings = ? AND over_num = ?
  `).all(matchId, innings, overNum) as any[];

  const updatePoints = db.prepare(`UPDATE predictions SET points = ? WHERE id = ?`);

  for (const pred of predictions) {
    let pts = 0;
    if (pred.bucket === bucket) {
      pts = 10;
    } else {
      const buckets = ['0-5', '6-10', '11+'];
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

function getOverRuns(matchId: string, innings: number, overNum: number): number {
  const row = db.prepare(`
    SELECT COALESCE(SUM(total_runs), 0) as totalRuns FROM balls
    WHERE match_id = ? AND innings = ? AND over_num = ?
  `).get(matchId, innings, overNum) as any;
  return row?.totalRuns ?? 0;
}

/**
 * Simulate the next delivery for a match inside a single SQLite transaction.
 * Sequence allocation, ball persistence, and match aggregate update are atomic.
 * Returns the ball event payload, or null if match is not live.
 */
export function simulateNextBall(matchId: string = 'demo') {
  const runTx = db.transaction((mid: string) => {
    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(mid) as any;
    if (!match || match.status !== 'live') return null;

    // Allocate next sequence number inside the transaction
    const maxSeqRow = db.prepare('SELECT MAX(seq) as maxSeq FROM balls WHERE match_id = ?').get(mid) as any;
    const nextSeq = (maxSeqRow?.maxSeq || 0) + 1;

    const LEGAL_BALLS_PER_OVER = 6;
    const currentLegalBalls = match.legal_balls || 0;
    const innings = match.current_innings || 1;

    const completedOvers = Math.floor(currentLegalBalls / LEGAL_BALLS_PER_OVER);
    const overNum = completedOvers + 1;
    const ballNum = (currentLegalBalls % LEGAL_BALLS_PER_OVER) + 1;

    // Score predictions for previous over when starting a new over (first legal ball of over)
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
    let extraType: string | null = null;
    let isWicket = false;
    let wicketType: string | null = null;
    let commentString = '';

    if (rand < 0.30) {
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
      extraType = 'wide';
      commentString = `${bowler} to ${batsman}, WIDE! Down the leg side.`;
    } else if (rand < 0.985) {
      runsOffBat = 0;
      extras = 1;
      extraType = 'no-ball';
      commentString = `${bowler} to ${batsman}, NO BALL! Overstepped by the bowler.`;
    } else if (rand < 0.997) {
      runsOffBat = 0;
      extras = 1;
      extraType = 'bye';
      commentString = `${bowler} to ${batsman}, bye, keeper fumbles the ball.`;
    } else {
      runsOffBat = 0;
      isWicket = true;
      wicketType = validDismissalTypes[Math.floor(nextSeq / 2) % validDismissalTypes.length];
      commentString = `${bowler} to ${batsman}, OUT! ${wicketType}! A huge breakthrough!`;
    }

    const totalRuns = runsOffBat + extras;

    // Only legal deliveries advance the legal-ball counter
    const isLegal = extraType === null;
    const newLegalBalls = isLegal ? currentLegalBalls + 1 : currentLegalBalls;
    const newOversDisplay = isLegal
      ? parseFloat((Math.floor(newLegalBalls / 6) + (newLegalBalls % 6) / 10).toFixed(1))
      : match.current_overs;

    const newRuns = match.current_runs + totalRuns;
    const newWickets = isWicket ? match.current_wickets + 1 : match.current_wickets;
    const newRunRate = newLegalBalls > 0 ? parseFloat((newRuns / (newLegalBalls / 6)).toFixed(2)) : 0;

    let newStatus = match.status;
    if (newWickets >= 10) {
      newStatus = 'completed';
    }

    db.prepare(`
      INSERT INTO balls (match_id, seq, innings, over_num, ball_num, runs_off_bat, extras, extra_type, total_runs,
                         is_wicket, wicket_type, batsman, bowler, commentary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(mid, nextSeq, innings, overNum, ballNum, runsOffBat, extras, extraType, totalRuns,
           isWicket ? 1 : 0, wicketType, batsman, bowler, commentString);

    db.prepare(`
      UPDATE matches
      SET current_runs = ?, current_wickets = ?, current_overs = ?, legal_balls = ?,
          run_rate = ?, current_innings = ?, status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newRuns, newWickets, newOversDisplay, newLegalBalls, newRunRate, innings, newStatus, mid);

    return {
      type: 'ball',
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

export function startSimulator() {
  setInterval(() => {
    try {
      simulateNextBall('demo');
    } catch (e) {
      console.error('Simulator error:', e);
    }
  }, 3000);
}
