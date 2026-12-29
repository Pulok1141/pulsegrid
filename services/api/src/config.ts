export interface AppConfig {
  port: number;
  host: string;
  apiBaseUrl: string;
  apiKey: string;
  databaseUrl?: string;
  pgliteDataDir: string;
  redisUrl?: string;
  aiTriageUrl: string;
  seedDemoData: boolean;
  workerPollIntervalMs: number;
  workerConcurrency: number;
  deliveryTimeoutMs: number;
  defaultMaxAttempts: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
  circuitFailureThreshold: number;
  circuitCooldownMs: number;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const port = Number(process.env.API_PORT ?? 4000);
  const host = process.env.API_HOST ?? '0.0.0.0';
  const defaultBaseUrl = `http://127.0.0.1:${port}`;

  return {
    port,
    host,
    apiBaseUrl: process.env.API_BASE_URL ?? defaultBaseUrl,
    apiKey: process.env.PULSEGRID_API_KEY ?? 'pg_demo_live_key_2026',
    databaseUrl: process.env.DATABASE_URL || undefined,
    pgliteDataDir: process.env.PGLITE_DATA_DIR ?? '.pulsegrid-data/pgdata',
    redisUrl: process.env.REDIS_URL || undefined,
    aiTriageUrl: process.env.AI_TRIAGE_URL ?? 'http://127.0.0.1:8001',
    seedDemoData: (process.env.SEED_DEMO_DATA ?? 'true').toLowerCase() !== 'false',
    workerPollIntervalMs: Number(process.env.WORKER_POLL_INTERVAL_MS ?? 250),
    workerConcurrency: Number(process.env.WORKER_CONCURRENCY ?? 10),
    deliveryTimeoutMs: Number(process.env.DELIVERY_TIMEOUT_MS ?? 2500),
    defaultMaxAttempts: Number(process.env.DEFAULT_MAX_ATTEMPTS ?? 4),
    backoffBaseMs: Number(process.env.BACKOFF_BASE_MS ?? 600),
    backoffMaxMs: Number(process.env.BACKOFF_MAX_MS ?? 8000),
    circuitFailureThreshold: Number(process.env.CIRCUIT_FAILURE_THRESHOLD ?? 5),
    circuitCooldownMs: Number(process.env.CIRCUIT_COOLDOWN_MS ?? 15000),
    ...overrides,
  };
}
