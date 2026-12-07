import { MAX_TEXT_STYLES_PER_CHANNEL, uuidv7, type ChannelTextStyle, type CreateChannelTextStyleRequest } from '@thumbdesk/shared';
import { db, type DbOrTx } from '../../db/client.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { isUniqueViolation } from '../agents/agents.queries.js';
import { assertUsableFonts } from '../org-fonts/org-fonts.service.js';
import { findChannel } from '../projects/projects.queries.js';
import {
  findActiveChannelTextStyle,
  findChannelTextStyles,
  insertChannelTextStyle,
  softDeleteChannelTextStyle,
  type ChannelTextStyleListRow,
} from './channel-text-styles.queries.js';

/**
 * A channel's named text styles (docs/12 #8): saved from a text layer, listed in Properties,
 * applied in one click as an ordinary edit of the person who applies it. Anyone on the team
 * saves and removes them, like any other channel setting; removing only hides it.
 */

function toDto(row: ChannelTextStyleListRow): ChannelTextStyle {
  return { id: row.id, channelId: row.channelId, name: row.name, style: row.style, createdBy: { id: row.createdBy, name: row.creatorName }, createdAt: row.createdAt.toISOString() };
}

async function requireChannel(channelId: string): Promise<void> {
  if (!(await findChannel(db, channelId))) throw notFound('Channel');
}

export async function listChannelTextStyles(channelId: string, tx: DbOrTx = db): Promise<ChannelTextStyle[]> {
  if (!(await findChannel(tx, channelId))) throw notFound('Channel');
  return (await findChannelTextStyles(tx, channelId)).map(toDto);
}

const NAME_TAKEN = 'Kênh đã có kiểu chữ tên này. Bạn đặt tên khác, hoặc xoá kiểu cũ trước.';

export async function createChannelTextStyle(channelId: string, userId: string, input: CreateChannelTextStyleRequest): Promise<ChannelTextStyle> {
  await requireChannel(channelId);
  await assertUsableFonts(db, [input.style.fontFamily]);
  const existing = await findChannelTextStyles(db, channelId);
  if (existing.some((s) => s.name.toLocaleLowerCase('vi') === input.name.toLocaleLowerCase('vi'))) throw new AppError('CONFLICT', NAME_TAKEN);
  if (existing.length >= MAX_TEXT_STYLES_PER_CHANNEL) throw new AppError('ZONE_FULL', `Kênh này đã có ${MAX_TEXT_STYLES_PER_CHANNEL} kiểu chữ. Bạn xoá bớt kiểu không dùng.`);
  try {
    const row = await insertChannelTextStyle(db, { id: uuidv7(), channelId, name: input.name, style: input.style, createdBy: userId, updatedBy: userId });
    const listed = (await findChannelTextStyles(db, channelId)).find((s) => s.id === row.id);
    if (!listed) throw notFound('Text style');
    return toDto(listed);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('CONFLICT', NAME_TAKEN);
    throw error;
  }
}

export async function removeChannelTextStyle(id: string, userId: string): Promise<void> {
  if (!(await findActiveChannelTextStyle(db, id))) throw notFound('Text style');
  await softDeleteChannelTextStyle(db, id, userId);
}
