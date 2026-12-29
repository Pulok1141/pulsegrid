import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { PulseGridRepository } from '../db/repository.js';
import type { QueueBroker } from '../broker/adapter.js';
import { DEFAULT_TENANT_ID } from '../core/seeder.js';

interface AiTriageResponse {
  mode: string;
  model: string;
  summary: string;
  confidence: number;
  analyzed_failures: number;
  clusters: Array<Record<string, unknown>>;
  schema_drifts: Array<Record<string, unknown>>;
  anomalies: Array<Record<string, unknown>>;
  recommended_actions: Array<Record<string, unknown>>;
}

function buildDegradedFallbackTriage(
  failures: Awaited<ReturnType<PulseGridRepository['getRecentFailuresForTriage']>>,
): AiTriageResponse {
  const byEndpoint = new Map<string, typeof failures>();
  for (const f of failures) {
    const list = byEndpoint.get(f.endpoint_slug) ?? [];
    list.push(f);
    byEndpoint.set(f.endpoint_slug, list);
  }

  const clusters = Array.from(byEndpoint.entries()).map(([slug, items], index) => {
    const statusCodes = Array.from(
      new Set(items.map((i) => i.status_code).filter((c): c is number => c !== null)),
    );
    return {
      cluster_id: `fallback_${index + 1}`,
      label: `${items[0]?.endpoint_name ?? slug} (${statusCodes.join(', ') || 'network'})`,
      count: items.length,
      avg_similarity: 1.0,
      dominant_status_code: statusCodes[0] ?? null,
      endpoint_id: items[0]?.endpoint_id,
      endpoint_slug: slug,
      sample_error: items[0]?.error_message ?? 'Unknown error',
      delivery_ids: items.map((i) => i.delivery_id),
    };
  });

  return {
    mode: 'api-fallback',
    model: 'node-heuristic-fallback',
    summary:
      failures.length === 0
        ? 'All webhook endpoints are currently healthy with zero failed or dead-lettered deliveries.'
        : `Python AI Triage service unreachable; grouped ${failures.length} failures across ${clusters.length} endpoint(s) locally. Start services/ai-triage for TF-IDF clustering and schema-drift analysis.`,
    confidence: 0.65,
    analyzed_failures: failures.length,
    clusters,
    schema_drifts: [],
    anomalies: [],
    recommended_actions:
      failures.length > 0
        ? [
            {
              action_type: 'replay_dlq',
              title: 'Restore degraded targets and replay dead-letter queue',
              priority: 'high',
              safe_to_auto_replay: false,
            },
          ]
        : [],
  };
}

export function registerTriageRoutes(
  app: FastifyInstance,
  deps: { repo: PulseGridRepository; broker: QueueBroker; config: AppConfig },
): void {
  app.get('/api/v1/triage/reports', async () => {
    const reports = await deps.repo.listTriageReports(DEFAULT_TENANT_ID, 12);
    return { reports };
  });

  app.post('/api/v1/triage/analyze', async () => {
    const [failures, baselines] = await Promise.all([
      deps.repo.getRecentFailuresForTriage(DEFAULT_TENANT_ID, 80),
      deps.repo.getRecentHealthyBaselines(DEFAULT_TENANT_ID, 80),
    ]);

    let result: AiTriageResponse;
    try {
      const response = await fetch(`${deps.config.aiTriageUrl}/api/v1/triage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          failures,
          healthy_baselines: baselines,
        }),
        signal: AbortSignal.timeout(12_000),
      });

      if (!response.ok) {
        throw new Error(`AI Triage returned HTTP ${response.status}`);
      }
      result = (await response.json()) as AiTriageResponse;
    } catch {
      result = buildDegradedFallbackTriage(failures);
    }

    const report = await deps.repo.saveTriageReport({
      tenant_id: DEFAULT_TENANT_ID,
      mode: result.mode,
      model: result.model,
      summary: result.summary,
      confidence: result.confidence,
      analyzed_failures: result.analyzed_failures,
      clusters: result.clusters,
      schema_drifts: result.schema_drifts,
      anomalies: result.anomalies,
      recommended_actions: result.recommended_actions,
    });

    await deps.broker.publishStream({
      type: 'triage.completed',
      timestamp: new Date().toISOString(),
      data: {
        report_id: report.id,
        mode: report.mode,
        analyzed_failures: report.analyzed_failures,
        clusters_found: report.clusters.length,
        drifts_found: report.schema_drifts.length,
      },
    });

    return { report };
  });
}
