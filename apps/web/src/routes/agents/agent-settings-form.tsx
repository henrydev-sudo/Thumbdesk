import { AGENT_MODES, MAX_AGENT_INSTRUCTIONS, MAX_SYSTEM_PROMPT, MAX_TRAINING_EXAMPLES, type AgentConfig, type AgentMode, type AgentsOverview, type TrainingExample } from '@thumbdesk/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Banner } from '@/components/ui/feedback';
import { Input, Label, Segmented, Textarea } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { useAccount } from '@/data/use-session';
import { useSaveAgentSettings } from './useAgents';

const MODE_LABEL: Record<AgentMode, string> = { auto: 'Auto', real: 'Real', simulated: 'Simulated' };
const MODE_HELP: Record<AgentMode, string> = {
  auto: 'Theo cài đặt của máy chủ (tệp .env).',
  real: 'Luôn chạy bằng AI thật, nếu máy chủ có đủ khoá cho agent này.',
  simulated: 'Luôn chạy giả lập, không gọi AI. Hợp để thử giao diện mà không tốn lượt.',
};

type Draft = { mode: AgentMode; textModel: string; imageModel: string; draftModel: string; instructions: string; examples: TrainingExample[]; promptOverrides: Record<string, string> };

function draftOf(agent: AgentConfig): Draft {
  const s = agent.settings;
  return { mode: s.mode, textModel: s.textModel ?? '', imageModel: s.imageModel ?? '', draftModel: s.draftModel ?? '', instructions: s.instructions, examples: s.examples, promptOverrides: s.promptOverrides };
}

function textModelHelp(overview: AgentsOverview, agent: AgentConfig): string {
  if (overview.textProvider === 'mcp-bridge') return 'Máy chủ đang hỏi Claude qua cầu nối MCP: phiên Claude trả lời tự chọn model, nên ô này chỉ có tác dụng khi máy chủ dùng khoá API Claude.';
  return agent.defaults.textModel ? `Để trống là dùng model mặc định của máy chủ: ${agent.defaults.textModel}.` : 'Để trống là dùng model mặc định của máy chủ.';
}

function imageModelHelp(overview: AgentsOverview, agent: AgentConfig): string {
  if (agent.agentId === 'cutout') {
    return overview.hasFalKey ? `Model cắt nền trên fal.ai. Để trống là ${agent.defaults.imageModel ?? 'model mặc định'}.` : 'Máy chủ chưa có khoá fal.ai nên đang cắt nền bằng chương trình trên máy. Ô này có tác dụng khi có khoá.';
  }
  return overview.hasFalKey ? `Model vẽ ảnh trên fal.ai. Để trống là ${agent.defaults.imageModel ?? 'model mặc định'}.` : 'Máy chủ chưa có khoá fal.ai nên Claude vẽ ảnh minh hoạ dạng SVG. Ô này có tác dụng khi có khoá.';
}

function ExampleEditor({ index, example, onChange, onRemove }: { index: number; example: TrainingExample; onChange: (e: TrainingExample) => void; onRemove: () => void }) {
  return (
    <li className="rounded border border-border p-2.5">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="text-xs font-medium text-text-2">Example {index + 1}</span>
        <span className="flex-1" />
        <Button size="icon-sm" variant="ghost" aria-label={`Remove example ${index + 1}`} title="Bỏ ví dụ này" onClick={onRemove}>
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
      <Label htmlFor={`example-situation-${index}`}>Situation</Label>
      <Textarea
        id={`example-situation-${index}`}
        className="min-h-12 text-sm"
        rows={2}
        maxLength={600}
        placeholder="Ví dụ: Video phục chế xe cũ, tiêu đề dài, ảnh nền tối"
        value={example.situation}
        onChange={(e) => onChange({ ...example, situation: e.target.value })}
      />
      <Label htmlFor={`example-answer-${index}`}>Wanted answer</Label>
      <Textarea
        id={`example-answer-${index}`}
        className="min-h-12 text-sm"
        rows={2}
        maxLength={1200}
        placeholder="Ví dụ: Chữ 2 từ, in hoa, vàng viền đen, đặt bên trái, không che mặt"
        value={example.goodAnswer}
        onChange={(e) => onChange({ ...example, goodAnswer: e.target.value })}
      />
    </li>
  );
}

/**
 * How one agent runs and what it is taught. Every save is a new version; the next run uses
 * it and records its number. `onDirtyChange` lets the page warn before leaving unsaved work.
 */
export function AgentSettingsForm({ overview, agent, onDirtyChange }: { overview: AgentsOverview; agent: AgentConfig; onDirtyChange: (isDirty: boolean) => void }) {
  const save = useSaveAgentSettings(agent.agentId);
  // How the organisation's agents run is the owner's call; the API refuses members too.
  const canEdit = useAccount()?.role !== 'member';
  const saved = useMemo(() => draftOf(agent), [agent]);
  const [draft, setDraft] = useState<Draft>(saved);
  useEffect(() => setDraft(saved), [saved]);
  const isDirty = JSON.stringify(draft) !== JSON.stringify(saved);
  useEffect(() => onDirtyChange(isDirty), [isDirty, onDirtyChange]);

  const hasEmptyExample = draft.examples.some((e) => e.situation.trim().length < 4 || e.goodAnswer.trim().length < 4);
  const hasShortPrompt = Object.values(draft.promptOverrides).some((text) => text.trim().length < 20);
  const canSave = isDirty && !hasEmptyExample && !hasShortPrompt;
  /** A prompt equal to the built-in one is not an edit. */
  const setPrompt = (id: string, text: string, builtIn: string) =>
    setDraft((d) => {
      const promptOverrides = { ...d.promptOverrides };
      if (text === builtIn) delete promptOverrides[id];
      else promptOverrides[id] = text;
      return { ...d, promptOverrides };
    });
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const submit = () => save.mutate({ baseVersion: agent.settings.version, ...draft });
  const s = agent.settings;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave && canEdit) submit();
      }}
    >
      {!canEdit && <Banner tone="info">Chỉ chủ tổ chức đổi được cách agent chạy. Bạn xem được cài đặt đang dùng.</Banner>}
      {/* A disabled fieldset turns every field and button inside it off at once. */}
      <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
      <Card>
        <CardHeader title="How it runs" hint="Chọn agent chạy thật hay giả lập, và model nó dùng. Lần chạy sau dùng cài đặt mới." />
        <div className="space-y-3">
          <div>
            <Label>Mode</Label>
            <Segmented ariaLabel="Mode" value={draft.mode} onChange={(v) => set('mode', v)} options={AGENT_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
            <p className="mt-1 text-xs text-text-2">{MODE_HELP[draft.mode]}</p>
          </div>
          {agent.usesTextModel && (
            <div>
              <Label htmlFor="text-model" hint="optional">
                Language model
              </Label>
              <Input id="text-model" className="max-w-md font-mono text-xs" value={draft.textModel} maxLength={120} placeholder={agent.defaults.textModel ?? 'Server default'} onChange={(e) => set('textModel', e.target.value)} />
              <p className="mt-1 text-xs text-text-2">{textModelHelp(overview, agent)}</p>
            </div>
          )}
          {agent.usesImageModel && (
            <div>
              <Label htmlFor="image-model" hint="optional">
                {agent.agentId === 'cutout' ? 'Background removal model' : 'Drawing model'}
              </Label>
              <Input id="image-model" className="max-w-md font-mono text-xs" value={draft.imageModel} maxLength={120} placeholder={agent.defaults.imageModel ?? 'Server default'} onChange={(e) => set('imageModel', e.target.value)} />
              <p className="mt-1 text-xs text-text-2">{imageModelHelp(overview, agent)}</p>
            </div>
          )}
          {agent.usesDraftModel && (
            <div>
              <Label htmlFor="draft-model" hint="optional">
                Draft score model
              </Label>
              <Input id="draft-model" className="max-w-md font-mono text-xs" value={draft.draftModel} maxLength={120} placeholder="Same as the language model" onChange={(e) => set('draftModel', e.target.value)} />
              <p className="mt-1 text-xs text-text-2">
                Model rẻ hơn cho "Draft score": chấm nhanh trên ảnh nhỏ, không dùng để duyệt. Để trống là dùng model ở trên. Khi có model này, Critic chấm lại sau khi bạn giữ một lần sửa bằng điểm nháp; bạn bấm Score để có điểm đầy đủ trước khi duyệt.
              </p>
            </div>
          )}
        </div>
      </Card>

      {agent.usesTextModel && (
        <Card>
          <CardHeader
            title="Training"
            hint="Hướng dẫn và ví dụ được đặt sau khung lệnh cố định của agent, áp dụng cho mọi kênh và chủ đề. Chỉ yêu cầu của bạn trong từng thumbnail và định dạng câu trả lời được ưu tiên hơn."
          />
          <Label htmlFor="instructions" hint={`${draft.instructions.length} / ${MAX_AGENT_INSTRUCTIONS}`}>
            Instructions
          </Label>
          <Textarea
            id="instructions"
            className="min-h-28 text-sm"
            maxLength={MAX_AGENT_INSTRUCTIONS}
            placeholder="Ví dụ: Chữ tối đa ba từ, in hoa. Không đặt chữ lên mặt người. Ưu tiên màu vàng và trắng."
            value={draft.instructions}
            onChange={(e) => set('instructions', e.target.value)}
          />
          <div className="mb-1.5 mt-3 flex items-center gap-2">
            <span className="text-xs font-medium text-text-2">
              Examples <span className="num font-normal text-text-3">{draft.examples.length} / {MAX_TRAINING_EXAMPLES}</span>
            </span>
            <span className="flex-1" />
            <Button size="sm" variant="outline" disabled={draft.examples.length >= MAX_TRAINING_EXAMPLES} onClick={() => set('examples', [...draft.examples, { situation: '', goodAnswer: '' }])}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Add example
            </Button>
          </div>
          {draft.examples.length === 0 ? (
            <p className="rounded border border-dashed border-border px-3 py-2.5 text-xs text-text-2">Chưa có ví dụ nào. Bạn thêm một tình huống và câu trả lời mong muốn để agent hiểu cách đội làm.</p>
          ) : (
            <ol className="space-y-2">
              {draft.examples.map((example, i) => (
                <ExampleEditor
                  key={i}
                  index={i}
                  example={example}
                  onChange={(next) => set('examples', draft.examples.map((e, j) => (j === i ? next : e)))}
                  onRemove={() => set('examples', draft.examples.filter((_, j) => j !== i))}
                />
              ))}
            </ol>
          )}
          {hasEmptyExample && <p className="mt-1.5 text-xs text-warning">Mỗi ví dụ cần cả tình huống và câu trả lời, ít nhất 4 ký tự.</p>}
        </Card>
      )}

      {agent.prompts.length > 0 && (
        <Card>
          <CardHeader
            title="System prompts"
            hint="Khung lệnh agent gửi kèm mỗi lần chạy: vai trò và quy tắc chung. Bạn sửa được từng khung; định dạng câu trả lời do ứng dụng kiểm tra riêng nên sửa khung không làm hỏng dữ liệu. Hướng dẫn và ví dụ ở trên vẫn được nối sau khung."
          />
          <div className="space-y-2">
            {agent.prompts.map((p) => {
              const value = draft.promptOverrides[p.id] ?? p.builtIn;
              const isEdited = draft.promptOverrides[p.id] !== undefined;
              const isTooShort = value.trim().length < 20;
              return (
                <details key={p.id} className="rounded border border-border" open={isEdited || undefined}>
                  <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">{p.label}</span>
                    <StatusDot tone={isEdited ? 'accent' : 'muted'} label={isEdited ? 'Edited' : 'Built-in'} className="text-text-2" />
                  </summary>
                  <div className="border-t border-border p-3">
                    <Label htmlFor={`prompt-${p.id}`} hint={`${value.length} / ${MAX_SYSTEM_PROMPT}`}>
                      System prompt
                    </Label>
                    <Textarea
                      id={`prompt-${p.id}`}
                      className="min-h-40 font-mono text-xs"
                      maxLength={MAX_SYSTEM_PROMPT}
                      value={value}
                      onChange={(e) => setPrompt(p.id, e.target.value, p.builtIn)}
                    />
                    <div className="mt-1.5 flex items-center gap-2">
                      <p className="min-w-0 flex-1 text-xs text-text-2">{isTooShort ? 'Khung lệnh cần ít nhất 20 ký tự.' : isEdited ? 'Bản sửa của bạn sẽ thay khung gốc từ lần chạy sau.' : 'Đang dùng khung gốc.'}</p>
                      <Button size="sm" variant="ghost" disabled={!isEdited} onClick={() => setPrompt(p.id, p.builtIn, p.builtIn)}>
                        Reset to built-in
                      </Button>
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        </Card>
      )}

      </fieldset>
      {save.isError && <Banner tone="danger">{errorMessage(save.error)}</Banner>}
      <div className={`${canEdit ? 'flex' : 'hidden'} sticky bottom-0 items-center gap-3 border-t border-border bg-bg/95 py-3`}>
        <p className="min-w-0 flex-1 text-xs text-text-2">
          {s.version === 0 ? 'Đang dùng cài đặt gốc, chưa lưu lần nào.' : `Version ${s.version}${s.updatedAt ? ` · lưu ${formatDateTime(s.updatedAt)}` : ''}${s.updatedByName ? ` · ${s.updatedByName}` : ''}`}
          {isDirty && ' · Có thay đổi chưa lưu.'}
        </p>
        <Button variant="ghost" disabled={!isDirty || save.isPending} onClick={() => setDraft(saved)}>
          Discard changes
        </Button>
        <Button type="submit" variant="primary" disabled={!canSave || save.isPending}>
          {save.isPending ? 'Saving…' : `Save as version ${s.version + 1}`}
        </Button>
      </div>
    </form>
  );
}
