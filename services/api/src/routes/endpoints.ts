import crypto from 'node:crypto';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { PulseGridRepository } from '../db/repository.js';
import type { QueueBroker } from '../broker/adapter.js';
import { signWebhookPayload, verifyWebhookSignature } from '../core/hmac.js';
import { DEFAULT_TENANT_ID } from '../core/seeder.js';

const createEndpointSchema = z.object({
  name: z.string().min(2).max(100),
  slug: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/i)
    .optional(),
  url: z.string().url(),
  subscribed_events: z.array(z.string().min(1)).min(1).default(['*']),
  rate_limit_per_min: z.number().int().min(5).max(10000).default(120),
});

const updateEndpointSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  url: z.string().url().optional(),
  subscribed_events: z.array(z.string().min(1)).min(1).optional(),
  enabled: z.boolean().optional(),
  rate_limit_per_min: z.number().int().min(5).max(10000).optional(),
});

const hmacVerifySchema = z.object({
  secret: z.string().min(4),
  payload: z.string(),
  signature: z.string().optional(),
  action: z.enum(['sign', 'verify']).default('verify'),
});

export function registerEndpointRoutes(
  app: FastifyInstance,
  deps: { repo: PulseGridRepository; broker: QueueBroker },
): void {
  app.get('/api/v1/endpoints', async () => {
    const endpoints = await deps.repo.listEndpoints(DEFAULT_TENANT_ID);
    return { endpoints };
  });

  app.post('/api/v1/endpoints', async (req, reply) => {
    const parsed = createEndpointSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      });
    }

    const slug =
      parsed.data.slug ??
      `${parsed.data.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')}-${crypto.randomBytes(2).toString('hex')}`;

    const endpoint = await deps.repo.createEndpoint({
      tenant_id: DEFAULT_TENANT_ID,
      name: parsed.data.name,
      slug,
      url: parsed.data.url,
      subscribed_events: parsed.data.subscribed_events,
      rate_limit_per_min: parsed.data.rate_limit_per_min,
    });

    return reply.status(201).send({ endpoint });
  });

  app.patch('/api/v1/endpoints/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = updateEndpointSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      });
    }

    const updated = await deps.repo.updateEndpoint(id, parsed.data);
    if (!updated) {
      return reply.status(404).send({ error: 'ENDPOINT_NOT_FOUND' });
    }
    return { endpoint: updated };
  });

  app.post('/api/v1/endpoints/:id/rotate-secret', async (req, reply) => {
    const { id } = req.params as { id: string };
    const newSecret = `whsec_${crypto.randomBytes(20).toString('hex')}`;
    const updated = await deps.repo.updateEndpoint(id, { secret: newSecret });
    if (!updated) {
      return reply.status(404).send({ error: 'ENDPOINT_NOT_FOUND' });
    }
    return { endpoint: updated };
  });

  app.post('/api/v1/endpoints/:id/circuit/reset', async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = await deps.repo.getEndpointById(id);
    if (!existing) {
      return reply.status(404).send({ error: 'ENDPOINT_NOT_FOUND' });
    }

    const updated = await deps.repo.updateEndpointCircuit(id, 'CLOSED', 0, null);
    await deps.broker.publishStream({
      type: 'circuit.transition',
      timestamp: new Date().toISOString(),
      data: {
        endpoint_id: existing.id,
        endpoint_name: existing.name,
        endpoint_slug: existing.slug,
        from: existing.circuit_state,
        to: 'CLOSED',
        manual: true,
      },
    });
    return { endpoint: updated };
  });

  app.delete('/api/v1/endpoints/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const deleted = await deps.repo.deleteEndpoint(id);
    if (!deleted) {
      return reply.status(404).send({ error: 'ENDPOINT_NOT_FOUND' });
    }
    return { deleted: true, id };
  });

  app.post('/api/v1/hmac/verify', async (req, reply) => {
    const parsed = hmacVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      });
    }

    if (parsed.data.action === 'sign') {
      const signed = signWebhookPayload(parsed.data.secret, parsed.data.payload);
      return { action: 'sign', ...signed };
    }

    const result = verifyWebhookSignature(
      parsed.data.secret,
      parsed.data.payload,
      parsed.data.signature,
    );
    return { action: 'verify', ...result };
  });
}
