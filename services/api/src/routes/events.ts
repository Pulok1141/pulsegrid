import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { PulseGridRepository } from '../db/repository.js';
import type { QueueBroker } from '../broker/adapter.js';
import { DEFAULT_TENANT_ID } from '../core/seeder.js';

const ingestEventSchema = z.object({
  event_type: z.string().min(2).max(120),
  payload: z.record(z.unknown()),
  idempotency_key: z.string().min(1).max(200).optional(),
  source: z.string().min(1).max(80).default('api'),
  max_attempts: z.number().int().min(1).max(10).optional(),
});

export function registerEventRoutes(
  app: FastifyInstance,
  deps: { repo: PulseGridRepository; broker: QueueBroker; config: AppConfig },
): void {
  app.post('/api/v1/events', async (req, reply) => {
    const parsed = ingestEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      });
    }

    const headerKey = req.headers['idempotency-key'];
    const idempotencyKey =
      (typeof headerKey === 'string' && headerKey.trim()) ||
      parsed.data.idempotency_key ||
      null;

    const { event, deduplicated } = await deps.repo.createEvent({
      tenant_id: DEFAULT_TENANT_ID,
      event_type: parsed.data.event_type,
      idempotency_key: idempotencyKey,
      payload: parsed.data.payload,
      source: parsed.data.source,
    });

    if (deduplicated) {
      const existingDeliveries = await deps.repo.listDeliveries(DEFAULT_TENANT_ID, {
        eventId: event.id,
      });
      return reply.status(200).send({
        event,
        deduplicated: true,
        deliveries_scheduled: existingDeliveries.length,
        deliveries: existingDeliveries,
      });
    }

    const endpoints = await deps.repo.findSubscribedEndpoints(
      DEFAULT_TENANT_ID,
      event.event_type,
    );

    const maxAttempts = parsed.data.max_attempts ?? deps.config.defaultMaxAttempts;
    const deliveries = [];
    for (const ep of endpoints) {
      const delivery = await deps.repo.createDelivery({
        tenant_id: DEFAULT_TENANT_ID,
        event_id: event.id,
        endpoint_id: ep.id,
        event_type: event.event_type,
        max_attempts: maxAttempts,
      });
      await deps.broker.enqueueDelivery(delivery.id, Date.now());
      deliveries.push(delivery);
    }

    await deps.broker.publishStream({
      type: 'event.ingested',
      timestamp: new Date().toISOString(),
      data: {
        event_id: event.id,
        event_type: event.event_type,
        source: event.source,
        deliveries_scheduled: deliveries.length,
      },
    });

    return reply.status(202).send({
      event,
      deduplicated: false,
      deliveries_scheduled: deliveries.length,
      deliveries,
    });
  });

  app.get('/api/v1/events', async (req) => {
    const query = req.query as { event_type?: string; limit?: string };
    const events = await deps.repo.listEvents(DEFAULT_TENANT_ID, {
      eventType: query.event_type || undefined,
      limit: query.limit ? Number(query.limit) : 50,
    });
    return { events };
  });

  app.get('/api/v1/events/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const event = await deps.repo.getEventById(id);
    if (!event) {
      return reply.status(404).send({ error: 'EVENT_NOT_FOUND' });
    }

    const deliveries = await deps.repo.listDeliveries(DEFAULT_TENANT_ID, {
      eventId: event.id,
    });

    const deliveriesWithAttempts = await Promise.all(
      deliveries.map(async (d) => ({
        ...d,
        attempts: await deps.repo.listAttemptsForDelivery(d.id),
      })),
    );

    return {
      event,
      deliveries: deliveriesWithAttempts,
    };
  });
}
