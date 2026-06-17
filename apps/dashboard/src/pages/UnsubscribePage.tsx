import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Loader2, CheckCircle, XCircle, MailX } from 'lucide-react';

type Status = 'loading' | 'valid' | 'already' | 'invalid' | 'success' | 'error';

export default function UnsubscribePage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [status, setStatus] = useState<Status>('loading');
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (!token) {
      setStatus('invalid');
      return;
    }

    const validate = async () => {
      try {
        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
        const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
        const res = await fetch(
          `${supabaseUrl}/functions/v1/handle-email-unsubscribe?token=${encodeURIComponent(token)}`,
          { headers: { apikey: anonKey } }
        );
        const data = await res.json();
        if (res.ok && data.valid) {
          setStatus('valid');
        } else if (data.reason === 'already_unsubscribed') {
          setStatus('already');
        } else {
          setStatus('invalid');
        }
      } catch {
        setStatus('invalid');
      }
    };

    validate();
  }, [token]);

  const handleUnsubscribe = async () => {
    if (!token) return;
    setProcessing(true);
    try {
      const { data, error } = await supabase.functions.invoke('handle-email-unsubscribe', {
        body: { token },
      });
      if (error) throw error;
      setStatus(data?.success ? 'success' : 'error');
    } catch {
      setStatus('error');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center space-y-6">
        {status === 'loading' && (
          <>
            <Loader2 className="w-10 h-10 animate-spin text-muted-foreground mx-auto" />
            <p className="text-muted-foreground">Validating your request…</p>
          </>
        )}

        {status === 'valid' && (
          <>
            <MailX className="w-12 h-12 text-muted-foreground mx-auto" />
            <h1 className="text-xl font-semibold text-foreground">Unsubscribe from emails</h1>
            <p className="text-sm text-muted-foreground">
              Click the button below to stop receiving emails from us.
            </p>
            <Button onClick={handleUnsubscribe} disabled={processing} className="w-full">
              {processing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              Confirm Unsubscribe
            </Button>
          </>
        )}

        {status === 'success' && (
          <>
            <CheckCircle className="w-12 h-12 text-green-500 mx-auto" />
            <h1 className="text-xl font-semibold text-foreground">You've been unsubscribed</h1>
            <p className="text-sm text-muted-foreground">
              You will no longer receive emails from us.
            </p>
          </>
        )}

        {status === 'already' && (
          <>
            <CheckCircle className="w-12 h-12 text-muted-foreground mx-auto" />
            <h1 className="text-xl font-semibold text-foreground">Already unsubscribed</h1>
            <p className="text-sm text-muted-foreground">
              This email address has already been unsubscribed.
            </p>
          </>
        )}

        {(status === 'invalid' || status === 'error') && (
          <>
            <XCircle className="w-12 h-12 text-destructive mx-auto" />
            <h1 className="text-xl font-semibold text-foreground">
              {status === 'invalid' ? 'Invalid link' : 'Something went wrong'}
            </h1>
            <p className="text-sm text-muted-foreground">
              {status === 'invalid'
                ? 'This unsubscribe link is invalid or has expired.'
                : 'Please try again later.'}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
