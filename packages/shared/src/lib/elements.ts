import { EMOJI_PARTS, ICON_PATHS } from './glyph-data.js';

/**
 * The Elements set of the Design screen (docs/12 #7): icons, emoji and ready-made labels.
 * Icons and emoji are shape layers whose outlines come from glyph-data.ts, so the browser,
 * the server renderer and the PSD draw them from the same path data.
 */

export type ElementKind = 'icon' | 'emoji';

/** One icon or emoji as the picker lists it: English and Vietnamese names, and more words to find it by. */
export type ElementGlyph = { kind: ElementKind; id: string; label: string; vi: string; terms: string };

/** Size of the box the glyph data is drawn in: Lucide uses 24, Twemoji 36. */
export const ICON_VIEW_BOX = 24;
export const EMOJI_VIEW_BOX = 36;

/** Lucide icons, English label, Vietnamese name, extra search words. */
const ICON_LIST: Array<[string, string, string, string]> = [
  ['check', 'Check mark', 'Dấu tích', 'tick yes done correct dung roi'],
  ['x', 'Cross', 'Dấu X', 'x no wrong cancel sai khong'],
  ['warning', 'Warning', 'Cảnh báo', 'alert danger triangle nguy hiem chu y'],
  ['exclamation', 'Exclamation', 'Dấu chấm than', 'important alert circle quan trong'],
  ['question', 'Question', 'Dấu hỏi', 'help ask why hoi tai sao'],
  ['arrow-up', 'Arrow up', 'Mũi tên lên', 'up increase tang len'],
  ['arrow-down', 'Arrow down', 'Mũi tên xuống', 'down decrease giam xuong'],
  ['arrow-right', 'Arrow right', 'Mũi tên phải', 'right next point phai'],
  ['arrow-left', 'Arrow left', 'Mũi tên trái', 'left back point trai'],
  ['curved-arrow', 'Curved arrow', 'Mũi tên cong', 'redo turn bend cong vong'],
  ['curved-arrow-back', 'Curved arrow back', 'Mũi tên cong ngược', 'undo turn back cong nguoc'],
  ['chart-up', 'Chart up', 'Biểu đồ tăng', 'trend growth profit tang truong'],
  ['chart-down', 'Chart down', 'Biểu đồ giảm', 'trend loss crash giam lo'],
  ['fire', 'Fire', 'Ngọn lửa', 'flame hot trending lua nong'],
  ['clock', 'Clock', 'Đồng hồ', 'time hour fast thoi gian gio'],
  ['dollar', 'Dollar', 'Đô la', 'money price usd tien gia'],
  ['coin', 'Coin', 'Đồng xu', 'money dollar circle tien xu'],
  ['money', 'Banknote', 'Tiền giấy', 'money cash bill tien mat'],
  ['heart', 'Heart', 'Trái tim', 'love like yeu tim'],
  ['star', 'Star', 'Ngôi sao', 'favourite rating best sao'],
  ['lock', 'Lock', 'Ổ khoá', 'secret private secure khoa bi mat'],
  ['play', 'Play', 'Nút phát', 'video start watch phat xem'],
  ['eye', 'Eye', 'Con mắt', 'see look watch mat nhin'],
  ['thumbs-up', 'Thumbs up', 'Like', 'like good ok thich'],
  ['thumbs-down', 'Thumbs down', 'Dislike', 'dislike bad chan te'],
  ['lightning', 'Lightning', 'Tia sét', 'zap fast power flash nhanh set'],
  ['crown', 'Crown', 'Vương miện', 'king best number one vua'],
  ['trophy', 'Trophy', 'Cúp', 'win champion top giai cup'],
  ['phone', 'Phone', 'Điện thoại', 'smartphone mobile dien thoai'],
  ['camera', 'Camera', 'Máy ảnh', 'photo picture may anh chup'],
  ['gift', 'Gift', 'Quà tặng', 'present free giveaway qua tang'],
  ['skull', 'Skull', 'Đầu lâu', 'dead danger death chet'],
  ['plus', 'Plus', 'Dấu cộng', 'add more cong them'],
  ['minus', 'Minus', 'Dấu trừ', 'less remove tru bot'],
  ['rocket', 'Rocket', 'Tên lửa', 'launch fast grow ten lua'],
  ['target', 'Target', 'Mục tiêu', 'goal aim bullseye muc tieu'],
  ['search', 'Magnifier', 'Kính lúp', 'search zoom find tim kinh lup'],
  ['bell', 'Bell', 'Chuông', 'notify subscribe chuong thong bao'],
  ['ban', 'Forbidden', 'Cấm', 'no stop ban cam'],
  ['sparkles', 'Sparkles', 'Lấp lánh', 'new shine magic lap lanh'],
  ['megaphone', 'Megaphone', 'Loa', 'announce news loa thong bao'],
];

/** Twemoji code points, English label, Vietnamese name, extra search words. */
const EMOJI_LIST: Array<[string, string, string, string]> = [
  ['1f631', 'Screaming face', 'Mặt hét sợ', 'shock scream omg wow so hai'],
  ['1f602', 'Tears of joy', 'Cười ra nước mắt', 'laugh lol funny cuoi'],
  ['1f923', 'Rolling on the floor laughing', 'Cười lăn', 'laugh rofl funny cuoi lan'],
  ['1f621', 'Angry face', 'Mặt giận', 'angry mad rage gian tuc'],
  ['1f92f', 'Mind blown', 'Nổ não', 'shock wow mind blown no nao'],
  ['1f62d', 'Crying face', 'Khóc to', 'cry sad tears khoc buon'],
  ['1f633', 'Flushed face', 'Đỏ mặt', 'shy embarrassed shock do mat'],
  ['1f62e', 'Open mouth', 'Há hốc mồm', 'surprise wow oh ngac nhien'],
  ['1f914', 'Thinking face', 'Suy nghĩ', 'think hmm question suy nghi'],
  ['1f60d', 'Heart eyes', 'Mắt trái tim', 'love wow like me'],
  ['1f60e', 'Sunglasses face', 'Đeo kính ngầu', 'cool sunglasses ngau'],
  ['1f973', 'Party face', 'Mặt tiệc', 'party celebrate tiec mung'],
  ['1f929', 'Star struck', 'Mắt ngôi sao', 'wow amazing excited phan khich'],
  ['1f911', 'Money face', 'Mặt tiền', 'money rich dollar giau tien'],
  ['1f608', 'Smiling devil', 'Quỷ cười', 'devil evil naughty quy'],
  ['1f480', 'Skull', 'Đầu lâu', 'dead dying chet'],
  ['1f525', 'Fire', 'Lửa', 'fire hot lit lua nong'],
  ['2705', 'Check mark', 'Dấu tích xanh', 'yes correct done dung'],
  ['274c', 'Cross mark', 'Dấu X đỏ', 'no wrong sai'],
  ['26a0', 'Warning', 'Cảnh báo', 'warning alert canh bao'],
  ['2753', 'Question mark', 'Dấu hỏi', 'question hoi'],
  ['2757', 'Exclamation mark', 'Dấu chấm than', 'important chu y'],
  ['1f4b0', 'Money bag', 'Túi tiền', 'money rich tien'],
  ['1f4b8', 'Flying money', 'Tiền bay', 'money spend lose mat tien'],
  ['1f48e', 'Diamond', 'Kim cương', 'gem rich kim cuong'],
  ['1f4af', 'Hundred points', 'Một trăm điểm', 'perfect 100 tram'],
  ['1f440', 'Eyes', 'Đôi mắt', 'look see watch nhin'],
  ['1f449', 'Pointing right', 'Tay chỉ phải', 'point right chi'],
  ['1f447', 'Pointing down', 'Tay chỉ xuống', 'point down chi xuong'],
  ['1f446', 'Pointing up', 'Tay chỉ lên', 'point up chi len'],
  ['1f44d', 'Thumbs up', 'Like', 'like good thich'],
  ['1f44e', 'Thumbs down', 'Dislike', 'dislike bad chan'],
  ['1f44f', 'Clapping hands', 'Vỗ tay', 'clap bravo vo tay'],
  ['1f4aa', 'Flexed biceps', 'Cơ bắp', 'strong muscle gym manh'],
  ['1f64f', 'Folded hands', 'Chắp tay', 'please thanks pray cam on'],
  ['2764', 'Red heart', 'Tim đỏ', 'love heart tim yeu'],
  ['2b50', 'Star', 'Ngôi sao', 'star best sao'],
  ['26a1', 'Lightning', 'Tia sét', 'zap fast set nhanh'],
  ['1f680', 'Rocket', 'Tên lửa', 'rocket launch ten lua'],
  ['1f389', 'Party popper', 'Pháo giấy', 'party celebrate mung'],
  ['1f4a5', 'Collision', 'Nổ tung', 'boom explode no'],
  ['1f381', 'Gift', 'Quà', 'gift present qua'],
  ['1f3c6', 'Trophy', 'Cúp vàng', 'win trophy cup'],
  ['23f0', 'Alarm clock', 'Đồng hồ báo thức', 'time alarm gio'],
  ['1f4c8', 'Chart increasing', 'Biểu đồ tăng', 'growth up tang'],
  ['1f4c9', 'Chart decreasing', 'Biểu đồ giảm', 'loss down giam'],
  ['1f195', 'New button', 'Nút NEW', 'new moi'],
  ['1f193', 'Free button', 'Nút FREE', 'free mien phi'],
];

/** The characters of each emoji, for the picker's buttons (drawn by the browser only there). */
export function emojiChar(code: string): string {
  return String.fromCodePoint(parseInt(code, 16));
}

export const ICON_ELEMENTS: ElementGlyph[] = ICON_LIST.filter(([id]) => id in ICON_PATHS).map(([id, label, vi, terms]) => ({ kind: 'icon', id, label, vi, terms }));
export const EMOJI_ELEMENTS: ElementGlyph[] = EMOJI_LIST.filter(([id]) => id in EMOJI_PARTS).map(([id, label, vi, terms]) => ({ kind: 'emoji', id, label, vi, terms }));

export function isIconId(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(ICON_PATHS, id);
}

export function isEmojiId(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(EMOJI_PARTS, id);
}

export function elementGlyph(kind: ElementKind, id: string): ElementGlyph | undefined {
  return (kind === 'icon' ? ICON_ELEMENTS : EMOJI_ELEMENTS).find((g) => g.id === id);
}

/** Lower case, without Vietnamese marks, so "mui ten" finds "Mũi tên". */
export function searchKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Glyphs whose English or Vietnamese name or search words contain every word of the query. */
export function searchElements(list: readonly ElementGlyph[], query: string): ElementGlyph[] {
  const words = searchKey(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...list];
  return list.filter((g) => {
    const haystack = searchKey(`${g.label} ${g.vi} ${g.terms} ${g.id}`);
    return words.every((w) => haystack.includes(w));
  });
}

/**
 * Ready-made labels (docs/12 #7): a box and a text, added as one named group of two
 * ordinary layers that stay editable. `tag` boxes have a pointed left end like a price tag.
 */
export type LabelPreset = { id: string; text: string; box: 'rectangle' | 'tag'; fill: string; textColor: string; rotation: number; vi: string };

export const LABEL_PRESETS: LabelPreset[] = [
  { id: 'new', text: 'NEW', box: 'rectangle', fill: '#E53935', textColor: '#FFFFFF', rotation: 0, vi: 'Mới' },
  { id: 'free', text: 'FREE', box: 'rectangle', fill: '#2E7D32', textColor: '#FFFFFF', rotation: 0, vi: 'Miễn phí' },
  { id: 'live', text: 'LIVE', box: 'rectangle', fill: '#FF0033', textColor: '#FFFFFF', rotation: 0, vi: 'Trực tiếp' },
  { id: 'price', text: '99K', box: 'tag', fill: '#FFD23F', textColor: '#111111', rotation: -6, vi: 'Giá tiền' },
  { id: 'top', text: 'TOP 1', box: 'rectangle', fill: '#FFB300', textColor: '#111111', rotation: 0, vi: 'Hạng nhất' },
  { id: 'sale', text: 'SALE', box: 'rectangle', fill: '#111111', textColor: '#FFD23F', rotation: -8, vi: 'Giảm giá' },
];

/** A price tag's corners as shares of its box: a pointed left end with a notch, flat right end. */
export const TAG_POINTS: number[] = [0, 0.5, 0.18, 0, 1, 0, 1, 1, 0.18, 1];
