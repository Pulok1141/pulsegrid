import crypto from 'node:crypto';

export interface SignedHeaderResult {
  header: string;
  timestamp: number;
  signature: string;
}

export interface VerificationResult {
  valid: boolean;
  reason?: string;
  timestamp?: number;
}

/**
 * Computes Stripe/Svix-style HMAC-SHA256 webhook signature:
 *   X-PulseGrid-Signature: t=<unix_seconds>,v1=<hex_digest>
 * Signed payload: `${timestamp}.${rawBody}` to defend against replay & tampering.
 */
export function signWebhookPayload(
  secret: string,
  rawBody: string,
  timestampSec = Math.floor(Date.now() / 1000),
): SignedHeaderResult {
  const signedContent = `${timestampSec}.${rawBody}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signedContent, 'utf8')
    .digest('hex');

  return {
    header: `t=${timestampSec},v1=${signature}`,
    timestamp: timestampSec,
    signature,
  };
}

/**
 * Constant-time HMAC-SHA256 verification with replay-window protection.
 */
export function verifyWebhookSignature(
  secret: string,
  rawBody: string,
  signatureHeader: string | undefined,
  options: { toleranceSec?: number; nowSec?: number } = {},
): VerificationResult {
  if (!signatureHeader) {
    return { valid: false, reason: 'Missing X-PulseGrid-Signature header' };
  }

  const parts = Object.fromEntries(
    signatureHeader.split(',').map((segment) => {
      const [k, v] = segment.trim().split('=');
      return [k, v];
    }),
  );

  const timestamp = Number(parts.t);
  const receivedSig = parts.v1;

  if (!Number.isFinite(timestamp) || !receivedSig) {
    return { valid: false, reason: 'Malformed signature header format' };
  }

  const toleranceSec = options.toleranceSec ?? 300;
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestamp) > toleranceSec) {
    return {
      valid: false,
      reason: `Timestamp outside replay tolerance window (${toleranceSec}s)`,
      timestamp,
    };
  }

  const expected = signWebhookPayload(secret, rawBody, timestamp).signature;
  const receivedBuf = Buffer.from(receivedSig, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');

  if (receivedBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'Signature digest mismatch', timestamp };
  }

  const match = crypto.timingSafeEqual(receivedBuf, expectedBuf);
  return match
    ? { valid: true, timestamp }
    : { valid: false, reason: 'Signature digest mismatch', timestamp };
}
