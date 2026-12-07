import {
  ACTIVE_AGENT_IDS,
  LESSON_AGENT_IDS,
  uuidv7,
  type ActiveAgentId,
  type AgentActivity,
  type AgentConfig,
  type AgentsOverview,
  type LessonAgentId,
  type saveAgentSettingsRequestSchema,
} from '@thumbdesk/shared';
import type { z } from 'zod';
import { db } from '../../db/client.js';
import { env } from '../../env.js';
import { AppError } from '../../lib/app-error.js';
import { requireRole } from '../../lib/request-context.js';
import { isUniqueViolation } from '../agents/agents.queries.js';
import { CODE_AGENT_IDS, resolveAgent } from '../agents/registry.js';
import { currentSettings, putCurrentSettings, type CurrentAgentSettings } from '../agents/settings-cache.js';
import { promptIdsOf, SYSTEM_PROMPTS, type SystemPromptId } from '../agents/system-prompts.js';
import { startModelWorkerIfNeeded } from '../ai-gateway/ai-gateway.start.js';
import { listAgentLessons } from '../lessons/lessons.service.js';
import { findLatestSettingsOfEveryOrganization, findLatestVersion, findRecentRuns, findRunStats, findUserNames, findVersions, insertSettings, type AgentSettingsRow } from './agent-settings.queries.js';

const IMAGE_MODEL_AGENTS: readonly ActiveAgentId[] = ['image', 'cutout'];

function toCurrent(row: AgentSettingsRow): CurrentAgentSettings {
  return {
    version: row.version,
    mode: row.mode,
    textModel: row.textModel,
    imageModel: row.imageModel,
    draftModel: row.draftModel,
    instructions: row.instructions,
    examples: row.examples,
    promptOverrides: row.promptOverrides,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

/** Fills the in-memory settings from the database; called once at start-up. */
export async function loadAgentSettings(): Promise<void> {
  for (const row of await findLatestSettingsOfEveryOrganization(db)) {
    if ((ACTIVE_AGENT_IDS as readonly string[]).includes(row.agentId)) putCurrentSettings(row.organizationId, row.agentId, toCurrent(row));
  }
}

const isLessonAgent = (id: ActiveAgentId): id is LessonAgentId => (LESSON_AGENT_IDS as readonly string[]).includes(id);

function defaultsFor(agentId: ActiveAgentId): AgentConfig['defaults'] {
  const textModel = env.TEXT_PROVIDER === 'claude-api' ? (env.CLAUDE_MODEL ?? null) : null;
  if (agentId === 'image') return { textModel, imageModel: env.FAL_KEY ? env.FAL_IMAGE_MODEL : null };
  if (agentId === 'cutout') return { textModel: null, imageModel: env.FAL_KEY ? env.FAL_CUTOUT_MODEL : null };
  return { textModel, imageModel: null };
}

type Stats = AgentConfig['stats'];

function toConfig(agentId: ActiveAgentId, names: Map<string, string>, stats: Stats | undefined): AgentConfig {
  const settings = currentSettings(agentId);
  const resolved = resolveAgent(agentId);
  const isCode = CODE_AGENT_IDS.includes(agentId);
  return {
    agentId,
    kind: isCode ? 'code' : 'model',
    settings: {
      version: settings.version,
      mode: settings.mode,
      textModel: settings.textModel,
      imageModel: settings.imageModel,
      draftModel: settings.draftModel,
      instructions: settings.instructions,
      examples: settings.examples,
      promptOverrides: settings.promptOverrides,
      updatedAt: settings.updatedAt?.toISOString() ?? null,
      updatedByName: settings.updatedBy ? (names.get(settings.updatedBy) ?? settings.updatedBy) : null,
    },
    isReal: resolved.isReal,
    reason: resolved.reason,
    usesTextModel: !isCode && agentId !== 'cutout',
    usesImageModel: IMAGE_MODEL_AGENTS.includes(agentId),
    usesDraftModel: agentId === 'critic',
    readsLessons: isLessonAgent(agentId),
    defaults: defaultsFor(agentId),
    prompts: promptIdsOf(agentId).map((id) => ({ id, label: SYSTEM_PROMPTS[id].label, builtIn: SYSTEM_PROMPTS[id].text, override: settings.promptOverrides[id] ?? null })),
    stats: stats ?? { runs: 0, kept: 0, discarded: 0, failed: 0, lastRunAt: null },
  };
}

export async function listAgents(): Promise<AgentsOverview> {
  const [names, rows] = await Promise.all([findUserNames(db), findRunStats(db)]);
  const stats = new Map<string, Stats>(rows.map((r) => [r.agentId, { runs: r.runs, kept: r.kept, discarded: r.discarded, failed: r.failed, lastRunAt: r.lastRunAt?.toISOString() ?? null }]));
  return {
    textProvider: env.TEXT_PROVIDER,
    hasFalKey: Boolean(env.FAL_KEY),
    agents: ACTIVE_AGENT_IDS.map((id) => toConfig(id, names, stats.get(id))),
  };
}

/** Recent runs with their proposals and decisions, the lessons the agent reads, and the saved versions. */
export async function getAgentActivity(agentId: ActiveAgentId): Promise<AgentActivity> {
  const [runs, versions, names, lessons] = await Promise.all([
    findRecentRuns(db, agentId, 20),
    findVersions(db, agentId, 20),
    findUserNames(db),
    isLessonAgent(agentId) ? listAgentLessons(agentId) : Promise.resolve([]),
  ]);
  return {
    recentRuns: runs.map((r) => ({
      id: r.id,
      projectId: r.projectId,
      projectName: r.projectName,
      status: r.status,
      proposalLabel: r.proposal?.label ?? null,
      decision: r.proposal ? r.decision : null,
      note: r.status === 'failed' ? r.errorMessage : r.resultNote,
      settingsVersion: r.settingsVersion,
      startedAt: r.startedAt?.toISOString() ?? null,
    })),
    lessons,
    versions: versions.map((v) => ({ version: v.version, mode: v.mode, updatedAt: v.updatedAt.toISOString(), updatedByName: names.get(v.updatedBy) ?? v.updatedBy })),
  };
}

/**
 * Saves a new version of one agent's settings. Older versions stay, so each run still says
 * which settings it used. A save made from an older version is refused.
 */
export async function saveAgentSettings(agentId: ActiveAgentId, userId: string, input: z.output<typeof saveAgentSettingsRequestSchema>): Promise<AgentConfig> {
  // How the organisation's agents run is the owner's call (docs/09 section 1).
  requireRole('org_owner');
  if (CODE_AGENT_IDS.includes(agentId)) throw new AppError('VALIDATION_FAILED', 'Agent này làm việc bằng code, không có model hay hướng dẫn để cài.');
  const usesText = agentId !== 'cutout';
  const ownIds: readonly string[] = promptIdsOf(agentId);
  const unknown = Object.keys(input.promptOverrides).filter((id) => !ownIds.includes(id));
  if (unknown.length > 0) throw new AppError('VALIDATION_FAILED', `Agent này không có khung lệnh ${unknown.join(', ')}.`);
  // Only real changes are stored: a prompt equal to the built-in one is the built-in one.
  const promptOverrides = Object.fromEntries(
    (Object.entries(input.promptOverrides) as Array<[SystemPromptId, string]>).filter(([id, text]) => text !== SYSTEM_PROMPTS[id].text),
  );
  try {
    const row = await db.transaction(async (tx) => {
      const latest = await findLatestVersion(tx, agentId);
      if (input.baseVersion !== latest) throw new AppError('CONFLICT', 'Cấu hình agent này vừa được lưu ở nơi khác. Bạn tải lại trang để xem bản mới rồi sửa tiếp.');
      return insertSettings(tx, {
        id: uuidv7(),
        agentId,
        version: latest + 1,
        mode: input.mode,
        textModel: usesText ? input.textModel : null,
        imageModel: IMAGE_MODEL_AGENTS.includes(agentId) ? input.imageModel : null,
        draftModel: agentId === 'critic' ? (input.draftModel ?? null) : null,
        instructions: usesText ? input.instructions : '',
        examples: usesText ? input.examples : [],
        promptOverrides,
        updatedBy: userId,
      });
    });
    putCurrentSettings(row.organizationId, agentId, toCurrent(row));
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('CONFLICT', 'Cấu hình agent này vừa được lưu ở nơi khác. Bạn tải lại trang để xem bản mới rồi sửa tiếp.');
    throw error;
  }
  // Turning a Claude agent to Real on the page also needs the worker that answers it.
  startModelWorkerIfNeeded();
  const overview = await listAgents();
  const config = overview.agents.find((a) => a.agentId === agentId);
  if (!config) throw new Error('Saved agent missing');
  return config;
}
