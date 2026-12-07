import { formatFrameTime, LAYER_KIND_LABELS, LAYER_KINDS, videoFrameNote, type LayerKind, type SourceImage } from '@thumbdesk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Film, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ProgressBar } from '@/components/ui/feedback';
import { StatusDot } from '@/components/ui/status';
import { keys } from '@/data/keys';
import { uploadSourceImage } from '@/data/use-source-images';
import { errorMessage } from '@/lib/api';
import { formatBytes } from '@/lib/format';

/** Most videos are 24 to 30 frames a second; the browser does not say which, so a step is 1/30 s. */
const FRAME_STEP = 1 / 30;
const VIDEO_ACCEPT = 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm';
const UNSUPPORTED = 'Trình duyệt không mở được video này: định dạng hoặc codec chưa được hỗ trợ. Bạn xuất một ảnh tĩnh từ phần mềm dựng phim (ví dụ Premiere, CapCut) rồi tải ảnh đó lên.';

type Taken = { key: string; label: string; progress: number; error: string | null; isDone: boolean };

/** A file name for the frame: the video's name and the time, e.g. "interview-frame-01-23.4.png". */
function frameFileName(videoName: string, seconds: number): string {
  const stem = videoName.replace(/\.[^.]+$/, '').slice(0, 80) || 'video';
  return `${stem}-frame-${formatFrameTime(seconds).replace(':', '-')}.png`;
}

function drawFrame(video: HTMLVideoElement): Promise<Blob> {
  const canvas = document.createElement('canvas');
  // The frame at the video's own size, not the size it is shown at.
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext('2d');
  if (!context) return Promise.reject(new Error('Trình duyệt không vẽ được khung hình.'));
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Trình duyệt không lưu được khung hình.'))), 'image/png'));
}

/**
 * "From a video file" (docs/12 #2): the user opens a video from their computer, finds a moment
 * and keeps that frame as a PNG original, as many times as they like. The video never leaves the
 * computer; each frame is uploaded with a note such as "frame 01:23.4 of interview.mp4".
 */
export function VideoFramePicker({
  projectId,
  maxImageBytes,
  defaultKind,
  onUploaded,
  onClose,
}: {
  projectId: string;
  maxImageBytes: number;
  defaultKind: LayerKind;
  /** A frame was stored as an original of the project. */
  onUploaded?: (source: SourceImage) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  /** True while the length of a file that does not store it is being found. */
  const isProbing = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [kind, setKind] = useState<LayerKind>(defaultKind);
  const [taken, setTaken] = useState<Taken[]>([]);

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  useEffect(() => {
    // Caught before the Design editor sees it: keys here must not change the design behind.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return;
      e.stopPropagation();
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const open = (picked: File | undefined) => {
    if (!picked) return;
    setLoadError(null);
    setIsReady(false);
    setTime(0);
    setDuration(0);
    isProbing.current = false;
    setFile(picked);
    setUrl(URL.createObjectURL(picked));
  };

  const seek = (to: number) => {
    const v = video.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.min(Math.max(0, to), duration || v.duration || 0);
    setTime(v.currentTime);
  };

  const useFrame = () => {
    const v = video.current;
    if (!v || !file || !isReady) return;
    const at = v.currentTime;
    const label = formatFrameTime(at);
    const key = `${at}-${Math.random().toString(36).slice(2)}`;
    setTaken((list) => [...list, { key, label, progress: 0, error: null, isDone: false }]);
    const update = (changes: Partial<Taken>) => setTaken((list) => list.map((t) => (t.key === key ? { ...t, ...changes } : t)));
    drawFrame(v)
      .then((blob) => {
        if (blob.size > maxImageBytes) throw new Error(`Khung hình ${formatBytes(blob.size)} vượt giới hạn ${formatBytes(maxImageBytes)}. Bạn xuất ảnh nhỏ hơn từ phần mềm dựng phim.`);
        const frame = new File([blob], frameFileName(file.name, at), { type: 'image/png' });
        return uploadSourceImage(projectId, kind, frame, (progress) => update({ progress }), videoFrameNote(at, file.name));
      })
      .then(async (source) => {
        await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
        update({ isDone: true, progress: 1 });
        onUploaded?.(source);
      })
      .catch((e: unknown) => update({ error: errorMessage(e) }));
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="video-frame-title" className="flex max-h-full w-full max-w-4xl flex-col rounded-lg border border-border bg-surface shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-3">
          <div>
            <h2 id="video-frame-title" className="text-lg font-semibold">
              Frames from a video
            </h2>
            <p className="text-xs text-text-2">Video chỉ mở trong máy bạn, không được tải lên. Mỗi khung hình bạn chọn được lưu thành ảnh gốc PNG, kèm ghi chú thời điểm.</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close frames from a video">
            <X className="h-4 w-4" aria-hidden />
            Close
          </Button>
        </div>
        <div className="scrollbar-thin min-h-0 overflow-y-auto px-5 py-4">
          <input
            ref={input}
            type="file"
            hidden
            accept={VIDEO_ACCEPT}
            aria-label="Video file"
            onChange={(e) => {
              open(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {!url ? (
            <EmptyState
              text="Bạn chọn một file video trong máy (mp4, mov hoặc webm) để lấy khung hình."
              action={
                <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
                  <Film className="h-3.5 w-3.5" aria-hidden />
                  Choose a video file
                </Button>
              }
            />
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-sm">
                  <span className="num">{file?.name}</span>
                  <span className="text-text-3"> · {formatBytes(file?.size ?? 0)}</span>
                </p>
                <Button size="sm" variant="ghost" onClick={() => input.current?.click()}>
                  Choose another video
                </Button>
              </div>
              {loadError ? (
                <div className="mt-2 rounded border border-danger/50 bg-danger/10 p-3 text-sm" role="alert">
                  <StatusDot tone="danger" label="Cannot open this video" />
                  <p className="mt-1 text-text-2">{loadError}</p>
                </div>
              ) : (
                <>
                  <div className="mt-2 flex justify-center rounded bg-[#222222]">
                    <video
                      ref={video}
                      src={url}
                      controls
                      muted
                      playsInline
                      preload="auto"
                      className="max-h-[52vh] max-w-full"
                      aria-label={`Video ${file?.name ?? ''}`}
                      onLoadedMetadata={(e) => {
                        const v = e.currentTarget;
                        // A file the browser reads but cannot draw (no picture track, or an unsupported codec) has no size.
                        if (!v.videoWidth || !v.videoHeight) return setLoadError(UNSUPPORTED);
                        if (Number.isFinite(v.duration)) return setDuration(v.duration);
                        // Recorded webm files often do not store their length: seeking far ahead makes the browser find it.
                        isProbing.current = true;
                        v.currentTime = 1e7;
                      }}
                      onLoadedData={() => setIsReady(true)}
                      onTimeUpdate={(e) => !isProbing.current && setTime(e.currentTarget.currentTime)}
                      onSeeked={(e) => !isProbing.current && setTime(e.currentTarget.currentTime)}
                      onDurationChange={(e) => {
                        const v = e.currentTarget;
                        if (!Number.isFinite(v.duration)) return;
                        setDuration(v.duration);
                        if (isProbing.current) {
                          isProbing.current = false;
                          v.currentTime = 0;
                        }
                      }}
                      onError={() => setLoadError(UNSUPPORTED)}
                    />
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <Button size="icon-sm" variant="outline" aria-label="Previous frame" title="Previous frame" onClick={() => seek(time - FRAME_STEP)} disabled={!isReady}>
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                    <Button size="icon-sm" variant="outline" aria-label="Next frame" title="Next frame" onClick={() => seek(time + FRAME_STEP)} disabled={!isReady}>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                    <input
                      type="range"
                      aria-label="Video position"
                      className="h-4 min-w-0 flex-1 accent-accent"
                      min={0}
                      max={duration || 0}
                      step={FRAME_STEP}
                      value={Math.min(time, duration || 0)}
                      disabled={!isReady || !duration}
                      onChange={(e) => seek(Number(e.target.value))}
                    />
                    <span className="num w-28 text-right text-xs text-text-2" aria-live="off">
                      {formatFrameTime(time)} / {formatFrameTime(duration)}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <label htmlFor="video-frame-zone" className="text-xs text-text-3">
                      Zone
                    </label>
                    <select id="video-frame-zone" className="h-8 rounded border border-border-strong bg-surface-2 px-2 text-sm" value={kind} onChange={(e) => setKind(e.target.value as LayerKind)}>
                      {LAYER_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {LAYER_KIND_LABELS[k]}
                        </option>
                      ))}
                    </select>
                    <Button size="sm" variant="outline" onClick={useFrame} disabled={!isReady}>
                      Use this frame
                    </Button>
                    <span className="text-xs text-text-3">{isReady ? 'Bạn dùng được nhiều khung hình, mỗi lần một ảnh gốc.' : 'Đang mở video…'}</span>
                  </div>
                </>
              )}
              {taken.length > 0 && (
                <ul className="mt-3 space-y-1.5" aria-label="Frames taken" aria-live="polite">
                  {taken.map((t) => (
                    <li key={t.key} className="text-xs">
                      <div className="flex items-center gap-2">
                        <span className="num">Frame {t.label}</span>
                        {t.error ? <StatusDot tone="danger" label="Not saved" /> : t.isDone ? <StatusDot tone="success" label="Saved as an original" /> : <StatusDot tone="accent" label="Saving" isPulsing />}
                      </div>
                      {t.error ? <p className="text-danger">{t.error}</p> : !t.isDone && <ProgressBar value={t.progress} className="mt-0.5" />}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
