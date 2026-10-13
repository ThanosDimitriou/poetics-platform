import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { broadcastDeviceCommand, usePodLiveChannel } from '@/hooks/usePodLiveChannel';

const mocks = vi.hoisted(() => ({ send: vi.fn().mockResolvedValue('ok') }));
vi.mock('@/hooks/useOrganization', () => ({ useOrganizationId: () => 'org-a' }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'local-token' } } }), onAuthStateChange: vi.fn() },
  realtime: { setAuth: () => Promise.resolve() }, removeChannel: () => Promise.resolve(),
  channel: () => {
    const channel = { on: () => channel, send: mocks.send, presenceState: () => ({}),
      subscribe: (callback: (status: string) => void) => { callback('SUBSCRIBED'); return channel; } };
    return channel;
  },
} }));

it('sends a durable polling reference while withholding private command payloads from shared-topic readers', async () => {
  const hook = renderHook(() => usePodLiveChannel(true));
  await waitFor(() => expect(hook.result.current.status).toBe('connected'));
  await act(async () => { await broadcastDeviceCommand('device-a', 'command-a', 'launch', {
    guest_name: 'Private Guest', video_file_name: 'PrivateVideo.mp4', intro_video_file_names: ['PrivateIntro.mp4'],
  }); });
  const message = mocks.send.mock.calls[0][0];
  expect(message.event).toBe('command_hint');
  expect(mocks.send.mock.calls.every(([sent]) => sent.event !== 'command')).toBe(true);
  expect(message.payload).toMatchObject({ id: 'command-a', device_id: 'device-a', command: 'launch', payload: {} });
  expect(JSON.stringify(message)).not.toContain('Private');
  mocks.send.mockResolvedValueOnce('timed out');
  await expect(broadcastDeviceCommand('device-a', 'command-b', 'pause', {})).resolves.toBe(false);
  hook.unmount();
});
