import { MAX_FONT_BYTES, renderFontFamily } from '@thumbdesk/shared';
import { Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { loadFonts } from '@/canvas/assets';
import { StatusDot } from '@/components/ui/status';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { fontChoices, useOrgFonts, useUploadOrgFont } from '@/data/use-org-fonts';

/**
 * A font picker (docs/12 #3): the bundled fonts, then the fonts the organisation uploaded.
 * With `canUpload`, a small button next to it uploads a TTF or OTF file and picks it.
 */
export function FontSelect({
  id,
  value,
  onChange,
  disabled,
  className,
  canUpload = false,
}: {
  id: string;
  value: string;
  onChange: (fontFamily: string, label: string) => void;
  disabled?: boolean;
  className?: string;
  canUpload?: boolean;
}) {
  const orgFonts = useOrgFonts();
  const choices = fontChoices(orgFonts.data ?? [], value);
  const builtIn = choices.filter((c) => !c.isUploaded);
  const uploaded = choices.filter((c) => c.isUploaded);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1">
        <select
          id={id}
          className={cn('h-7 min-w-0 flex-1 rounded border border-border-strong bg-surface-2 px-2 text-xs', className)}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value, choices.find((c) => c.value === e.target.value)?.label ?? e.target.value)}
        >
          <optgroup label="Built-in">
            {builtIn.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Uploaded">
            {orgFonts.isPending && (
              <option disabled value="">
                Loading uploaded fonts
              </option>
            )}
            {orgFonts.isError && (
              <option disabled value="">
                Uploaded fonts did not load
              </option>
            )}
            {!orgFonts.isPending && !orgFonts.isError && uploaded.length === 0 && (
              <option disabled value="">
                No uploaded fonts yet
              </option>
            )}
            {uploaded.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </optgroup>
        </select>
        {canUpload && <FontUploadButton disabled={disabled} onUploaded={(ref, family) => onChange(ref, family)} />}
      </div>
    </div>
  );
}

/** Uploads one TTF or OTF file; the API checks it. Reports progress and errors beside the button. */
export function FontUploadButton({ disabled, onUploaded, label }: { disabled?: boolean; onUploaded?: (ref: string, family: string) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadOrgFont();
  const [problem, setProblem] = useState<string | null>(null);
  const pick = (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    if (file.size > MAX_FONT_BYTES) {
      setProblem('Font lớn hơn 5 MB. Bạn chọn tệp font nhỏ hơn.');
      return;
    }
    upload.mutate(file, { onSuccess: (font) => onUploaded?.(font.ref, font.family), onError: (error) => setProblem(errorMessage(error)) });
  };
  return (
    <>
      <input ref={input} type="file" accept=".ttf,.otf,font/ttf,font/otf" className="hidden" aria-label="Font file" onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        className={cn(
          'flex h-7 shrink-0 items-center gap-1 rounded border border-border-strong px-2 text-xs text-text-2 hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:text-text-3',
          !label && 'w-7 justify-center px-0',
        )}
        disabled={disabled || upload.isPending}
        title="Tải lên font TTF hoặc OTF của tổ chức, tối đa 5 MB. Cả nhóm dùng được font này."
        aria-label={label ?? 'Upload a font'}
        onClick={() => input.current?.click()}
      >
        <Upload className="h-3.5 w-3.5" aria-hidden />
        {label}
      </button>
      {upload.isPending && <StatusDot tone="info" label="Uploading font" isPulsing />}
      {problem && <StatusDot tone="danger" label={problem} className="basis-full text-danger" />}
    </>
  );
}

/** The CSS family to show a font with in the page (an uploaded font is loaded first). */
export function useFontCss(fontFamily: string): string {
  const [, setLoaded] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    void loadFonts([fontFamily]).then(() => isCurrent && setLoaded((n) => n + 1));
    return () => {
      isCurrent = false;
    };
  }, [fontFamily]);
  return `"${renderFontFamily(fontFamily)}", Impact, sans-serif`;
}
