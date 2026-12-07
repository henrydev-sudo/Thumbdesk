import { ChevronsLeft } from 'lucide-react';
import { Dot } from '@/components/ui/status';

/**
 * The AI team folded to a thin column so the canvas keeps its width on a narrow window
 * (docs/08 #13). It still says when an agent works or a proposal waits, with a dot and a word.
 */
export function AiTeamRail({ isWorking, hasProposal, onOpen }: { isWorking: boolean; hasProposal: boolean; onOpen: () => void }) {
  const status = hasProposal ? { tone: 'accent' as const, label: 'Proposal waiting' } : isWorking ? { tone: 'accent' as const, label: 'Working' } : null;
  return (
    <aside className="flex w-11 shrink-0 flex-col border-l border-border bg-surface" aria-label="AI team">
      <button
        type="button"
        className="flex flex-1 flex-col items-center gap-2 py-3 text-text-2 hover:bg-surface-2 hover:text-text"
        aria-label={status ? `Open the AI team · ${status.label}` : 'Open the AI team'}
        title="Mở cột AI team để chạy agent, nhờ AI sửa hoặc giữ, bỏ đề xuất."
        onClick={onOpen}
      >
        <ChevronsLeft className="h-4 w-4" aria-hidden />
        <span className="text-sm font-medium [writing-mode:vertical-rl]">AI team</span>
        {status && (
          <span className="flex flex-col items-center gap-1.5 text-xs text-text">
            <Dot tone={status.tone} className={isWorking ? 'animate-pulse' : undefined} />
            <span className="[writing-mode:vertical-rl]">{status.label}</span>
          </span>
        )}
      </button>
    </aside>
  );
}
