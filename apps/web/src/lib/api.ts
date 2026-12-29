import type {
  ChaosMode,
  ChaosTargetConfig,
  DeliveryAttemptRecord,
  DeliveryRecord,
  DeliveryStatus,
  EndpointRecord,
  EventRecord,
  OverviewMetrics,
  SystemStatus,
  TriageReportRecord,
} from './types';

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
export const API_KEY =
  process.env.NEXT_PUBLIC_API_KEY ?? 'pg_demo_live_key_2026';

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-API-Key', API_KEY);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_URL}${path}`, {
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

export function getStreamUrl(): string {
  return `${API_URL}/api/v1/stream?api_key=${encodeURIComponent(API_KEY)}`;
}

export const pulseApi = {
  getSystem: () => apiFetch<SystemStatus>('/api/v1/system'),

  getOverview: () => apiFetch<OverviewMetrics>('/api/v1/metrics/overview'),

  listEndpoints: () => apiFetch<{ endpoints: EndpointRecord[] }>('/api/v1/endpoints'),

  createEndpoint: (body: {
    name: string;
    url: string;
    subscribed_events: string[];
    rate_limit_per_min: number;
  }) =>
    apiFetch<{ endpoint: EndpointRecord }>('/api/v1/endpoints', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  rotateSecret: (id: string) =>
    apiFetch<{ endpoint: EndpointRecord }>(`/api/v1/endpoints/${id}/rotate-secret`, {
      method: 'POST',
    }),

  resetCircuit: (id: string) =>
    apiFetch<{ endpoint: EndpointRecord }>(`/api/v1/endpoints/${id}/circuit/reset`, {
      method: 'POST',
    }),

  verifyHmac: (body: {
    secret: string;
    payload: string;
    signature?: string;
    action: 'sign' | 'verify';
  }) =>
    apiFetch<{
      action: string;
      header?: string;
      signature?: string;
      valid?: boolean;
      reason?: string;
      timestamp?: number;
    }>('/api/v1/hmac/verify', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  ingestEvent: (body: {
    event_type: string;
    payload: Record<string, unknown>;
    idempotency_key?: string;
    source?: string;
  }) =>
    apiFetch<{
      event: EventRecord;
      deduplicated: boolean;
      deliveries_scheduled: number;
    }>('/api/v1/events', {
      method: 'POST',
      headers: body.idempotency_key
        ? { 'Idempotency-Key': body.idempotency_key }
        : undefined,
      body: JSON.stringify(body),
    }),

  listDeliveries: (params?: {
    status?: DeliveryStatus;
    endpoint_id?: string;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.endpoint_id) qs.set('endpoint_id', params.endpoint_id);
    if (params?.limit) qs.set('limit', String(params.limit));
    const query = qs.toString();
    return apiFetch<{ deliveries: DeliveryRecord[] }>(
      `/api/v1/deliveries${query ? `?${query}` : ''}`,
    );
  },

  getDeliveryDetail: (id: string) =>
    apiFetch<{
      delivery: DeliveryRecord;
      event: EventRecord | null;
      attempts: DeliveryAttemptRecord[];
    }>(`/api/v1/deliveries/${id}`),

  replayDelivery: (id: string) =>
    apiFetch<{ replayed: boolean; delivery: DeliveryRecord }>(
      `/api/v1/deliveries/${id}/replay`,
      { method: 'POST' },
    ),

  replayBatch: (body: {
    delivery_ids?: string[];
    endpoint_id?: string;
    event_type?: string;
    reset_circuit?: boolean;
  }) =>
    apiFetch<{
      replayed_count: number;
      delivery_ids: string[];
      circuits_reset: string[];
    }>('/api/v1/deliveries/replay-batch', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listChaosTargets: () =>
    apiFetch<{ targets: ChaosTargetConfig[] }>('/api/v1/chaos/targets'),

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
    apiFetch<{ target: ChaosTargetConfig }>(`/api/v1/chaos/targets/${slug}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  runScenario: (
    scenario: 'payment-outage' | 'rate-limit-storm' | 'schema-drift' | 'recover-all',
  ) =>
    apiFetch<{
      scenario: string;
      description: string;
      deliveries_scheduled: number;
    }>(`/api/v1/chaos/scenarios/${scenario}`, {
      method: 'POST',
    }),

  fireBurst: (body: {
    count: number;
    event_type?: string;
    drifted_schema?: boolean;
  }) =>
    apiFetch<{
      events_created: number;
      deliveries_scheduled: number;
    }>('/api/v1/chaos/burst', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  runTriage: () =>
    apiFetch<{ report: TriageReportRecord }>('/api/v1/triage/analyze', {
      method: 'POST',
    }),

  listTriageReports: () =>
    apiFetch<{ reports: TriageReportRecord[] }>('/api/v1/triage/reports'),
};
