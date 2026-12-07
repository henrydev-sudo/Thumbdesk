import type { Health } from '@thumbdesk/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { db } from './db/client.js';
import { env } from './env.js';
import { abTestsRoutes } from './modules/ab-tests/ab-tests.routes.js';
import { hasRunningRuns } from './modules/agents/agents.queries.js';
import { agentSettingsRoutes } from './modules/agent-settings/agent-settings.routes.js';
import { feedRoutes } from './modules/feed/feed.routes.js';
import { agentsRoutes } from './modules/agents/agents.routes.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import { creditsRoutes } from './modules/credits/credits.routes.js';
import { usageRoutes } from './modules/usage/usage.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { designRoutes } from './modules/design/design.routes.js';
import { channelAssetsRoutes } from './modules/channel-assets/channel-assets.routes.js';
import { copiesRoutes } from './modules/copies/copies.routes.js';
import { evaluationsRoutes } from './modules/evaluations/evaluations.routes.js';
import { exportsRoutes } from './modules/exports/exports.routes.js';
import { filesRoutes } from './modules/files/files.routes.js';
import { orgFontsRoutes } from './modules/org-fonts/org-fonts.routes.js';
import { channelTextStylesRoutes } from './modules/channel-text-styles/channel-text-styles.routes.js';
import { aiGatewayRoutes, mcpEndpoint } from './modules/ai-gateway/ai-gateway.routes.js';
import { lessonsRoutes } from './modules/lessons/lessons.routes.js';
import { projectsRoutes } from './modules/projects/projects.routes.js';
import { resourcesRoutes } from './modules/resources/resources.routes.js';
import { standardAnalysesRoutes } from './modules/standard-analyses/standard-analyses.routes.js';
import { hasRunningAnalyses } from './modules/standard-analyses/standard-analyses.queries.js';
import { standardsRoutes } from './modules/standards/standards.routes.js';
import { teamRoutes } from './modules/team/team.routes.js';
import { aiKeysRoutes } from './modules/ai-keys/ai-keys.routes.js';
import { registerCurrentUser } from './plugins/current-user.js';
import { registerErrorHandler } from './plugins/error-handler.js';

const BINARY_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream', 'image/vnd.adobe.photoshop'];

export async function buildApp(options: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      options.logger === false
        ? false
        : { level: env.NODE_ENV === 'production' ? 'info' : 'debug', redact: ['req.headers.authorization', 'req.headers.cookie'] },
    bodyLimit: 1024 * 1024,
    trustProxy: env.TRUST_PROXY,
  });

  // Raw bytes for uploads; each route sets its own size limit.
  app.addContentTypeParser(BINARY_TYPES, { parseAs: 'buffer', bodyLimit: 200 * 1024 * 1024 }, (_request, body, done) => done(null, body));

  registerErrorHandler(app);
  await registerCurrentUser(app);

  // Also read by the Mac service: it installs an update only while no agent is working.
  app.get('/api/health', async () => {
    const data: Health = { status: 'ok', version: env.APP_VERSION, builtAt: env.APP_BUILT_AT ?? null, isBusy: (await hasRunningRuns(db)) || (await hasRunningAnalyses(db)) };
    return { data };
  });
  await app.register(
    async (api) => {
      await api.register(authRoutes);
      await api.register(teamRoutes);
      await api.register(aiKeysRoutes);
      await api.register(adminRoutes);
      await api.register(creditsRoutes);
      await api.register(usageRoutes);
      await api.register(projectsRoutes);
      await api.register(resourcesRoutes);
      await api.register(filesRoutes);
      await api.register(orgFontsRoutes);
      await api.register(channelTextStylesRoutes);
      await api.register(standardsRoutes);
      await api.register(standardAnalysesRoutes);
      await api.register(agentsRoutes);
      await api.register(agentSettingsRoutes);
      await api.register(feedRoutes);
      await api.register(designRoutes);
      await api.register(channelAssetsRoutes);
      await api.register(copiesRoutes);
      await api.register(evaluationsRoutes);
      await api.register(abTestsRoutes);
      await api.register(exportsRoutes);
      await api.register(lessonsRoutes);
      await api.register(aiGatewayRoutes);
    },
    { prefix: '/api' },
  );
  await app.register(mcpEndpoint);
  return app;
}
