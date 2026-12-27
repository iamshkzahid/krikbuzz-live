import { simulateNextBall } from '../server/simulator';
import { db } from '../server/db';

const ball1 = simulateNextBall('demo');
console.log('Run 1 — ball seq:', ball1 ? ball1.seq : 'null');

const ball2 = simulateNextBall('demo');
console.log('Run 2 — ball seq:', ball2 ? ball2.seq : 'null');

const cnt = db.prepare('SELECT COUNT(*) as c FROM balls WHERE match_id = ?').get('demo') as any;
console.log('Persisted balls:', cnt?.c);

const m = db.prepare('SELECT * FROM matches WHERE id = ?').get('demo') as any;
console.log('Match:', m.status, m.current_runs + '/' + m.current_wickets, 'legal_balls=' + m.legal_balls);

const hw = db.prepare('SELECT MAX(seq) as hw FROM balls WHERE match_id = ?').get('demo') as any;
console.log('High-water seq:', hw?.hw);
