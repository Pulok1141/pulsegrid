import { Redis } from 'ioredis';
import type { QueueBroker, RateLimitResult } from './adapter.js';
import type { StreamEvent } from '../types.js';

const QUEUE_KEY = 'pulsegrid:queue:deliveries';
const STREAM_CHANNEL = 'pulsegrid:stream:events';

// Atomic pop of due delayed jobs from Redis Sorted Set
const POP_DUE_LUA = `
local items = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, ARGV[2])
if #items > 0 then
  redis.call('ZREM', KEYS[1], unpack(items))
end
return items
`;

// Atomic sliding-window rate limiter using Redis Sorted Set
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryAfter = 1000
  if #oldest >= 2 then
    retryAfter = math.max(250, tonumber(oldest[2]) + window - now)
  end
  return {0, 0, retryAfter}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window + 5000)
return {1, limit - count - 1, 0}
`;

export class RedisBroker implements QueueBroker {
  readonly driver = 'redis' as const;
  private readonly cmd: Redis;
  private readonly sub: Redis;
  private readonly subscribers = new Set<(event: StreamEvent) => void>();

  constructor(redisUrl: string) {
    this.cmd = new Redis(redisUrl, { maxRetriesPerRequest: 3 });
    this.sub = new Redis(redisUrl, { maxRetriesPerRequest: 3 });

    this.sub.subscribe(STREAM_CHANNEL).catch(() => {
      // Handled by connection retry
    });
    this.sub.on('message', (_channel: string, message: string) => {
      try {
        const parsed = JSON.parse(message) as StreamEvent;
        for (const handler of this.subscribers) {
          handler(parsed);
        }
      } catch {
        // Ignore malformed messages
      }
    });
  }

  async enqueueDelivery(deliveryId: string, runAtMs = Date.now()): Promise<void> {
    await this.cmd.zadd(QUEUE_KEY, runAtMs, deliveryId);
  }

  async popDueDeliveries(nowMs: number, limit: number): Promise<string[]> {
    const result = (await this.cmd.eval(
      POP_DUE_LUA,
      1,
      QUEUE_KEY,
      String(nowMs),
      String(limit),
    )) as string[];
    return Array.isArray(result) ? result : [];
  }

  async getQueueDepth(): Promise<number> {
    return this.cmd.zcard(QUEUE_KEY);
  }

  async checkRateLimit(key: string, limitPerMinute: number): Promise<RateLimitResult> {
    const now = Date.now();
    const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;
    const [allowed, remaining, retryAfterMs] = (await this.cmd.eval(
      SLIDING_WINDOW_LUA,
      1,
      `pulsegrid:rl:${key}`,
      String(now),
      '60000',
      String(limitPerMinute),
      member,
    )) as [number, number, number];

    return {
      allowed: allowed === 1,
      remaining,
      retryAfterMs,
    };
  }

  async publishStream(event: StreamEvent): Promise<void> {
    await this.cmd.publish(STREAM_CHANNEL, JSON.stringify(event));
  }

  subscribeStream(handler: (event: StreamEvent) => void): () => void {
    this.subscribers.add(handler);
    return () => {
      this.subscribers.delete(handler);
    };
  }

  async close(): Promise<void> {
    this.subscribers.clear();
    await Promise.allSettled([this.sub.quit(), this.cmd.quit()]);
  }
}
