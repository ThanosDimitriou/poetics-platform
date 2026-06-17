import { useMemo, useState } from 'react';
import { Card } from '@/components/ui/card';
import { useOrganizationId } from '@/app/organization-context';
import { usePods } from '@/hooks/usePods';
import { useSetupRequests } from '@/hooks/useSetupRequests';

export function SetupRequestsPage() {
  const { displayName, operatorMode, organizationId } = useOrganizationId();
  const { pods, isLoading: podsLoading } = usePods(organizationId);
  const { acknowledgeRequest, cancelRequest, completeRequest, createRequest, isLoading, pendingCount, requests } =
    useSetupRequests(organizationId);
  const [selectedPodId, setSelectedPodId] = useState('');
  const [guestName, setGuestName] = useState('');
  const [experience, setExperience] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const podNames = useMemo(() => new Map(pods.map((pod) => [pod.id, pod.name])), [pods]);

  async function handleCreateRequest() {
    if (!selectedPodId || !guestName.trim()) {
      setError('Pod and guest name are required.');
      return;
    }

    setError(null);
    setPendingId('create');
    try {
      await createRequest({
        podId: selectedPodId,
        guestName,
        experience,
        notes,
        requestedBy: displayName ?? 'operator'
      });
      setGuestName('');
      setExperience('');
      setNotes('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to create setup request.');
    } finally {
      setPendingId(null);
    }
  }

  async function handleAction(action: 'ack' | 'complete' | 'cancel', requestId: string) {
    setError(null);
    setPendingId(`${action}:${requestId}`);
    try {
      if (action === 'ack') {
        await acknowledgeRequest(requestId, displayName ?? 'operator');
      } else if (action === 'complete') {
        await completeRequest(requestId, displayName ?? 'operator');
      } else {
        await cancelRequest(requestId);
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to update setup request.');
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <p className="text-xs uppercase tracking-[0.3em] text-amber-300/70">Setup queue</p>
        <h2 className="mt-2 text-xl font-semibold">Station requests</h2>
        <p className="mt-2 text-sm text-stone-300">
          {pendingCount} pending request{pendingCount === 1 ? '' : 's'} · operator mode {operatorMode ?? 'unresolved'}
        </p>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[0.95fr_1.05fr]">
        <Card>
          <h3 className="text-lg font-medium text-stone-50">Create setup request</h3>
          <div className="mt-4 space-y-4">
            <label className="block text-sm text-stone-200">
              Pod
              <select
                value={selectedPodId}
                onChange={(event) => setSelectedPodId(event.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-stone-50 outline-none"
              >
                <option value="">Select pod</option>
                {pods.map((pod) => (
                  <option key={pod.id} value={pod.id}>
                    {pod.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm text-stone-200">
              Guest name
              <input
                value={guestName}
                onChange={(event) => setGuestName(event.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-stone-50 outline-none"
                placeholder="Guest name"
              />
            </label>
            <label className="block text-sm text-stone-200">
              Experience
              <input
                value={experience}
                onChange={(event) => setExperience(event.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-stone-50 outline-none"
                placeholder="Optional experience name"
              />
            </label>
            <label className="block text-sm text-stone-200">
              Notes
              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                className="mt-2 min-h-28 w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-stone-50 outline-none"
                placeholder="Special instructions"
              />
            </label>
            {error ? <p className="text-sm text-rose-300">{error}</p> : null}
            <button
              type="button"
              disabled={podsLoading || pendingId === 'create'}
              onClick={() => void handleCreateRequest()}
              className="rounded-full bg-amber-400 px-5 py-2 text-sm font-medium text-stone-950 disabled:opacity-40"
            >
              {pendingId === 'create' ? 'Sending...' : 'Send request'}
            </button>
          </div>
        </Card>

        <Card>
          <h3 className="text-lg font-medium text-stone-50">Active requests</h3>
          {isLoading ? <p className="mt-4 text-sm text-stone-400">Loading setup requests...</p> : null}
          {!isLoading && requests.length === 0 ? <p className="mt-4 text-sm text-stone-400">No active setup requests.</p> : null}
          <div className="mt-4 space-y-3">
            {requests.map((request) => {
              const podName = podNames.get(request.pod_id) ?? 'Unknown pod';
              return (
                <div key={request.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-stone-50">{request.guest_name}</p>
                      <p className="mt-1 text-sm text-stone-300">{podName}</p>
                      <p className="mt-1 text-xs uppercase tracking-[0.24em] text-stone-400">{request.status}</p>
                      {request.experience ? <p className="mt-2 text-sm text-stone-300">Experience: {request.experience}</p> : null}
                      {request.notes ? <p className="mt-2 text-sm text-stone-400">{request.notes}</p> : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {request.status === 'pending' ? (
                        <button
                          type="button"
                          onClick={() => void handleAction('ack', request.id)}
                          disabled={pendingId === `ack:${request.id}`}
                          className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-stone-100 disabled:opacity-40"
                        >
                          Acknowledge
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void handleAction('complete', request.id)}
                        disabled={pendingId === `complete:${request.id}`}
                        className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-4 py-2 text-sm text-emerald-100 disabled:opacity-40"
                      >
                        Complete
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction('cancel', request.id)}
                        disabled={pendingId === `cancel:${request.id}`}
                        className="rounded-full border border-rose-400/20 bg-rose-400/10 px-4 py-2 text-sm text-rose-100 disabled:opacity-40"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}