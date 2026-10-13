import { describe, expect, it } from 'vitest';
import { localRealtimeConfig } from './helpers/local-realtime-config';

const credentials = {
  TEST_REALTIME_ANON_KEY: 'local-anon-key',
  TEST_REALTIME_EMAIL: 'operator@example.test',
  TEST_REALTIME_PASSWORD: 'local-test-password',
};

describe('local realtime probe opt-in', () => {
  it('stays disabled with credentials and cloud app configuration present', () => {
    expect(localRealtimeConfig({
      ...credentials,
      VITE_SUPABASE_URL: 'https://dwgifesmojknuwjgdxgc.supabase.co',
      SUPABASE_URL: 'https://cloud.supabase.co',
      TEST_REALTIME_URL: 'https://cloud.supabase.co',
    })).toBeNull();
  });

  it('uses loopback by default when explicitly enabled, ignoring app configuration', () => {
    expect(localRealtimeConfig({
      ...credentials,
      TEST_REALTIME_LOCAL: '1',
      VITE_SUPABASE_URL: 'https://cloud.supabase.co',
    })).toMatchObject({ url: 'http://127.0.0.1:54321/', anonKey: 'local-anon-key' });
  });

  it.each(['http://127.0.0.1:54321', 'http://localhost:54321', 'http://[::1]:54321'])(
    'accepts an explicit loopback endpoint: %s', url => {
      expect(localRealtimeConfig({ ...credentials, TEST_REALTIME_LOCAL: '1', TEST_REALTIME_URL: url })?.url).toBe(`${url}/`);
    },
  );

  it.each([
    'https://dwgifesmojknuwjgdxgc.supabase.co',
    'https://other-project.supabase.co',
    'http://localhost.example.com',
    'http://127.0.0.1@cloud.supabase.co',
    'http://192.168.1.2:54321',
    'ftp://127.0.0.1',
  ])('rejects non-loopback endpoints even when explicitly enabled: %s', url => {
    expect(() => localRealtimeConfig({ ...credentials, TEST_REALTIME_LOCAL: '1', TEST_REALTIME_URL: url })).toThrow(/loopback/);
  });

  it('requires dedicated local credentials rather than falling back to app keys', () => {
    expect(() => localRealtimeConfig({
      TEST_REALTIME_LOCAL: '1', VITE_SUPABASE_PUBLISHABLE_KEY: 'app-key',
    })).toThrow(/TEST_REALTIME_ANON_KEY/);
  });
});
