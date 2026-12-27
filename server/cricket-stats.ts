import { db } from './db';

/**
 * Cricket statistics service.
 *
 * Single source of truth for cricket-correct statistics. All ball-by-ball
 * aggregations live here so insights, Ask the Match, and any future feature
 * never diverge.
 *
 * Cricket-correct classification rules:
 *   - A "legal delivery" (counts toward an over) excludes wides and no-balls.
 *     Byes and leg-byes ARE legal deliveries.
 *   - "Balls faced" by a batter = legal deliveries (excludes wides/no-balls,
 *     includes byes/leg-byes).
 *   - Bowler wickets exclude run-outs and non-bowler-credited dismissals.
 *   - Runs conceded by a bowler include all runs (wides/no-balls count
 *     against the bowler per cricket law).
 */

export interface LegalDeliveryFilterOpts {
  matchId: string;
  innings?: number;
}

/**
 * SQL predicate classifying legal deliveries (excludes wides/no-balls).
 * Ordinary deliveries have extra_type IS NULL; the predicate must include
 * them explicitly because SQL NULL comparisons are three-valued (NULL IN /
 * NOT IN yields NULL, excluding the row).
 */
export const LEGAL_DELIVERY = "extra_type IS NULL OR extra_type NOT IN ('wide', 'no-ball')";

/**
 * Dismissal kinds NOT credited to the bowler (per cricket law).
 */
export const NON_BOWLER_DISMISSALS = ["run out", "retired hurt", "retired out", "obstructing the field", "handled the ball"];

export interface BatsmanStat {
  batsman: string;
  runs: number;
  balls_faced: number;
  strike_rate: number;
}

export interface BowlerStat {
  bowler: string;
  wickets: number;
  runs_conceded: number;
  legal_balls: number;
  overs: number;
  economy_rate: number;
}

export interface MatchStats {
  matchId: string;
  innings?: number;
  topBatsmen: BatsmanStat[];
  topBowlers: BowlerStat[];
  recentFormLast6Balls: number[]; // runs per legal delivery, most recent last
  totalLegalBalls: number;
  totalRuns: number;
  totalWickets: number;
}

/** Build optional innings WHERE clause + params. */
function inningsClause(innings?: number): { clause: string; params: any[] } {
  if (innings !== undefined && innings !== null) {
    return { clause: ' AND innings = ?', params: [innings] };
  }
  return { clause: '', params: [] };
}

/**
 * Compute cricket-correct match statistics for the insights endpoint and
 * Ask the Match service.
 */
export function getMatchStats(opts: LegalDeliveryFilterOpts): MatchStats {
  const { matchId, innings } = opts;
  const { clause: ic, params: ip } = inningsClause(innings);
  const allParams: any[] = [matchId, ...ip];

  const topBatsmen = db.prepare(
    `SELECT batsman,
            SUM(runs_off_bat) as runs,
            SUM(CASE WHEN ${LEGAL_DELIVERY} THEN 1 ELSE 0 END) as balls_faced,
            ROUND(SUM(runs_off_bat) * 100.0 / NULLIF(SUM(CASE WHEN ${LEGAL_DELIVERY} THEN 1 ELSE 0 END), 0), 1) as strike_rate
     FROM balls WHERE match_id = ?${ic}
     GROUP BY batsman ORDER BY runs DESC LIMIT 3`
  ).all(...allParams) as BatsmanStat[];

  const topBowlers = db.prepare(
    `SELECT bowler,
            SUM(CASE WHEN is_wicket = 1 AND wicket_type IS NOT NULL AND ${nonBowlerDismissalsSql()} THEN 1 ELSE 0 END) as wickets,
            SUM(total_runs) as runs_conceded,
            SUM(CASE WHEN ${LEGAL_DELIVERY} THEN 1 ELSE 0 END) as legal_balls
     FROM balls WHERE match_id = ?${ic}
     GROUP BY bowler ORDER BY wickets DESC, runs_conceded ASC LIMIT 3`
  ).all(...allParams) as BowlerStat[];

  // Recent form = last 6 LEGAL deliveries (cricket-correct: an over is 6 legal balls).
  const recentBalls = db.prepare(
    `SELECT total_runs FROM balls WHERE match_id = ?${ic} AND ${LEGAL_DELIVERY} ORDER BY seq DESC LIMIT 6`
  ).all(...allParams) as { total_runs: number }[];
  const recentRuns = (recentBalls || [])
    .reverse()
    .map((b) => b.total_runs || 0);

  // Totals across all deliveries (for match-level summary).
  const totals = db.prepare(
    `SELECT
        SUM(CASE WHEN ${LEGAL_DELIVERY} THEN 1 ELSE 0 END) as totalLegalBalls,
        SUM(total_runs) as totalRuns,
        SUM(CASE WHEN is_wicket = 1 AND wicket_type IS NOT NULL AND ${nonBowlerDismissalsSql()} THEN 1 ELSE 0 END) as totalWickets
     FROM balls WHERE match_id = ?${ic}`
  ).get(...allParams) as any;

  return {
    matchId,
    innings: innings ?? null,
    topBatsmen: topBatsmen.map((b) => ({
      batsman: b.batsman,
      runs: b.runs || 0,
      balls_faced: b.balls_faced || 0,
      strike_rate: b.strike_rate || 0,
    })),
    topBowlers: topBowlers.map((b) => ({
      bowler: b.bowler,
      wickets: b.wickets || 0,
      runs_conceded: b.runs_conceded || 0,
      legal_balls: b.legal_balls || 0,
      overs: b.legal_balls ? (b.legal_balls / 6).toFixed(1) : '0.0',
      economy_rate: b.legal_balls ? parseFloat((b.runs_conceded / (b.legal_balls / 6)).toFixed(2)) : 0,
    })),
    recentFormLast6Balls: recentRuns,
    totalLegalBalls: totals?.totalLegalBalls || 0,
    totalRuns: totals?.totalRuns || 0,
    totalWickets: totals?.totalWickets || 0,
  };
}

/** SQL fragment excluding non-bowler-credited dismissal kinds. */
function nonBowlerDismissalsSql(): string {
  return `wicket_type NOT IN (${NON_BOWLER_DISMISSALS.map((d) => `'${d}'`).join(',')})`;
}

/**
 * Get a single batsman's cricket-correct stat block.
 */
export function getBatsmanStat(matchId: string, batsman: string, innings?: number): BatsmanStat | null {
  const { clause: ic, params: ip } = inningsClause(innings);
  const row = db.prepare(
    `SELECT batsman,
            SUM(runs_off_bat) as runs,
            SUM(CASE WHEN ${LEGAL_DELIVERY} THEN 1 ELSE 0 END) as balls_faced,
            ROUND(SUM(runs_off_bat) * 100.0 / NULLIF(SUM(CASE WHEN ${LEGAL_DELIVERY} THEN 1 ELSE 0 END), 0), 1) as strike_rate
     FROM balls WHERE match_id = ? AND batsman = ?${ic}
     GROUP BY batsman`
  ).get(matchId, batsman, ...ip) as any;
  if (!row) return null;
  return {
    batsman: row.batsman,
    runs: row.runs || 0,
    balls_faced: row.balls_faced || 0,
    strike_rate: row.strike_rate || 0,
  };
}

/**
 * Get a single bowler's cricket-correct stat block.
 */
export function getBowlerStat(matchId: string, bowler: string, innings?: number): BowlerStat | null {
  const { clause: ic, params: ip } = inningsClause(innings);
  const row = db.prepare(
    `SELECT bowler,
            SUM(CASE WHEN is_wicket = 1 AND wicket_type IS NOT NULL AND ${nonBowlerDismissalsSql()} THEN 1 ELSE 0 END) as wickets,
            SUM(total_runs) as runs_conceded,
            SUM(CASE WHEN ${LEGAL_DELIVERY} THEN 1 ELSE 0 END) as legal_balls
     FROM balls WHERE match_id = ? AND bowler = ?${ic}
     GROUP BY bowler`
  ).get(matchId, bowler, ...ip) as any;
  if (!row) return null;
  return {
    bowler: row.bowler,
    wickets: row.wickets || 0,
    runs_conceded: row.runs_conceded || 0,
    legal_balls: row.legal_balls || 0,
    overs: row.legal_balls ? (row.legal_balls / 6).toFixed(1) : '0.0',
    economy_rate: row.legal_balls ? parseFloat((row.runs_conceded / (row.legal_balls / 6)).toFixed(2)) : 0,
  };
}
