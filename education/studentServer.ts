import express, { type Express } from 'express';
import http, { type Server } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createLaunchCapability, studentAccess } from './studentAccess';
import { educationRouter } from './api/router';
import { syntheticApiCatalog } from '../fixtures/education/api.synthetic';
import { openStudentDatabase, type StudentDatabase } from './storage/sqlite';
import { IdentityError, SyntheticIdentityResolver } from './storage/identity';
import { createSyntheticLearner } from './storage/learnerRepo';
import { LearningService } from './storage/learningService';
import { AssessmentService } from './assessment/service';
import { ReadyTeachingModel } from './teaching/readiness';
import { TeachingEngine } from './teaching/engine';
import { CurriculumTeachingService } from './curriculum/teachingService';
import { AssetCatalog } from './assets/catalog';
import { EducationalActivityCatalog } from './activities/catalog';
import { EducationalActivityService } from './activities/service';
import { syntheticAssetManifests, syntheticActivityDefinitions } from '../fixtures/education/extended-api.synthetic';
import type { EducationApiServices } from './api/types';

import { TurnRegistry } from './voice/turnRegistry';
import { VoiceRuntime } from './voice/orchestrator';
import { WindowsSpeech } from './voice/tts';
import type { Recognizer,Synthesizer } from './voice/types';
export interface StudentServerOptions {
  port?: number;
  capability?: string;
  staticDir?: string;
  /** Explicit fictional development mode; credentials are backend configuration only. */
  syntheticApi?: {
    studentDataDir: string; bindingKey: string; identitySecret: Uint8Array; ledgerSecret: Uint8Array;
    provisionSyntheticLearner?: boolean; clock?: () => number;
    voice?: { stt?:Recognizer; tts?:Synthesizer };
    teacher?: CurriculumTeachingService;
    /** Explicit runtime opt-in. Injected teachers and previews never activate preparation. */
    localModel?: ReadyTeachingModel;
  };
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
  let db: StudentDatabase | undefined;
  let services: EducationApiServices | undefined;
  const localModel = options.syntheticApi?.teacher ? undefined : options.syntheticApi?.localModel;
  const activeInference = new Set<AbortController>();
  const voice={runtime:new VoiceRuntime(), turns:new TurnRegistry(options.syntheticApi?.clock), tts:new WindowsSpeech(), ...options.syntheticApi?.voice};
  if (options.syntheticApi) {
    const config = options.syntheticApi;
    if (config.identitySecret.byteLength < 32 || config.ledgerSecret.byteLength < 32) {
      throw new Error('Synthetic development configuration is incomplete.');
    }
    db = openStudentDatabase({ studentDataDir: config.studentDataDir });
    try {
      const clock = config.clock ?? Date.now;
      const binding = { bindingKey: config.bindingKey, secret: config.identitySecret };
      const identity = new SyntheticIdentityResolver(db, binding);
      if (config.provisionSyntheticLearner) {
        try { identity.resolve(); } catch (error) {
          if (!(error instanceof IdentityError) || error.code !== 'UNAUTHORIZED') throw error;
          createSyntheticLearner(db, 'en', binding, clock());
        }
      }
      const owner = identity.resolve();
      // Keep pre-P3 sessions usable under their exact original digest. Never relabel evidence.
      const previous = syntheticApiCatalog(true);
      const legacySession = db.prepare(`SELECT 1 FROM learning_sessions WHERE learner_id=? AND state='active'
        AND expires_at_ms>? AND curriculum_digest=? LIMIT 1`).get(owner.learnerId, clock(), previous.index.digest);
      const catalog = legacySession ? previous : syntheticApiCatalog();
      const ledger = { secret: config.ledgerSecret, retryWindowMs: 60_000, leaseMs: 30_000, maxResponseBytes: 32_768 };
      const learning = new LearningService(db, ledger, clock, voice.turns);
      const assets = new AssetCatalog(catalog.index, syntheticAssetManifests());
      const activities = new EducationalActivityCatalog(catalog.index, catalog.assessment,
        syntheticActivityDefinitions(catalog.index, catalog.assessment));
      services = { ...catalog, db, identity, learning, ledger, clock,
        assessmentService: new AssessmentService(db, learning, catalog.assessment),
        assets, activityService: new EducationalActivityService(db, learning, activities),
        teacher: config.teacher ?? new CurriculumTeachingService(catalog.index, new TeachingEngine(localModel)) };
    } catch (error) { db.close(); throw error; }
  }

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
  if (services) app.use('/api/education/v1', educationRouter(services,
    (controller) => activeInference.add(controller), (controller) => { activeInference.delete(controller); },voice));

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
      const startupError = (error: Error) => {
        try { db?.close(); } catch { /* Preserve the listener failure. */ }
        reject(error);
      };
      server.once('error', startupError);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', startupError);
        const address = server.address();
        if (!address || typeof address === 'string') return reject(new Error('Student listener address unavailable.'));
        localModel?.prepare();
        resolve(`http://127.0.0.1:${address.port}`);
      });
    }),
    close: async () => {
      localModel?.stop();
      voice.turns.clear();
      const stopping=voice.runtime.close();
      return new Promise<void>((resolve, reject) => {
      for (const controller of activeInference) controller.abort();
      server.close((error) => {
        try { db?.close(); } catch (closeError) { reject(closeError); return; }
        void stopping.then(()=>error ? reject(error) : resolve(),reject);
      });
    }); },
  };
}

if (process.env.MYRA_STUDENT_RUN === '1') {
  const syntheticApi = process.env.MYRA_STUDENT_SYNTHETIC_API === '1' ? {
    localModel: new ReadyTeachingModel(),
    studentDataDir: process.env.MYRA_STUDENT_DATA_DIR ?? '',
    bindingKey: process.env.MYRA_STUDENT_SYNTHETIC_BINDING ?? '',
    identitySecret: new TextEncoder().encode(process.env.MYRA_STUDENT_SYNTHETIC_IDENTITY_SECRET ?? ''),
    ledgerSecret: new TextEncoder().encode(process.env.MYRA_STUDENT_SYNTHETIC_LEDGER_SECRET ?? ''),
    provisionSyntheticLearner: process.env.MYRA_STUDENT_SYNTHETIC_PROVISION === '1',
  } : undefined;
  const student = createStudentServer({ capability: process.env.MYRA_STUDENT_CAPABILITY, syntheticApi });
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
