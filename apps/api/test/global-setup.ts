// Aplica las migraciones a la base de los tests antes de correrlos.
import { execSync } from 'node:child_process';

export default async function () {
  await import('./env.js');
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: process.env });
}
