import { MAX_TEMPLATES_PER_STANDARD, TEMPLATE_STARTERS, TEMPLATE_STARTER_KEYS, TEXT_FONTS, mirrorLayout, type Standard, type StandardTemplate, type TemplateLayout } from '@thumbdesk/shared';
import { FlipHorizontal2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { TemplatePreview } from '@/components/template-preview';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner, EmptyState } from '@/components/ui/feedback';
import { Input, Label, Segmented } from '@/components/ui/field';
import { useAddTemplate, useRemoveTemplate, useUpdateTemplate } from '@/data/use-standards';

type TextStyle = NonNullable<TemplateLayout['textStyle']>;
const OWN_STYLE: TextStyle = { fontFamily: 'Anton', fill: '#FFFFFF', strokeColor: '#000000' };
const SELECT = 'h-8 w-full rounded border border-border-strong bg-surface-2 px-2 text-sm';

function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-text-2">{label}</span>
      <span className="flex items-center gap-1.5">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-8 w-9 shrink-0 cursor-pointer rounded border border-border-strong bg-surface-2 p-0.5" />
        <span className="num text-xs text-text-2">{value}</span>
      </span>
    </label>
  );
}

/** Name, when to use it, and whether the text follows the channel's identity or has its own style. */
function TemplateForm({ template, onDone }: { template: StandardTemplate; onDone: () => void }) {
  const update = useUpdateTemplate();
  const [name, setName] = useState(template.name);
  const [note, setNote] = useState(template.note);
  const [style, setStyle] = useState<TextStyle | null>(template.layout.textStyle);
  const layout: TemplateLayout = { ...template.layout, textStyle: style };
  return (
    <form
      className="space-y-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        update.mutate({ id: template.id, changes: { name: name.trim(), note: note.trim(), layout } }, { onSuccess: onDone });
      }}
    >
      <TemplatePreview layout={layout} />
      <div>
        <Label htmlFor={`template-name-${template.id}`}>Template name</Label>
        <Input id={`template-name-${template.id}`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <Label htmlFor={`template-note-${template.id}`} hint="optional">
          When to use it
        </Label>
        <textarea
          id={`template-note-${template.id}`}
          rows={2}
          maxLength={300}
          value={note}
          placeholder="Ví dụ: dùng khi video có một khoảnh khắc ngạc nhiên rõ"
          onChange={(e) => setNote(e.target.value)}
          className="w-full resize-y rounded border border-border-strong bg-surface-2 px-2 py-1.5 text-xs placeholder:text-text-3"
        />
      </div>
      <div>
        <Label>Text style</Label>
        <Segmented
          ariaLabel="Text style"
          value={style ? 'own' : 'channel'}
          onChange={(v) => setStyle(v === 'own' ? (template.layout.textStyle ?? OWN_STYLE) : null)}
          options={[
            { value: 'channel', label: "Channel's identity" },
            { value: 'own', label: 'Own style' },
          ]}
        />
      </div>
      {style && (
        <div className="grid grid-cols-3 gap-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-text-2">Font</span>
            <select className={SELECT} value={style.fontFamily} onChange={(e) => setStyle({ ...style, fontFamily: e.target.value as TextStyle['fontFamily'] })}>
              {TEXT_FONTS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <ColorInput label="Text colour" value={style.fill} onChange={(fill) => setStyle({ ...style, fill })} />
          <ColorInput label="Outline" value={style.strokeColor} onChange={(strokeColor) => setStyle({ ...style, strokeColor })} />
        </div>
      )}
      {update.isError && <p className="text-xs text-danger">{errorMessage(update.error)}</p>}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={!name.trim() || update.isPending}>
          {update.isPending ? 'Saving…' : 'Save template'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone} disabled={update.isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function TemplateTile({ template }: { template: StandardTemplate }) {
  const update = useUpdateTemplate();
  const remove = useRemoveTemplate();
  const [isEditing, setIsEditing] = useState(false);
  const isBusy = update.isPending || remove.isPending;
  if (isEditing) {
    return (
      <li className="rounded border border-accent/60 bg-bg/40 p-2.5">
        <TemplateForm template={template} onDone={() => setIsEditing(false)} />
      </li>
    );
  }
  return (
    <li className="flex flex-col rounded border border-border bg-bg/40 p-2.5">
      <TemplatePreview layout={template.layout} />
      <p className="mt-2 truncate text-sm font-medium">{template.name}</p>
      <p className="mt-0.5 line-clamp-2 min-h-8 text-xs text-text-2">{template.note || 'Chưa ghi khi nào dùng mẫu này.'}</p>
      <p className="mt-1 text-[11px] text-text-3">Text: {template.layout.textStyle ? `${template.layout.textStyle.fontFamily}, own colours` : "the channel's identity"}</p>
      {(update.isError || remove.isError) && <p className="mt-1 text-xs text-danger">{errorMessage(update.error ?? remove.error)}</p>}
      <div className="mt-2 flex items-center gap-1">
        <Button size="sm" variant="outline" onClick={() => setIsEditing(true)} disabled={isBusy}>
          <Pencil className="h-3.5 w-3.5" aria-hidden />
          Edit
        </Button>
        <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: template.id, changes: { layout: mirrorLayout(template.layout) } })} disabled={isBusy} title="Đổi bên trái và bên phải">
          <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden />
          Mirror
        </Button>
        <span className="flex-1" />
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Delete template ${template.name}`}
          title="Delete"
          className="hover:text-danger"
          disabled={isBusy}
          onClick={() => {
            if (window.confirm(`Xoá mẫu "${template.name}" khỏi chủ đề này? Thiết kế đã dựng theo mẫu không đổi.`)) remove.mutate(template.id);
          }}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
    </li>
  );
}

/**
 * The topic's design templates: layouts the idea agent builds options on. A template starts
 * from a built-in layout here, or from a finished design on the Design screen.
 */
export function TemplatesGrid({ standard }: { standard: Standard }) {
  const add = useAddTemplate(standard.id);
  const [isChoosing, setIsChoosing] = useState(false);
  const list = standard.templates;
  const isFull = list.length >= MAX_TEMPLATES_PER_STANDARD;
  const open = (
    <Button size="sm" variant="outline" onClick={() => setIsChoosing(true)} disabled={isFull || isChoosing}>
      <Plus className="h-3.5 w-3.5" aria-hidden />
      Add template
    </Button>
  );
  return (
    <Card>
      <header className="mb-3 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">
            Design templates <span className="num text-sm font-normal text-text-2">{list.length} of {MAX_TEMPLATES_PER_STANDARD}</span>
          </h2>
          <p className="mt-0.5 text-xs text-text-2">
            Mẫu bố cục của chủ đề: người, đồ vật và chữ nằm ở đâu, chữ theo kiểu nào. Ở bước Resources bạn chọn một mẫu, hoặc để Idea agent chọn mẫu hợp cho từng phương án. Muốn lấy bố cục của một thiết kế đã làm, bạn mở bước Design và bấm Save as template.
          </p>
        </div>
        {list.length > 0 && open}
      </header>
      {add.isError && (
        <Banner tone="danger" className="mb-3">
          {errorMessage(add.error)}
        </Banner>
      )}
      {isChoosing && (
        <div className="mb-3 rounded border border-border bg-bg/40 p-3">
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-sm font-medium">Start from a layout</p>
            <Button size="sm" variant="ghost" onClick={() => setIsChoosing(false)}>
              Close
            </Button>
          </div>
          <ul className="grid grid-cols-6 gap-2">
            {TEMPLATE_STARTER_KEYS.map((key) => (
              <li key={key}>
                <button
                  type="button"
                  disabled={add.isPending || isFull}
                  onClick={() => add.mutate({ from: 'starter', starter: key }, { onSuccess: () => setIsChoosing(false) })}
                  className="block w-full rounded border border-border p-1.5 text-left hover:border-accent disabled:opacity-60"
                  title={TEMPLATE_STARTERS[key].note}
                >
                  <TemplatePreview layout={TEMPLATE_STARTERS[key].layout} />
                  <span className="mt-1.5 block truncate text-xs">{TEMPLATE_STARTERS[key].name}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-text-3">Bấm một bố cục để thêm vào chủ đề. Sau đó bạn đổi tên, ghi khi nào dùng, đổi bên và đặt kiểu chữ.</p>
        </div>
      )}
      {list.length === 0 ? (
        !isChoosing && <EmptyState text="Chủ đề này chưa có mẫu thiết kế, nên AI dùng bố cục mặc định." action={open} />
      ) : (
        <ul className="grid grid-cols-4 gap-3">
          {list.map((t) => (
            <TemplateTile key={t.id} template={t} />
          ))}
        </ul>
      )}
    </Card>
  );
}
