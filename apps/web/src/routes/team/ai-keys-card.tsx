import { AI_KEY_LABELS, AI_KEY_PROVIDERS, type AiKeyProvider } from '@thumbdesk/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Input } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { errorMessage } from '@/lib/api';
import { useAiKeys, useSaveAiKey } from './use-team';

const WHERE_TO_GET: Record<AiKeyProvider, string> = {
  anthropic: 'Khoá bắt đầu bằng sk-ant-, lấy ở trang API keys của Anthropic Console. Dùng cho mọi agent viết và nhìn ảnh.',
  fal: 'Khoá lấy ở trang Keys của fal.ai. Dùng để cắt nền và vẽ ảnh mới.',
};

function KeyRow({ provider, hint }: { provider: AiKeyProvider; hint: string | null }) {
  const save = useSaveAiKey();
  const [isEditing, setIsEditing] = useState(false);
  const [key, setKey] = useState('');
  const label = AI_KEY_LABELS[provider];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      { provider, key: key.trim() },
      {
        onSuccess: () => {
          setIsEditing(false);
          setKey('');
        },
      },
    );
  };
  return (
    <div className="space-y-2 border-t border-border py-3 first:border-t-0 first:pt-0">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{label}</p>
          <StatusDot tone={hint ? 'success' : 'muted'} label={hint ? `Set · ends in ${hint}` : 'Not set · uses ThumbDesk’s'} />
        </div>
        {!isEditing && (
          <Button size="sm" variant="outline" onClick={() => {
              save.reset();
              setIsEditing(true);
            }}>
            {hint ? `Replace ${label} key` : `Add ${label} key`}
          </Button>
        )}
        {!isEditing && hint && (
          <Button size="sm" variant="ghost" className="text-danger hover:bg-danger/10 hover:text-danger" disabled={save.isPending} onClick={() => save.mutate({ provider, key: null })}>
            Remove
          </Button>
        )}
      </div>
      {isEditing && (
        <form onSubmit={submit} className="space-y-2">
          <Input type="password" autoComplete="off" spellCheck={false} required minLength={20} value={key} onChange={(e) => setKey(e.target.value)} aria-label={`${label} API key`} placeholder="Paste the key" />
          <p className="text-xs text-text-3">{WHERE_TO_GET[provider]}</p>
          <div className="flex gap-1">
            <Button type="submit" size="sm" variant="outline" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : `Save ${label} key`}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => {
                setIsEditing(false);
                setKey('');
              }}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {save.isError && <p className="text-xs text-danger">{errorMessage(save.error)}</p>}
    </div>
  );
}

/**
 * The organisation's own AI keys (docs/09 section 8, question 4). A key is sealed on the server
 * and never shown again, only its last four characters.
 */
export function AiKeysCard() {
  const keys = useAiKeys(true);
  return (
    <Card>
      <CardHeader
        title="Your own AI keys"
        hint={
          keys.data
            ? `Không bắt buộc. Việc chạy bằng khoá của tổ chức trả tiền mô hình thẳng cho nhà cung cấp; ThumbDesk chỉ tính phí phần mềm, ${keys.data.ownKeyPercent}% giá thường. Khoá được mã hoá và không hiện lại.`
            : undefined
        }
      />
      {keys.isPending ? (
        <SkeletonRows rows={2} />
      ) : keys.isError ? (
        <ErrorState message={errorMessage(keys.error)} onRetry={() => void keys.refetch()} />
      ) : (
        <div>
          {AI_KEY_PROVIDERS.map((p) => (
            <KeyRow key={p} provider={p} hint={keys.data[p]} />
          ))}
        </div>
      )}
    </Card>
  );
}
