import { eq } from 'drizzle-orm';
import { defaultStandardCriteria, uuidv7 } from '@thumbdesk/shared';
import { storage } from '../deps.js';
import { DIGINOVATE_ORG_ID } from '../plugins/current-user.js';
import { env } from '../env.js';
import { runAs } from '../lib/request-context.js';
import { barnPhoto, mechanicPhoto, thumbnailCard, truckPhoto } from '../lib/placeholder-images.js';
import { saveImage } from '../modules/files/files.service.js';
import { appendEvent } from '../modules/history/history.service.js';
import { db, sqlClient } from './client.js';
import { channels, ideaReferences, projects, sourceImages, standards, standardVersions, users } from './schema.js';

/**
 * Development seed: the fictional channel Garage Zero (competitors TorqueLab, Apex Archive),
 * the dev user, one topic standard without reference pictures, and one sample project with
 * six photos and two idea references. No real logos or faces. Safe to run twice.
 */
const [existing] = await db.select().from(channels).where(eq(channels.name, 'Garage Zero'));
if (existing) {
  console.log('seed already applied');
  await sqlClient.end();
  process.exit(0);
}

let [user] = await db.select().from(users).where(eq(users.name, env.DEV_USER_NAME));
if (!user) {
  [user] = await db
    .insert(users)
    .values({ id: uuidv7(), name: env.DEV_USER_NAME, initials: env.DEV_USER_NAME.slice(0, 2).toUpperCase(), organizationId: DIGINOVATE_ORG_ID, role: 'org_owner', updatedBy: 'system' })
    .returning();
}
if (!user) throw new Error('no user');
const userId = user.id;

// Inserts take the organisation from the context: the seed works as DIGINOVATE's owner.
const projectId = await runAs({ userId, organizationId: DIGINOVATE_ORG_ID, role: 'org_owner' }, async () => {
  const [channel] = await db
    .insert(channels)
    .values({
      id: uuidv7(),
      name: 'Garage Zero',
      youtubeChannelId: null,
      styleNotes: 'Font Anton, chữ trắng viền đen dày, nền tối, một màu nóng làm điểm nhấn. Đối thủ chính: TorqueLab, Apex Archive.',
      updatedBy: 'system',
    })
    .returning();
  if (!channel) throw new Error('no channel');

  // The user adds the reference pictures; the seed only sets up the criteria.
  const standardId = uuidv7();
  await db.insert(standards).values({ id: standardId, name: 'Car restoration', description: 'Xe cũ, nổ máy lại, phục hồi.', updatedBy: userId });
  await db.insert(standardVersions).values({
    id: uuidv7(),
    standardId,
    version: 1,
    criteria: defaultStandardCriteria(),
    updatedBy: userId,
  });

  const projectId = uuidv7();
  await db.insert(projects).values({
    standardId,
    id: projectId,
    channelId: channel.id,
    fileName: 'barn-first-start',
    description:
      'Thumbnail cho video nổ máy chiếc bán tải sau 20 năm nằm trong kho. Mặt người thợ ngạc nhiên, nhìn về phía xe, có khói từ ống xả. Chữ tối đa 3 từ, màu đỏ là chính.',
    videoTitle: 'First start after 20 years in a barn',
    createdBy: userId,
    updatedBy: userId,
  });

  const photos: Array<{ kind: 'character' | 'background' | 'prop'; name: string; make: () => Promise<Buffer> }> = [
    { kind: 'character', name: 'IMG_2041.jpg', make: () => mechanicPhoto('#2F4A6B') },
    { kind: 'character', name: 'IMG_2044.jpg', make: () => mechanicPhoto('#6B2F2F') },
    { kind: 'background', name: 'IMG_2033.jpg', make: () => barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' }) },
    { kind: 'background', name: 'IMG_2035.jpg', make: () => barnPhoto({ sky: '#1F3F7A', wall: '#3A4552', floor: '#2A2F36' }) },
    { kind: 'prop', name: 'IMG_2038.jpg', make: () => truckPhoto('#8A2B22') },
    { kind: 'prop', name: 'IMG_2039.jpg', make: () => truckPhoto('#2B5A8A') },
  ];

  await db.transaction(async (tx) => {
    for (const p of photos) {
      const file = await saveImage(tx, storage, await p.make(), userId);
      await tx.insert(sourceImages).values({ id: uuidv7(), projectId, fileId: file.id, layerKind: p.kind, originalFileName: p.name, updatedBy: userId });
      await appendEvent(tx, {
        projectId,
        actorType: 'user',
        actorUserId: userId,
        action: 'source_image_added',
        summary: `Added photo ${p.name} (${p.kind === 'prop' ? 'Props' : p.kind[0]?.toUpperCase() + p.kind.slice(1)}) · sha256 ${file.sha256.slice(0, 12)}`,
      });
    }
    const refs = [
      { color: '#7A3FC4', word: 'Dead?', learn: 'Học bố cục: mặt trái, xe phải' },
      { color: '#1F5FBF', word: 'Free car', learn: 'Học kiểu chữ: 2 từ, viền dày' },
    ];
    for (const r of refs) {
      const file = await saveImage(tx, storage, await thumbnailCard(r.color, r.word), userId);
      await tx.insert(ideaReferences).values({ id: uuidv7(), projectId, fileId: file.id, learnNote: r.learn, updatedBy: userId });
      await appendEvent(tx, { projectId, actorType: 'user', actorUserId: userId, action: 'idea_reference_added', summary: `Added an idea reference: ${r.learn}` });
    }
  });
  return projectId;
});

console.log(`seeded Garage Zero and project barn-first-start (${projectId})`);
await sqlClient.end();
