import { elementGlyph, type DesignDocument, type Layer, type ShapeLayer } from '@thumbdesk/shared';

function flatten(layers: Layer[]): Layer[] {
  return layers.flatMap((l) => (l.kind === 'group' ? flatten(l.children) : [l]));
}

/**
 * Notices for ready-made artwork the approved design uses, for the ownership statement.
 * Twemoji's licence (CC-BY 4.0) requires naming it wherever an emoji is used; Lucide icons
 * (ISC) are named too, so the record says which parts are not the owner's own drawing.
 * Emoji are named in words: the PDF font has no emoji characters.
 */
export function artworkNotices(document: DesignDocument): string[] {
  const shapes = flatten(document.layers).filter((l): l is ShapeLayer => l.kind === 'shape');
  const emoji = [...new Set(shapes.filter((l) => l.shape === 'emoji' && l.glyphId).map((l) => l.glyphId as string))];
  const icons = [...new Set(shapes.filter((l) => l.shape === 'icon' && l.glyphId).map((l) => l.glyphId as string))];
  const notices: string[] = [];
  if (emoji.length > 0) {
    const names = emoji.map((id) => elementGlyph('emoji', id)?.label ?? id).join(', ');
    notices.push(
      `Thumbnail dùng ${emoji.length} emoji của Twemoji (${names}). Twemoji: Copyright 2020 Twitter, Inc and other contributors, cấp phép theo CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Emoji không phải phần do người của chủ sở hữu vẽ.`,
    );
  }
  if (icons.length > 0) {
    const names = icons.map((id) => elementGlyph('icon', id)?.label ?? id).join(', ');
    notices.push(`Thumbnail dùng ${icons.length} biểu tượng của Lucide (${names}), cấp phép theo giấy phép ISC (https://lucide.dev/license).`);
  }
  return notices;
}
