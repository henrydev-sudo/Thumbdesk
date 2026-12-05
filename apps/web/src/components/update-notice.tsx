import { useRef } from 'react';
import { useHealth, versionLabel } from '@/data/use-health';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/ui/feedback';

/**
 * Shown when the app was updated while this page was open: the page still runs the code
 * it loaded, so the new features appear after a reload. Edits are saved one by one, so
 * reloading loses nothing that shows "Saved".
 */
export function UpdateNotice() {
  const health = useHealth();
  const loaded = useRef<string | null>(null);
  const current = health.data?.version;
  if (current && loaded.current === null) loaded.current = current;
  if (!health.data || !current || current === loaded.current) return null;
  return (
    <div className="fixed bottom-4 left-4 z-50 w-[420px] rounded bg-surface shadow-lg">
      <Banner
        tone="info"
        action={
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
            Reload
          </Button>
        }
      >
        <p>ThumbDesk vừa được cập nhật. Bạn tải lại trang để dùng bản mới.</p>
        <p className="text-xs text-text-2">{versionLabel(health.data)}</p>
      </Banner>
    </div>
  );
}
