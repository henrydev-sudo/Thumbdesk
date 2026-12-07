import { MAX_TEMPLATES_PER_STANDARD, TEMPLATE_GUIDE_PARTS, TEMPLATE_STARTERS, TEMPLATE_STARTER_KEYS, fontFamilySchema, mirrorLayout, type Standard, type StandardTemplate, type TemplateGuide, type TemplateLayout } from '@thumbdesk/shared';
import { FlipHorizontal2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { TemplateGuideLines, TemplatePreview } from '@/components/template-preview';
import { Button } from '@/components/ui/button';
import { FontSelect } from '@/components/font-select';
import { Card } from '@/components/ui/card';
import { Banner, EmptyState } from '@/components/ui/feedback';
import { Input, Label, Segmented } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { useAddTemplate, useRemoveTemplate, useUpdateTemplate } from '@/data/use-standards';

type TextStyle = NonNullable<TemplateLayout['textStyle']>;
const OWN_STYLE: TextStyle = { fontFamily: 'Anton', fill: '#FFFFFF', strokeColor: '#000000' };
const NO_GUIDE: TemplateGuide = { text: '', character: '', prop: '', background: '' };
const GUIDE_HINT: Record<keyof TemplateGuide, string> = {
  text: 'Ví dụ: 2 đến 3 chữ in hoa, nói kết quả',
  character: 'Ví dụ: mặt người dẫn, ngạc nhiên, chiếm nửa khung',
  prop: 'Ví dụ: chiếc xe sau khi phục chế, chụp nghiêng',
  background: 'Ví dụ: nhà kho tối, ít chi tiết',
};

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
  const [guide, setGuide] = useState<TemplateGuide>(template.guide ?? NO_GUIDE);
  const layout: TemplateLayout = { ...template.layout, textStyle: style };
  const cleanGuide: TemplateGuide = { text: guide.text.trim(), character: guide.character.trim(), prop: guide.prop.trim(), background: guide.background.trim() };
  const hasGuide = Object.values(cleanGuide).some(Boolean);
  return (
    <form
      className="space-y-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        update.mutate({ id: template.id, changes: { name: name.trim(), note: note.trim(), layout, guide: hasGuide ? cleanGuide : null } }, { onSuccess: onDone });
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
      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-xs font-medium text-text-2">
          What goes in each part <span className="font-normal text-text-3">· AI đọc các dòng này khi dựng thiết kế</span>
        </legend>
        {TEMPLATE_GUIDE_PARTS.map((part) => (
          <label key={part.key} className="grid grid-cols-[4.5rem_1fr] items-start gap-2">
            <span className="pt-1.5 text-xs text-text-3">{part.label}</span>
            <textarea
              rows={2}
              maxLength={240}
              value={guide[part.key]}
              placeholder={GUIDE_HINT[part.key]}
              onChange={(e) => setGuide({ ...guide, [part.key]: e.target.value })}
              className="w-full resize-y rounded border border-border-strong bg-surface-2 px-2 py-1.5 text-xs placeholder:text-text-3"
            />
          </label>
        ))}
      </fieldset>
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
            <FontSelect
              id={`template-font-${template.id}`}
              className="h-8 text-sm"
              value={style.fontFamily}
              onChange={(next) => {
                const font = fontFamilySchema.safeParse(next);
                if (font.success) setStyle({ ...style, fontFamily: font.data });
              }}
            />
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
      <p className="mt-0.5 text-xs text-text-2">
        <span className="text-text-3">Use when · </span>
        {template.note || 'Chưa ghi khi nào dùng mẫu này.'}
      </p>
      {template.guide ? <TemplateGuideLines template={template} className="mt-2" /> : <p className="mt-2 text-xs text-warning">Chưa ghi phần nào đặt gì. Bạn bấm Edit để ghi, AI sẽ đỡ hiểu sai.</p>}
      <p className="mt-2 text-[11px] text-text-3">Text style: {template.layout.textStyle ? `${template.layout.textStyle.fontFamily}, own colours` : "the channel's identity"}</p>
      <StatusDot tone={template.origin === 'agent' ? 'accent' : 'neutral'} label={template.origin === 'agent' ? 'AI · Research agent, approved by you' : 'You'} className="mt-1 text-[11px] text-text-2" />
      {(update.isError || remove.isError) && <p className="mt-1 text-xs text-danger">{errorMessage(update.error ?? remove.error)}</p>}
      <div className="mt-auto flex items-center gap-1 pt-2">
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
        !isChoosing && <EmptyState text="Chủ đề này chưa có mẫu thiết kế, nên AI dùng bố cục mặc định. Bạn để Research agent đọc từ thumbnail chuẩn ở thẻ phía trên, hoặc thêm một bố cục có sẵn." action={open} />
      ) : (
        <ul className="grid grid-cols-3 gap-3">
          {list.map((t) => (
            <TemplateTile key={t.id} template={t} />
          ))}
        </ul>
      )}
    </Card>
  );
}
