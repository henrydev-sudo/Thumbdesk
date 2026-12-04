import type { DesignDocument } from '@thumbdesk/shared';
import { useState } from 'react';
import { DocumentView } from '@/canvas/document-view';
import { cn } from '@/lib/cn';
import { Segmented } from '@/components/ui/field';

type Device = 'phone' | 'desktop' | 'tv';
const DEVICES: Record<Device, { label: string; width: number; note: string }> = {
  phone: { label: 'Phone', width: 168, note: 'phone feed size' },
  desktop: { label: 'Desktop', width: 246, note: 'desktop home size' },
  tv: { label: 'TV', width: 320, note: 'TV app size' },
};

/** The thumbnail at the sizes viewers see it, with a blur test. */
export function YoutubePreview({ document: doc, title, channel }: { document: DesignDocument | null; title: string; channel: string }) {
  const [device, setDevice] = useState<Device>('phone');
  const [isBlurred, setIsBlurred] = useState(false);
  const d = DEVICES[device];
  return (
    <section className="rounded-card border border-border bg-surface p-4">
      <h2 className="mb-2 text-sm font-semibold">How it looks on YouTube</h2>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented ariaLabel="Device" value={device} onChange={setDevice} options={(Object.keys(DEVICES) as Device[]).map((k) => ({ value: k, label: DEVICES[k].label }))} />
        <button
          type="button"
          aria-pressed={isBlurred}
          onClick={() => setIsBlurred((v) => !v)}
          className={cn('h-8 rounded border px-2.5 text-xs', isBlurred ? 'border-accent bg-accent-soft text-accent' : 'border-border-strong text-text-2 hover:text-text')}
        >
          Blur test
        </button>
      </div>
      <div className="flex min-h-[230px] items-start justify-center rounded bg-[#0f0f0f] p-3">
        <div style={{ width: d.width }}>
          <div className="relative">
            <DocumentView document={doc} width={d.width} blur={isBlurred ? 3 : 0} ariaLabel={`Thumbnail at ${d.label} size`} />
            <span className="num absolute bottom-1 right-1 rounded bg-black/80 px-1 text-[10px] text-white">12:48</span>
          </div>
          <div className="mt-2 flex gap-2">
            <span className="h-6 w-6 shrink-0 rounded-full bg-surface-2" aria-hidden />
            <div className="min-w-0">
              <p className="line-clamp-2 text-xs font-medium text-white">{title || 'Untitled video'}</p>
              <p className="text-[11px] text-[#aaa]">
                {channel} · {d.note}
              </p>
            </div>
          </div>
        </div>
      </div>
      <p className="mt-2 text-xs text-text-2">{isBlurred ? 'Blur test: nếu làm mờ mà vẫn nhận ra chủ thể và chữ thì thumbnail đủ rõ.' : 'Xem ở cỡ thật trên từng thiết bị. Bật Blur test để kiểm tra độ rõ.'}</p>
    </section>
  );
}
