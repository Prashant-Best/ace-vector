// Starts a local MongoDB for development without Docker.
// Uses MONGOD_PATH if set, otherwise the newest mongod binary cached by mongodb-memory-server.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const port = process.env.MONGO_PORT || '27019';
const dbPath = resolve('.data/db');
mkdirSync(dbPath, { recursive: true });

function findMongod() {
  if (process.env.MONGOD_PATH && existsSync(process.env.MONGOD_PATH)) return process.env.MONGOD_PATH;
  const cache = join(homedir(), '.cache', 'mongodb-binaries');
  if (existsSync(cache)) {
    const bins = readdirSync(cache).filter((f) => f.startsWith('mongod')).sort();
    if (bins.length) return join(cache, bins[bins.length - 1]);
  }
  return 'mongod';
}

const bin = findMongod();
console.log(`Starting MongoDB (${bin}) on port ${port}, data in ${dbPath}`);
const child = spawn(bin, ['--port', port, '--dbpath', dbPath, '--bind_ip', '127.0.0.1', '--replSet', 'rs0'], { stdio: 'inherit' });

// A single-node replica set enables transactions and change streams.
setTimeout(async () => {
  const { MongoClient } = await import('mongodb').catch(() => ({}));
  if (!MongoClient) return;
  const client = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`);
  try {
    await client.connect();
    await client.db('admin').command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${port}` }] } });
    console.log('Replica set initiated');
  } catch (e) {
    if (!String(e.message).includes('already initialized')) console.log('Replica set:', e.message);
  } finally {
    await client.close();
  }
}, 2500);

child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
