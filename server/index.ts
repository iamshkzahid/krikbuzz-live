import http from 'http';
import { createApp } from './app';
import { setupWebSocket } from './websocket';
import { startSimulator } from './simulator';

const app = createApp();
const server = http.createServer(app);

const JWT_SECRET = process.env.JWT_SECRET || 'krikbuzz-development-secret-key-change-in-prod-999';

if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 20)) {
  console.error('FATAL: JWT_SECRET environment variable is missing or insecure in production.');
  process.exit(1);
}

setupWebSocket(server);
startSimulator();

const PORT = process.env.PORT || 3000;
if (process.env.NODE_ENV !== 'test') {
  server.listen(Number(PORT), () => {
    console.log(`Krikbuzz Live server running on http://localhost:${PORT}`);
  });
}
