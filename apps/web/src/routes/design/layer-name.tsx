import { Pencil } from 'lucide-react';
import { useState } from 'react';

/**
 * The selected layer's name. A click turns it into a field; Enter or leaving the field
 * saves the new name as one change, Escape keeps the old one.
 */
export function LayerName({ name, isDisabled, onRename }: { name: string; isDisabled: boolean; onRename: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) {
    return (
      <button
        type="button"
        className="group mb-0.5 flex w-full min-w-0 items-center gap-1.5 text-left disabled:cursor-default"
        disabled={isDisabled}
        title="Rename · đổi tên layer"
        onClick={() => setDraft(name)}
      >
        <h2 className="truncate text-sm font-semibold">{name}</h2>
        {!isDisabled && <Pencil className="h-3 w-3 shrink-0 text-text-3 group-hover:text-text" aria-hidden />}
      </button>
    );
  }
  const save = () => {
    const next = draft.trim().slice(0, 120);
    setDraft(null);
    if (next !== '' && next !== name) onRename(next);
  };
  return (
    <input
      autoFocus
      aria-label="Layer name"
      className="mb-0.5 h-7 w-full rounded border border-border-strong bg-surface-2 px-2 text-sm font-semibold"
      maxLength={120}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') save();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}
