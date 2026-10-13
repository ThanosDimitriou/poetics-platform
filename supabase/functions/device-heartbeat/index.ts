/// <reference path="../_shared/edge-runtime.d.ts" />
import { createClient } from 'npm:@supabase/supabase-js@2';
import { authenticateDevice } from '../_shared/device-auth.ts';
import { resolveKiosk } from './kiosk.ts';
import { createHeartbeatHandler } from './handler.ts';
import { createHeartbeatRepository, type HeartbeatDatabase } from './repository.ts';

const database = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
Deno.serve(createHeartbeatHandler({
  authenticate: (request) => authenticateDevice(request, database),
  repository: createHeartbeatRepository(database as unknown as HeartbeatDatabase),
  kiosk: (device, now) => resolveKiosk(database, device.pod_id, device.organization_id, now),
}));
