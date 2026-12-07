import type { OrgFont } from '@thumbdesk/shared';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { StatusDot } from '@/components/ui/status';
import { FontUploadButton, useFontCss } from '@/components/font-select';
import { useAccount } from '@/data/use-session';
import { useOrgFonts, useRemoveOrgFont } from '@/data/use-org-fonts';
import { errorMessage } from '@/lib/api';
import { formatBytes } from '@/lib/format';

function FontRow({ font, canRemove, onRemove, isRemoving }: { font: OrgFont; canRemove: boolean; onRemove: () => void; isRemoving: boolean }) {
  const css = useFontCss(font.ref);
  return (
    <li className="flex items-center gap-2 rounded border border-border px-2 py-1">
      <span className="w-24 shrink-0 truncate text-base leading-tight" style={{ fontFamily: css }} aria-hidden>
        ĐẸP Ấn
      </span>
      <span className="min-w-0 flex-1 text-xs">
        <span className="block truncate">{font.family}</span>
        <span className="block truncate text-text-3">
          {font.format.toUpperCase()} · <span className="num">{formatBytes(font.byteSize)}</span> · {font.uploadedBy.name}
        </span>
        {font.missingVietnamese.length > 0 && <StatusDot tone="warning" label={`Thiếu ${font.missingVietnamese.length} chữ tiếng Việt`} />}
      </span>
      {canRemove && (
        <button
          type="button"
          aria-label={`Remove font ${font.family}`}
          className="flex h-6 w-6 items-center justify-center rounded text-text-2 hover:text-danger disabled:text-text-3"
          disabled={isRemoving}
          title="Bỏ font khỏi danh sách. Thiết kế đã dùng font này vẫn giữ nguyên."
          onClick={onRemove}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      )}
    </li>
  );
}

/**
 * The organisation's uploaded fonts (docs/12 #3), shown while editing a channel: anyone uploads
 * a TTF or OTF; only the owner takes one out of the list, since every channel, design and
 * agent of the organisation may be using it.
 */
export function OrgFontsSection() {
  const fonts = useOrgFonts();
  const remove = useRemoveOrgFont();
  const isOwner = useAccount()?.role === 'org_owner';
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <section className="space-y-1.5 border-t border-border pt-3" aria-label="Fonts">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-text-2">Fonts</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <FontUploadButton label="Upload font" />
        </div>
      </div>
      <p className="text-[11px] text-text-3">Font tải lên dùng được cho mọi kênh, mọi thiết kế và các agent của tổ chức. Khi mở PSD, máy cần cài font này trong Photoshop.</p>
      {problem && <StatusDot tone="danger" label={problem} className="text-danger" />}
      {fonts.isPending ? (
        <ul className="space-y-1" aria-label="Loading fonts">
          {[0, 1].map((i) => (
            <li key={i} className="h-9 animate-pulse rounded bg-surface-2" />
          ))}
        </ul>
      ) : fonts.isError ? (
        <div className="flex items-center justify-between gap-2">
          <StatusDot tone="danger" label={`Không tải được danh sách font: ${errorMessage(fonts.error)}`} />
          <Button type="button" size="sm" variant="ghost" onClick={() => void fonts.refetch()}>
            Retry
          </Button>
        </div>
      ) : fonts.data.length === 0 ? (
        <p className="text-xs text-text-2">Tổ chức chưa tải font nào. Bạn bấm Upload font để thêm font TTF hoặc OTF của kênh.</p>
      ) : (
        <ul className="space-y-1" aria-label="Uploaded fonts">
          {fonts.data.map((font) => (
            <FontRow
              key={font.id}
              font={font}
              canRemove={isOwner}
              isRemoving={remove.isPending && remove.variables === font.id}
              onRemove={() => remove.mutate(font.id, { onError: (error) => setProblem(errorMessage(error)) })}
            />
          ))}
        </ul>
      )}
      {fonts.isFetching && !fonts.isPending && <StatusDot tone="muted" label="Refreshing fonts" />}
      {!isOwner && fonts.data && fonts.data.length > 0 && <p className="text-[11px] text-text-3">Chỉ chủ tổ chức bỏ được font khỏi danh sách.</p>}
    </section>
  );
}
