/**
 * PulseGrid Ingestion & Idempotency Concurrency Benchmark
 * Usage: node scripts/benchmark.mjs [totalEvents=200] [concurrency=20]
 */

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000';
const API_KEY = process.env.PULSEGRID_API_KEY ?? 'pg_demo_live_key_2026';
const TOTAL_EVENTS = Number(process.argv[2] ?? 200);
const CONCURRENCY = Number(process.argv[3] ?? 20);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function ingestOne(i, idempotencyKey) {
  const start = performance.now();
  const res = await fetch(`${API_URL}/api/v1/events`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': API_KEY,
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    body: JSON.stringify({
      event_type: 'payment.succeeded',
      source: 'benchmark-suite',
      payload: {
        transaction_id: `tx_bench_${i}`,
        amount: 49.99,
        currency: 'USD',
        customer_id: `cus_bench_${i % 25}`,
      },
    }),
  });
  const latencyMs = performance.now() - start;
  const data = await res.json();
  return { status: res.status, latencyMs, deduplicated: Boolean(data.deduplicated) };
}

async function main() {
  console.log(`\n=== PulseGrid Load & Concurrency Benchmark ===`);
  console.log(`Target: ${API_URL} | Events: ${TOTAL_EVENTS} | Concurrency: ${CONCURRENCY}\n`);

  const healthRes = await fetch(`${API_URL}/health`);
  if (!healthRes.ok) {
    throw new Error(`API not reachable at ${API_URL}/health`);
  }
  const health = await healthRes.json();
  console.log(`Drivers: DB=${health.drivers.database}, Broker=${health.drivers.broker}`);

  // 1. High-concurrency ingestion throughput test
  const latencies = [];
  let succeeded = 0;
  let failed = 0;
  let cursor = 0;

  const t0 = performance.now();
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= TOTAL_EVENTS) break;
      try {
        const res = await ingestOne(idx);
        latencies.push(res.latencyMs);
        if (res.status === 202 || res.status === 200) succeeded++;
        else failed++;
      } catch {
        failed++;
      }
    }
  });
  await Promise.all(workers);
  const totalSec = (performance.now() - t0) / 1000;
  latencies.sort((a, b) => a - b);

  // 2. Concurrent Idempotency Race Test (20 simultaneous requests with identical key)
  const raceKey = `bench_idem_race_${Date.now()}`;
  const raceResults = await Promise.all(
    Array.from({ length: 20 }, (_, idx) => ingestOne(idx, raceKey)),
  );
  const createdCount = raceResults.filter((r) => !r.deduplicated && r.status === 202).length;
  const dedupedCount = raceResults.filter((r) => r.deduplicated && r.status === 200).length;

  console.log('\n--- Ingestion Throughput Results ---');
  console.log(`Total Duration     : ${totalSec.toFixed(2)}s`);
  console.log(`Throughput         : ${(succeeded / totalSec).toFixed(1)} events/sec`);
  console.log(`Accepted / Failed  : ${succeeded} / ${failed}`);
  console.log(`Latency p50        : ${percentile(latencies, 50).toFixed(1)} ms`);
  console.log(`Latency p95        : ${percentile(latencies, 95).toFixed(1)} ms`);
  console.log(`Latency p99        : ${percentile(latencies, 99).toFixed(1)} ms`);

  console.log('\n--- Concurrent Idempotency Race Proof (20 parallel identical requests) ---');
  console.log(`Created (HTTP 202) : ${createdCount} (expected: 1)`);
  console.log(`Deduped (HTTP 200) : ${dedupedCount} (expected: 19)`);
  console.log(`Zero-Duplicate Pass: ${createdCount === 1 && dedupedCount === 19 ? 'PASS' : 'FAIL'}\n`);

  if (failed > 0 || createdCount !== 1 || dedupedCount !== 19) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Benchmark failed:', err.message);
  process.exit(1);
});
