import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationId } from '@/hooks/useOrganization';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Plus, Trash2, GripVertical, Save, Loader2, ChevronDown, ChevronUp } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface ConsentSection {
  title: string;
  body: string;
}

export function ConsentEditor() {
  const { toast } = useToast();
  const organizationId = useOrganizationId();
  const [sections, setSections] = useState<ConsentSection[]>([]);
  const [adultLabel, setAdultLabel] = useState('');
  const [minorLabel, setMinorLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = useCallback(async () => {
    if (!organizationId) {
      return;
    }

    setLoading(true);
    setSections([]);
    setAdultLabel('');
    setMinorLabel('');
    const { data } = await supabase
      .from('app_settings')
      .select('key, value')
      .eq('organization_id', organizationId!)
      .in('key', ['consent_sections', 'consent_adult_label', 'consent_minor_label']);

    if (data) {
      for (const row of data) {
        if (row.key === 'consent_sections') {
          try {
            setSections(JSON.parse(row.value));
          } catch {
            setSections([]);
          }
        } else if (row.key === 'consent_adult_label') {
          setAdultLabel(row.value);
        } else if (row.key === 'consent_minor_label') {
          setMinorLabel(row.value);
        }
      }
    }
    setLoading(false);
  }, [organizationId]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    if (!organizationId) return;
    setSaving(true);
    const updates = [
      { key: 'consent_sections', value: JSON.stringify(sections) },
      { key: 'consent_adult_label', value: adultLabel },
      { key: 'consent_minor_label', value: minorLabel },
    ];

    for (const u of updates) {
      // Try update first; insert if no row exists for this org+key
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

      if (error) {
        toast({ title: 'Error saving', description: error.message, variant: 'destructive' });
        setSaving(false);
        return;
      }
    }
    toast({ title: 'Consent text saved' });
    setSaving(false);
  };


  const updateSection = (index: number, field: keyof ConsentSection, value: string) => {
    setSections(prev => prev.map((s, i) => i === index ? { ...s, [field]: value } : s));
  };

  const addSection = () => {
    setSections(prev => [...prev, { title: '', body: '' }]);
  };

  const removeSection = (index: number) => {
    setSections(prev => prev.filter((_, i) => i !== index));
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= sections.length) return;
    setSections(prev => {
      const arr = [...prev];
      [arr[index], arr[newIndex]] = [arr[newIndex], arr[index]];
      return arr;
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Consent & Liability</h2>
          <p className="text-sm text-muted-foreground mt-1">Edit the consent text shown to visitors during booking</p>
        </div>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
          Save
        </Button>
      </div>

      <div className="space-y-4">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Sections</h3>
        {sections.map((section, i) => (
          <Card key={i} className="border-border">
            <CardContent className="pt-4 space-y-3">
              <div className="flex items-center gap-2">
                <div className="flex flex-col gap-0.5">
                  <button onClick={() => moveSection(i, -1)} disabled={i === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-30">
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <button onClick={() => moveSection(i, 1)} disabled={i === sections.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-30">
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>
                <Input
                  value={section.title}
                  onChange={(e) => updateSection(i, 'title', e.target.value)}
                  placeholder="Section title"
                  className="font-semibold"
                />
                <Button variant="ghost" size="icon" onClick={() => removeSection(i)} className="text-destructive hover:text-destructive shrink-0">
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
              <Textarea
                value={section.body}
                onChange={(e) => updateSection(i, 'body', e.target.value)}
                placeholder="Section content..."
                rows={4}
                className="text-sm"
              />
            </CardContent>
          </Card>
        ))}
        <Button variant="outline" onClick={addSection} className="w-full">
          <Plus className="w-4 h-4 mr-2" /> Add Section
        </Button>
      </div>

      <div className="space-y-4">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Checkbox Labels</h3>
        <div className="space-y-2">
          <label className="text-sm font-medium">Adult agreement text</label>
          <Textarea value={adultLabel} onChange={(e) => setAdultLabel(e.target.value)} rows={2} className="text-sm" />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium">Minor / Guardian agreement text</label>
          <Textarea value={minorLabel} onChange={(e) => setMinorLabel(e.target.value)} rows={2} className="text-sm" />
        </div>
      </div>
    </div>
  );
}
