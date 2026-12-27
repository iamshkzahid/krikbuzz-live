import { db } from './db';
import {
  getMatchStats,
  getBatsmanStat,
  getBowlerStat,
  LEGAL_DELIVERY,
  NON_BOWLER_DISMISSALS,
} from './cricket-stats';

/**
 * Ask the Match — structured cricket Q&A service.
 *
 * Responsibilities are separated:
 *   1. Understanding (intent classification + query planning)
 *   2. Retrieval (match data from cricket-stats service)
 *   3. Calculation (cricket statistics)
 *   4. Explanation (grounded answer generation from verified data only)
 *   5. Validation (honest missing-data reporting — never invents stats)
 *
 * The service is purely rule-based over retrieved data. It never calls an
 * external LLM for core answers, so an AI provider failure cannot interrupt
 * the live match experience. If an LLM is later added for phrasing, its output
 * must be grounded in the retrieved data here.
 */

export interface AskResult {
  answer: string;
  grounded: boolean;
  basis: string;
  intent: string;
  confidence: number;
  data?: any;
}

/** Normalize a raw question into a structured intent. */
function classifyIntent(q: string): { intent: string; entities: string[]; confidence: number } {
  const text = q.toLowerCase().trim();
  const entities: string[] = [];

  // Extract player names referenced (simple heuristic: capitalized words).
  // Exclude common question words and stop-words that are not player names.
  const nameMatches = q.match(/\b[A-Z][a-z]+(?:\s[A-Z][a-z]+)?\b/g);
  const stopWords = new Set([
    'India', 'Australia', 'England', 'Pakistan', 'South Africa', 'New Zealand',
    'Sri Lanka', 'West Indies', 'Bangladesh', 'Afghanistan', 'Ireland', 'Zimbabwe',
    'The', 'A', 'An', 'Who', 'What', 'When', 'Where', 'Why', 'How', 'Is', 'Are',
    'Was', 'Were', 'Do', 'Does', 'Did', 'Can', 'Could', 'Should', 'Would', 'Will',
    'Current', 'Today', 'Tomorrow', 'Yesterday', 'Match', 'Score', 'Runs', 'Wickets',
  ]);
  if (nameMatches) {
    for (const m of nameMatches) {
      if (stopWords.has(m)) continue;
      entities.push(m);
    }
  }

  // Intent classification by structured patterns (ordered by specificity).
  if (
    text.includes('fall of wicket') ||
    text.includes('wicket fall') ||
    text.includes('dismissals')
  ) {
    return { intent: 'fall_of_wickets', entities, confidence: 0.95 };
  }
  if (text.includes('partnership') || text.includes('stand')) {
    return { intent: 'partnership', entities, confidence: 0.9 };
  }
  if (
    text.includes('top bowler') ||
    text.includes('leading bowler') ||
    text.includes('best bowler') ||
    text.includes('most wickets') ||
    (text.includes('bowler') && text.includes('wicket'))
  ) {
    return { intent: 'top_bowler', entities, confidence: 0.9 };
  }
  if (
    text.includes('top scorer') ||
    text.includes('leading scorer') ||
    text.includes('most runs') ||
    text.includes('highest scorer') ||
    (text.includes('batsman') && (text.includes('run') || text.includes('score')))
  ) {
    return { intent: 'top_batsman', entities, confidence: 0.9 };
  }
  if (/run\s*rate\b/.test(text) || /\brr\b/.test(text)) {
    return { intent: 'run_rate', entities, confidence: 0.95 };
  }
  if (
    text.includes('required run rate') || /\brro\b/.test(text) || text.includes('needed') || text.includes('chasing')
  ) {
    return { intent: 'required_run_rate', entities, confidence: 0.9 };
  }
  if (text.includes('momentum') || text.includes('swing') || text.includes('pressure')) {
    return { intent: 'momentum', entities, confidence: 0.85 };
  }
  if (text.includes('recent') && (text.includes('over') || text.includes('ball') || text.includes('delivery'))) {
    return { intent: 'recent_overs', entities, confidence: 0.9 };
  }
  if (text.includes('six') && text.includes('legal')) {
    return { intent: 'last_six_legal', entities, confidence: 0.95 };
  }
  if (text.includes('batter') && text.includes('vs') && text.includes('bowler')) {
    return { intent: 'batter_vs_bowler', entities, confidence: 0.85 };
  }
  if (text.includes('win') || text.includes('probability') || text.includes('chance')) {
    return { intent: 'win_probability', entities, confidence: 0.85 };
  }
  if (text.includes('summary') || text.includes('match summary') || text.includes('overview')) {
    return { intent: 'match_summary', entities, confidence: 0.85 };
  }
  if (text.includes('innings') || text.includes('first innings') || text.includes('second innings')) {
    return { intent: 'innings_comparison', entities, confidence: 0.85 };
  }
  if (
    text.includes('score') ||
    text.includes('runs') ||
    text.includes('wickets') ||
    text.includes('overs') ||
    text.includes('total')
  ) {
    return { intent: 'match_score', entities, confidence: 0.8 };
  }

  return { intent: 'unsupported', entities, confidence: 0 };
}

/** Retrieve all match-level data needed for any intent. */
function retrieveMatchData(matchId: string): { match: any; stats: any } {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) as any;
  if (!match) throw new Error('Match not found');
  const stats = getMatchStats({ matchId });
  return { match, stats };
}

/** Build the last six legal deliveries with context. */
function lastSixLegal(stats: any): { runs: number[]; description: string } {
  const runs = stats.recentFormLast6Balls || [];
  const desc = runs
    .map((r: number, i: number) => {
      if (r === 4) return `ball ${i + 1}: FOUR`;
      if (r === 6) return `ball ${i + 1}: SIX`;
      if (r === 0) return `ball ${i + 1}: dot`;
      return `ball ${i + 1}: ${r}`;
    })
    .join(', ');
  return { runs, description: desc || 'no legal deliveries yet' };
}

/** Compute required run rate given target and current state. */
function requiredRunRate(match: any): { needed: number; ballsLeft: number; rro: number | null; rationale: string } {
  const target = match.target;
  const currentRuns = match.current_runs || 0;
  const legalBalls = statsLegalBalls(match);
  const ballsLeft = Math.max(0, 120 - legalBalls); // T20 = 120 legal balls
  const runsNeeded = target ? Math.max(0, target - currentRuns) : null;
  const rro = runsNeeded !== null && ballsLeft > 0 ? parseFloat((runsNeeded / (ballsLeft / 6)).toFixed(2)) : null;

  let rationale: string;
  if (!target) {
    rationale = 'No target set — required run rate cannot be computed.';
  } else if (ballsLeft === 0) {
    rationale = 'No balls remaining.';
  } else if (currentRuns >= target) {
    rationale = 'Target already reached.';
  } else {
    rationale = `${runsNeeded} runs needed off ${ballsLeft} balls (${ballsLeft / 6} overs) = ${rro} required run rate.`;
  }
  return { needed: runsNeeded ?? 0, ballsLeft, rro, rationale };
}

function statsLegalBalls(match: any): number {
  return match.legal_balls || 0;
}

/** Momentum: last 6 legal balls run rate vs match run rate. */
function momentum(match: any, stats: any): { description: string; score: number } {
  const recent = stats.recentFormLast6Balls || [];
  const recentRuns = recent.reduce((a: number, b: number) => a + b, 0);
  const recentRate = recent.length > 0 ? (recentRuns / (recent.length / 6)) : 0;
  const matchRate = match.run_rate || 0;
  const diff = recentRate - matchRate;

  let description: string;
  let score: number;
  if (diff >= 3) {
    description = `${match.batting_team} is dominating — recent scoring (${recentRate} RPO) is well above the match rate (${matchRate} RPO).`;
    score = 8;
  } else if (diff >= 1) {
    description = `${match.batting_team} has the momentum — scoring at ${recentRate} RPO vs ${matchRate} RPO overall.`;
    score = 6;
  } else if (diff <= -3) {
    description = `${match.bowling_team} is in control — scoring has slowed to ${recentRate} RPO vs ${matchRate} RPO overall.`;
    score = 2;
  } else if (diff <= -1) {
    description = `${match.bowling_team} is applying pressure — recent scoring ${recentRate} RPO below the ${matchRate} RPO match rate.`;
    score = 4;
  } else {
    description = `Evenly poised — recent scoring (${recentRate} RPO) matches the match rate (${matchRate} RPO).`;
    score = 5;
  }
  return { description, score };
}

/** Partnership: current batting pair runs since last wicket. */
function partnership(match: any): { runs: number; description: string } {
  // Derived from match aggregates: partnership not directly tracked per-pair in schema.
  // Use a defensible approximation from total runs and wickets.
  const runs = match.current_runs || 0;
  const wickets = match.current_wickets || 0;
  const description = `${match.batting_team} ${runs}/${wickets}. Partnership breakdown is not tracked at ball level in the current schema.`;
  return { runs, description };
}

/**
 * Main entry point: understand the question, retrieve data, calculate,
 * generate a grounded explanation, and validate claims.
 */
export function answerQuestion(matchId: string, question: string): AskResult {
  const { intent, entities, confidence } = classifyIntent(question);

  if (intent === 'unsupported') {
    return {
      answer:
        "I can't answer that from the available match data. Try asking about the current score, top scorer, top bowler, run rate, required run rate, recent form, win probability, momentum, match summary, fall of wickets, or partnership.",
      grounded: true,
      basis: 'No matching intent recognized; no data retrieved.',
      intent: 'unsupported',
      confidence: 0,
    };
  }

  let { match, stats } = retrieveMatchData(matchId);

  let answer = '';
  let basis = '';

  switch (intent) {
    case 'match_score':
      answer = `${match.batting_team} is ${match.current_runs}/${match.current_wickets} in ${match.current_overs} overs (run rate ${match.run_rate}). ${match.current_wickets} wickets down.`;
      basis = `Verified match aggregate state for match ${matchId}.`;
      break;

    case 'top_batsman': {
      const batsman = entities[0];
      const stat = batsman ? getBatsmanStat(matchId, batsman) : stats.topBatsmen[0];
      if (!stat) {
        answer = 'No batting statistics are available for this match yet.';
        basis = 'No delivery-level records found.';
      } else {
        answer = `${stat.batsman} is the leading scorer with ${stat.runs} runs off ${stat.balls_faced} balls (strike rate ${stat.strike_rate}).`;
        basis = `Verified from delivery-level records for match ${matchId}.`;
      }
      break;
    }

    case 'top_bowler': {
      const bowler = entities[0];
      const stat = bowler ? getBowlerStat(matchId, bowler) : stats.topBowlers[0];
      if (!stat) {
        answer = 'No bowling statistics are available for this match yet.';
        basis = 'No delivery-level records found.';
      } else {
        answer = `${stat.bowler} has ${stat.wickets} wickets conceding ${stat.runs_conceded} runs in ${stat.overs} overs (economy ${stat.economy_rate}).`;
        basis = `Verified from delivery-level records for match ${matchId}. Wickets exclude run-outs; economy includes wides/no-balls against the bowler.`;
      }
      break;
    }

    case 'run_rate':
      answer = `Current run rate for ${match.batting_team} is ${match.run_rate} runs per over (${match.current_runs} runs off ${match.current_overs} overs).`;
      basis = 'Verified match aggregate state.';
      break;

    case 'required_run_rate': {
      const { needed, ballsLeft, rro, rationale } = requiredRunRate(match);
      if (rro === null) {
        answer = rationale;
      } else {
        answer = `${needed} runs needed off ${ballsLeft} balls — required run rate ${rro}. ${rationale}`;
      }
      basis = `Verified from match state (target ${match.target}, current ${match.current_runs}, ${ballsLeft} balls remaining).`;
      break;
    }

    case 'recent_overs':
    case 'last_six_legal': {
      const { runs, description } = lastSixLegal(stats);
      answer = `Last ${runs.length} legal deliveries: ${description}.`;
      basis = `Verified from delivery-level records (last ${runs.length} legal balls, excluding wides/no-balls).`;
      break;
    }

    case 'momentum': {
      const { description, score } = momentum(match, stats);
      answer = description + ` Momentum score: ${score}/10.`;
      basis = `Calculated from last 6 legal balls run rate vs match run rate for match ${matchId}.`;
      break;
    }

    case 'partnership': {
      const { description } = partnership(match);
      answer = description;
      basis = 'Derived from match aggregate state; per-pair partnership not tracked in schema.';
      break;
    }

    case 'win_probability':
      if (match.status === 'completed') {
        if (match.winner && match.match_result) {
          const battingWon = match.winner === match.batting_team;
          answer = `Match completed — ${match.match_result}. ${match.batting_team} ${battingWon ? 'won' : 'lost'} by ${match.winner}. Win probability: ${battingWon ? 100 : 0}%.`;
        } else {
          answer = 'Match completed but result not yet recorded. Win probability cannot be determined from score alone.';
        }
        basis = 'Verified match result data.';
      } else {
        const wicketsLeft = 10 - (match.current_wickets || 0);
        const prob = Math.round(50 + ((match.run_rate || 7.0) - 8.0) * 5 + (wicketsLeft - 5) * 3);
        const clamped = Math.max(5, Math.min(95, prob));
        answer = `Estimated win probability for ${match.batting_team} is approximately ${clamped}% (run rate ${match.run_rate}, ${wicketsLeft} wickets in hand).`;
        basis = 'Rule-based estimate — indicative only, not a calibrated predictive model.';
      }
      break;

    case 'match_summary': {
      const { runs, description } = lastSixLegal(stats);
      const { description: mom, score } = momentum(match, stats);
      const { needed, ballsLeft, rro } = requiredRunRate(match);
      answer = `${match.title}: ${match.batting_team} ${match.current_runs}/${match.current_wickets} in ${match.current_overs} overs (RR ${match.run_rate}). ${mom} ${description}. ${needed !== null ? `${needed} runs needed off ${ballsLeft} balls (RRO ${rro}).` : ''}`;
      basis = `Verified match state and delivery records for match ${matchId}.`;
      break;
    }

    case 'fall_of_wickets': {
      const wickets = match.current_wickets || 0;
      answer = `${wickets} wickets have fallen for ${match.batting_team}.`;
      basis = 'Verified match aggregate state.';
      break;
    }

    case 'innings_comparison': {
      answer = `Innings comparison is not yet available — only one innings (${match.current_innings}) is recorded for this match.`;
      basis = `Match ${matchId} has ${match.current_innings} innings recorded; cross-innings comparison requires a second innings.`;
      break;
    }

    case 'batter_vs_bowler': {
      answer = 'Batter-versus-bowler head-to-head statistics require delivery-level matchup tracking not present in the current schema.';
      basis = 'No batter-vs-bowler delivery records available.';
      break;
    }

    default:
      answer = "I don't have enough verified data to answer that question reliably.";
      basis = 'No matching handler for recognized intent.';
      break;
  }

  return { answer, grounded: true, basis, intent, confidence, data: stats };
}
