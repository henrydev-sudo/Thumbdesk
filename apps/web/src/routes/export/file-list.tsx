import type { ExportFileId } from '@thumbdesk/shared';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';

export type FileRow = { id: ExportFileId; label: string; description: string; bytes: number | null; isEstimate: boolean; note?: string };

export function FileList({ rows, selected, onToggle, isDisabled }: { rows: FileRow[]; selected: ReadonlySet<ExportFileId>; onToggle: (id: ExportFileId) => void; isDisabled: boolean }) {
  return (
    <ul className="divide-y divide-border rounded border border-border">
      {rows.map((row) => (
        <li key={row.id}>
          <label className={cn('flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-surface-2', isDisabled && 'cursor-not-allowed')}>
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#E040C8]" checked={selected.has(row.id)} disabled={isDisabled} onChange={() => onToggle(row.id)} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm">{row.label}</span>
              <span className="block text-xs text-text-2">{row.description}</span>
            </span>
            <span className="num shrink-0 text-xs text-text-2">{row.bytes === null ? (row.note ?? '—') : `${row.isEstimate ? '≈ ' : ''}${formatBytes(row.bytes)}`}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}
