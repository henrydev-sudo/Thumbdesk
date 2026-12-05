/**
 * `pnpm check:fal`: sends one small test photo to the fal.ai cut-out model with FAL_KEY from
 * .env and reports what came back, so the key can be checked before switching cutout on.
 * Costs one image call on the fal.ai account.
 */
import sharp from 'sharp';
import { env } from '../env.js';
import { mechanicPhoto } from '../lib/placeholder-images.js';
import { createFalProvider } from '../modules/agents/providers/fal.js';

async function main(): Promise<void> {
  if (!env.FAL_KEY) {
    console.error('Chưa có FAL_KEY trong file .env. Thêm dòng FAL_KEY=<key của bạn> rồi chạy lại.');
    process.exitCode = 1;
    return;
  }
  console.log(`Gửi 1 ảnh thử tới ${env.FAL_CUTOUT_MODEL}...`);
  const photo = await sharp(await mechanicPhoto('#2F4A6B')).png().toBuffer();
  const started = Date.now();
  try {
    const mask = await createFalProvider({ credentials: env.FAL_KEY, cutoutModel: env.FAL_CUTOUT_MODEL }).subjectMask(photo);
    const { width = 0, height = 0 } = await sharp(mask).metadata();
    console.log(`fal.ai trả mask ${width} × ${height} sau ${((Date.now() - started) / 1000).toFixed(1)} giây. Key dùng được.`);
    console.log('Bước tiếp: thêm cutout vào REAL_AGENTS trong .env rồi bật lại ThumbDesk.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    console.error('Xem lỗi chi tiết của fal.ai ở trên (dòng "fal.ai cutout failed").');
    process.exitCode = 1;
  }
}

await main();
