import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { OperatorMode } from '@/types/pod';
import { PoeticsPodsSvg } from '@/components/PoeticsPodsSvg';

interface ModeSelectPageProps {
  operatorName: string;
  onSelectMode: (mode: OperatorMode) => void;
  allowedRole: string;
}

export function ModeSelectPage({ operatorName, onSelectMode, allowedRole }: ModeSelectPageProps) {
  // Auto-select mode based on role — no user choice
  useEffect(() => {
    const mode: OperatorMode = allowedRole === 'central' ? 'central' : 'station';
    onSelectMode(mode);
  }, [allowedRole, onSelectMode]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="text-center space-y-4">
        <PoeticsPodsSvg className="h-10 sm:h-12 mx-auto" />
        <p className="text-sm text-muted-foreground">Welcome, {operatorName}</p>
        <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto" />
      </div>
    </div>
  );
}
