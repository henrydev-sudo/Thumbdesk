import {
  YOUTUBE_IMAGE_FORMATS,
  YOUTUBE_IMAGE_SIZES,
  YOUTUBE_SIZE_TARGETS,
  youtubeImagePath,
  type YoutubeImageFormat,
  type YoutubeImageOptions,
  type YoutubeImageSize,
  type YoutubeSizeTarget,
} from '@thumbdesk/shared';
import { Download } from 'lucide-react';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/cn';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox, Segmented } from '@/components/ui/field';

const SIZE_NOTES: Record<YoutubeImageSize, string> = {
  '1280x720': 'Khuyên dùng. Đúng cỡ YouTube đề xuất.',
  '1920x1080': 'Nét hơn trên TV và màn hình lớn, dựng lại từ cùng các layer.',
};

const FORMAT_NOTES: Record<YoutubeImageFormat, { label: string; note: string }> = {
  jpg: { label: 'JPG', note: 'Khuyên dùng. Nhẹ nhất ở cùng độ nét.' },
  png: { label: 'PNG', note: 'Giữ chữ và mảng màu phẳng sắc nét. Khi vượt mức dung lượng, phần mềm giảm số màu.' },
};

const SIZE_KEYS = Object.keys(YOUTUBE_IMAGE_SIZES) as YoutubeImageSize[];
const TARGET_KEYS = Object.keys(YOUTUBE_SIZE_TARGETS) as YoutubeSizeTarget[];

/** Every image the choice makes, in zip order. */
export function youtubeImagePaths(options: YoutubeImageOptions): string[] {
  return options.sizes.flatMap((size) => options.formats.map((format) => youtubeImagePath(size, format)));
}

/** Expected bytes of one image: the browser estimate, never more than the size target. */
export function youtubeImageEstimate(path: string, options: YoutubeImageOptions, estimates: Record<string, number> | undefined): number | null {
  const estimate = estimates?.[path];
  return estimate === undefined ? null : Math.min(estimate, YOUTUBE_SIZE_TARGETS[options.target].maxBytes);
}

export function YoutubeImages({
  options,
  onOptions,
  estimates,
  exportedFiles,
  exportId,
  isDisabled,
}: {
  options: YoutubeImageOptions;
  onOptions: (options: YoutubeImageOptions) => void;
  estimates: Record<string, number> | undefined;
  /** Real files of the current export, when it matches this choice. */
  exportedFiles: Array<{ path: string; bytes: number }> | null;
  exportId: string | null;
  isDisabled: boolean;
}) {
  const toggle = <T extends string>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const maxBytes = YOUTUBE_SIZE_TARGETS[options.target].maxBytes;

  return (
    <Card>
      <h2 className="text-lg font-semibold">Images for YouTube</h2>
      <p className="mb-3 text-xs text-text-2">
        Ảnh để bạn tải lên YouTube Studio. Mỗi kích thước được xuất ở mỗi định dạng đã chọn, nén ở chất lượng cao nhất mà vẫn dưới mức dung lượng bạn chọn.
      </p>
      <div className="grid grid-cols-2 gap-4">
        <fieldset disabled={isDisabled}>
          <legend className="mb-1.5 text-xs text-text-3">Size</legend>
          <div className="space-y-2">
          {SIZE_KEYS.map((size) => (
            <Checkbox
              key={size}
              checked={options.sizes.includes(size)}
              disabled={isDisabled || (options.sizes.length === 1 && options.sizes.includes(size))}
              onChange={() => onOptions({ ...options, sizes: SIZE_KEYS.filter((k) => toggle(options.sizes, size).includes(k)) })}
              label={YOUTUBE_IMAGE_SIZES[size].label}
              description={SIZE_NOTES[size]}
            />
          ))}
          </div>
        </fieldset>
        <fieldset disabled={isDisabled}>
          <legend className="mb-1.5 text-xs text-text-3">Format</legend>
          <div className="space-y-2">
          {YOUTUBE_IMAGE_FORMATS.map((format) => (
            <Checkbox
              key={format}
              checked={options.formats.includes(format)}
              disabled={isDisabled || (options.formats.length === 1 && options.formats.includes(format))}
              onChange={() => onOptions({ ...options, formats: YOUTUBE_IMAGE_FORMATS.filter((k) => toggle(options.formats, format).includes(k)) })}
              label={FORMAT_NOTES[format].label}
              description={FORMAT_NOTES[format].note}
            />
          ))}
          </div>
        </fieldset>
      </div>
      <div className="mt-3">
        <p className="mb-1 text-xs text-text-3">File size</p>
        <Segmented
          ariaLabel="File size for YouTube"
          value={options.target}
          onChange={(target) => !isDisabled && onOptions({ ...options, target })}
          options={TARGET_KEYS.map((t) => ({ value: t, label: YOUTUBE_SIZE_TARGETS[t].label }))}
        />
        <p className="mt-1 text-xs text-text-2">YouTube Studio nhận thumbnail tới 2 MB. File nhẹ hơn tải lên nhanh hơn; ở cỡ hiển thị của thumbnail, khác biệt khó thấy.</p>
      </div>
      <ul className="mt-3 divide-y divide-border rounded border border-border">
        {youtubeImagePaths(options).map((path) => {
          const real = exportedFiles?.find((f) => f.path === path);
          const estimate = youtubeImageEstimate(path, options, estimates);
          return (
            <li key={path} className="flex items-center gap-3 px-3 py-2">
              <span className="num min-w-0 flex-1 truncate text-xs">{path}</span>
              <span className="num shrink-0 text-xs text-text-2">
                {real ? formatBytes(real.bytes) : estimate === null ? 'Preparing' : `${estimate >= maxBytes ? '≤' : '≈'} ${formatBytes(estimate)}`}
              </span>
              {real && exportId && (
                <a className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))} href={`/api/exports/${exportId}/youtube-images/${path}`} download={path} aria-label={`Download ${path}`}>
                  <Download className="h-3.5 w-3.5" aria-hidden />
                  Download
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
