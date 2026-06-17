import { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Volume2, Bell, AlertTriangle } from 'lucide-react';

const SOUND_PREFS_KEY = 'poetics_notification_prefs';

interface NotificationPrefs {
  soundEnabled: boolean;
  errorAlerts: boolean;
  setupAlerts: boolean;
}

const defaultPrefs: NotificationPrefs = {
  soundEnabled: true,
  errorAlerts: true,
  setupAlerts: true,
};

export function NotificationSettings() {
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => {
    try {
      const stored = localStorage.getItem(SOUND_PREFS_KEY);
      return stored ? { ...defaultPrefs, ...JSON.parse(stored) } : defaultPrefs;
    } catch {
      return defaultPrefs;
    }
  });

  useEffect(() => {
    localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify(prefs));
  }, [prefs]);

  const toggle = (key: keyof NotificationPrefs) => {
    setPrefs(prev => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Notifications & Alerts</h2>
        <p className="text-sm text-muted-foreground mt-1">Configure sound and notification preferences for this device</p>
      </div>

      <Card className="border-border">
        <CardContent className="pt-6 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Volume2 className="w-5 h-5 text-primary" />
              <div>
                <Label className="text-sm font-semibold">Sound Alerts</Label>
                <p className="text-xs text-muted-foreground">Play audio alerts for important events</p>
              </div>
            </div>
            <Switch checked={prefs.soundEnabled} onCheckedChange={() => toggle('soundEnabled')} />
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-destructive" />
              <div>
                <Label className="text-sm font-semibold">Pod Error Alerts</Label>
                <p className="text-xs text-muted-foreground">Alert when a pod enters error state</p>
              </div>
            </div>
            <Switch checked={prefs.errorAlerts} onCheckedChange={() => toggle('errorAlerts')} disabled={!prefs.soundEnabled} />
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Bell className="w-5 h-5 text-primary" />
              <div>
                <Label className="text-sm font-semibold">Setup Request Alerts</Label>
                <p className="text-xs text-muted-foreground">Alert when a new setup request is received</p>
              </div>
            </div>
            <Switch checked={prefs.setupAlerts} onCheckedChange={() => toggle('setupAlerts')} disabled={!prefs.soundEnabled} />
          </div>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">These preferences are stored locally on this device only.</p>
    </div>
  );
}
