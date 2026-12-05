import sharp from 'sharp';

/**
 * Checks on the files the browser makes for an export (the composite PNG and the PSD),
 * done before anything is zipped. Each returns a reason in Vietnamese for the user, or null
 * when the file is what it should be.
 */

const RETRY = 'Bạn tải lại trang rồi xuất lại.';

/** The PNG must decode completely and be exactly width × height. */
export async function pngProblem(data: Buffer, width: number, height: number): Promise<string | null> {
  try {
    const meta = await sharp(data, { failOn: 'error' }).metadata();
    if (meta.format !== 'png') return `Ảnh thumbnail không phải PNG. ${RETRY}`;
    // Decoding every pixel finds a file that was cut short, which the header alone does not show.
    const { info } = await sharp(data, { failOn: 'error' }).raw().toBuffer({ resolveWithObject: true });
    if (info.width !== width || info.height !== height) {
      return `Ảnh thumbnail phải là ${width} × ${height}, ảnh nhận được là ${info.width} × ${info.height}. ${RETRY}`;
    }
    return null;
  } catch {
    return `Ảnh thumbnail bị hỏng, không mở được. ${RETRY}`;
  }
}

/**
 * The PSD header (Adobe Photoshop file format, "File Header Section", 26 bytes): signature
 * "8BPS", version 1 (2 is the large-document PSB format), 6 reserved bytes, channel count,
 * then height and width as 32-bit big-endian numbers.
 */
export function psdProblem(data: Buffer, width: number, height: number): string | null {
  if (data.byteLength < 26 || data.subarray(0, 4).toString('latin1') !== '8BPS') return `File PSD không đúng định dạng Photoshop. ${RETRY}`;
  if (data.readUInt16BE(4) !== 1) return `File PSD không đúng phiên bản Photoshop đọc được. ${RETRY}`;
  const psdHeight = data.readUInt32BE(14);
  const psdWidth = data.readUInt32BE(18);
  if (psdWidth !== width || psdHeight !== height) {
    return `File PSD phải là ${width} × ${height}, file nhận được là ${psdWidth} × ${psdHeight}. ${RETRY}`;
  }
  return null;
}
