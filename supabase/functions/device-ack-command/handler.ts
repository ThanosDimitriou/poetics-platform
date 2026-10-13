import { errorResponse, jsonResponse, optionsResponse } from '../_shared/cors.ts';

export interface AckIdentity { id: string; organization_id: string }
export interface CommandRecord { id: string; status: string }
export interface AckRepository {
  find(commandId: string, device: AckIdentity): Promise<CommandRecord | null>;
  complete(commandId: string, device: AckIdentity, expectedStatus: string, patch: {
    status: string; acked_at: string | null; failed_at: string | null; error: string | null;
  }): Promise<boolean>;
}
const terminal = (row: CommandRecord | null) => row?.status === 'ack' || row?.status === 'failed';

export function createAckHandler(authenticate: (request: Request) => Promise<AckIdentity | null>, repository: AckRepository) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') return optionsResponse();
    if (request.method !== 'POST') return errorResponse('Method not allowed', 405);
    try {
      const device = await authenticate(request);
      if (!device?.organization_id) return errorResponse('Unauthorized', 401);
      const body = await request.json().catch(() => null);
      const commandId = typeof body?.command_id === 'string' ? body.command_id.trim() : '';
      if (!commandId) return errorResponse('Missing command_id', 400);
      const status = body?.status ?? body?.result;
      if (status !== 'ack' && status !== 'failed') return errorResponse('status must be ack or failed', 400);
      const existing = await repository.find(commandId, device);
      if (!existing) return errorResponse('Command not found', 404);
      if (terminal(existing)) return jsonResponse({ ok: true, idempotent: true });
      const now = new Date().toISOString();
      const changed = await repository.complete(commandId, device, existing.status, {
        status, acked_at: status === 'ack' ? now : null, failed_at: status === 'failed' ? now : null,
        error: status === 'failed' ? String(body?.error ?? '').slice(0, 500) || null : null,
      });
      if (!changed) {
        if (terminal(await repository.find(commandId, device))) return jsonResponse({ ok: true, idempotent: true });
        return errorResponse('Command changed while acknowledging; retry', 409);
      }
      return jsonResponse({ ok: true });
    } catch {
      return errorResponse('Unable to acknowledge command; retry', 503);
    }
  };
}
