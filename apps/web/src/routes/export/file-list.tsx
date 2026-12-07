import type { ExportFileId } from '@thumbdesk/shared';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';

/** fileCount: how many files this choice puts in the zip. */
export type FileRow = { id: ExportFileId; label: string; description: string; fileCount: number; bytes: number | null; isEstimate: boolean; note?: string };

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
            <span className="num shrink-0 text-right text-xs text-text-2">
              {row.bytes === null ? (row.note ?? '—') : `${row.isEstimate ? '≈ ' : ''}${formatBytes(row.bytes)}`}
              <span className="block text-[11px] text-text-3">{row.fileCount === 1 ? '1 file' : `${row.fileCount} files`}</span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}
