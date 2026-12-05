import type { ProjectBundle } from '@thumbdesk/shared';
import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { Card, CardHeader } from '@/components/ui/card';
import { Input, Label, Textarea } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { ChannelPanel } from './channel-panel';
import { useUpdateProject, type ProjectFields } from './useResources';

export type DescribeDraft = { description: string; videoTitle: string };

/** What the server has for the two text fields of the card. */
export function savedDraft(bundle: ProjectBundle): DescribeDraft {
  return { description: bundle.project.description, videoTitle: bundle.project.videoTitle };
}

/** The fields of the draft that differ from `saved`. */
export function draftChanges(draft: DescribeDraft, saved: DescribeDraft): ProjectFields {
  const changes: ProjectFields = {};
  if (draft.description !== saved.description) changes.description = draft.description;
  if (draft.videoTitle !== saved.videoTitle) changes.videoTitle = draft.videoTitle;
  return changes;
}

/**
 * Card 1: the request, the video title and the channel. The text saves on blur; the page
 * reads the draft so "Create with AI" never runs on stale text. The channel saves when picked.
 */
export function DescribeCard({ bundle, draft, onDraft }: { bundle: ProjectBundle; draft: DescribeDraft; onDraft: (d: DescribeDraft) => void }) {
  const update = useUpdateProject(bundle.project.id);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const lastSaved = useRef<DescribeDraft>(savedDraft(bundle));

  const save = () => {
    const changes = draftChanges(draft, lastSaved.current);
    if (Object.keys(changes).length === 0) return;
    update.mutate(changes, {
      onSuccess: () => {
        lastSaved.current = { ...lastSaved.current, ...changes };
        setSavedAt(Date.now());
      },
    });
  };

  useEffect(() => {
    lastSaved.current = { description: bundle.project.description, videoTitle: bundle.project.videoTitle };
  }, [bundle.project.description, bundle.project.videoTitle]);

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
      <div className="mt-3">
        <Label htmlFor="video-title">Video title</Label>
        <Input id="video-title" value={draft.videoTitle} maxLength={100} onChange={(e) => onDraft({ ...draft, videoTitle: e.target.value })} onBlur={save} />
      </div>
      {update.isError && <p className="mt-2 text-xs text-danger">{errorMessage(update.error)} Bạn sửa lại ô vừa nhập để lưu lại.</p>}
      <ChannelPanel bundle={bundle} />
    </Card>
  );
}
