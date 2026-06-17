import { DeviceTable } from '@/components/devices/DeviceTable';
import { useOrganizationId } from '@/app/organization-context';
import { usePodDevices } from '@/hooks/usePodDevices';
import { usePodLiveChannel } from '@/hooks/usePodLiveChannel';
import { Card } from '@/components/ui/card';

export function DevicePage() {
  const { canManageDevices, organizationId } = useOrganizationId();
  const live = usePodLiveChannel(organizationId);
  const { devices, isLoading } = usePodDevices(organizationId, live.telemetry);

  if (!canManageDevices) {
    return <Card>Device management is limited to admin and super admin roles.</Card>;
  }

  return <DeviceTable devices={devices} isLoading={isLoading} />;
}