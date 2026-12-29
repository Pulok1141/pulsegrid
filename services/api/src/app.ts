import crypto from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import type { AppConfig } from './config.js';
import type { DatabaseAdapter } from './db/adapter.js';
import type { QueueBroker } from './broker/adapter.js';
import { PulseGridRepository } from './db/repository.js';
import { DeliveryWorker } from './core/worker.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerEndpointRoutes } from './routes/endpoints.js';
import { registerEventRoutes } from './routes/events.js';
import { registerDeliveryRoutes } from './routes/deliveries.js';
import { registerChaosRoutes } from './routes/chaos.js';
import { registerTriageRoutes } from './routes/triage.js';
import { registerStreamRoutes } from './routes/stream.js';

export interface PulseGridAppContext {
  app: FastifyInstance;
  repo: PulseGridRepository;
  worker: DeliveryWorker;
}

const OPENAPI_SPEC = {
  openapi: '3.0.3',
  info: {
    title: 'PulseGrid Control Plane API',
    version: '1.0.0',
    description:
      'Fault-tolerant webhook & event delivery engine with HMAC-SHA256 signing, exponential backoff with full jitter, per-endpoint circuit breakers, DLQ replay, chaos simulation, and AI root-cause triage.',
  },
  servers: [{ url: 'http://localhost:4000' }],
  paths: {
    '/health': { get: { summary: 'Health & runtime adapter status' } },
    '/metrics': { get: { summary: 'Prometheus text metrics exposition' } },
    '/api/v1/metrics/overview': { get: { summary: 'Dashboard KPI, percentile latency, and endpoint health' } },
    '/api/v1/endpoints': {
      get: { summary: 'List webhook endpoints and circuit breaker states' },
      post: { summary: 'Create a new webhook endpoint' },
    },
    '/api/v1/endpoints/{id}/circuit/reset': {
      post: { summary: 'Manually close an open circuit breaker' },
    },
    '/api/v1/events': {
      get: { summary: 'List recent ingested events' },
      post: { summary: 'Ingest event with Idempotency-Key deduplication and async fan-out' },
    },
    '/api/v1/deliveries': { get: { summary: 'List deliveries filtered by status, endpoint, or event' } },
    '/api/v1/deliveries/{id}/replay': { post: { summary: 'Replay a single delivery' } },
    '/api/v1/deliveries/replay-batch': { post: { summary: 'Batch replay Dead-Letter Queue deliveries' } },
    '/api/v1/chaos/targets': { get: { summary: 'List built-in chaos target configurations' } },
    '/api/v1/chaos/scenarios/{scenario}': {
      post: { summary: 'Run one-click incident scenarios (payment-outage, rate-limit-storm, schema-drift, recover-all)' },
    },
    '/api/v1/triage/analyze': {
      post: { summary: 'Trigger Python AI Triage (TF-IDF clustering, schema drift, anomaly detection)' },
    },
    '/api/v1/stream': { get: { summary: 'Server-Sent Events (SSE) real-time delivery & circuit telemetry stream' } },
  },
};

export async function createPulseGridApp(deps: {
  config: AppConfig;
  db: DatabaseAdapter;
  broker: QueueBroker;
  logger?: boolean;
}): Promise<PulseGridAppContext> {
  const app = Fastify({
    logger: deps.logger ?? false,
    genReqId: () => `req_${crypto.randomBytes(5).toString('hex')}`,
  });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'Idempotency-Key'],
  });

  // Allow bodyless POSTs from curl, PowerShell, or webhook tools cleanly
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_req, body, done) => {
      done(null, body || {});
    },
  );

  // Correlation ID header on every response
  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });

  // API key authentication on /api/v1/* routes (supports X-API-Key header, Bearer token, or ?api_key= for SSE)
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/v1/')) return;
    if (req.method === 'OPTIONS') return;

    const headerKey = req.headers['x-api-key'];
    const authHeader = req.headers.authorization;
    const queryKey = (req.query as Record<string, string | undefined>)?.api_key;
    const bearer =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : undefined;

    const provided =
      (typeof headerKey === 'string' ? headerKey.trim() : undefined) ||
      bearer ||
      queryKey;

    if (provided !== deps.config.apiKey) {
      return reply.status(401).send({
        error: 'UNAUTHORIZED',
        message: 'Provide a valid X-API-Key header (default demo key: pg_demo_live_key_2026)',
      });
    }
  });

  const repo = new PulseGridRepository(deps.db);
  const worker = new DeliveryWorker(repo, deps.broker, deps.config);

  app.get('/openapi.json', async () => OPENAPI_SPEC);

  registerHealthRoutes(app, {
    db: deps.db,
    broker: deps.broker,
    repo,
    aiTriageUrl: deps.config.aiTriageUrl,
  });
  registerEndpointRoutes(app, { repo, broker: deps.broker });
  registerEventRoutes(app, { repo, broker: deps.broker, config: deps.config });
  registerDeliveryRoutes(app, { repo, broker: deps.broker });
  registerChaosRoutes(app, { repo, broker: deps.broker, config: deps.config });
  registerTriageRoutes(app, { repo, broker: deps.broker, config: deps.config });
  registerStreamRoutes(app, { broker: deps.broker });

  return { app, repo, worker };
}
