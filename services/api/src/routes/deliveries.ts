import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { PulseGridRepository } from '../db/repository.js';
import type { QueueBroker } from '../broker/adapter.js';
import type { DeliveryStatus } from '../types.js';
import { DEFAULT_TENANT_ID } from '../core/seeder.js';

const batchReplaySchema = z.object({
  delivery_ids: z.array(z.string()).optional(),
  endpoint_id: z.string().optional(),
  event_type: z.string().optional(),
  reset_circuit: z.boolean().default(true),
  limit: z.number().int().min(1).max(100).default(50),
});

export function registerDeliveryRoutes(
  app: FastifyInstance,
  deps: { repo: PulseGridRepository; broker: QueueBroker },
): void {
  app.get('/api/v1/deliveries', async (req) => {
    const query = req.query as {
      status?: DeliveryStatus;
      endpoint_id?: string;
      event_id?: string;
      event_type?: string;
      limit?: string;
    };

    const deliveries = await deps.repo.listDeliveries(DEFAULT_TENANT_ID, {
      status: query.status || undefined,
      endpointId: query.endpoint_id || undefined,
      eventId: query.event_id || undefined,
      eventType: query.event_type || undefined,
      limit: query.limit ? Number(query.limit) : 100,
    });

    return { deliveries };
  });

  app.get('/api/v1/deliveries/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const delivery = await deps.repo.getDeliveryById(id);
    if (!delivery) {
      return reply.status(404).send({ error: 'DELIVERY_NOT_FOUND' });
    }

    const [event, attempts] = await Promise.all([
      deps.repo.getEventById(delivery.event_id),
      deps.repo.listAttemptsForDelivery(delivery.id),
    ]);

    return {
      delivery,
      event,
      attempts,
    };
  });

  app.post('/api/v1/deliveries/:id/replay', async (req, reply) => {
    const { id } = req.params as { id: string };
    const delivery = await deps.repo.getDeliveryById(id);
    if (!delivery) {
      return reply.status(404).send({ error: 'DELIVERY_NOT_FOUND' });
    }

    const updated = await deps.repo.updateDeliveryState(delivery.id, {
      status: 'pending',
      attempt_count: 0,
      next_attempt_at: new Date().toISOString(),
      last_error: null,
      completed_at: null,
    });

    await deps.broker.enqueueDelivery(delivery.id, Date.now());
    await deps.broker.publishStream({
      type: 'delivery.replayed',
      timestamp: new Date().toISOString(),
      data: {
        delivery_id: delivery.id,
        event_type: delivery.event_type,
        endpoint_name: delivery.endpoint_name,
      },
    });

    return { replayed: true, delivery: updated };
  });

  app.post('/api/v1/deliveries/replay-batch', async (req, reply) => {
    const parsed = batchReplaySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      });
    }

    const { delivery_ids, endpoint_id, event_type, reset_circuit, limit } = parsed.data;

    let targets = await deps.repo.listDeliveries(DEFAULT_TENANT_ID, {
      status: 'dead_letter',
      endpointId: endpoint_id,
      eventType: event_type,
      limit,
    });

    if (delivery_ids && delivery_ids.length > 0) {
      const idSet = new Set(delivery_ids);
      targets = targets.filter((d) => idSet.has(d.id));
    }

    const resetEndpointIds = new Set<string>();
    for (const del of targets) {
      if (reset_circuit && !resetEndpointIds.has(del.endpoint_id)) {
        await deps.repo.updateEndpointCircuit(del.endpoint_id, 'CLOSED', 0, null);
        resetEndpointIds.add(del.endpoint_id);
      }
      await deps.repo.updateDeliveryState(del.id, {
        status: 'pending',
        attempt_count: 0,
        next_attempt_at: new Date().toISOString(),
        last_error: null,
        completed_at: null,
      });
      await deps.broker.enqueueDelivery(del.id, Date.now());
    }

    if (targets.length > 0) {
      await deps.broker.publishStream({
        type: 'delivery.replayed',
        timestamp: new Date().toISOString(),
        data: {
          batch_count: targets.length,
          endpoint_id: endpoint_id ?? 'all',
          event_type: event_type ?? 'all',
        },
      });
    }

    return {
      replayed_count: targets.length,
      delivery_ids: targets.map((d) => d.id),
      circuits_reset: Array.from(resetEndpointIds),
    };
  });
}
