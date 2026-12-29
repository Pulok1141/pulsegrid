import type { QueueBroker, RateLimitResult } from './adapter.js';
import type { StreamEvent } from '../types.js';

export class MemoryBroker implements QueueBroker {
  readonly driver = 'memory' as const;
  private readonly scheduled = new Map<string, number>();
  private readonly rateWindows = new Map<string, number[]>();
  private readonly subscribers = new Set<(event: StreamEvent) => void>();

  async enqueueDelivery(deliveryId: string, runAtMs = Date.now()): Promise<void> {
    this.scheduled.set(deliveryId, runAtMs);
  }

  async popDueDeliveries(nowMs: number, limit: number): Promise<string[]> {
    const due: Array<[string, number]> = [];
    for (const [id, score] of this.scheduled.entries()) {
      if (score <= nowMs) {
        due.push([id, score]);
      }
    }
    due.sort((a, b) => a[1] - b[1]);
    const selected = due.slice(0, limit).map(([id]) => id);
    for (const id of selected) {
      this.scheduled.delete(id);
    }
    return selected;
  }

  async getQueueDepth(): Promise<number> {
    return this.scheduled.size;
  }

  async checkRateLimit(key: string, limitPerMinute: number): Promise<RateLimitResult> {
    const now = Date.now();
    const windowMs = 60_000;
    const cutoff = now - windowMs;
    const timestamps = (this.rateWindows.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= limitPerMinute) {
      const oldest = timestamps[0] ?? now;
      this.rateWindows.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(250, oldest + windowMs - now),
      };
    }

    timestamps.push(now);
    this.rateWindows.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, limitPerMinute - timestamps.length),
      retryAfterMs: 0,
    };
  }

  async publishStream(event: StreamEvent): Promise<void> {
    for (const handler of this.subscribers) {
      try {
        handler(event);
      } catch {
        // Ignore broken subscriber callbacks
      }
    }
  }

  subscribeStream(handler: (event: StreamEvent) => void): () => void {
    this.subscribers.add(handler);
    return () => {
      this.subscribers.delete(handler);
    };
  }

  async close(): Promise<void> {
    this.scheduled.clear();
    this.rateWindows.clear();
    this.subscribers.clear();
  }
}
