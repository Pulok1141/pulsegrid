import type {
  ChaosMode,
  ChaosTargetConfig,
  DeliveryAttemptRecord,
  DeliveryRecord,
  DeliveryStatus,
  EndpointRecord,
  EventRecord,
  OverviewMetrics,
  StreamPulse,
  SystemStatus,
  TriageReportRecord,
} from './types';
import { standaloneEngine } from './standalone-engine';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? '';
export const API_KEY =
  process.env.NEXT_PUBLIC_API_KEY ?? 'pg_demo_live_key_2026';

let useStandaloneFallback = false;

function resolveApiBase(): string | null {
  if (API_URL) return API_URL;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return 'http://localhost:4000';
    }
    // Hosted on Vercel / public web without external backend configured -> run Standalone Live Engine
    return null;
  }
  return null;
}

export function isStandaloneMode(): boolean {
  return useStandaloneFallback || resolveApiBase() === null;
}

async function withFallback<T>(
  remoteCall: (baseUrl: string) => Promise<T>,
  localCall: () => T | Promise<T>,
): Promise<T> {
  const baseUrl = resolveApiBase();
  if (!baseUrl || useStandaloneFallback) {
    useStandaloneFallback = true;
    return localCall();
  }
  try {
    return await remoteCall(baseUrl);
  } catch {
    useStandaloneFallback = true;
    return localCall();
  }
}

async function apiFetch<T>(
  baseUrl: string,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-API-Key', API_KEY);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers,
    cache: 'no-store',
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status}: ${text || res.statusText}`);
  }
  return (await res.json()) as T;
}

export function subscribeTelemetryStream(
  onPulse: (pulse: StreamPulse) => void,
  onStatusChange: (connected: boolean) => void,
): () => void {
  const baseUrl = resolveApiBase();
  if (!baseUrl || useStandaloneFallback) {
    onStatusChange(true);
    return standaloneEngine.subscribe(onPulse);
  }

  let unsubLocal: (() => void) | null = null;
  const es = new EventSource(
    `${baseUrl}/api/v1/stream?api_key=${encodeURIComponent(API_KEY)}`,
  );

  es.addEventListener('connected', () => onStatusChange(true));
  es.addEventListener('pulse', (evt) => {
    try {
      onPulse(JSON.parse((evt as MessageEvent).data) as StreamPulse);
    } catch {
      // Ignore malformed SSE payload
    }
  });
  es.onerror = () => {
    es.close();
    useStandaloneFallback = true;
    onStatusChange(true);
    if (!unsubLocal) {
      unsubLocal = standaloneEngine.subscribe(onPulse);
    }
  };

  return () => {
    es.close();
    if (unsubLocal) unsubLocal();
  };
}

export const pulseApi = {
  getSystem: () =>
    withFallback<SystemStatus>(
      (b) => apiFetch(b, '/api/v1/system'),
      () => standaloneEngine.getSystem(),
    ),

  getOverview: () =>
    withFallback<OverviewMetrics>(
      (b) => apiFetch(b, '/api/v1/metrics/overview'),
      () => standaloneEngine.getOverview(),
    ),

  listEndpoints: () =>
    withFallback<{ endpoints: EndpointRecord[] }>(
      (b) => apiFetch(b, '/api/v1/endpoints'),
      () => standaloneEngine.listEndpoints(),
    ),

  createEndpoint: (body: {
    name: string;
    url: string;
    subscribed_events: string[];
    rate_limit_per_min: number;
  }) =>
    withFallback<{ endpoint: EndpointRecord }>(
      (b) =>
        apiFetch(b, '/api/v1/endpoints', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => standaloneEngine.createEndpoint(body),
    ),

  rotateSecret: (id: string) =>
    withFallback<{ endpoint: EndpointRecord }>(
      (b) => apiFetch(b, `/api/v1/endpoints/${id}/rotate-secret`, { method: 'POST' }),
      () => standaloneEngine.rotateSecret(id),
    ),

  resetCircuit: (id: string) =>
    withFallback<{ endpoint: EndpointRecord }>(
      (b) => apiFetch(b, `/api/v1/endpoints/${id}/circuit/reset`, { method: 'POST' }),
      () => standaloneEngine.resetCircuit(id),
    ),

  verifyHmac: (body: {
    secret: string;
    payload: string;
    signature?: string;
    action: 'sign' | 'verify';
  }) =>
    withFallback<{
      action: string;
      header?: string;
      signature?: string;
      valid?: boolean;
      reason?: string;
      timestamp?: number;
    }>(
      (b) =>
        apiFetch(b, '/api/v1/hmac/verify', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => standaloneEngine.verifyHmac(body),
    ),

  ingestEvent: (body: {
    event_type: string;
    payload: Record<string, unknown>;
    idempotency_key?: string;
    source?: string;
  }) =>
    withFallback<{
      event: EventRecord;
      deduplicated: boolean;
      deliveries_scheduled: number;
    }>(
      (b) =>
        apiFetch(b, '/api/v1/events', {
          method: 'POST',
          headers: body.idempotency_key
            ? { 'Idempotency-Key': body.idempotency_key }
            : undefined,
          body: JSON.stringify(body),
        }),
      () => standaloneEngine.ingestEvent(body),
    ),

  listDeliveries: (params?: {
    status?: DeliveryStatus;
    endpoint_id?: string;
    limit?: number;
  }) =>
    withFallback<{ deliveries: DeliveryRecord[] }>(
      (b) => {
        const qs = new URLSearchParams();
        if (params?.status) qs.set('status', params.status);
        if (params?.endpoint_id) qs.set('endpoint_id', params.endpoint_id);
        if (params?.limit) qs.set('limit', String(params.limit));
        const query = qs.toString();
        return apiFetch(b, `/api/v1/deliveries${query ? `?${query}` : ''}`);
      },
      () => standaloneEngine.listDeliveries(params),
    ),

  getDeliveryDetail: (id: string) =>
    withFallback<{
      delivery: DeliveryRecord;
      event: EventRecord | null;
      attempts: DeliveryAttemptRecord[];
    }>(
      (b) => apiFetch(b, `/api/v1/deliveries/${id}`),
      () => standaloneEngine.getDeliveryDetail(id),
    ),

  replayDelivery: (id: string) =>
    withFallback<{ replayed: boolean; delivery: DeliveryRecord }>(
      (b) => apiFetch(b, `/api/v1/deliveries/${id}/replay`, { method: 'POST' }),
      () => standaloneEngine.replayDelivery(id),
    ),

  replayBatch: (body: {
    delivery_ids?: string[];
    endpoint_id?: string;
    event_type?: string;
    reset_circuit?: boolean;
  }) =>
    withFallback<{
      replayed_count: number;
      delivery_ids: string[];
      circuits_reset: string[];
    }>(
      (b) =>
        apiFetch(b, '/api/v1/deliveries/replay-batch', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => standaloneEngine.replayBatch(body),
    ),

  listChaosTargets: () =>
    withFallback<{ targets: ChaosTargetConfig[] }>(
      (b) => apiFetch(b, '/api/v1/chaos/targets'),
      () => standaloneEngine.listChaosTargets(),
    ),

  updateChaosTarget: (
    slug: string,
    body: {
      mode: ChaosMode;
      latency_ms: number;
      failure_rate: number;
      retry_after_sec: number;
      verify_hmac: boolean;
    },
  ) =>
    withFallback<{ target: ChaosTargetConfig }>(
      (b) =>
        apiFetch(b, `/api/v1/chaos/targets/${slug}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        }),
      () => standaloneEngine.updateChaosTarget(slug, body),
    ),

  runScenario: (
    scenario: 'payment-outage' | 'rate-limit-storm' | 'schema-drift' | 'recover-all',
  ) =>
    withFallback<{
      scenario: string;
      description: string;
      deliveries_scheduled: number;
    }>(
      (b) => apiFetch(b, `/api/v1/chaos/scenarios/${scenario}`, { method: 'POST' }),
      () => standaloneEngine.runScenario(scenario),
    ),

  fireBurst: (body: {
    count: number;
    event_type?: string;
    drifted_schema?: boolean;
  }) =>
    withFallback<{
      events_created: number;
      deliveries_scheduled: number;
    }>(
      (b) =>
        apiFetch(b, '/api/v1/chaos/burst', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => standaloneEngine.fireBurst(body),
    ),

  runTriage: () =>
    withFallback<{ report: TriageReportRecord }>(
      (b) => apiFetch(b, '/api/v1/triage/analyze', { method: 'POST' }),
      () => standaloneEngine.runTriage(),
    ),

  listTriageReports: () =>
    withFallback<{ reports: TriageReportRecord[] }>(
      (b) => apiFetch(b, '/api/v1/triage/reports'),
      () => standaloneEngine.listTriageReports(),
    ),
};
