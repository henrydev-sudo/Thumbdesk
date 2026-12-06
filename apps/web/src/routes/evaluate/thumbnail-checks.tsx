import { Card } from '@/components/ui/card';
import { ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { StatusDot, type Tone } from '@/components/ui/status';
import { blendsInto, COLOR_BLINDNESS, colorBlindRisks, colorDistance, greySpread, meanColor, SAME_COLOR_DISTANCE } from './pixel-checks';
import { checkPlacement, PLACEMENTS, smallestReadableWidth, titleRepeat } from './placements';
import type { ThumbnailFacts } from './use-thumbnail-facts';

export type Check = { id: string; tone: Tone; label: string; reason: string };

/** Words a thumbnail can carry and still be read in a glance. A rule of thumb. */
const MAX_WORDS = 5;

export function runChecks(facts: ThumbnailFacts, title: string, referenceColors: ReturnType<typeof meanColor>[] | null, failedReferences: number): Check[] {
  const checks: Check[] = [];
  const hasText = facts.texts.length > 0;

  const covered = new Map<string, Set<string>>();
  for (const p of PLACEMENTS) {
    for (const c of checkPlacement(p, facts.texts, { isWatched: true, isHovered: true }).covered) {
      const set = covered.get(`${c.layer} under ${c.by.toLowerCase()}`) ?? new Set<string>();
      covered.set(`${c.layer} under ${c.by.toLowerCase()}`, set.add(p.label));
    }
  }
  checks.push(
    covered.size === 0
      ? { id: 'overlays', tone: 'success', label: 'Clear of YouTube overlays', reason: hasText ? 'Không chữ nào nằm dưới thời lượng, thanh đã xem, nút xem sau hay nút phát.' : 'Không có chữ nên không có gì bị che.' }
      : { id: 'overlays', tone: 'danger', label: `Text under overlays · ${covered.size}`, reason: `${[...covered].map(([what, at]) => `${what} (${[...at].slice(0, 2).join(', ')}${at.size > 2 ? '…' : ''})`).join('; ')}. Bạn dời chữ khỏi góc dưới phải và mép dưới.` },
  );

  const smallest = smallestReadableWidth(facts.texts);
  checks.push(
    !hasText
      ? { id: 'size', tone: 'muted', label: 'No text', reason: 'Thumbnail không chữ vẫn ổn nếu chủ thể kể được câu chuyện.' }
      : smallest === null
        ? { id: 'size', tone: 'danger', label: 'Text too small everywhere', reason: 'Chữ lớn nhất dưới 10 px ở mọi chỗ hiển thị. Bạn phóng chữ chính lên.' }
        : { id: 'size', tone: smallest <= 168 ? 'success' : 'warning', label: `Text reads from ${smallest} px wide`, reason: smallest <= 168 ? 'Đọc được cả ở danh sách Up next và cột gợi ý, nơi ảnh nhỏ nhất.' : 'Ở danh sách Up next và cột gợi ý (khoảng 160 px) chữ khó đọc. Bạn phóng chữ chính hoặc bớt chữ.' },
  );

  const words = facts.allText.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (hasText) {
    checks.push(
      words.length <= MAX_WORDS
        ? { id: 'words', tone: 'success', label: `${words.length} words`, reason: `Đủ ít để đọc trong một cái liếc (tối đa khoảng ${MAX_WORDS} chữ).` }
        : { id: 'words', tone: 'warning', label: `${words.length} words · too many`, reason: `Người xem lướt chỉ đọc được khoảng ${MAX_WORDS} chữ. Bạn giữ phần gây tò mò nhất.` },
    );
    const clash = facts.accentClashes[0];
    checks.push(
      clash
        ? { id: 'accents', tone: 'warning', label: facts.accentClashes.length > 1 ? `Accents may touch in ${facts.accentClashes.length} text layers` : 'Accents may touch the line above', reason: `${clash.name}: dấu ở dòng ${clash.lines.join(', ')} có thể chạm dòng trên. Bạn tăng Line height lên ${clash.neededLineHeight} ở màn Design.` }
        : { id: 'accents', tone: 'success', label: 'Accents clear the lines', reason: 'Dấu tiếng Việt không chạm dòng trên.' },
    );
    const repeat = titleRepeat(facts.allText, title);
    checks.push(
      repeat.share >= 0.5
        ? { id: 'title', tone: 'warning', label: 'Text repeats the title', reason: `${repeat.repeated.join(', ')} đã có trong tiêu đề, luôn hiện cạnh ảnh. Chữ trên ảnh nên thêm điều tiêu đề chưa nói.` }
        : { id: 'title', tone: 'success', label: 'Text adds to the title', reason: repeat.repeated.length > 0 ? `Chỉ trùng ${repeat.repeated.join(', ')} với tiêu đề.` : 'Chữ trên ảnh không lặp tiêu đề.' },
    );
  }

  if (facts.pixels) {
    for (const [id, theme, page] of [
      ['dark', 'dark theme', [15, 15, 15]],
      ['light', 'light theme', [255, 255, 255]],
    ] as const) {
      const edge = blendsInto(facts.pixels, [...page]);
      checks.push(
        edge.isBlending
          ? { id: `edge-${id}`, tone: 'warning', label: `Edge melts into the ${theme}`, reason: `Mép ảnh gần màu nền YouTube (tương phản ${edge.ratio}:1) nên ảnh mất khung trong feed. Bạn làm mép sáng hoặc tối hơn, hoặc thêm viền.` }
          : { id: `edge-${id}`, tone: 'success', label: `Stands off the ${theme}`, reason: `Mép ảnh tách khỏi nền (tương phản ${edge.ratio}:1).` },
      );
    }
    const spread = greySpread(facts.pixels);
    checks.push(
      spread < 0.12
        ? { id: 'grey', tone: 'warning', label: 'Flat in grayscale', reason: 'Bỏ màu đi thì sáng tối gần như đều nhau: người mù màu và người lướt nhanh khó tách chủ thể. Bạn tăng chênh sáng tối giữa chủ thể và nền.' }
        : { id: 'grey', tone: 'success', label: 'Holds up in grayscale', reason: 'Sáng tối đủ chênh để tách chủ thể khi bỏ màu.' },
    );
    if (facts.textColors.length > 0) {
      const risks = colorBlindRisks(facts.pixels, facts.textColors);
      checks.push(
        risks.length === 0
          ? { id: 'colorblind', tone: 'success', label: 'Text holds for colour-blind viewers', reason: 'Mô phỏng mù màu đỏ, xanh lá và xanh dương: chữ vẫn tách khỏi nền phía sau.' }
          : {
              id: 'colorblind',
              tone: 'warning',
              label: `Text melts for colour-blind viewers · ${risks.length}`,
              reason: `${risks.map((r) => `${r.layer} (${r.kinds.map((k) => COLOR_BLINDNESS[k].label.toLowerCase()).join(', ')})`).join('; ')}. Khoảng 8% nam giới khó phân biệt đỏ và xanh lá. Bạn đổi màu chữ cho chênh sáng tối với nền, hoặc thêm viền tối. Xem bằng nút mù màu ở Where viewers see it.`,
            },
      );
    }
    if (referenceColors === null) {
      checks.push({ id: 'color', tone: 'muted', label: 'Checking colour against references…', reason: 'Đang tải ảnh tham chiếu.' });
    } else if (referenceColors.length === 0) {
      checks.push({ id: 'color', tone: 'muted', label: 'No references to compare colour', reason: failedReferences > 0 ? `Không tải được ${failedReferences} ảnh tham chiếu.` : 'Chủ đề chưa có ảnh tham chiếu.' });
    } else {
      const own = meanColor(facts.pixels);
      const close = referenceColors.filter((c) => colorDistance(own, c) < SAME_COLOR_DISTANCE).length;
      const partial = failedReferences > 0 ? ` Không tải được ${failedReferences} ảnh.` : '';
      checks.push(
        close * 2 > referenceColors.length
          ? { id: 'color', tone: 'warning', label: `Same colour as ${close} of ${referenceColors.length} references`, reason: `Tông màu chung giống phần lớn ảnh cùng chủ đề nên dễ lẫn trong feed. Bạn thử màu nền tương phản với chúng.${partial}` }
          : { id: 'color', tone: 'success', label: `Colour differs from ${referenceColors.length - close} of ${referenceColors.length} references`, reason: `Tông màu khác phần lớn ảnh cùng chủ đề.${partial}` },
      );
    }
  }
  return checks;
}

/** Tests a machine cannot do; listed so the team does them before publishing. */
const BY_HAND = [
  { label: 'One-second test', reason: 'Cho một người chưa biết video nhìn 1 giây rồi hỏi video nói về gì.' },
  { label: 'Promise matches the video', reason: 'Ảnh không hứa điều video không có; YouTube hạ đề xuất và có thể gắn cờ ảnh gây hiểu lầm.' },
  { label: 'Fits the channel', reason: 'Đặt cạnh 6 video gần nhất trên trang kênh: nhận ra cùng kênh nhưng không trùng ảnh cũ.' },
  { label: 'A/B test after publishing', reason: 'Chạy Test & compare của YouTube hoặc tab References and A/B test, đọc kết quả sau khoảng 2 tuần.' },
];

const isIssue = (c: Check) => c.tone === 'warning' || c.tone === 'danger';

function CheckList({ checks }: { checks: Check[] }) {
  return (
    <ul className="divide-y divide-border">
      {checks.map((c) => (
        <li key={c.id} className="py-2">
          <StatusDot tone={c.tone} label={c.label} className="font-medium" />
          <p className="mt-0.5 pl-3.5 text-xs text-text-2">{c.reason}</p>
        </li>
      ))}
    </ul>
  );
}

/** Measured checks: problems first and open, passed checks and the manual list folded away. */
export function ThumbnailChecks({ checks, error, onRetry }: { checks: Check[] | null; error: string | null; onRetry: () => void }) {
  const issues = (checks ?? []).filter(isIssue);
  const passed = (checks ?? []).filter((c) => !isIssue(c));
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Checks</h2>
        {checks && <StatusDot tone={issues.length === 0 ? 'success' : 'warning'} label={issues.length === 0 ? `All ${checks.length} checks pass` : `${issues.length} to look at · ${passed.length} pass`} />}
      </div>
      <p className="text-xs text-text-2">Máy đo trên thiết kế: chữ bị che, cỡ chữ, số chữ, trùng tiêu đề, mép ảnh trên nền YouTube, ảnh xám, chữ với người mù màu, màu so với tham chiếu.</p>
      {error ? (
        <ErrorState className="mt-2" message={`Không đo được vì không tải được ảnh của thiết kế: ${error}`} onRetry={onRetry} />
      ) : !checks ? (
        <SkeletonRows rows={4} className="mt-2" />
      ) : (
        <>
          {issues.length > 0 && <CheckList checks={issues} />}
          {passed.length > 0 && (
            <details className="mt-1 text-sm">
              <summary className="cursor-pointer select-none py-1.5 text-xs text-text-2 hover:text-text">{passed.length} checks pass</summary>
              <CheckList checks={passed} />
            </details>
          )}
        </>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer select-none py-1.5 text-xs text-text-2 hover:text-text">Test by hand · {BY_HAND.length}</summary>
        <CheckList checks={BY_HAND.map((c) => ({ id: c.label, tone: 'muted', label: c.label, reason: c.reason }))} />
      </details>
    </Card>
  );
}
