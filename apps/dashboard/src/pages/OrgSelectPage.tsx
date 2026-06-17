import { PoeticsPodsSvg } from '@/components/PoeticsPodsSvg';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Building2 } from 'lucide-react';
import type { AppRole } from '@/hooks/useAuth';

interface OrgMembership {
  organization_id: string;
  organization_name: string;
  role: AppRole;
  display_name: string | null;
}

interface OrgSelectPageProps {
  memberships: OrgMembership[];
  onSelect: (orgId: string) => void;
  operatorName: string;
}

const roleLabels: Record<AppRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  station_manager: 'Station Manager',
};

export function OrgSelectPage({ memberships, onSelect, operatorName }: OrgSelectPageProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <PoeticsPodsSvg className="h-5 sm:h-6 mx-auto mb-4" />
          <p className="text-sm text-muted-foreground">Welcome, {operatorName}</p>
          <h2 className="text-lg font-semibold text-foreground mt-2">Select Organization</h2>
        </div>

        <div className="space-y-3">
          {memberships.map((m) => (
            <Card
              key={m.organization_id}
              className="cursor-pointer hover:border-primary/50 transition-colors"
              onClick={() => onSelect(m.organization_id)}
            >
              <CardContent className="p-4 flex items-center gap-3">
                <Building2 className="w-5 h-5 text-primary flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-foreground truncate">{m.organization_name}</p>
                  <p className="text-xs text-muted-foreground">{roleLabels[m.role]}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
