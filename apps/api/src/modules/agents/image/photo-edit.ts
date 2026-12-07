import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  EXPRESSION_LABELS,
  expandPadding,
  isFaceEdit,
  isPersonPhoto,
  layerBounds,
  photoEditNote,
  pointsToLocal,
  uuidv7,
  type DesignDocument,
  type DocumentPatch,
  type ExpressionPreset,
  type ImageLayer,
  type PhotoEdit,
  type PhotoEditKind,
  type SourceImage,
  type Transform,
} from '@thumbdesk/shared';
import sharp from 'sharp';
import type { DbOrTx } from '../../../db/client.js';
import { AppError } from '../../../lib/app-error.js';
import { photoPicture, renderDocumentPng, type LoadFile } from '../../../lib/render/render-document.js';
import { findOption } from '../../design/design.queries.js';
import { listSourceImages } from '../../projects/projects.service.js';
import { readFileBytes, saveFile } from '../../files/files.service.js';
import { AgentFailure, type AgentContext, type AgentOutcome } from '../agent-types.js';
import { BLOCKED_EDIT_MESSAGE } from '../providers/fal.js';
import type { PhotoEditor } from '../providers/image-provider.js';
import { getPhotoEditor } from '../providers/index.js';
import { NO_FAL_KEY_FOR_EDITS, photoEditAvailability, resolveAgent } from '../registry.js';
import { simulatedPhotoEditor } from './simulated-editor.js';
import { agentLabel } from '../shared/agent-inputs.js';

/**
 * AI photo edits of the Image agent (docs/02 §6, docs/12 #1 and #11). The layer's picture as it
 * shows (its cut-out mask and hand edits applied) goes to the editor; the answer is fitted back
 * to the picture's place and becomes a NEW file. The proposal adds it as a new layer just above
 * the photo and hides the photo; nothing changes until the user keeps it, and the original
 * file is never touched (CLAUDE.md trust rules 1 and 4).
 */

/** Longest side sent to a model; a larger picture is sent smaller (and fitted back). */
export const MAX_EDIT_SIDE = 2048;
/** Sharpen doubles the picture: only pictures up to this size are sharpened. */
export const MAX_SHARPEN_SIDE = 2048;
/** A picture with at least this share of see-through pixels counts as cut out. */
const TRANSPARENT_SHARE = 0.02;

/** What prepare found and made, for run to store. */
export type PreparedEdit = {
  type: 'edit';
  edit: PhotoEdit;
  layerId: string;
  png: Buffer;
  width: number;
  height: number;
  transform: Transform;
  note: string;
  isSimulated: boolean;
  /** The instruction a face edit sent, for the run's output. */
  prompt: string | null;
};

export type PhotoEditOutput = { edit: PhotoEditKind; layerId: string; fileId: string; isSimulated: boolean; prompt: string | null };

const EDIT_NAMES: Record<PhotoEditKind, string> = { expand: 'AI expanded', remove: 'AI cleaned', sharpen: 'AI sharpened', expression: 'AI expression', relight: 'AI relit' };

export const FACE_ONLY_ON_PEOPLE = 'AI chỉ sửa mặt trên ảnh người bạn tải lên ở ô Character, không sửa ảnh nền, đồ vật hay ảnh do AI vẽ.';

/** Why this edit cannot run on this layer, in a sentence for the user, or null. */
export function editProblem(doc: DesignDocument, edit: PhotoEdit, sourceImages: readonly SourceImage[]): string | null {
  const layer = doc.layers.find((l) => l.id === edit.layerId);
  if (!layer) return 'Không thấy layer ảnh này trong thiết kế. Bạn tải lại trang rồi thử lại.';
  if (layer.kind !== 'image') return 'Sửa ảnh bằng AI chỉ dùng cho layer ảnh.';
  if (layer.isLocked) return 'Layer đang khoá. Bạn mở khoá ở cột Layers rồi làm lại.';
  if (!layer.isVisible) return 'Layer đang ẩn. Bạn bật con mắt ở cột Layers rồi làm lại.';
  if (isFaceEdit(edit.kind) && !isPersonPhoto(layer, sourceImages)) return FACE_ONLY_ON_PEOPLE;
  return null;
}

/**
 * The editor of one edit run: fal.ai whenever a fal.ai key is there (the edits use fal.ai only,
 * so the Image agent's mode does not matter); without one, labelled stand-ins while the Image
 * agent is simulated, else the run fails with the reason.
 */
export function photoEditorForRun(): PhotoEditor {
  const editor = getPhotoEditor();
  if (editor) return editor;
  if (!resolveAgent('image').isReal) return simulatedPhotoEditor;
  throw new AgentFailure(NO_FAL_KEY_FOR_EDITS);
}

/** Refuses an edit before its run is created (and before any credit is held). */
export async function checkPhotoEditStart(dbx: DbOrTx, optionId: string, edit: PhotoEdit): Promise<void> {
  const availability = photoEditAvailability();
  if (!availability.isAvailable) throw new AppError('VALIDATION_FAILED', availability.reason ?? 'Chưa sửa ảnh bằng AI được.');
  const option = await findOption(dbx, optionId);
  if (!option) throw new AppError('NOT_FOUND', 'Design option not found');
  const problem = editProblem(option.document, edit, await listSourceImages(dbx, option.projectId));
  if (problem) throw new AppError('VALIDATION_FAILED', problem);
}

/** A canvas point from a point in the layer's own units (the layer transform). */
function fromLocal(t: Transform, p: { x: number; y: number }): { x: number; y: number } {
  const rad = (t.rotation * Math.PI) / 180;
  const x = p.x * t.scaleX;
  const y = p.y * t.scaleY;
  return { x: t.x + x * Math.cos(rad) - y * Math.sin(rad), y: t.y + x * Math.sin(rad) + y * Math.cos(rad) };
}

const round4 = (v: number) => Math.round(v * 10000) / 10000;
const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * The mask of "Remove with AI": white inside the outline drawn on the canvas, black outside, at
 * the picture's own size. The outline is grown a little so the model also repaints the edge of
 * the thing to remove. Points are canvas units; the layer transform takes them into the picture.
 */
export async function areaMask(transform: Transform, area: readonly number[], width: number, height: number): Promise<Buffer> {
  const local = pointsToLocal(transform, area);
  const points: string[] = [];
  for (let i = 0; i + 1 < local.length; i += 2) points.push(`${local[i]},${local[i + 1]}`);
  const grow = Math.max(4, Math.round(Math.min(width, height) * 0.01));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#000"/><polygon points="${points.join(' ')}" fill="#fff" stroke="#fff" stroke-width="${grow * 2}" stroke-linejoin="round"/></svg>`;
  return sharp(Buffer.from(svg)).resize(width, height, { fit: 'fill' }).flatten({ background: '#000' }).greyscale().png().toBuffer();
}

/** White pixels of a mask, as a share of all of them. */
async function whiteShare(mask: Buffer): Promise<number> {
  const stats = await sharp(mask).greyscale().stats();
  return (stats.channels[0]?.mean ?? 0) / 255;
}

/** The see-through part of a picture, one channel, at its size. */
async function alphaOf(png: Buffer): Promise<{ alpha: Buffer; share: number }> {
  const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  let clear = 0;
  for (let i = 0; i < data.length; i += 1) if ((data[i] ?? 255) < 128) clear += 1;
  return { alpha: await sharp(data, { raw: { width: info.width, height: info.height, channels: 1 } }).png().toBuffer(), share: clear / Math.max(1, data.length) };
}

/** An all-black answer is how some models hand back a result they blocked. */
async function looksBlocked(png: Buffer): Promise<boolean> {
  const stats = await sharp(png).removeAlpha().stats();
  return stats.channels.every((c) => c.max < 8);
}

/** The model's answer at exactly this size, RGB. */
async function fitted(png: Buffer, width: number, height: number): Promise<Buffer> {
  if (await looksBlocked(png)) throw new AgentFailure(BLOCKED_EDIT_MESSAGE);
  return sharp(png).rotate().removeAlpha().resize(width, height, { fit: 'fill' }).png().toBuffer();
}

/** Puts a cut-out picture's see-through part back on the edited one (resized when it grew). */
async function withAlpha(rgb: Buffer, alpha: Buffer, width: number, height: number): Promise<Buffer> {
  const channel = await sharp(alpha).resize(width, height, { fit: 'fill' }).extractChannel(0).raw().toBuffer();
  // `rgb` has no alpha already (fitted); removeAlpha here would drop the joined channel too.
  return sharp(rgb).joinChannel(channel, { raw: { width, height, channels: 1 } }).png().toBuffer();
}

/** What a face edit asks for, in English: the expression, and the user's own words if any. */
export function expressionPrompt(preset: ExpressionPreset | undefined, request: string | undefined): string {
  const looks: Record<ExpressionPreset, string> = {
    surprised: 'clearly surprised: eyebrows raised, eyes wide open, mouth open',
    happy: 'happier: a natural broad smile, cheeks raised',
    angry: 'angrier: brows drawn down and together, intense eyes, tight mouth',
    scared: 'scared: eyes wide, brows raised and pulled together, mouth slightly open',
    sad: 'sad: inner brows raised, corners of the mouth down',
    confident: 'confident: a slight smile, steady direct gaze, chin a little up',
  };
  const wanted = [preset ? looks[preset] : null, request ? `as the user asks (may be Vietnamese): "${request.replace(/"/g, "'")}"` : null].filter(Boolean).join('; ');
  return `Change only the facial expression of the person to look ${wanted}. Keep the same person and identity, face shape, skin, hair, pose, clothes, light, colours, background and framing exactly as they are. Photorealistic, no text.`;
}

/** The light of the design behind the layer, in words a relighting model reads. */
export async function backgroundLight(doc: DesignDocument, layer: ImageLayer, size: { width: number; height: number }, load: LoadFile): Promise<string> {
  const index = doc.layers.findIndex((l) => l.id === layer.id);
  const behind = await renderDocumentPng({ ...doc, layers: doc.layers.slice(index + 1) }, load);
  const box = layerBounds(layer.transform, size);
  const left = Math.max(0, Math.floor(box.left));
  const top = Math.max(0, Math.floor(box.top));
  const right = Math.min(CANVAS_WIDTH, Math.ceil(box.right));
  const bottom = Math.min(CANVAS_HEIGHT, Math.ceil(box.bottom));
  const region = right - left >= 8 && bottom - top >= 8 ? { left, top, width: right - left, height: bottom - top } : { left: 0, top: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
  const mean = async (r: { left: number; top: number; width: number; height: number }) => {
    const s = await sharp(behind).extract(r).removeAlpha().stats();
    const [red = 0, green = 0, blue = 0] = s.channels.map((c) => c.mean);
    return { red, green, blue, light: 0.2126 * red + 0.7152 * green + 0.0722 * blue };
  };
  const all = await mean(region);
  const half = (side: 'left' | 'right' | 'top' | 'bottom') => {
    const w = Math.max(1, Math.floor(region.width / 2));
    const h = Math.max(1, Math.floor(region.height / 2));
    if (side === 'left') return mean({ ...region, width: w });
    if (side === 'right') return mean({ ...region, left: region.left + region.width - w, width: w });
    if (side === 'top') return mean({ ...region, height: h });
    return mean({ ...region, top: region.top + region.height - h, height: h });
  };
  const [l, r, t, b] = await Promise.all([half('left'), half('right'), half('top'), half('bottom')]);
  const leftRight = l.light - r.light;
  const topBottom = t.light - b.light;
  const from =
    Math.max(Math.abs(leftRight), Math.abs(topBottom)) < 12 ? 'soft, even light from the front' : Math.abs(leftRight) >= Math.abs(topBottom) ? `light coming from the ${leftRight > 0 ? 'left' : 'right'}` : `light coming from ${topBottom > 0 ? 'above' : 'below'}`;
  const warmth = all.red - all.blue;
  const tone = warmth > 25 ? 'warm orange' : warmth < -25 ? 'cool blue' : all.green > all.red + 15 && all.green > all.blue + 15 ? 'greenish' : 'neutral white';
  const level = all.light < 70 ? 'dim, moody' : all.light > 170 ? 'bright' : 'medium';
  const hex = `#${[all.red, all.green, all.blue].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  return `${level} ${tone} ${from}, matching a background whose average colour is ${hex}`;
}

export function relightPrompt(light: string): string {
  return `Relight the person so the light on them matches the scene: ${light}. Change only the light, shadows and colour cast on the person. Keep the same person and identity, face, expression, pose, hair, clothes, background and framing exactly as they are. Photorealistic, no text.`;
}

/**
 * Prepares one edit: reads the layer's picture, asks the editor, fits the answer back. Slow
 * outside work; reads only (ctx.tx is the pool here).
 */
export async function preparePhotoEdit(edit: PhotoEdit, ctx: AgentContext, editor: PhotoEditor): Promise<PreparedEdit> {
  const doc = ctx.document;
  if (!doc) throw new AgentFailure('Chưa có thiết kế.');
  const problem = editProblem(doc, edit, ctx.sourceImages);
  if (problem) throw new AgentFailure(problem);
  const layer = doc.layers.find((l): l is ImageLayer => l.id === edit.layerId && l.kind === 'image');
  if (!layer) throw new AgentFailure('Sửa ảnh bằng AI chỉ dùng cho layer ảnh.');
  const load: LoadFile = async (fileId) => (await readFileBytes(ctx.tx, ctx.storage, fileId)).data;
  const picture = await photoPicture(layer, load);
  const { width, height } = picture;
  const { alpha, share } = await alphaOf(picture.png);
  const isCutOut = share >= TRANSPARENT_SHARE;
  // A cut-out person is shown to the model on plain grey; the see-through part is put back after.
  const flat = await sharp(picture.png).flatten({ background: '#808080' }).png().toBuffer();
  const k = Math.min(1, MAX_EDIT_SIDE / Math.max(width, height));
  const sent = { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
  const sentFlat = k < 1 ? await sharp(flat).resize(sent.width, sent.height, { fit: 'fill' }).png().toBuffer() : flat;
  const t = layer.transform;
  const base = { type: 'edit' as const, edit, layerId: layer.id, note: photoEditNote(layer.provenance, edit.kind, editor.kind === 'simulated'), isSimulated: editor.kind === 'simulated', prompt: null as string | null };

  if (edit.kind === 'expand') {
    if (isCutOut) throw new AgentFailure('Ảnh này đã tách nền. Mở rộng bằng AI dùng cho ảnh nền hoặc ảnh chụp còn nguyên nền.');
    const pad = expandPadding(t, { width, height });
    if (!pad) throw new AgentFailure('Ảnh đã phủ kín khung 16:9, không cần mở rộng.');
    const whole = { width: width + pad.left + pad.right, height: height + pad.top + pad.bottom };
    const kk = Math.min(1, MAX_EDIT_SIDE / Math.max(whole.width, whole.height));
    const canvas = { width: Math.max(1, Math.round(whole.width * kk)), height: Math.max(1, Math.round(whole.height * kk)) };
    const inner = { width: Math.max(1, Math.round(width * kk)), height: Math.max(1, Math.round(height * kk)) };
    const image = kk < 1 ? await sharp(flat).resize(inner.width, inner.height, { fit: 'fill' }).png().toBuffer() : flat;
    const answer = await editor.expand({ image, ...inner, canvas, place: { x: Math.round(pad.left * kk), y: Math.round(pad.top * kk) } });
    const png = await fitted(answer, canvas.width, canvas.height);
    const origin = fromLocal(t, { x: -pad.left, y: -pad.top });
    // One pixel of the answer is 1 / kk of the picture's own pixels.
    const transform = { x: round1(origin.x), y: round1(origin.y), scaleX: round4(t.scaleX / kk), scaleY: round4(t.scaleY / kk), rotation: t.rotation };
    return { ...base, png, ...canvas, transform };
  }

  if (edit.kind === 'remove') {
    const area = edit.area ?? [];
    const mask = await areaMask(t, area, width, height);
    const covered = await whiteShare(mask);
    if (covered < 0.0005) throw new AgentFailure('Vùng bạn khoanh không nằm trên ảnh này. Bạn khoanh lại trên ảnh rồi bấm Remove with AI.');
    if (covered > 0.6) throw new AgentFailure('Vùng khoanh lớn hơn nửa ảnh. Bạn khoanh nhỏ quanh vật cần xoá rồi thử lại.');
    const sentMask = k < 1 ? await sharp(mask).resize(sent.width, sent.height, { fit: 'fill' }).png().toBuffer() : mask;
    const answer = await editor.erase({ image: sentFlat, mask: sentMask, ...sent });
    const repainted = await fitted(answer, width, height);
    // Only the outlined area changes: the rest keeps the picture's own pixels, with a soft seam.
    const feather = await sharp(mask).blur(Math.max(1, Math.round(Math.min(width, height) * 0.004))).extractChannel(0).raw().toBuffer();
    const patch = await sharp(repainted).joinChannel(feather, { raw: { width, height, channels: 1 } }).png().toBuffer();
    const merged = await sharp(flat).removeAlpha().composite([{ input: patch }]).png().toBuffer();
    const png = isCutOut ? await withAlpha(merged, alpha, width, height) : merged;
    return { ...base, png, width, height, transform: t };
  }

  if (edit.kind === 'sharpen') {
    if (Math.max(width, height) > MAX_SHARPEN_SIDE) throw new AgentFailure(`Ảnh đã lớn (${width}×${height}). Làm nét bằng AI dùng cho ảnh nhỏ hơn ${MAX_SHARPEN_SIDE} px, ví dụ khung hình video.`);
    const answer = await editor.upscale({ image: flat, width, height });
    const size = { width: width * 2, height: height * 2 };
    const rgb = await fitted(answer, size.width, size.height);
    const png = isCutOut ? await withAlpha(rgb, alpha, size.width, size.height) : rgb;
    return { ...base, png, ...size, transform: { ...t, scaleX: round4(t.scaleX / 2), scaleY: round4(t.scaleY / 2) } };
  }

  // Face edits: the same picture with another expression, or another light on the person.
  const prompt = edit.kind === 'expression' ? expressionPrompt(edit.expression, edit.request) : relightPrompt(await backgroundLight(doc, layer, { width, height }, load));
  const answer = await editor.instruct({ image: sentFlat, ...sent, prompt, kind: edit.kind === 'expression' ? 'expression' : 'relight' });
  const rgb = await fitted(answer, width, height);
  const png = isCutOut ? await withAlpha(rgb, alpha, width, height) : rgb;
  return { ...base, png, width, height, transform: t, prompt };
}

const PROPOSAL_NOTES: Record<PhotoEditKind, string> = {
  expand: 'AI vẽ thêm phần còn thiếu để ảnh phủ kín khung 16:9.',
  remove: 'AI vẽ lại vùng bạn khoanh để xoá vật ở đó; phần còn lại của ảnh giữ nguyên.',
  sharpen: 'AI phóng ảnh lên 2 lần cho nét hơn.',
  expression: 'AI đổi biểu cảm khuôn mặt.',
  relight: 'AI chỉnh ánh sáng trên người cho khớp với nền phía sau.',
};

/**
 * Stores the edited picture (a new file, sha256, stored once) and makes the proposal: a new
 * layer just above the photo, made by the Image agent, and the photo hidden. Keep stamps the
 * layer "AI, approved by you"; Discard leaves the design as it was.
 */
export async function photoEditOutcome(prepared: PreparedEdit, ctx: AgentContext): Promise<AgentOutcome<PhotoEditOutput>> {
  const doc = ctx.document;
  if (!doc) throw new AgentFailure('Chưa có thiết kế.');
  const index = doc.layers.findIndex((l) => l.id === prepared.layerId);
  const original = doc.layers[index];
  if (!original || original.kind !== 'image') throw new AgentFailure('Không thấy layer ảnh này trong thiết kế nữa. Bạn chạy lại.');
  const file = await saveFile(ctx.tx, ctx.storage, prepared.png, 'image/png', 'system', { width: prepared.width, height: prepared.height });
  const { maskFileId: _mask, editedFileId: _edited, cuts: _cuts, smooths: _smooths, clones: _clones, fades, ...kept } = original;
  const kind = prepared.edit.kind;
  const layer: ImageLayer = {
    ...kept,
    // A wider picture has another box, so its soft edges would land elsewhere: an expanded picture starts without them.
    ...(kind === 'expand' || !fades ? {} : { fades }),
    id: uuidv7(),
    name: `${original.name} · ${EDIT_NAMES[kind]}`.slice(0, 120),
    fileId: file.id,
    transform: prepared.transform,
    // The server stamps the approver when the user keeps it. The note says what the AI did; a
    // user photo's source stays named, so the records still show which upload it came from.
    provenance: { origin: 'agent', agentId: 'image', note: prepared.note, ...(original.provenance.sourceImageId ? { sourceImageId: original.provenance.sourceImageId } : {}) },
  };
  const patch: DocumentPatch = [
    { op: 'addLayer', layer, index },
    { op: 'updateLayer', layerId: original.id, changes: { isVisible: false } },
  ];
  // The last part of the label is the history line when the user keeps it, e.g. "AI edit: expand".
  const what = `${prepared.note.split(' · ').at(-1) ?? 'AI edit'}${kind === 'expression' && prepared.edit.expression ? ` (${EXPRESSION_LABELS[prepared.edit.expression].toLowerCase()})` : ''}`;
  const simulated = prepared.isSimulated ? ' Đây là kết quả giả lập (Image agent đang chạy giả lập), có chữ "Simulated" trên ảnh.' : '';
  const faceWarning = isFaceEdit(kind) ? ' Khuôn mặt đã bị AI sửa; tuyên bố sở hữu sẽ ghi rõ điều này.' : '';
  return {
    resultNote: prepared.isSimulated ? `Đã sửa giả lập ${original.name}` : `Đã sửa ${original.name} bằng AI`,
    output: { edit: kind, layerId: original.id, fileId: file.id, isSimulated: prepared.isSimulated, prompt: prepared.prompt },
    proposal: {
      label: agentLabel('image', what.slice(0, 100)),
      note: `${PROPOSAL_NOTES[kind]} Ảnh gốc giữ nguyên và được ẩn ngay dưới layer mới; bạn bật lại được ở cột Layers.${faceWarning}${simulated}`,
      patch,
    },
  };
}
