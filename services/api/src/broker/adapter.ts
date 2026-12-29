import type { StreamEvent } from '../types.js';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export interface QueueBroker {
  readonly driver: 'redis' | 'memory';
  enqueueDelivery(deliveryId: string, runAtMs?: number): Promise<void>;
  popDueDeliveries(nowMs: number, limit: number): Promise<string[]>;
  getQueueDepth(): Promise<number>;
  checkRateLimit(key: string, limitPerMinute: number): Promise<RateLimitResult>;
  publishStream(event: StreamEvent): Promise<void>;
  subscribeStream(handler: (event: StreamEvent) => void): () => void;
  close(): Promise<void>;
}
