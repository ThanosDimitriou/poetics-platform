import { createAckHandler, type AckRepository, type CommandRecord } from './handler.ts';
const identity = { id: 'device-a', organization_id: 'org-a' };
const request = (status = 'ack') => new Request('http://127.0.0.1/ack', { method: 'POST', body: JSON.stringify({ command_id: 'command-a', status }) });
function assert(value: unknown, message = 'Assertion failed'): asserts value { if (!value) throw new Error(message); }

Deno.test('acknowledgement is scoped to authenticated device AND organization', async () => {
  const handler = createAckHandler(() => Promise.resolve(identity), {
    find: (_id, device) => { assert(device.id === 'device-a' && device.organization_id === 'org-a'); return Promise.resolve(null); },
    complete: () => Promise.reject(new Error('A foreign/missing command must never be updated')),
  });
  assert((await handler(request())).status === 404);
});
Deno.test('failed command remains failed on duplicate successful acknowledgement', async () => {
  const handler = createAckHandler(() => Promise.resolve(identity), {
    find: () => Promise.resolve({ id: 'command-a', status: 'failed' }),
    complete: () => Promise.reject(new Error('Terminal status is immutable')),
  });
  const response = await handler(request());
  assert(response.status === 200 && (await response.json()).idempotent);
});
Deno.test('concurrent ack preserves the first persisted terminal outcome', async () => {
  let row: CommandRecord = { id: 'command-a', status: 'queued' };
  const repository: AckRepository = {
    find: () => Promise.resolve({ ...row }),
    complete: (_id, device, expectedStatus) => {
      assert(device.organization_id === identity.organization_id && expectedStatus === 'queued');
      row = { ...row, status: 'failed' }; // Another request wins before CAS.
      return Promise.resolve(false);
    },
  };
  const response = await createAckHandler(() => Promise.resolve(identity), repository)(request());
  assert(response.status === 200 && (await response.json()).idempotent);
  assert(row.status === 'failed');
});
Deno.test('database failures are retryable and never reported as acknowledged', async () => {
  const response = await createAckHandler(() => Promise.resolve(identity), {
    find: () => Promise.reject(new Error('Unavailable')), complete: () => Promise.resolve(false),
  })(request());
  assert(response.status === 503);
});
Deno.test('unauthenticated and invalid status requests fail before mutation', async () => {
  const repository: AckRepository = { find: () => Promise.reject(new Error('Must not query')), complete: () => Promise.resolve(false) };
  assert((await createAckHandler(() => Promise.resolve(null), repository)(request())).status === 401);
  assert((await createAckHandler(() => Promise.resolve(identity), repository)(request('queued'))).status === 400);
});
