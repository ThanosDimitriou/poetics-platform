import { Card } from '@/components/ui/card';
import { PodOverview } from '@/components/pods/PodOverview';
import { ChannelStatusBadge } from '@/components/realtime/ChannelStatusBadge';
import { useOrganizationId } from '@/app/organization-context';
import { usePodLiveChannel } from '@/hooks/usePodLiveChannel';

export function PodControlPage() {
  const { organizationId } = useOrganizationId();
  const live = usePodLiveChannel(organizationId);

  return (
    <div className="space-y-4">
      <PodOverview />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-stone-400">Channel contract</p>
            <h2 className="mt-2 text-xl font-semibold">Private pod topic</h2>
            <p className="mt-2 text-sm text-stone-300">
              Topic: <span className="font-mono">pods:{organizationId || '{organization_id}'}</span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <ChannelStatusBadge status={live.status} />
            <button
              type="button"
              onClick={live.reconnect}
              className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-stone-100"
            >
              Reconnect
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}