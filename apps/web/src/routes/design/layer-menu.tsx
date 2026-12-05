import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type LayerMenuItem =
  | { kind: 'item'; label: string; shortcut?: string; icon?: ReactNode; isDisabled?: boolean; isDanger?: boolean; onSelect: () => void }
  | { kind: 'separator' };

/**
 * A small menu at a point on the screen (right-click) or under a button. Arrow keys move
 * between items, Enter picks, Escape or a click outside closes it.
 */
export function LayerMenu({ at, label, items, onClose }: { at: { x: number; y: number }; label: string; items: LayerMenuItem[]; onClose: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(at);

  // Keep the whole menu on screen.
  useLayoutEffect(() => {
    const box = menu.current?.getBoundingClientRect();
    if (!box) return;
    setPlace({ x: Math.max(4, Math.min(at.x, window.innerWidth - box.width - 4)), y: Math.max(4, Math.min(at.y, window.innerHeight - box.height - 4)) });
  }, [at]);

  useEffect(() => {
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    const onDown = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const buttons = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (now + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <div
      ref={menu}
      role="menu"
      aria-label={label}
      className="fixed z-50 min-w-[200px] rounded-md border border-border-strong bg-surface-2 py-1 shadow-lg"
      style={{ left: place.x, top: place.y }}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, i) =>
        item.kind === 'separator' ? (
          <div key={`sep-${i}`} role="separator" className="my-1 h-px bg-border" />
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            disabled={item.isDisabled}
            className={cn(
              'flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs outline-none hover:bg-surface focus-visible:bg-surface disabled:text-text-3 disabled:hover:bg-transparent',
              item.isDanger ? 'text-danger' : 'text-text',
            )}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-text-2">{item.icon}</span>
            <span className="flex-1">{item.label}</span>
            {item.shortcut && <span className="font-mono text-[10px] text-text-3">{item.shortcut}</span>}
          </button>
        ),
      )}
    </div>
  );
}
