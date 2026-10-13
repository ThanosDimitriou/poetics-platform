/** The live probe must never inherit the application's cloud URL or .env. */
export function localRealtimeConfig(env: Record<string, string | undefined>) {
  if (env.TEST_REALTIME_LOCAL !== '1') return null;

  const url = new URL(env.TEST_REALTIME_URL || 'http://127.0.0.1:54321');
  if (!['http:', 'https:'].includes(url.protocol)
    || !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
    || url.username || url.password) {
    throw new Error('TEST_REALTIME_URL must be an HTTP(S) loopback URL; cloud realtime tests are forbidden');
  }

  const anonKey = env.TEST_REALTIME_ANON_KEY;
  const email = env.TEST_REALTIME_EMAIL;
  const password = env.TEST_REALTIME_PASSWORD;
  if (!anonKey || !email || !password) {
    throw new Error('Local realtime tests require TEST_REALTIME_ANON_KEY, TEST_REALTIME_EMAIL and TEST_REALTIME_PASSWORD');
  }

  return { url: url.toString(), anonKey, email, password, orgId: env.TEST_REALTIME_ORG_ID };
}
