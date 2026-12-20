import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import apiRoutes from './routes/index.js';
import { errorHandler } from './middleware/errorHandler.js';

function extractValidHttpOrigins(candidates = []) {
  const origins = new Set();
  for (const raw of candidates) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed/non-URL entries
    }
  }
  return Array.from(origins);
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const cspOrigins = extractValidHttpOrigins([
    env.apiPublicUrl,
    ...String(env.allowedOrigins || '').split(',')
  ]);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://*.supabase.co', ...cspOrigins],
          mediaSrc: ["'self'", 'blob:', 'https://*.supabase.co', ...cspOrigins],
          frameSrc: ["'self'", 'blob:', 'https://*.supabase.co', ...cspOrigins],
          connectSrc: ["'self'", 'https://*.supabase.co', ...cspOrigins],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
          scriptSrc: ["'self'", "'unsafe-inline'"]
        }
      },
      frameguard: { action: 'sameorigin' },
      crossOriginResourcePolicy: { policy: 'cross-origin' }
    })
  );

  const allowedOrigins = new Set(
    [
      ...(String(env.clientUrl || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)),
      ...(String(env.allowedOrigins || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)),
      ...(env.appPublicUrl ? [String(env.appPublicUrl).trim()] : []),
      `http://localhost:${env.port}`,
      `http://127.0.0.1:${env.port}`,
      'http://localhost:5173',
      'http://127.0.0.1:5173'
    ]
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        if (env.allowVercelPreviews && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use('/api', apiRoutes);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Serve built React frontend in production if present
  const clientDistDir = path.join(env.paths.projectRoot, 'client', 'dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
