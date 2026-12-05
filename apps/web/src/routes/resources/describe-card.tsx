import { isSameChannelName, type ProjectBundle } from '@thumbdesk/shared';
import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { Card, CardHeader } from '@/components/ui/card';
import { Input, Label, Textarea } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { useChannels, useUpdateProject, type ProjectFields } from './useResources';

export type DescribeDraft = { description: string; videoTitle: string; channelName: string };

/** What the server has for the three fields of the card. */
export function savedDraft(bundle: ProjectBundle): DescribeDraft {
  return { description: bundle.project.description, videoTitle: bundle.project.videoTitle, channelName: bundle.channel.name };
}

/** The fields of the draft that differ from `saved`. An emptied channel name is not a change. */
export function draftChanges(draft: DescribeDraft, saved: DescribeDraft): ProjectFields {
  const changes: ProjectFields = {};
  if (draft.description !== saved.description) changes.description = draft.description;
  if (draft.videoTitle !== saved.videoTitle) changes.videoTitle = draft.videoTitle;
  const channelName = draft.channelName.trim();
  if (channelName && !isSameChannelName(channelName, saved.channelName)) changes.channelName = channelName;
  return changes;
}

/** Card 1. Saves on blur; the page reads the draft so "Create with AI" never runs on stale text. */
export function DescribeCard({ bundle, draft, onDraft }: { bundle: ProjectBundle; draft: DescribeDraft; onDraft: (d: DescribeDraft) => void }) {
  const update = useUpdateProject(bundle.project.id);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const channels = useChannels();
  const lastSaved = useRef<DescribeDraft>(savedDraft(bundle));

  const save = () => {
    const changes = draftChanges(draft, lastSaved.current);
    // An emptied Channel field, or the same name typed in other letter case, goes back to the saved name.
    if (changes.channelName === undefined && draft.channelName !== lastSaved.current.channelName) onDraft({ ...draft, channelName: lastSaved.current.channelName });
    if (Object.keys(changes).length === 0) return;
    update.mutate(changes, {
      onSuccess: () => {
        lastSaved.current = { ...lastSaved.current, ...changes };
        setSavedAt(Date.now());
      },
    });
  };

  useEffect(() => {
    lastSaved.current = { description: bundle.project.description, videoTitle: bundle.project.videoTitle, channelName: bundle.channel.name };
  }, [bundle.project.description, bundle.project.videoTitle, bundle.channel.name]);

  // A name that matched an existing channel is shown the way that channel writes it.
  useEffect(() => {
    if (draft.channelName !== bundle.channel.name && isSameChannelName(draft.channelName, bundle.channel.name)) onDraft({ ...draft, channelName: bundle.channel.name });
    // Only when the saved channel changes, not on every keystroke.
  }, [bundle.channel.name]);

  return (
    <Card>
      <CardHeader
        step={1}
        title="Describe the thumbnail"
        hint="Yêu cầu của bạn, viết tự nhiên như nói với designer"
        action={
          update.isPending ? (
            <StatusDot tone="accent" label="Saving" isPulsing />
          ) : update.isError ? (
            <StatusDot tone="danger" label="Not saved" />
          ) : savedAt ? (
            <StatusDot tone="success" label="Saved" />
          ) : null
        }
      />
      <Label htmlFor="description">Description</Label>
      <Textarea
        id="description"
        rows={4}
        value={draft.description}
        maxLength={2000}
        placeholder="Ví dụ: mặt người thợ ngạc nhiên nhìn về phía xe, chữ tối đa 3 từ, màu đỏ là chính"
        onChange={(e) => onDraft({ ...draft, description: e.target.value })}
        onBlur={save}
      />
      <div className="mt-3 grid grid-cols-[1fr_14rem] gap-3">
        <div>
          <Label htmlFor="video-title">Video title</Label>
          <Input id="video-title" value={draft.videoTitle} maxLength={100} onChange={(e) => onDraft({ ...draft, videoTitle: e.target.value })} onBlur={save} />
        </div>
        <div>
          <Label htmlFor="channel-name">Channel</Label>
          <Input
            id="channel-name"
            list="channel-names"
            value={draft.channelName}
            maxLength={80}
            autoComplete="off"
            onChange={(e) => onDraft({ ...draft, channelName: e.target.value })}
            onBlur={save}
          />
          <datalist id="channel-names">
            {channels.data?.map((c) => <option key={c.id} value={c.name} />)}
          </datalist>
        </div>
      </div>
      <p className="mt-1.5 text-xs text-text-3">Channel là tên kênh YouTube của video này. Bạn gõ tên kênh của bạn; đội AI và hồ sơ khi xuất dùng đúng tên này.</p>
      {update.isError && <p className="mt-2 text-xs text-danger">{errorMessage(update.error)} Bạn sửa lại ô vừa nhập để lưu lại.</p>}
    </Card>
  );
}
