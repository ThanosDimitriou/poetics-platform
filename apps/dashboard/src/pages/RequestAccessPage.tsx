import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { PoeticsPodsSvg } from '@/components/PoeticsPodsSvg';
import { Loader2, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  // Handle Supabase PostgrestError and other plain objects with a message property
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as Record<string, unknown>).message;
    if (typeof msg === 'string' && msg) return msg;
  }

  return fallback;
}

export default function RequestAccessPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [orgName, setOrgName] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !email.trim()) {
      setError('Name and email are required.');
      return;
    }
    setLoading(true);
    try {
      const { error: fnErr } = await supabase.functions.invoke('submit-access-request', {
        body: {
          full_name: fullName.trim().slice(0, 120),
          email: email.trim().toLowerCase().slice(0, 255),
          requested_org_name: orgName.trim().slice(0, 120) || null,
          message: message.trim().slice(0, 1000) || null,
        },
      });
      if (fnErr) throw fnErr;
      setSuccess(true);
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Could not submit request. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <div className="w-full max-w-md text-center space-y-6">
          <PoeticsPodsSvg className="h-5 mx-auto" />
          <div className="w-12 h-12 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-primary" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-medium text-foreground">Request received</h1>
            <p className="text-sm text-muted-foreground">
              Thanks, {fullName.split(' ')[0]}. We'll review your request and get back to you at <strong>{email}</strong>.
            </p>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link to="/"><ArrowLeft className="w-4 h-4 mr-2" />Back to home</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-3">
          <PoeticsPodsSvg className="h-5 mx-auto" />
          <h1 className="text-xl font-medium text-foreground">Request access</h1>
          <p className="text-sm text-muted-foreground">
            Poetics Pods is invite-only. Tell us a bit about yourself and we'll be in touch.
          </p>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 bg-destructive/10 text-destructive rounded-md text-sm">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Your name</Label>
            <Input id="name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={255} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org">Venue / organization (optional)</Label>
            <Input id="org" value={orgName} onChange={(e) => setOrgName(e.target.value)} maxLength={120} placeholder="e.g. Acme VR Lounge" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="message">Tell us about your venue (optional)</Label>
            <Textarea id="message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} rows={4} placeholder="How many pods, where you operate, anything else useful." />
          </div>
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit request'}
          </Button>
        </form>

        <div className="text-center">
          <Button asChild variant="ghost" size="sm">
            <Link to="/"><ArrowLeft className="w-4 h-4 mr-2" />Back to home</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
