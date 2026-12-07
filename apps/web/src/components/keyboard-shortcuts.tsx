import { Keyboard, X } from 'lucide-react';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { isMacPlatform, keyLabel, SHORTCUT_GROUPS, SHORTCUTS } from '@/routes/design/design-shortcuts';

// One open state for the whole app: "?" on Design, the user menu and the Design header all open the same list.
let isOpenNow = false;
const listeners = new Set<() => void>();
function setOpen(next: boolean) {
  if (isOpenNow === next) return;
  isOpenNow = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function openKeyboardShortcuts() {
  setOpen(true);
}

export function useIsKeyboardShortcutsOpen(): boolean {
  return useSyncExternalStore(subscribe, () => isOpenNow);
}

/** A small button that opens the list; used where there is no user menu. */
export function KeyboardShortcutsButton() {
  return (
    <Button size="icon-sm" variant="ghost" aria-label="Keyboard shortcuts" title="Keyboard shortcuts · ?" onClick={openKeyboardShortcuts}>
      <Keyboard className="h-3.5 w-3.5" aria-hidden />
    </Button>
  );
}

/** Every Design shortcut, read from the same table the Design key handler uses. Escape closes it. */
export function KeyboardShortcutsDialog() {
  const isOpen = useIsKeyboardShortcutsOpen();
  const isMac = useMemo(isMacPlatform, []);
  useEffect(() => {
    if (!isOpen) return;
    // Caught before the editor sees it: while the list is open, keys must not change the design behind.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') return;
      e.stopPropagation();
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen]);
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-6" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div role="dialog" aria-modal="true" aria-labelledby="shortcuts-title" className="flex max-h-full w-full max-w-3xl flex-col rounded-lg border border-border bg-surface shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-3">
          <div>
            <h2 id="shortcuts-title" className="text-lg font-semibold">
              Keyboard shortcuts
            </h2>
            <p className="text-xs text-text-2">Các phím tắt của màn Design. Phím không có tác dụng khi bạn đang gõ trong ô chữ.</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)} aria-label="Close the keyboard shortcuts" autoFocus>
            <X className="h-4 w-4" aria-hidden />
            Close
          </Button>
        </div>
        <div className="scrollbar-thin grid min-h-0 grid-cols-2 gap-x-8 gap-y-5 overflow-y-auto px-5 py-4">
          {SHORTCUT_GROUPS.map((group) => {
            const rows = SHORTCUTS.filter((s) => s.group === group);
            if (rows.length === 0) return null;
            return (
              <section key={group} aria-label={group}>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-text-3">{group}</h3>
                <dl className="space-y-1">
                  {rows.map((s) => (
                    <div key={s.id} className="flex items-baseline justify-between gap-3 text-sm">
                      <dt className="text-text-2">
                        {s.label}
                        {s.isPenOnly ? <span className="text-text-3"> · while placing points</span> : null}
                      </dt>
                      <dd className="flex shrink-0 gap-1">
                        {s.keys.map((k) => (
                          <kbd key={k} className="num rounded border border-border-strong bg-surface-2 px-1.5 py-0.5 text-xs text-text">
                            {keyLabel(k, isMac)}
                          </kbd>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
