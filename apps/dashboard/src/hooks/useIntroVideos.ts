import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationId } from '@/hooks/useOrganization';

export interface IntroVideosState {
  enabled: boolean;
  fileNames: string[];
  count: number;
  /** Operator-configured total length of all intro clips, in seconds (0 = unset). */
  durationSeconds: number;
}

const EMPTY: IntroVideosState = { enabled: false, fileNames: [], count: 0, durationSeconds: 0 };

/**
 * Org-level intro video configuration (the unskippable clips that play before
 * every experience). Read from `app_settings` and shared across the dashboard
 * via a single React Query key so per-pod consumers don't each refetch.
 */
export function useIntroVideos(): IntroVideosState {
  const organizationId = useOrganizationId();

  const { data } = useQuery({
    queryKey: ['intro-videos', organizationId],
    enabled: !!organizationId,
    staleTime: 60_000,
    queryFn: async (): Promise<IntroVideosState> => {
      const [{ data: namesData }, { data: enabledData }, { data: durationData }] = await Promise.all([
        supabase
          .from('app_settings')
          .select('value')
          .eq('organization_id', organizationId!)
          .eq('key', 'intro_video_file_names')
          .maybeSingle(),
        supabase
          .from('app_settings')
          .select('value')
          .eq('organization_id', organizationId!)
          .eq('key', 'intro_videos_enabled')
          .maybeSingle(),
        supabase
          .from('app_settings')
          .select('value')
          .eq('organization_id', organizationId!)
          .eq('key', 'intro_videos_duration_seconds')
          .maybeSingle(),
      ]);

      const enabled = enabledData?.value === 'true';
      let fileNames: string[] = [];
      if (namesData?.value) {
        try {
          const parsed = JSON.parse(namesData.value);
          if (Array.isArray(parsed)) {
            fileNames = parsed
              .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
              .map((v) => v.trim())
              .slice(0, 5);
          }
        } catch {
          fileNames = [];
        }
      }

      let durationSeconds = 0;
      if (durationData?.value) {
        const n = Number(durationData.value);
        if (Number.isFinite(n) && n > 0) durationSeconds = Math.round(n);
      }

      return { enabled, fileNames, count: fileNames.length, durationSeconds };
    },
  });

  return data ?? EMPTY;
}
