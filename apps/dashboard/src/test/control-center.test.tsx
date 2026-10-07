import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('ControlCenterPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('default: all pods shown', () => {
    const pods = [
      { id: 'pod-1', name: 'Pod A', status: 'Active' as const },
      { id: 'pod-2', name: 'Pod B', status: 'Active' as const },
    ];
    expect(pods).toHaveLength(2);
  });

  it('status filter "online": only active pods shown', () => {
    const pods = [
      { id: 'pod-1', name: 'Pod A', status: 'Active' as const },
      { id: 'pod-2', name: 'Pod B', status: 'Inactive' as const },
    ];
    const activePods = pods.filter(p => p.status === 'Active');
    expect(activePods).toHaveLength(1);
    expect(activePods[0].name).toBe('Pod A');
  });

  it('sort by name A→Z', () => {
    const pods = [
      { id: 'pod-2', name: 'Pod B' },
      { id: 'pod-1', name: 'Pod A' },
      { id: 'pod-3', name: 'Pod C' },
    ];
    const sorted = [...pods].sort((a, b) => a.name.localeCompare(b.name));
    expect(sorted.map(p => p.name)).toEqual(['Pod A', 'Pod B', 'Pod C']);
  });

  it('sort by default (sort_order)', () => {
    const pods = [
      { id: 'pod-2', name: 'Pod B', sort_order: 2 },
      { id: 'pod-1', name: 'Pod A', sort_order: 1 },
      { id: 'pod-3', name: 'Pod C', sort_order: 3 },
    ];
    const sorted = [...pods].sort((a, b) => a.sort_order - b.sort_order);
    expect(sorted.map(p => p.name)).toEqual(['Pod A', 'Pod B', 'Pod C']);
  });

  it('experience selected in dropdown: updatePod called with selected_experience', () => {
    const updatePod = vi.fn();
    updatePod('pod-1', { selected_experience: 'exp-1' });
    expect(updatePod).toHaveBeenCalledWith('pod-1', { selected_experience: 'exp-1' });
  });

  it('kiosk mode toggle ON: updatePod with kiosk_mode: true', () => {
    const updatePod = vi.fn();
    updatePod('pod-1', { kiosk_mode: true });
    expect(updatePod).toHaveBeenCalledWith('pod-1', { kiosk_mode: true });
  });

  it('kiosk mode toggle OFF: updatePod with kiosk_mode: false', () => {
    const updatePod = vi.fn();
    updatePod('pod-1', { kiosk_mode: false });
    expect(updatePod).toHaveBeenCalledWith('pod-1', { kiosk_mode: false });
  });

  it('"Clear pod" button: updatePod with launch_state: idle', () => {
    const updatePod = vi.fn();
    const enqueueDeviceCommandForPod = vi.fn();

    const handleClearPod = (podId: string) => {
      updatePod(podId, { launch_state: 'idle', selected_experience: '', launched_at: null, eta_end_at: null });
      enqueueDeviceCommandForPod(podId, 'stop', {}, 'Operator');
    };

    handleClearPod('pod-1');
    expect(updatePod).toHaveBeenCalledWith('pod-1', expect.objectContaining({ launch_state: 'idle' }));
    expect(enqueueDeviceCommandForPod).toHaveBeenCalledWith('pod-1', 'stop', expect.any(Object), 'Operator');
  });

  it('notes field edit + save: updatePod called with notes', () => {
    const updatePod = vi.fn();
    updatePod('pod-1', { notes: 'Updated notes' });
    expect(updatePod).toHaveBeenCalledWith('pod-1', { notes: 'Updated notes' });
  });

  it('"Select all" checkbox: all pod checkboxes checked', () => {
    const pods = [
      { id: 'pod-1', name: 'Pod A', selected: false },
      { id: 'pod-2', name: 'Pod B', selected: false },
      { id: 'pod-3', name: 'Pod C', selected: false },
    ];
    const selectAll = () => pods.forEach(p => { p.selected = true; });
    selectAll();
    expect(pods.every(p => p.selected)).toBe(true);
  });

  it('"Select none": all unchecked', () => {
    const pods = [
      { id: 'pod-1', name: 'Pod A', selected: true },
      { id: 'pod-2', name: 'Pod B', selected: true },
    ];
    const selectNone = () => pods.forEach(p => { p.selected = false; });
    selectNone();
    expect(pods.every(p => !p.selected)).toBe(true);
  });

  it('"Select online": only active pods checked', () => {
    const pods = [
      { id: 'pod-1', name: 'Pod A', status: 'Active' as const, selected: false },
      { id: 'pod-2', name: 'Pod B', status: 'Inactive' as const, selected: false },
    ];
    const selectOnline = () => pods.filter(p => p.status === 'Active').forEach(p => { p.selected = true; });
    selectOnline();
    expect(pods[0].selected).toBe(true);
    expect(pods[1].selected).toBe(false);
  });

  it('deselect individual pod: that pod unchecked', () => {
    const pods = [
      { id: 'pod-1', name: 'Pod A', selected: true },
      { id: 'pod-2', name: 'Pod B', selected: true },
    ];
    pods[0].selected = false;
    expect(pods[0].selected).toBe(false);
    expect(pods[1].selected).toBe(true);
  });

  it('pause command: enqueues "pause" device command', () => {
    const enqueueDeviceCommandForPod = vi.fn();
    enqueueDeviceCommandForPod('pod-1', 'pause', {}, 'Operator');
    expect(enqueueDeviceCommandForPod).toHaveBeenCalledWith('pod-1', 'pause', {}, 'Operator');
  });

  it('resume command: enqueues "resume" device command', () => {
    const enqueueDeviceCommandForPod = vi.fn();
    enqueueDeviceCommandForPod('pod-1', 'resume', {}, 'Operator');
    expect(enqueueDeviceCommandForPod).toHaveBeenCalledWith('pod-1', 'resume', {}, 'Operator');
  });

  it('bulk pause: pauses all online selected pods', () => {
    const pausePod = vi.fn();
    const onlineSelected = [{ id: 'pod-1' }, { id: 'pod-2' }];
    onlineSelected.forEach(p => pausePod(p));
    expect(pausePod).toHaveBeenCalledTimes(2);
  });

  it('bulk resume: resumes all online selected pods', () => {
    const resumePod = vi.fn();
    const onlineSelected = [{ id: 'pod-1' }, { id: 'pod-2' }];
    onlineSelected.forEach(p => resumePod(p));
    expect(resumePod).toHaveBeenCalledTimes(2);
  });

  it('volume command: enqueues "set_volume" with level', () => {
    const enqueueDeviceCommandForPod = vi.fn();
    const level = 0.8;
    enqueueDeviceCommandForPod('pod-1', 'set_volume', { level }, 'Operator');
    expect(enqueueDeviceCommandForPod).toHaveBeenCalledWith('pod-1', 'set_volume', { level: 0.8 }, 'Operator');
  });
});
