import { SetupRequest } from '@/types/pod';
import { Pod } from '@/types/pod';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { formatDistanceToNow } from 'date-fns';
import { Bell, Check, Hand, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';

interface SetupRequestBannerProps {
  requests: SetupRequest[];
  pods: Pod[];
  operatorName: string;
  onAcknowledge?: (requestId: string) => void;
  onComplete?: (requestId: string) => void;
  onCancel?: (requestId: string) => void;
}

export function SetupRequestBanner({
  requests,
  pods,
  operatorName,
  onAcknowledge,
  onComplete,
  onCancel,
}: SetupRequestBannerProps) {
  const [expanded, setExpanded] = useState(true);

  if (requests.length === 0) return null;

  const getPodName = (podId: string) => {
    const pod = pods.find(p => p.id === podId);
    return pod?.name || 'Unknown Pod';
  };

  const pendingRequests = requests.filter(r => r.status === 'pending');
  const acknowledgedRequests = requests.filter(r => r.status === 'acknowledged');

  return (
    <div className="mb-6 animate-fade-in">
      <Card className={cn(
        "border-2",
        pendingRequests.length > 0 
          ? "border-[hsl(var(--launch-pending))] bg-[hsl(var(--launch-pending)/0.1)]" 
          : "border-primary/30 bg-primary/5"
      )}>
        <CardContent className="p-4">
          {/* Header */}
          <div 
            className="flex items-center justify-between cursor-pointer"
            onClick={() => setExpanded(!expanded)}
          >
            <div className="flex items-center gap-3">
              <div className={cn(
                "p-2 rounded-full",
                pendingRequests.length > 0 
                  ? "bg-[hsl(var(--launch-pending))]" 
                  : "bg-primary"
              )}>
                <Bell className="w-4 h-4 text-background" />
              </div>
              <div>
                <h3 className="font-semibold text-foreground">
                  Setup Requests
                </h3>
                <p className="text-sm text-muted-foreground">
                  {pendingRequests.length} pending, {acknowledgedRequests.length} in progress
                </p>
              </div>
            </div>
            <Button variant="ghost" size="icon">
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </Button>
          </div>

          {/* Request List */}
          {expanded && (
            <div className="mt-4 space-y-3">
              {requests.map((request) => (
                <div
                  key={request.id}
                  className={cn(
                    "p-3 rounded-lg border",
                    request.status === 'pending' 
                      ? "border-[hsl(var(--launch-pending))] bg-card" 
                      : "border-border bg-secondary/50"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-foreground">
                          {request.guest_name}
                        </span>
                        <span className="text-muted-foreground">→</span>
                        <Badge variant="outline" className="font-medium">
                          {getPodName(request.pod_id)}
                        </Badge>
                        {request.status === 'acknowledged' && (
                          <Badge className="bg-primary/20 text-primary border-0">
                            In Progress
                          </Badge>
                        )}
                      </div>
                      
                      {request.experience && (
                        <p className="text-sm text-muted-foreground mt-1">
                          Experience: {request.experience}
                        </p>
                      )}
                      
                      {request.notes && (
                        <p className="text-sm text-muted-foreground mt-1 italic">
                          "{request.notes}"
                        </p>
                      )}
                      
                      <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                        <span>
                          Requested {formatDistanceToNow(new Date(request.requested_at), { addSuffix: true })}
                        </span>
                        <span>by {request.requested_by}</span>
                      </div>
                      
                      {request.acknowledged_by && (
                        <p className="text-xs text-primary mt-1">
                          Acknowledged by {request.acknowledged_by}
                        </p>
                      )}
                    </div>

                    {(onAcknowledge || onComplete || onCancel) && (
                    <div className="flex flex-col gap-2">
                      {onAcknowledge && request.status === 'pending' && (
                        <Button
                          size="sm"
                          onClick={() => onAcknowledge(request.id)}
                          className="bg-[hsl(var(--launch-pending))] text-background hover:bg-[hsl(var(--launch-pending))]/90"
                        >
                          <Hand className="w-4 h-4 mr-1" />
                          On It
                        </Button>
                      )}
                      
                      {onComplete && (
                      <Button
                        size="sm"
                        variant={request.status === 'pending' ? 'outline' : 'default'}
                        onClick={() => onComplete(request.id)}
                        className={request.status === 'acknowledged' ? 'bg-primary text-primary-foreground' : ''}
                      >
                        <Check className="w-4 h-4 mr-1" />
                        Done
                      </Button>
                      )}
                      {onCancel && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onCancel(request.id)}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <X className="w-4 h-4 mr-1" />
                          Cancel
                        </Button>
                      )}
                    </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
