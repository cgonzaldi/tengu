// Runtime HS256 JWT generation and verification for the local mock server only.
// No token string or production secret is committed to this repository.

import { createHmac, timingSafeEqual } from 'node:crypto';

const MOCK_KEY_PARTS = ['mock', 'only', 'tengu', 'local', 'test', 'signing', 'key', 'v1'];
const MOCK_SECRET = MOCK_KEY_PARTS.join('-');
const WRONG_SECRET = ['wrong', 'mock', 'signing', 'key', 'for', 'negative', 'test'].join('-');

const VALID_PARTNER_JTI = '00000000-0000-4000-8000-000000000001';
const VALID_VIEWER_JTI = '00000000-0000-4000-8000-000000000002';
const EXPIRED_JTI = '00000000-0000-4000-8000-000000000003';
const CANCELLED_JTI = '00000000-0000-4000-8000-000000000004';
const UNKNOWN_JTI = '00000000-0000-4000-8000-000000000099';

const PARTNER_TOKENS = new Map([
  [VALID_PARTNER_JTI, { partner: 'mock-partner', role: 'tengu_partner', cancelled_at: null }],
  [VALID_VIEWER_JTI, { partner: 'mock-viewer', role: 'tengu_viewer', cancelled_at: null }],
  [EXPIRED_JTI, { partner: 'mock-expired', role: 'tengu_partner', cancelled_at: null }],
  [CANCELLED_JTI, { partner: 'mock-cancelled', role: 'tengu_partner', cancelled_at: '2026-09-01T00:00:00Z' }],
]);

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function signHs256(headerB64, payloadB64, secret) {
  const hmac = createHmac('sha256', secret);
  hmac.update(`${headerB64}.${payloadB64}`);
  return base64UrlEncode(hmac.digest());
}

export function createMockJwt(claims, secret = MOCK_SECRET) {
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(claims));
  const sigB64 = signHs256(headerB64, payloadB64, secret);
  return `${headerB64}.${payloadB64}.${sigB64}`;
}

export function getMockTokens() {
  const now = Math.floor(Date.now() / 1000);
  return {
    partner: createMockJwt({
      role: 'tengu_partner',
      sub: 'mock-partner',
      jti: VALID_PARTNER_JTI,
      iat: now - 60,
      exp: now + 3600,
    }),
    viewer: createMockJwt({
      role: 'tengu_viewer',
      sub: 'mock-viewer',
      jti: VALID_VIEWER_JTI,
      iat: now - 60,
      exp: now + 3600,
    }),
    expired: createMockJwt({
      role: 'tengu_partner',
      sub: 'mock-expired',
      jti: EXPIRED_JTI,
      iat: now - 7200,
      exp: now - 3600,
    }),
    cancelled: createMockJwt({
      role: 'tengu_partner',
      sub: 'mock-cancelled',
      jti: CANCELLED_JTI,
      iat: now - 60,
      exp: now + 3600,
    }),
    unknownJti: createMockJwt({
      role: 'tengu_partner',
      sub: 'mock-unknown',
      jti: UNKNOWN_JTI,
      iat: now - 60,
      exp: now + 3600,
    }),
    wrongSignature: createMockJwt(
      {
        role: 'tengu_partner',
        sub: 'mock-partner',
        jti: VALID_PARTNER_JTI,
        iat: now - 60,
        exp: now + 3600,
      },
      WRONG_SECRET,
    ),
    wrongRole: createMockJwt({
      role: 'tengu_viewer',
      sub: 'mock-partner',
      jti: VALID_PARTNER_JTI,
      iat: now - 60,
      exp: now + 3600,
    }),
  };
}

/**
 * Validates an Authorization header against the rules in docs/contract.md.
 * Returns { ok: true, claims } or { ok: false, status, message }.
 */
export function verifyAuthHeader(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, message: 'Missing bearer token' };
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, message: 'Malformed token' };
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let claims;
  try {
    header = JSON.parse(base64UrlDecode(headerB64));
    claims = JSON.parse(base64UrlDecode(payloadB64));
  } catch {
    return { ok: false, status: 401, message: 'Unreadable token' };
  }

  if (header?.alg !== 'HS256') {
    return { ok: false, status: 401, message: 'Unsupported signing algorithm' };
  }

  const expectedSig = signHs256(headerB64, payloadB64, MOCK_SECRET);
  const actualBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, status: 401, message: 'Invalid signature' };
  }

  const now = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp <= now) {
    return { ok: false, status: 401, message: 'Token expired' };
  }

  if (claims.role !== 'tengu_viewer' && claims.role !== 'tengu_partner') {
    return { ok: false, status: 403, message: 'Role not permitted' };
  }

  const record = PARTNER_TOKENS.get(claims.jti);
  if (!record) {
    return { ok: false, status: 403, message: 'Unknown token identifier' };
  }
  if (record.cancelled_at !== null) {
    return { ok: false, status: 403, message: 'Token cancelled' };
  }
  if (record.role !== claims.role) {
    return { ok: false, status: 403, message: 'Token role mismatch' };
  }

  return { ok: true, claims };
}
