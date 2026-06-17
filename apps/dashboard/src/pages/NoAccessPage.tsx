import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { PoeticsPodsSvg } from '@/components/PoeticsPodsSvg';
import { Mailbox, ArrowRight } from 'lucide-react';

interface NoAccessPageProps {
  email: string;
  onLogout: () => void;
}

export function NoAccessPage({ email, onLogout }: NoAccessPageProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-md text-center space-y-6">
        <PoeticsPodsSvg className="h-5 mx-auto" />
        <div className="w-12 h-12 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
          <Mailbox className="w-6 h-6 text-primary" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-medium text-foreground">No access yet</h1>
          <p className="text-sm text-muted-foreground">
            Your account ({email}) isn't linked to any organization. If you have an invitation,
            open the link from your invite email. Otherwise, request access and we'll get you set up.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Button asChild>
            <Link to="/request-access">
              Request access<ArrowRight className="w-4 h-4 ml-1" />
            </Link>
          </Button>
          <Button variant="ghost" onClick={onLogout}>Sign out</Button>
        </div>
      </div>
    </div>
  );
}
