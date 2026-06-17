import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationId } from '@/hooks/useOrganization';

export interface FloorDimensions {
  /** Room width in meters */
  widthM: number;
  /** Room length in meters */
  lengthM: number;
}

/** Area (m²) a single pod is assumed to occupy for capacity / scale math. */
export const AREA_PER_POD_M2 = 2.5;

export const DEFAULT_FLOOR_DIMENSIONS: FloorDimensions = { widthM: 8, lengthM: 5 };

const W_KEY = 'floor_width_m';
const L_KEY = 'floor_length_m';

export function useFloorDimensions() {
  const organizationId = useOrganizationId();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['floor-dimensions', organizationId],
    enabled: !!organizationId,
    staleTime: 60_000,
    queryFn: async (): Promise<FloorDimensions> => {
      const { data } = await supabase
        .from('app_settings')
        .select('key, value')
        .eq('organization_id', organizationId!)
        .in('key', [W_KEY, L_KEY]);

      const dims: FloorDimensions = { ...DEFAULT_FLOOR_DIMENSIONS };
      for (const row of data ?? []) {
        const n = parseFloat(row.value);
        if (!isNaN(n) && n > 0) {
          if (row.key === W_KEY) dims.widthM = n;
          if (row.key === L_KEY) dims.lengthM = n;
        }
      }
      return dims;
    },
  });

  const mutation = useMutation({
    mutationFn: async (dims: FloorDimensions) => {
      if (!organizationId) throw new Error('No organization');
      const updates = [
        { key: W_KEY, value: String(dims.widthM) },
        { key: L_KEY, value: String(dims.lengthM) },
      ];
      for (const u of updates) {
        const { data: existing } = await supabase
          .from('app_settings')
          .select('id')
          .eq('organization_id', organizationId)
          .eq('key', u.key)
          .maybeSingle();

        const { error } = existing
          ? await supabase
              .from('app_settings')
              .update({ value: u.value, updated_at: new Date().toISOString() })
              .eq('id', existing.id)
          : await supabase
              .from('app_settings')
              .insert({ key: u.key, value: u.value, organization_id: organizationId });

        if (error) throw error;
      }
    },
    onMutate: (dims) => {
      // Optimistic update so the map reshapes instantly.
      qc.setQueryData(['floor-dimensions', organizationId], dims);
    },
  });

  return {
    dimensions: query.data ?? DEFAULT_FLOOR_DIMENSIONS,
    isLoading: query.isLoading,
    save: mutation.mutate,
    isSaving: mutation.isPending,
  };
}
