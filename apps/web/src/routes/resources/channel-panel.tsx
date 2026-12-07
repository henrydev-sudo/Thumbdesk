import { DEFAULT_CHANNEL_IDENTITY, fontFamilySchema, fontLabel, type Channel, type ChannelIdentity, type ProjectBundle } from '@thumbdesk/shared';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Label, Segmented } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { FontSelect, useFontCss } from '@/components/font-select';
import { useOrgFonts } from '@/data/use-org-fonts';
import { OrgFontsSection } from './org-fonts-section';
import { useChannels, useCreateChannel, useUpdateChannel, useUpdateProject } from './useResources';
import { ChannelAssetsSection } from './channel-assets';

const SELECT = 'h-8 w-full rounded border border-border-strong bg-surface-2 px-2 text-sm';

/** Sample words in the identity's text style, on the neutral grey designs are judged on. */
function IdentitySample({ identity, className }: { identity: ChannelIdentity; className?: string }) {
  const words = identity.textCase === 'upper' ? 'CHỮ MẪU' : 'Chữ mẫu';
  const font = useFontCss(identity.fontFamily);
  return (
    <div className={className} style={{ background: '#222222' }}>
      <span
        style={{
          fontFamily: font,
          color: identity.textFill,
          WebkitTextStroke: `3px ${identity.textStroke}`,
          paintOrder: 'stroke fill',
          fontSize: 26,
          lineHeight: 1,
        }}
      >
        {words}
      </span>
      <span className="h-4 w-4 shrink-0 rounded-sm border border-white/20" style={{ background: identity.accentColor }} title={`Channel colour ${identity.accentColor}`} />
    </div>
  );
}

function ColorField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-1.5">
        <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-8 w-9 shrink-0 cursor-pointer rounded border border-border-strong bg-surface-2 p-0.5" />
        <span className="num text-xs text-text-2">{value}</span>
      </div>
    </div>
  );
}

/** The text style of the option the user is working on, to start an identity from a design they like. */
function styleOfOpenDesign(bundle: ProjectBundle): Pick<ChannelIdentity, 'fontFamily' | 'textFill' | 'textStroke' | 'textCase'> | null {
  const option = bundle.options.find((o) => o.id === bundle.project.selectedOptionId) ?? bundle.options[0];
  const text = option?.document.layers.find((l) => l.kind === 'text');
  if (!text || text.kind !== 'text') return null;
  // A bundled font or the organisation's upload (docs/12 #3).
  const font = fontFamilySchema.safeParse(text.fontFamily);
  const hex = /^#[0-9a-fA-F]{6}$/;
  if (!font.success || !hex.test(text.fill)) return null;
  return {
    fontFamily: font.data,
    textFill: text.fill.toUpperCase(),
    textStroke: text.strokeColor && hex.test(text.strokeColor) ? text.strokeColor.toUpperCase() : '#000000',
    textCase: text.text === text.text.toLocaleUpperCase('vi') ? 'upper' : 'as_typed',
  };
}

function IdentityFields({ value, onChange, bundle }: { value: ChannelIdentity; onChange: (v: ChannelIdentity) => void; bundle: ProjectBundle }) {
  const fromDesign = styleOfOpenDesign(bundle);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[1fr_auto] items-end gap-3">
        <IdentitySample identity={value} className="flex h-14 items-center justify-between gap-3 overflow-hidden rounded px-3" />
        {fromDesign && (
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange({ ...value, ...fromDesign })} title="Lấy font, màu chữ và màu viền của phương án đang mở">
            Use this project&apos;s text style
          </Button>
        )}
      </div>
      <div className="grid grid-cols-4 gap-3">
        <div>
          <Label htmlFor="identity-font">Font</Label>
          <FontSelect
            id="identity-font"
            className="h-8 text-sm"
            value={value.fontFamily}
            onChange={(next) => {
              const font = fontFamilySchema.safeParse(next);
              if (font.success) onChange({ ...value, fontFamily: font.data });
            }}
          />
        </div>
        <ColorField id="identity-fill" label="Text colour" value={value.textFill} onChange={(textFill) => onChange({ ...value, textFill })} />
        <ColorField id="identity-stroke" label="Outline" value={value.textStroke} onChange={(textStroke) => onChange({ ...value, textStroke })} />
        <ColorField id="identity-accent" label="Channel colour" value={value.accentColor} onChange={(accentColor) => onChange({ ...value, accentColor })} />
      </div>
      <div className="grid grid-cols-[7rem_1fr] gap-3">
        <div>
          <Label htmlFor="identity-words">Max words</Label>
          <Input
            id="identity-words"
            type="number"
            className="num"
            min={1}
            max={10}
            step={1}
            value={value.maxWords}
            onChange={(e) => onChange({ ...value, maxWords: Math.min(10, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
          />
        </div>
        <div>
          <Label>Letter case</Label>
          <Segmented
            ariaLabel="Letter case"
            value={value.textCase}
            onChange={(textCase) => onChange({ ...value, textCase })}
            options={[
              { value: 'upper', label: 'ALL CAPITALS' },
              { value: 'as_typed', label: 'As typed' },
            ]}
          />
        </div>
      </div>
      <div>
        <Label htmlFor="identity-notes" hint="optional">
          Style notes
        </Label>
        <textarea
          id="identity-notes"
          rows={2}
          maxLength={600}
          value={value.notes}
          placeholder="Ví dụ: mặt người luôn ở bên trái, có mũi tên đỏ chỉ vào chi tiết chính, không dùng emoji"
          onChange={(e) => onChange({ ...value, notes: e.target.value })}
          className="w-full resize-y rounded border border-border-strong bg-surface-2 px-2 py-1.5 text-xs placeholder:text-text-3"
        />
      </div>
    </div>
  );
}

type FormState = { name: string; isSaving: boolean; identity: ChannelIdentity };

/** Add a channel, or edit the open one: its name, and whether a design identity is saved with it. */
function ChannelForm({ bundle, channel, onDone }: { bundle: ProjectBundle; channel: Channel | null; onDone: () => void }) {
  const create = useCreateChannel();
  const update = useUpdateChannel();
  const setProject = useUpdateProject(bundle.project.id);
  const [form, setForm] = useState<FormState>({
    name: channel?.name ?? '',
    // A new channel starts with the choice on, so the look is saved unless the user says no.
    isSaving: channel ? channel.identity !== null : true,
    identity: channel?.identity ?? DEFAULT_CHANNEL_IDENTITY,
  });
  const isPending = create.isPending || update.isPending || setProject.isPending;
  const error = create.error ?? update.error ?? setProject.error;
  const identity = form.isSaving ? { ...form.identity, notes: form.identity.notes.trim() } : null;
  const name = form.name.trim();

  const submit = () => {
    if (!name) return;
    if (channel) return update.mutate({ id: channel.id, changes: { name, identity } }, { onSuccess: onDone });
    create.mutate({ name, identity }, { onSuccess: (made) => setProject.mutate({ channelId: made.id }, { onSuccess: onDone }) });
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div>
        <Label htmlFor="channel-form-name">{channel ? 'Channel name' : 'New channel name'}</Label>
        <Input id="channel-form-name" autoFocus={!channel} value={form.name} maxLength={80} placeholder="Tên kênh YouTube" onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </div>
      <Checkbox
        checked={form.isSaving}
        onChange={(isSaving) => setForm({ ...form, isSaving })}
        label="Save a design identity for this channel"
        description="Lưu thì mọi thumbnail sau của kênh tự dùng đúng font, màu và số chữ này. Không lưu thì AI tự chọn cho từng thumbnail."
      />
      {form.isSaving && <IdentityFields bundle={bundle} value={form.identity} onChange={(next) => setForm({ ...form, identity: next })} />}
      {channel && <OrgFontsSection />}
      {error && <p className="text-xs text-danger">{errorMessage(error)}</p>}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={!name || isPending}>
          {isPending ? 'Saving…' : channel ? (form.isSaving ? 'Save channel and identity' : 'Save channel without identity') : form.isSaving ? 'Add channel with identity' : 'Add channel without identity'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone} disabled={isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * The project's channel in card 1: pick a saved channel or add one, and see the design
 * identity saved for it. The identity is used by every later project on the channel.
 */
export function ChannelPanel({ bundle }: { bundle: ProjectBundle }) {
  const channels = useChannels();
  const setProject = useUpdateProject(bundle.project.id);
  const [mode, setMode] = useState<'view' | 'add' | 'edit'>('view');
  const current = bundle.channel;
  // The open project's channel is always offered, even when the list has not loaded.
  const list = [...(channels.data ?? []).filter((c) => c.id !== current.id), current].sort((a, b) => a.name.localeCompare(b.name));
  const identity = current.identity;
  const orgFonts = useOrgFonts().data ?? [];

  if (mode !== 'view') {
    return (
      <div className="mt-3 rounded border border-border bg-bg/40 p-3">
        <h3 className="mb-2 text-sm font-medium">{mode === 'add' ? 'Add a channel' : `Edit channel "${current.name}"`}</h3>
        <ChannelForm bundle={bundle} channel={mode === 'edit' ? current : null} onDone={() => setMode('view')} />
      </div>
    );
  }

  return (
    <div className="mt-3 rounded border border-border bg-bg/40 p-3">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Label htmlFor="channel-select">Channel</Label>
          <select id="channel-select" className={SELECT} value={current.id} disabled={setProject.isPending} onChange={(e) => setProject.mutate({ channelId: e.target.value })}>
            {list.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.identity ? '' : ' · no identity'}
              </option>
            ))}
          </select>
        </div>
        <Button size="sm" variant="outline" onClick={() => setMode('edit')}>
          <Pencil className="h-3.5 w-3.5" aria-hidden />
          Edit
        </Button>
        <Button size="sm" variant="outline" onClick={() => setMode('add')}>
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Add channel
        </Button>
      </div>
      {setProject.isError && <p className="mt-1.5 text-xs text-danger">{errorMessage(setProject.error)}</p>}
      {identity ? (
        <div className="mt-3 flex items-center gap-3">
          <IdentitySample identity={identity} className="flex h-12 w-44 shrink-0 items-center justify-between gap-2 overflow-hidden rounded px-2.5" />
          <div className="min-w-0 flex-1 text-xs">
            <StatusDot tone="success" label="Design identity saved" />
            <p className="mt-0.5 text-text-2">
              {fontLabel(identity.fontFamily, orgFonts)} · tối đa <span className="num">{identity.maxWords}</span> chữ · {identity.textCase === 'upper' ? 'viết hoa' : 'giữ như bạn gõ'}
            </p>
            {identity.notes && <p className="mt-0.5 line-clamp-2 text-text-3">{identity.notes}</p>}
          </div>
        </div>
      ) : (
        <div className="mt-3 flex items-center gap-3 text-xs">
          <div className="min-w-0 flex-1">
            <StatusDot tone="neutral" label="No design identity saved" />
            <p className="mt-0.5 text-text-2">Kênh này chưa lưu nhận diện, nên AI tự chọn font và màu cho từng thumbnail.</p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setMode('edit')}>
            Save an identity
          </Button>
        </div>
      )}
      <p className="mt-2 text-xs text-text-3">Kênh nhớ nhận diện và chủ đề đã dùng. Dự án mới tự bắt đầu với kênh và chủ đề của lần làm gần nhất.</p>
      <ChannelAssetsSection channel={current} maxImageBytes={bundle.limits.maxImageBytes} />
    </div>
  );
}
