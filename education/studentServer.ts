import express, { type Express } from 'express';
import http, { type Server } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createLaunchCapability, studentAccess } from './studentAccess';

export interface StudentServerOptions {
  port?: number;
  capability?: string;
  staticDir?: string;
}

export interface StudentServer {
  app: Express;
  server: Server;
  capability: string;
  listen(): Promise<string>;
  close(): Promise<void>;
}

const defaultStaticDir = path.resolve(process.cwd(), 'dist', 'student');

export function createStudentServer(options: StudentServerOptions = {}): StudentServer {
  const port = options.port ?? Number(process.env.MYRA_STUDENT_PORT || 47131);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid student port.');
  const capability = options.capability ?? createLaunchCapability();
  if (!/^[a-f0-9]{64}$/.test(capability)) throw new Error('Invalid launch capability.');
  const app = express();
  const server = http.createServer(app);
  const staticDir = path.resolve(options.staticDir ?? defaultStaticDir);

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  // The port is fixed for the process lifetime, including when tests request port 0.
  app.use((req, res, next) => {
    const address = server.address();
    const actualPort = address && typeof address !== 'string' ? address.port : port;
    studentAccess(`http://127.0.0.1:${actualPort}`, capability)(req, res, next);
  });

  // This is a synthetic boundary probe, not one of the proposed v1 APIs.
  app.get('/api/education/internal/smoke', (_req, res) => {
    res.json({ status: 'ok', fixture: 'synthetic', studentRuntime: true });
  });

  app.get(['/', '/student.html'], (_req, res) => {
    res.sendFile(path.join(staticDir, 'student.html'), (error) => {
      if (error && !res.headersSent) res.status(404).end();
    });
  });
  app.get('/assets/:name', (req, res) => {
    const name = req.params.name;
    const candidate = path.join(staticDir, 'assets', name);
    if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(name) || !fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
      res.status(404).end();
      return;
    }
    res.sendFile(candidate);
  });
  app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not available.' } }));
  server.on('upgrade', (_request, socket) => socket.destroy());

  return {
    app, server, capability,
    listen: () => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        const address = server.address();
        if (!address || typeof address === 'string') return reject(new Error('Student listener address unavailable.'));
        resolve(`http://127.0.0.1:${address.port}`);
      });
    }),
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}

if (process.env.MYRA_STUDENT_RUN === '1') {
  const student = createStudentServer({ capability: process.env.MYRA_STUDENT_CAPABILITY });
  student.listen().then((origin) => {
    console.log(`Student backend listening on ${origin}`);
  }).catch((error) => {
    console.error('Student backend failed to start:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => void student.close().then(() => { process.exitCode = 0; }));
  }
}
