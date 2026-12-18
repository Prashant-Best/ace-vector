import mongoose from 'mongoose';
import { createApp } from './app.js';
import { config, mongoOptions } from './config.js';
import { startAutomationWorker } from './services/automation.js';
import { startEmailWorker } from './services/email.js';
import { flushUsage, startMeteringFlush } from './services/metering.js';

async function main() {
  await mongoose.connect(config.mongoUrl, mongoOptions());
  // Name only, never the password: helps check a deploy points at the right database.
  const conn = mongoose.connection;
  const orgs = await conn.db!.collection('organizations').countDocuments();
  console.log(`Database "${conn.name}" on ${conn.host} (${orgs} companies)`);
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`Ace Vector API on http://localhost:${config.port} (AI: ${config.anthropicKey ? 'Claude' : 'demo mode'}, email: ${config.brevoKey && config.emailFrom ? 'Brevo' : 'log only'})`);
  });
  const stopWorker = startAutomationWorker();
  const stopEmail = startEmailWorker();
  const flush = startMeteringFlush();

  const shutdown = async () => {
    stopWorker();
    stopEmail();
    clearInterval(flush);
    await flushUsage().catch(() => {});
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
