import { Square } from 'lucide-react';
import { useStopAgents } from '@/data/use-agent-state';
import { errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';

/** Shown while an agent or a team works: lets the user end the wait. */
export function StopAgentsButton({ projectId, className }: { projectId: string; className?: string }) {
  const stop = useStopAgents(projectId);
  return (
    <span className={className}>
      <Button size="sm" variant="ghost" onClick={() => stop.mutate()} disabled={stop.isPending} title="Dừng agent đang chạy. Thiết kế không đổi.">
        <Square className="h-3 w-3" aria-hidden />
        Stop
      </Button>
      {stop.isError && <span className="ml-2 text-xs text-danger">{errorMessage(stop.error)}</span>}
    </span>
  );
}
