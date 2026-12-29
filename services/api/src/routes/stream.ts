import type { FastifyInstance } from 'fastify';
import type { QueueBroker } from '../broker/adapter.js';

export function registerStreamRoutes(
  app: FastifyInstance,
  deps: { broker: QueueBroker },
): void {
  app.get('/api/v1/stream', async (req, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    const writeEvent = (eventName: string, data: unknown): void => {
      try {
        reply.raw.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {
        // Ignore closed socket writes
      }
    };

    writeEvent('connected', {
      status: 'connected',
      timestamp: new Date().toISOString(),
    });

    const unsubscribe = deps.broker.subscribeStream((streamEvent) => {
      writeEvent('pulse', streamEvent);
    });

    const heartbeat = setInterval(() => {
      try {
        reply.raw.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 15_000);

    req.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });

    return reply;
  });
}
