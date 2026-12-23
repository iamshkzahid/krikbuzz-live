# Krikbuzz Live — AI-Powered Cricket Match Centre

**Krikbuzz Live** is a next-generation real-time cricket match centre with advanced AI intelligence, built for the **AccioJob India AI Open Round 2** competition.

---

## 🚀 Key Features

1. **Accurate Live Cricket Scoring & Simulator**: Always-live simulated demo match (`demo`) producing continuous deliveries with realistic cricket scoring (runs, wickets, overs, legal balls, run rate, wides/no-balls, dismissal types).
2. **Real-Time WebSocket Architecture**: Sub-second event delivery with sequence numbers (`seq`), persistent event storage, and robust replay-to-live handoff upon client reconnection.
3. **Predictions & Leaderboard Arena**: Over-by-over run bucket prediction (`0-5`, `6-10`, `11+`) with automatic scoring (10 points for exact match, 3 points for adjacent) and persistent leaderboard.
4. **Fan Chat & AI Moderation**: Real-time match-specific chat with rate limiting (5 messages / 10s) and automated AI moderation rejecting abusive or prohibited content with HTTP 422.
5. **Ask the Match (Grounded AI Assistant)**: Evidence-backed Q&A over verified match database records with strict factual grounding.
6. **Signature Innovation (AI Match Momentum & What-If Sandbox)**: Real-time win probability graph with turning point analysis and interactive what-if scenario simulation.
7. **Production-Grade Polish**: Mobile-first responsive UI, dark/light theme sports design, authentication with role enforcement (Fan / Admin), and automated unit tests.

---

## 🛠️ Technology Stack

- **Backend**: Node.js, Express, TypeScript, WebSocket (`ws`), SQLite (`better-sqlite3` with WAL mode), JSON Web Tokens (JWT), bcryptjs.
- **Frontend**: React 18+, Vite, Tailwind CSS, Lucide Icons.
- **Testing**: Vitest.

---

## 📦 Setup & Development Instructions

### Prerequisites
- Node.js (v18+ recommended)
- npm

### Installation & Run
1. Install dependencies:
   ```bash
   npm install
   ```

2. Run development servers (Frontend Vite + Backend Express with Live Simulator):
   ```bash
   npm run dev
   ```

3. Build for production:
   ```bash
   npm run build
   ```

4. Start production server:
   ```bash
   npm start
   ```

5. Run test suite:
   ```bash
   npm test
   ```

---

## 🌐 API Endpoints Reference

- `GET /api/health` — Health check
- `POST /api/auth/signup` — Register fan/admin account
- `POST /api/auth/login` — Login and receive Bearer token
- `GET /api/matches` — List active matches
- `GET /api/matches/:id/balls?since=<seq>` — Get ball history after sequence number
- `POST /api/matches/:id/predictions` — Submit over prediction
- `GET /api/matches/:id/leaderboard` — Get prediction leaderboard
- `POST /api/matches/:id/chat` — Send chat message (moderated & rate-limited)
- `GET /api/matches/:id/chat` — Get recent chat messages
- `POST /api/matches/:id/ask` — Ask grounded Q&A about the match
- `POST /api/matches/:id/simulate` — Admin-only trigger for next ball simulation
- `/ws?matchId=<id>&since=<seq>` — Native WebSocket live event feed with replay
