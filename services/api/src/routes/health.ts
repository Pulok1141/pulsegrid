import type { FastifyInstance } from 'fastify';
import type { DatabaseAdapter } from '../db/adapter.js';
import type { QueueBroker } from '../broker/adapter.js';
import type { PulseGridRepository } from '../db/repository.js';
import { DEFAULT_TENANT_ID } from '../core/seeder.js';

export function registerHealthRoutes(
  app: FastifyInstance,
  deps: {
    db: DatabaseAdapter;
    broker: QueueBroker;
    repo: PulseGridRepository;
    aiTriageUrl: string;
  },
): void {
  app.get('/health', async () => {
    const queueDepth = await deps.broker.getQueueDepth();
    return {
      status: 'ok',
      service: 'pulsegrid-api',
      drivers: {
        database: deps.db.driver,
        broker: deps.broker.driver,
      },
      queue_depth: queueDepth,
      timestamp: new Date().toISOString(),
    };
  });

  app.get('/api/v1/system', async () => {
    const queueDepth = await deps.broker.getQueueDepth();
    let aiStatus: { reachable: boolean; mode?: string; model?: string } = {
      reachable: false,
    };

    try {
      const res = await fetch(`${deps.aiTriageUrl}/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const body = (await res.json()) as { mode?: string; model?: string };
        aiStatus = {
          reachable: true,
          mode: body.mode,
          model: body.model,
        };
      }
    } catch {
      aiStatus = { reachable: false };
    }

    return {
      service: 'pulsegrid-api',
      database_driver: deps.db.driver,
      broker_driver: deps.broker.driver,
      queue_depth: queueDepth,
      ai_triage: aiStatus,
      uptime_seconds: Math.round(process.uptime()),
    };
  });

  app.get('/api/v1/metrics/overview', async () => {
    const queueDepth = await deps.broker.getQueueDepth();
    return deps.repo.getOverviewMetrics(DEFAULT_TENANT_ID, queueDepth);
  });

  app.get('/metrics', async (_req, reply) => {
    const queueDepth = await deps.broker.getQueueDepth();
    const overview = await deps.repo.getOverviewMetrics(DEFAULT_TENANT_ID, queueDepth);

    const lines = [
      '# HELP pulsegrid_events_total Total ingested events',
      '# TYPE pulsegrid_events_total counter',
      `pulsegrid_events_total ${overview.total_events}`,
      '# HELP pulsegrid_deliveries_total Deliveries by status',
      '# TYPE pulsegrid_deliveries_total gauge',
      `pulsegrid_deliveries_total{status="delivered"} ${overview.delivered_count}`,
      `pulsegrid_deliveries_total{status="retrying"} ${overview.retrying_count}`,
      `pulsegrid_deliveries_total{status="pending"} ${overview.pending_count}`,
      `pulsegrid_deliveries_total{status="dead_letter"} ${overview.dead_letter_count}`,
      '# HELP pulsegrid_delivery_latency_ms Delivery latency percentiles in milliseconds',
      '# TYPE pulsegrid_delivery_latency_ms gauge',
      `pulsegrid_delivery_latency_ms{quantile="0.5"} ${overview.latency_ms.p50}`,
      `pulsegrid_delivery_latency_ms{quantile="0.95"} ${overview.latency_ms.p95}`,
      `pulsegrid_delivery_latency_ms{quantile="0.99"} ${overview.latency_ms.p99}`,
      '# HELP pulsegrid_queue_depth Current delayed/pending queue depth',
      '# TYPE pulsegrid_queue_depth gauge',
      `pulsegrid_queue_depth ${overview.queue_depth}`,
      '# HELP pulsegrid_open_circuits Number of endpoints with non-CLOSED circuit breakers',
      '# TYPE pulsegrid_open_circuits gauge',
      `pulsegrid_open_circuits ${overview.open_circuits}`,
    ];

    reply.type('text/plain; version=0.0.4').send(lines.join('\n') + '\n');
  });
}
