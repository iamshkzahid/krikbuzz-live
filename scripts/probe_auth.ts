import { db } from '../server/db';
import jwt from 'jsonwebtoken';

async function main() {
  const email = `admin_${Date.now()}@evil.com`;
  const res1 = await fetch('http://localhost:3000/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123', name: 'Admin Imposter', role: 'admin' })
  });

  const signup = await res1.json();
  console.log('Signup response:', res1.status, JSON.stringify(signup));

  const row = db.prepare('SELECT role FROM users WHERE email = ?').get(email) as any;
  console.log('Persisted role:', row?.role, '(expected fan)');

  const res2 = await fetch('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123' })
  });
  const login = await res2.json();
  const decoded = login.token ? jwt.decode(login.token) : null;
  console.log('Login:', res2.status, 'token role:', (decoded as any)?.role);

  const noAuth = await fetch('http://localhost:3000/api/admin/users');
  console.log('Admin without token:', noAuth.status);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
