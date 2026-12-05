import type { ProjectBundle } from '@thumbdesk/shared';
import { LayoutTemplate } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { useAddTemplate } from '@/data/use-standards';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';

/**
 * Keeps the open design's layout (where the text and the pictures sit, and the text style) as
 * a template of the project's topic. The pictures and the wording stay with the project.
 */
export function SaveAsTemplate({ bundle, optionId, optionLabel, disabled }: { bundle: ProjectBundle; optionId: string; optionLabel: string; disabled: boolean }) {
  const standard = bundle.standard;
  const add = useAddTemplate(standard?.id ?? '');
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('');
  const [savedName, setSavedName] = useState<string | null>(null);

  const open = () => {
    add.reset();
    setSavedName(null);
    setName(`${bundle.channel.name} · option ${optionLabel}`.slice(0, 60));
    setIsOpen(true);
  };
  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    add.mutate({ from: 'design', optionId, name: trimmed }, { onSuccess: (t) => setSavedName(t.name) });
  };

  return (
    <div className="relative">
      <Button size="sm" variant="ghost" onClick={() => (isOpen ? setIsOpen(false) : open())} disabled={disabled || !standard} title={standard ? `Keep this layout as a template of "${standard.name}"` : 'Bạn chọn chủ đề ở bước Resources trước, vì mẫu thuộc về một chủ đề'} aria-expanded={isOpen}>
        <LayoutTemplate className="h-3.5 w-3.5" aria-hidden />
        Save as template
      </Button>
      {isOpen && standard && (
        <div className="absolute right-0 top-9 z-30 w-72 rounded border border-border-strong bg-surface p-3 shadow-lg" role="dialog" aria-label="Save as template">
          {savedName ? (
            <>
              <p className="text-sm">Saved “{savedName}”</p>
              <p className="mt-1 text-xs text-text-2">Mẫu nằm trong chủ đề {standard.name}. Lần sau bạn chọn nó ở thẻ Topic standard của bước Resources.</p>
              <div className="mt-2 flex justify-end">
                <Button size="sm" variant="outline" onClick={() => setIsOpen(false)}>
                  Close
                </Button>
              </div>
            </>
          ) : (
            <>
              <label htmlFor="template-name" className="mb-1 block text-xs font-medium text-text-2">
                Template name
              </label>
              <Input
                id="template-name"
                value={name}
                maxLength={60}
                autoFocus
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') save();
                  if (e.key === 'Escape') setIsOpen(false);
                }}
              />
              <p className="mt-1.5 text-xs text-text-2">Chỉ lưu bố cục và kiểu chữ: chữ nằm đâu, ảnh nằm đâu. Ảnh và nội dung chữ không đi theo mẫu.</p>
              {add.isError && <p className="mt-1.5 text-xs text-danger">{errorMessage(add.error)}</p>}
              <div className="mt-2 flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setIsOpen(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="outline" onClick={save} disabled={!name.trim() || add.isPending}>
                  {add.isPending ? 'Saving…' : `Save to ${standard.name.slice(0, 18)}`}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
