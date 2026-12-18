import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { loadAuth } from './auth/session.js';
import { config } from './config.js';
import { errorHandler } from './lib/http.js';
import { authRouter } from './routes/auth.js';
import { hiringRouter } from './routes/hiring.js';
import { opsRouter } from './routes/ops.js';
import { peopleRouter } from './routes/people.js';
import { serviceRouter } from './routes/service.js';
import { payrollRouter } from './routes/payroll.js';
import { emailRouter } from './routes/email.js';
import { timeRouter } from './routes/time.js';
import { meteringMiddleware } from './services/metering.js';

export function createApp() {
  const app = express();
  // Number of proxies in front of the API (Render = 1; Vercel rewrite + Render = 2), so req.ip is the visitor's address.
  app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
  app.use(helmet());
  app.use(cors({ origin: config.clientOrigins, credentials: true }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());
  app.use(loadAuth);
  app.use(meteringMiddleware);

  app.get('/api/health', (_req, res) => res.json({ ok: true, demoMode: config.demoMode, ai: config.anthropicKey ? 'claude' : 'demo' }));
  app.use('/api/auth', authRouter);
  app.use('/api', peopleRouter);
  app.use('/api', timeRouter);
  app.use('/api', hiringRouter);
  app.use('/api', opsRouter);
  app.use('/api', serviceRouter);
  app.use('/api', payrollRouter);
  app.use('/api', emailRouter);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'NOT_FOUND', message: 'No such endpoint' }));
  app.use(errorHandler);
  return app;
}
