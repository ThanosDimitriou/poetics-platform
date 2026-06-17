import type { PodLiveStatus } from '@/hooks/usePodLiveChannel';

const statusStyles: Record<PodLiveStatus, string> = {
  idle: 'border-white/10 text-stone-300',
  connecting: 'border-amber-400/40 text-amber-200',
  connected: 'border-emerald-400/50 text-emerald-200',
  error: 'border-rose-400/50 text-rose-200'
};

export function ChannelStatusBadge({ status }: { status: PodLiveStatus }) {
  return <span className={`rounded-full border px-3 py-1 text-xs ${statusStyles[status]}`}>{status}</span>;
}