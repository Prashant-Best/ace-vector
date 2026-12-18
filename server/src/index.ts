import mongoose from 'mongoose';
import { createApp } from './app.js';
import { config } from './config.js';
import { startAutomationWorker } from './services/automation.js';
import { flushUsage, startMeteringFlush } from './services/metering.js';

async function main() {
  await mongoose.connect(config.mongoUrl);
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`Ace Vector API on http://localhost:${config.port} (AI: ${config.anthropicKey ? 'Claude' : 'demo mode'})`);
  });
  const stopWorker = startAutomationWorker();
  const flush = startMeteringFlush();

  const shutdown = async () => {
    stopWorker();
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
