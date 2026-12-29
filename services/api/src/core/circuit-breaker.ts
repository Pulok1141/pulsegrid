import type { CircuitState, EndpointRecord } from '../types.js';

export interface CircuitDecision {
  allow: boolean;
  nextState: CircuitState;
  transitioned: boolean;
  retryAfterMs?: number;
}

export interface CircuitConfig {
  failureThreshold: number;
  cooldownMs: number;
}

/**
 * Evaluates whether a delivery can proceed against an endpoint's circuit breaker.
 *   CLOSED    -> allows traffic
 *   OPEN      -> blocks traffic until cooldownMs elapses, then transitions to HALF_OPEN
 *   HALF_OPEN -> allows probe traffic; next outcome closes or re-opens the circuit
 */
export function evaluateCircuitBeforeDispatch(
  endpoint: Pick<EndpointRecord, 'circuit_state' | 'circuit_opened_at'>,
  config: CircuitConfig,
  nowMs = Date.now(),
): CircuitDecision {
  if (endpoint.circuit_state === 'CLOSED' || endpoint.circuit_state === 'HALF_OPEN') {
    return {
      allow: true,
      nextState: endpoint.circuit_state,
      transitioned: false,
    };
  }

  // State is OPEN
  const openedAtMs = endpoint.circuit_opened_at
    ? Date.parse(endpoint.circuit_opened_at)
    : nowMs;
  const elapsed = nowMs - openedAtMs;

  if (elapsed >= config.cooldownMs) {
    return {
      allow: true,
      nextState: 'HALF_OPEN',
      transitioned: true,
    };
  }

  return {
    allow: false,
    nextState: 'OPEN',
    transitioned: false,
    retryAfterMs: Math.max(500, config.cooldownMs - elapsed),
  };
}

export interface CircuitOutcome {
  nextState: CircuitState;
  consecutiveFailures: number;
  openedAt: string | null;
  transitioned: boolean;
}

export function evaluateCircuitAfterAttempt(
  endpoint: Pick<EndpointRecord, 'circuit_state' | 'consecutive_failures' | 'circuit_opened_at'>,
  success: boolean,
  config: CircuitConfig,
  nowMs = Date.now(),
): CircuitOutcome {
  if (success) {
    const transitioned = endpoint.circuit_state !== 'CLOSED';
    return {
      nextState: 'CLOSED',
      consecutiveFailures: 0,
      openedAt: null,
      transitioned,
    };
  }

  const nextFailures = endpoint.consecutive_failures + 1;

  if (endpoint.circuit_state === 'HALF_OPEN') {
    return {
      nextState: 'OPEN',
      consecutiveFailures: nextFailures,
      openedAt: new Date(nowMs).toISOString(),
      transitioned: true,
    };
  }

  if (nextFailures >= config.failureThreshold) {
    return {
      nextState: 'OPEN',
      consecutiveFailures: nextFailures,
      openedAt: new Date(nowMs).toISOString(),
      transitioned: endpoint.circuit_state !== 'OPEN',
    };
  }

  return {
    nextState: 'CLOSED',
    consecutiveFailures: nextFailures,
    openedAt: null,
    transitioned: false,
  };
}
