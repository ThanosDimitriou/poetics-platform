import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationId } from '@/hooks/useOrganization';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Plus, Trash2, Save, Loader2, ChevronUp, ChevronDown, Clapperboard, AlertTriangle, Info } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

const SETTINGS_KEY = 'intro_video_file_names';
const ENABLED_KEY = 'intro_videos_enabled';
const DURATION_KEY = 'intro_videos_duration_seconds';
const MAX_INTROS = 5;
const FILENAME_MAX = 200;
/** Expected convention: lowercase, underscores, optional digits, ends with .mp4 */
const FILENAME_PATTERN = /^[a-z0-9_]+\.mp4$/;

function isLikelyValid(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length > 0 && FILENAME_PATTERN.test(trimmed);
}

export function IntroVideoSettings() {
  const { toast } = useToast();
  const organizationId = useOrganizationId();
  const [videos, setVideos] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = useCallback(async () => {
    if (!organizationId) return;
    setLoading(true);

    const [videosRes, enabledRes, durationRes] = await Promise.all([
      supabase
        .from('app_settings')
        .select('value')
        .eq('organization_id', organizationId)
        .eq('key', SETTINGS_KEY)
        .maybeSingle(),
      supabase
        .from('app_settings')
        .select('value')
        .eq('organization_id', organizationId)
        .eq('key', ENABLED_KEY)
        .maybeSingle(),
      supabase
        .from('app_settings')
        .select('value')
        .eq('organization_id', organizationId)
        .eq('key', DURATION_KEY)
        .maybeSingle(),
    ]);

    let parsed: string[] = [];
    if (videosRes.data?.value) {
      try {
        const json = JSON.parse(videosRes.data.value);
        if (Array.isArray(json)) {
          parsed = json.filter((v): v is string => typeof v === 'string');
        }
      } catch {
        parsed = [];
      }
    }

    setVideos(parsed);
    setEnabled(enabledRes.data?.value === 'true');
    const durNum = Number(durationRes.data?.value);
    setDurationSeconds(Number.isFinite(durNum) && durNum > 0 ? String(Math.round(durNum)) : '');
    setLoading(false);
  }, [organizationId]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const updateVideo = (index: number, value: string) => {
    setVideos((prev) => prev.map((v, i) => (i === index ? value.slice(0, FILENAME_MAX) : v)));
  };

  const addVideo = () => {
    setVideos((prev) => (prev.length >= MAX_INTROS ? prev : [...prev, '']));
  };

  const removeVideo = (index: number) => {
    setVideos((prev) => prev.filter((_, i) => i !== index));
  };

  const move = (index: number, direction: -1 | 1) => {
    setVideos((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleSave = async () => {
    if (!organizationId) return;
    setSaving(true);

    const cleaned = videos.map((v) => v.trim()).filter((v) => v.length > 0);

    const { data: existingVideos } = await supabase
      .from('app_settings')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('key', SETTINGS_KEY)
      .maybeSingle();

    const { data: existingEnabled } = await supabase
      .from('app_settings')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('key', ENABLED_KEY)
      .maybeSingle();

    const { data: existingDuration } = await supabase
      .from('app_settings')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('key', DURATION_KEY)
      .maybeSingle();

    const value = JSON.stringify(cleaned);
    const durNum = Number(durationSeconds);
    const durValue = String(Number.isFinite(durNum) && durNum > 0 ? Math.round(durNum) : 0);

    const videoPromise = existingVideos
      ? supabase
          .from('app_settings')
          .update({ value, updated_at: new Date().toISOString() })
          .eq('id', existingVideos.id)
      : supabase
          .from('app_settings')
          .insert({ key: SETTINGS_KEY, value, organization_id: organizationId });

    const enabledPromise = existingEnabled
      ? supabase
          .from('app_settings')
          .update({ value: String(enabled), updated_at: new Date().toISOString() })
          .eq('id', existingEnabled.id)
      : supabase
          .from('app_settings')
          .insert({ key: ENABLED_KEY, value: String(enabled), organization_id: organizationId });

    const durationPromise = existingDuration
      ? supabase
          .from('app_settings')
          .update({ value: durValue, updated_at: new Date().toISOString() })
          .eq('id', existingDuration.id)
      : supabase
          .from('app_settings')
          .insert({ key: DURATION_KEY, value: durValue, organization_id: organizationId });

    const [videoResult] = await Promise.all([videoPromise, enabledPromise, durationPromise]);
    setSaving(false);

    if (videoResult && videoResult.error) {
      toast({ title: 'Save failed', description: videoResult.error.message, variant: 'destructive' });
      return;
    }

    setVideos(cleaned);
    toast({
      title: 'Settings saved',
      description: !enabled
        ? 'Intro videos are disabled. Experiences will start immediately.'
        : cleaned.length === 0
          ? 'No intro videos configured. Add filenames below to enable playback.'
          : `${cleaned.length} intro video${cleaned.length === 1 ? '' : 's'} will play before every experience.`,
    });
  };

  const validCount = videos.filter((v) => v.trim().length > 0).length;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h2 className="text-lg font-medium flex items-center gap-2">
          <Clapperboard className="w-5 h-5 text-primary" />
          Intro Videos
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          Short, unskippable clips that play automatically before every 360° experience.
          They share the main video's volume.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">Play intro videos before experiences</CardTitle>
              <CardDescription>
                When enabled, short clips auto-play before the main 360° experience.
              </CardDescription>
            </div>
            <Switch
              checked={enabled}
              onCheckedChange={setEnabled}
              aria-label="Toggle intro videos"
            />
          </div>
        </CardHeader>
        {enabled && (
          <CardContent className="space-y-3 pt-0">
          {videos.length === 0 && (
            <p className="text-sm text-muted-foreground py-2">
              No intro videos configured. Experiences start immediately.
            </p>
          )}

          {videos.map((video, index) => {
            const showWarning = video.trim().length > 0 && !isLikelyValid(video);
            return (
              <div key={index} className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => move(index, -1)}
                      disabled={index === 0}
                      className="text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors"
                      aria-label="Move up"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(index, 1)}
                      disabled={index === videos.length - 1}
                      className="text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors"
                      aria-label="Move down"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>
                  <span className="text-xs text-muted-foreground w-4 shrink-0">{index + 1}.</span>
                  <Input
                    value={video}
                    onChange={(e) => updateVideo(index, e.target.value)}
                    placeholder="brand_intro_360.mp4"
                    maxLength={FILENAME_MAX}
                    className="font-mono text-sm"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => removeVideo(index)}
                    aria-label="Remove video"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
                {showWarning && (
                  <p className="flex items-center gap-1.5 text-xs text-amber-500 pl-12">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Unexpected name — use lowercase, underscores, ending in .mp4 (e.g. brand_intro_360.mp4)
                  </p>
                )}
              </div>
            );
          })}

          <Button
            variant="outline"
            size="sm"
            onClick={addVideo}
            disabled={videos.length >= MAX_INTROS}
            className="mt-2"
          >
            <Plus className="w-4 h-4 mr-1" />
            Add video
          </Button>
          {videos.length >= MAX_INTROS && (
            <p className="text-xs text-muted-foreground">Maximum of {MAX_INTROS} intro videos.</p>
          )}

          <div className="space-y-1.5 pt-2 border-t border-border/60 mt-3">
            <label htmlFor="intro-duration" className="text-sm font-medium">
              Total intro length (seconds)
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="intro-duration"
                type="number"
                min={0}
                max={600}
                inputMode="numeric"
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
                placeholder="e.g. 15"
                className="w-32 font-mono text-sm"
              />
              <span className="text-xs text-muted-foreground">seconds</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Combined length of all intro clips. The dashboard uses this to show the
              "Intro playing" status during the pre-roll. Leave blank if unsure.
            </p>
          </div>
        </CardContent>
        )}
      </Card>

      <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
        <Info className="w-4 h-4 mt-0.5 shrink-0" />
        <span>
          Videos must be sideloaded to <code className="font-mono text-xs">/sdcard/PoeticsVideos/</code> on
          each headset. Missing files are skipped automatically on playback.
        </span>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {!enabled
            ? 'Intro videos are disabled'
            : `${validCount} intro video${validCount === 1 ? '' : 's'} configured`}
        </p>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />}
          Save changes
        </Button>
      </div>
    </div>
  );
}
