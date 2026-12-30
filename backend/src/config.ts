/**
 * Server settings, read once from the environment. Secrets (database password, pepper, provider keys) come
 * only from the environment or the host's secret store, never from git (docs/BACKEND_PLAN.md §12).
 */

export type OtpSenderKind = 'test' | 'log';

export interface ServerConfig {
  /** postgres://user:password@host:5432/db. The role must own schema `app`. */
  databaseUrl: string;
  /** Connections per server process. */
  dbPoolMax: number;
  /** Supabase's transaction pooler does not support prepared statements: set DB_PREPARE=false there. */
  dbPrepare: boolean;
  port: number;
  /** Secret mixed into the hashes of phone numbers, codes and IPs. At least 32 characters outside tests. */
  pepper: string;
  /**
   * Test mode: honours the `X-Axiaway-Test-Now` header (server clock for one request) and serves
   * `/v1/test/*` (read the last code, reset the database). Refused when NODE_ENV=production.
   */
  testMode: boolean;
  /** Who delivers login codes. `test`: kept in memory for the tests; `log`: written to the server log (development). */
  otpSender: OtpSenderKind;
  /** Browser origins allowed to call the API (the web app). Empty = no browser access. */
  corsOrigins: string[];
  /** Fixed numbers and codes for App Store / Play reviewers (`+9647…:123456,…`). Off when empty. */
  reviewerLogins: ReadonlyMap<string, string>;
  /** Uploaded documents: `memory` (tests) or `fs:<directory>` (development, self-hosting). */
  documentStore: string;
  /** Sessions last this long and are extended while used (internet cuts must not sign people out). */
  sessionTtlDays: number;
  /** Shared secret for `POST /v1/cron/cleanup` (header `X-Cron-Secret`). Empty = route off. */
  cronSecret: string;
  /**
   * Behind a proxy (or Supabase): take the client address from the proxy's headers instead of the socket.
   * Only turn it on when every request really passes through that proxy, or clients can pick their own address.
   */
  trustProxy: boolean;
  /**
   * With `trustProxy`: how many proxies sit in front of the server (TRUST_PROXY_HOPS, default 1). Standard proxies
   * APPEND the address they saw to `X-Forwarded-For`, so the left-most entry is whatever the client wrote; the
   * real client is the entry that many places from the RIGHT (1 = the last entry, which our own proxy added).
   * A header with fewer entries than that is not trusted: the socket address is used.
   */
  trustProxyHops: number;
  /**
   * With `trustProxy`: a header the proxy sets itself and overwrites whatever the client sent (for example
   * `cf-connecting-ip` on Cloudflare, `fly-client-ip` on Fly.io). When set and present, its value is the client
   * address and `X-Forwarded-For` is not looked at. Lower-case. Empty = not used.
   */
  clientIpHeader: string;
  /**
   * Public origin of this API without a trailing slash (PUBLIC_URL), for links the server hands out such as
   * profile photos (`<publicUrl>/v1/avatars/<id>`). Outside production it defaults to `http://localhost:<PORT>`;
   * production needs an https URL.
   */
  publicUrl: string;
}

type Env = Record<string, string | undefined>;

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function int(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

/** A whole number of at least 1; a set but unusable value is a mistake worth stopping for. */
function positiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  if (!/^[0-9]+$/.test(value.trim()) || Number.parseInt(value, 10) < 1) {
    throw new Error(`${name} must be a whole number of at least 1`);
  }
  return Number.parseInt(value, 10);
}

function parsePublicUrl(value: string | undefined, production: boolean, port: number): string {
  const raw = (value ?? '').trim().replace(/\/+$/, '');
  if (!raw) {
    if (production) throw new Error('PUBLIC_URL is required in production (the https address of this API)');
    return `http://localhost:${port}`;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('PUBLIC_URL must be a full URL such as https://api.example.com');
  }
  if (production && url.protocol !== 'https:') throw new Error('PUBLIC_URL must be an https URL in production');
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('PUBLIC_URL must be an http(s) URL');
  return raw;
}

function parseReviewerLogins(value: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const pair of (value ?? '').split(',')) {
    const [phone, code] = pair.split(':').map((s) => s.trim());
    if (phone && code && /^\+9647[3-9][0-9]{8}$/.test(phone) && /^[0-9]{6}$/.test(code)) map.set(phone, code);
  }
  return map;
}

export function loadConfig(env: Env = process.env): ServerConfig {
  const production = env.NODE_ENV === 'production';
  const testMode = bool(env.AXIAWAY_TEST_MODE, false);
  if (production && testMode) throw new Error('AXIAWAY_TEST_MODE must not be on in production');

  const port = int(env.PORT, 8787);
  // Checked before the OTP sender so a production start fails on every missing setting that can be fixed now.
  const publicUrl = parsePublicUrl(env.PUBLIC_URL, production, port);

  const databaseUrl = env.DATABASE_URL ?? '';
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const pepper = env.AXIAWAY_PEPPER ?? (testMode ? 'test-pepper-not-secret-test-pepper-0000' : '');
  if (pepper.length < 32) throw new Error('AXIAWAY_PEPPER must be at least 32 characters');

  const otpSender = (env.OTP_SENDER ?? (testMode ? 'test' : 'log')) as OtpSenderKind;
  if (otpSender !== 'test' && otpSender !== 'log') throw new Error(`Unknown OTP_SENDER "${otpSender}"`);
  if (production && otpSender === 'test') throw new Error('OTP_SENDER=test is for tests');
  if (production && otpSender === 'log') {
    // Real providers (WhatsApp, SMS) are added with the founder's accounts (milestone M2).
    throw new Error('No real OTP provider is configured yet: production needs one (docs/BACKEND_PLAN.md §7)');
  }

  return {
    databaseUrl,
    dbPoolMax: int(env.DB_POOL_MAX, 10),
    dbPrepare: bool(env.DB_PREPARE, true),
    port,
    pepper,
    testMode,
    otpSender,
    corsOrigins: (env.CORS_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    reviewerLogins: parseReviewerLogins(env.REVIEWER_LOGINS),
    documentStore: env.DOCUMENT_STORE ?? (testMode ? 'memory' : 'fs:./.data/documents'),
    sessionTtlDays: int(env.SESSION_TTL_DAYS, 60),
    cronSecret: env.CRON_SECRET ?? '',
    trustProxy: bool(env.TRUST_PROXY, false),
    trustProxyHops: positiveInt(env.TRUST_PROXY_HOPS, 1, 'TRUST_PROXY_HOPS'),
    clientIpHeader: (env.CLIENT_IP_HEADER ?? '').trim().toLowerCase(),
    publicUrl,
  };
}
