/**
 * Reusing earlier work (docs/12 #2, #4, #5, #6): a new thumbnail started from an earlier
 * design, pasting layers between options and projects, the channel's asset shelf, and frames
 * taken from a video file. The trust rules hold throughout: the same stored originals (no new
 * bytes), provenance never relabelled, the history append-only and hash-chained. Cross-
 * organisation refusals are in organization-isolation.test.ts. Uses TEST_DATABASE_URL.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { ChannelAsset, DesignEvent, DesignOption, Layer, Project, ProjectBundle, ProjectSummary, SourceImage } from '@thumbdesk/shared';
import { readZip } from './zip-reader.js';
import { withMustHaves } from './critic-stub.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
const storageDir = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.STORAGE_DIR = storageDir;
process.env.FAKE_AGENT_DELAY_MS = '0';
process.env.REAL_AGENTS = '';
process.env.TEXT_PROVIDER = 'claude-api';

const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const shared = await import('@thumbdesk/shared');
const images = await import('../lib/placeholder-images.js');
const sharp = (await import('sharp')).default;
const { runAs } = await import('../lib/request-context.js');
const { DIGINOVATE_ORG_ID } = await import('../plugins/current-user.js');
const { describeChannelAssets } = await import('../modules/channel-assets/channel-assets.service.js');
const { verifyChain, listProjectEvents } = await import('../modules/history/history.service.js');

// Approval needs a real score (evaluation-gate.test.ts): the critic is the real one, answered by a stub.
const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const providers = await import('../modules/agents/providers/index.js');
const registry = await import('../modules/agents/registry.js');
registry.AGENTS.critic = registry.pickAgents(['critic']).critic;
providers.setProvidersForTests({
  text: {
    async generate<T>(request: import('../modules/agents/providers/index.js').TextRequest<T>): Promise<T> {
      let left = 84;
      const criteria = shared.RUBRIC_V1.map((c) => {
        const score = Math.min(c.max, left);
        left -= score;
        return { id: c.id, score, reason: `Lý do ${c.id}` };
      });
      return request.schema.parse(withMustHaves(request, { criteria }));
    },
  },
});

let app: FastifyInstance;
type Json<T> = { data: T; error?: { code: string; message: string } };

async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(raw ? { payload: raw.data, headers: { 'content-type': raw.type } } : body !== undefined ? { payload: body as object } : {}),
  });
  return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Json<T> };
}

async function waitIdle(projectId: string): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    const { json } = await call<import('@thumbdesk/shared').AgentState>('GET', `/projects/${projectId}/agent-state`);
    if (!json.data.runningAgentId && json.data.activeTeamRun?.status !== 'running') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('agents did not finish');
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const bundleOf = async (pid: string) => (await call<ProjectBundle>('GET', `/projects/${pid}`)).json.data;
const eventsOf = async (pid: string) => (await call<DesignEvent[]>('GET', `/projects/${pid}/events`)).json.data;
const optionOf = async (id: string) => (await call<DesignOption>('GET', `/design-options/${id}`)).json.data;
const upload = (pid: string, layerKind: string, fileName: string, data: Buffer, note?: string) =>
  call<SourceImage>('POST', `/projects/${pid}/source-images?layerKind=${layerKind}&fileName=${encodeURIComponent(fileName)}${note ? `&note=${encodeURIComponent(note)}` : ''}`, undefined, { type: 'image/jpeg', data });
const fileCount = async () => (await sqlClient`SELECT count(*)::int AS n FROM files`)[0]?.n as number;
const storedCount = () => readdirSync(storageDir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length;

/** Every layer, groups opened. */
const flat = (layers: readonly Layer[]): Layer[] => layers.flatMap((l) => (l.kind === 'group' ? [l, ...flat(l.children)] : [l]));

/** A project with three photos, options made by the fake team, and a Color agent change kept on option B. */
async function seededProject(name: string, channelColor: string): Promise<{ pid: string; bundle: ProjectBundle; optionB: DesignOption }> {
  const pid = (await call<Project>('POST', '/projects', { fileName: name })).json.data.id;
  assert.equal((await call('PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên. Chữ tối đa 3 từ.', videoTitle: name })).status, 200);
  for (const [kind, file, data] of [
    ['character', 'host.jpg', await images.mechanicPhoto(channelColor)],
    ['background', 'barn.jpg', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
    ['prop', 'truck.jpg', await images.truckPhoto('#8A2B22')],
  ] as const) {
    const res = await upload(pid, kind, file, data);
    assert.equal(res.status, 201, JSON.stringify(res.json.error));
  }
  assert.ok((await call('POST', `/projects/${pid}/team-runs`, { team: 'create' })).status < 300);
  await waitIdle(pid);
  let bundle = await bundleOf(pid);
  const optionB = bundle.options.find((o) => o.label === 'B');
  assert.ok(optionB);
  await call('POST', `/projects/${pid}/select-option`, { optionId: optionB.id });
  const color = (await call<{ id: string }>('POST', `/projects/${pid}/agent-runs`, { agentId: 'color', optionId: optionB.id })).json.data;
  await waitIdle(pid);
  assert.equal((await call('POST', `/agent-runs/${color.id}/decision`, { decision: 'kept' })).status, 200);
  bundle = await bundleOf(pid);
  return { pid, bundle, optionB: await optionOf(optionB.id) };
}

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, style_notes) VALUES ('${shared.uuidv7()}', '${DIGINOVATE_ORG_ID}', 'system', 'Garage Zero', '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('a new thumbnail starts from the approved design: same layers and provenance, same stored originals, history says where it came from', async () => {
  const { pid, optionB } = await seededProject('Episode 1', '#2F4A6B');
  // An unused photo stays behind: only the originals the design shows come along.
  assert.equal((await upload(pid, 'graphic', 'unused.jpg', await images.thumbnailCard('#123456', 'X'))).status, 201);
  // Approve option B as it is now, then change it: the copy takes the approved version.
  await call('POST', `/design-options/${optionB.id}/evaluations`, {});
  await waitIdle(pid);
  assert.equal((await call('POST', `/projects/${pid}/approve`)).status, 200);
  const approved = await optionOf(optionB.id);
  const text = approved.document.layers.find((l) => l.kind === 'text');
  assert.ok(text);
  assert.equal((await call('POST', `/design-options/${optionB.id}/patches`, { baseVersion: approved.documentVersion, patch: [{ op: 'updateLayer', layerId: text.id, changes: { name: 'Changed after approval' } }], summary: 'Renamed' })).status, 200);

  const summary = (await call<ProjectSummary[]>('GET', '/projects')).json.data.find((p) => p.id === pid);
  assert.deepEqual(summary?.copySource, { optionId: optionB.id, optionLabel: 'B', isApproved: true }, 'the recent list says which design would be copied');

  const filesBefore = await fileCount();
  const storedBefore = storedCount();
  const copied = await call<Project>('POST', `/projects/${pid}/copy`, {});
  assert.equal(copied.status, 201, JSON.stringify(copied.json.error));
  assert.equal(await fileCount(), filesBefore, 'no new files rows');
  assert.equal(storedCount(), storedBefore, 'no new bytes stored');

  const source = await bundleOf(pid);
  const copy = await bundleOf(copied.json.data.id);
  assert.equal(copy.project.channelId, source.project.channelId);
  assert.equal(copy.project.standardId, source.project.standardId);
  assert.equal(copy.project.copiedFromProjectId, pid);
  assert.equal(copy.project.copiedFromOptionId, optionB.id);
  assert.equal(copy.project.approvedAt, null, 'the new project is scored and approved again');
  assert.equal(copy.options.length, 1);
  const optionA = copy.options[0];
  assert.ok(optionA && optionA.label === 'A' && copy.project.selectedOptionId === optionA.id);

  // Layers: the approved version, every layer's provenance exactly as it was; only the photo record points at the new project's copy.
  const sourceById = new Map(source.sourceImages.map((s) => [s.id, s]));
  const copyById = new Map(copy.sourceImages.map((s) => [s.id, s]));
  const before = flat(approved.document.layers);
  const after = flat(optionA.document.layers);
  assert.equal(after.length, before.length);
  assert.ok(after.some((l) => l.name === text.name) && !after.some((l) => l.name === 'Changed after approval'), 'the approved version is copied, not later edits');
  for (const [i, layer] of after.entries()) {
    const was = before[i] as Layer;
    assert.equal(layer.id, was.id);
    const { sourceImageId: newSource, ...provenance } = layer.provenance;
    const { sourceImageId: oldSource, ...oldProvenance } = was.provenance;
    assert.deepEqual(provenance, oldProvenance, `${layer.name}: provenance kept`);
    if (oldSource) {
      assert.ok(newSource && copyById.has(newSource), `${layer.name}: points at the new project's record`);
      assert.equal(copyById.get(newSource)?.fileId, sourceById.get(oldSource)?.fileId, 'the same stored file');
    }
  }
  const agentLayers = after.filter((l) => l.provenance.origin === 'agent');
  assert.ok(agentLayers.length > 0 && agentLayers.every((l) => l.provenance.agentId), 'agent layers stay agent layers');
  assert.ok(agentLayers.some((l) => l.provenance.approvedByUserId === source.me.id), 'with who approved them');

  // Originals: the used ones, the same file ids and sha256, noted as from the earlier project.
  const used = shared.splitOriginals(approved.document, source.sourceImages).used;
  assert.deepEqual(copy.sourceImages.map((s) => s.fileId).sort(), used.map((s) => s.fileId).sort());
  assert.ok(!copy.sourceImages.some((s) => s.originalFileName === 'unused.jpg'));
  for (const s of copy.sourceImages) {
    assert.equal(s.copiedFromProjectId, pid);
    assert.equal(s.sha256, used.find((u) => u.fileId === s.fileId)?.sha256);
    assert.match(s.originNote ?? '', /from project "Episode 1"/);
  }
  // Originals stay immutable.
  await assert.rejects(sqlClient`UPDATE files SET sha256 = 'x' WHERE id = ${copy.sourceImages[0]?.fileId ?? ''}`, /immutable/);

  // History: starts with the copy, hash chain intact.
  const events = await eventsOf(copy.project.id);
  assert.equal(events[0]?.action, 'design_copied');
  assert.match(events[0]?.summary ?? '', /^Copied from "Episode 1" \(option B, approved\)/);
  assert.equal(events.filter((e) => e.action === 'source_image_added').length, copy.sourceImages.length);
  const rows = await runAs({ userId: source.me.id, organizationId: DIGINOVATE_ORG_ID, role: 'org_owner' }, () => listProjectEvents(db, copy.project.id));
  assert.deepEqual(verifyChain(rows), { isValid: true });

  // Undo after the first edit goes back to the copied design.
  const moved = await call('POST', `/design-options/${optionA.id}/patches`, { baseVersion: 1, patch: [{ op: 'updateLayer', layerId: text.id, changes: { name: 'Episode 2 text' } }], summary: 'Renamed' });
  assert.equal(moved.status, 200, JSON.stringify(moved.json.error));
  assert.equal((await call('POST', `/design-options/${optionA.id}/undo`)).status, 200);
  assert.deepEqual((await optionOf(optionA.id)).document, optionA.document);

  // The copied project is scored, approved and exported: the record lists the originals as from the earlier project.
  await call('POST', `/design-options/${optionA.id}/evaluations`, {});
  await waitIdle(copy.project.id);
  assert.equal((await call('POST', `/projects/${copy.project.id}/approve`)).status, 200);
  const png = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#334455' } }).png().toBuffer();
  const composite = (await call<{ id: string }>('POST', '/files?kind=png', undefined, { type: 'image/png', data: png })).json.data;
  const started = await call<{ export: { id: string } }>('POST', `/projects/${copy.project.id}/exports`, {
    selectedFiles: ['png', 'originals', 'ownership'],
    psdOptions: { embedOriginals: true, keepTextEditable: true, keepMasks: true },
    compositeFileId: composite.id,
  });
  assert.equal(started.status, 202, JSON.stringify(started.json.error));
  await waitIdle(copy.project.id);
  const exp = (await call<import('@thumbdesk/shared').Export>('GET', `/exports/${started.json.data.export.id}`)).json.data;
  assert.equal(exp.status, 'active', exp.errorMessage ?? '');
  const zip = readZip((await app.inject({ method: 'GET', url: `/api/exports/${exp.id}/download` })).rawPayload);
  const manifestEntry = [...zip.entries()].find(([path]) => path.endsWith('/manifest.json'));
  assert.ok(manifestEntry);
  const manifest = shared.manifestSchema.parse(JSON.parse(manifestEntry[1].toString('utf8')));
  const originals = manifest.originals?.usedInDesign ?? [];
  assert.equal(originals.length, copy.sourceImages.length);
  for (const o of originals) {
    assert.match(o.origin ?? '', /from project "Episode 1"/, `${o.originalFileName} is listed as from the earlier project`);
    assert.ok(used.some((u) => u.sha256 === o.sha256), 'with the earlier upload hash');
  }
});

test('a project with no design cannot be copied', async () => {
  const empty = (await call<Project>('POST', '/projects', { fileName: 'Empty' })).json.data;
  const res = await call('POST', `/projects/${empty.id}/copy`, {});
  assert.equal(res.status, 400);
  assert.equal((await call<ProjectSummary[]>('GET', '/projects')).json.data.find((p) => p.id === empty.id)?.copySource, null);
});

test('layers paste between options and projects, keep their provenance, and bring their originals along', async () => {
  const { pid, bundle, optionB } = await seededProject('Episode 3', '#6B4A2F');
  const optionA = bundle.options.find((o) => o.label === 'A');
  assert.ok(optionA);
  const agentLayer = optionB.document.layers.find((l) => l.provenance.origin === 'agent' && l.provenance.approvedByUserId);
  const photoLayer = optionB.document.layers.find((l) => l.kind === 'image' && l.provenance.origin === 'user_photo');
  assert.ok(agentLayer && photoLayer, 'option B has a kept agent layer and a photo layer');

  // Option B to option A of the same project.
  const pasted = await call<{ option: DesignOption; event: DesignEvent }>('POST', `/design-options/${optionA.id}/paste-layers`, { baseVersion: optionA.documentVersion, fromOptionId: optionB.id, layerIds: [agentLayer.id, photoLayer.id] });
  assert.equal(pasted.status, 200, JSON.stringify(pasted.json.error));
  const top = pasted.json.data.option.document.layers.slice(0, 2);
  assert.deepEqual(top.map((l) => l.name), optionB.document.layers.filter((l) => l.id === agentLayer.id || l.id === photoLayer.id).map((l) => l.name), 'pasted on top, in the same order');
  const pastedAgent = top.find((l) => l.name === agentLayer.name);
  assert.ok(pastedAgent && pastedAgent.id !== agentLayer.id);
  assert.equal(pastedAgent.provenance.origin, 'agent', 'an agent layer stays an agent layer');
  assert.equal(pastedAgent.provenance.agentId, agentLayer.provenance.agentId);
  assert.equal(pastedAgent.provenance.approvedByUserId, agentLayer.provenance.approvedByUserId);
  assert.equal(pastedAgent.provenance.copyOf, agentLayer.id);
  assert.equal(pasted.json.data.event.summary, 'Pasted 2 layers from option B, each keeping who made it');
  // Within one option the copy is shifted so it shows.
  const again = await call<{ option: DesignOption }>('POST', `/design-options/${optionB.id}/paste-layers`, { baseVersion: optionB.documentVersion, fromOptionId: optionB.id, layerIds: [photoLayer.id] });
  assert.equal(again.status, 200);
  const shifted = again.json.data.option.document.layers[0];
  assert.equal(shifted?.name, `${photoLayer.name} copy`);
  assert.equal(shifted?.transform.x, photoLayer.transform.x + 24);
  // A stale version or a layer no longer there is refused.
  assert.equal((await call('POST', `/design-options/${optionB.id}/paste-layers`, { baseVersion: optionB.documentVersion, fromOptionId: optionB.id, layerIds: [photoLayer.id] })).json.error?.code, 'DOCUMENT_VERSION_CONFLICT');
  assert.equal((await call('POST', `/design-options/${optionA.id}/paste-layers`, { baseVersion: pasted.json.data.option.documentVersion, fromOptionId: optionB.id, layerIds: ['gone'] })).status, 400);
  // The browser cannot forge the provenance: the request carries ids only.
  assert.equal((await call('POST', `/design-options/${optionA.id}/paste-layers`, { baseVersion: pasted.json.data.option.documentVersion, fromOptionId: optionB.id, layerIds: [photoLayer.id], layers: [] })).status, 400);

  // Into another project: the photo comes along as the same stored original.
  const other = (await call<Project>('POST', '/projects', { fileName: 'Episode 4' })).json.data;
  assert.equal((await call('PATCH', `/projects/${other.id}`, { description: 'Xe tải cũ.', videoTitle: 'Episode 4' })).status, 200);
  assert.equal((await upload(other.id, 'background', 'road.jpg', await images.barnPhoto({ sky: '#224466', wall: '#335577', floor: '#112233' }))).status, 201);
  assert.ok((await call('POST', `/projects/${other.id}/team-runs`, { team: 'create' })).status < 300);
  await waitIdle(other.id);
  const target = (await bundleOf(other.id)).options[0];
  assert.ok(target);
  // The same picture uploaded twice to the source project: still one record in the target.
  const photoSource = bundle.sourceImages.find((s) => s.id === photoLayer.provenance.sourceImageId);
  assert.ok(photoSource);
  const photoBytes = (await app.inject({ method: 'GET', url: `/api/files/${photoSource.fileId}` })).rawPayload;
  const twice = await upload(pid, photoSource.layerKind, `again-${photoSource.originalFileName}`, photoBytes);
  assert.equal(twice.status, 201, JSON.stringify(twice.json.error));
  assert.equal(twice.json.data.fileId, photoSource.fileId, 'the same stored file');
  const filesBefore = await fileCount();
  const cross = await call<{ option: DesignOption; event: DesignEvent }>('POST', `/design-options/${target.id}/paste-layers`, { baseVersion: target.documentVersion, fromOptionId: optionB.id, layerIds: [photoLayer.id, agentLayer.id] });
  assert.equal(cross.status, 200, JSON.stringify(cross.json.error));
  assert.equal(await fileCount(), filesBefore, 'no new files');
  const after = await bundleOf(other.id);
  const sourcePhoto = bundle.sourceImages.find((s) => s.id === photoLayer.provenance.sourceImageId);
  const attached = after.sourceImages.find((s) => s.fileId === sourcePhoto?.fileId);
  assert.ok(sourcePhoto && attached, 'the original is attached to the target project');
  assert.equal(attached.sha256, sourcePhoto.sha256);
  assert.equal(attached.copiedFromProjectId, pid);
  assert.equal(after.sourceImages.filter((s) => s.fileId === sourcePhoto.fileId).length, 1, 'one record for one stored file');
  const pastedPhoto = cross.json.data.option.document.layers.find((l) => l.name === photoLayer.name);
  assert.equal(pastedPhoto?.provenance.origin, 'user_photo');
  assert.equal(pastedPhoto?.provenance.sourceImageId, attached.id);
  assert.equal(cross.json.data.option.document.layers.find((l) => l.name === agentLayer.name)?.provenance.origin, 'agent');
  assert.equal(cross.json.data.event.summary, 'Pasted 2 layers from "Episode 3" option B, each keeping who made it');
  // Pasting the same photo again reuses the record.
  const second = await call<{ option: DesignOption }>('POST', `/design-options/${target.id}/paste-layers`, { baseVersion: cross.json.data.option.documentVersion, fromOptionId: optionB.id, layerIds: [photoLayer.id] });
  assert.equal(second.status, 200);
  assert.equal((await bundleOf(other.id)).sourceImages.filter((s) => s.fileId === sourcePhoto.fileId).length, 1);
  // Undo takes the paste away.
  assert.equal((await call('POST', `/design-options/${target.id}/undo`)).status, 200);
  assert.deepEqual((await optionOf(target.id)).document, cross.json.data.option.document);
});

test('channel assets: stored once, attached as the same file, cut out once and reused, listed for the agents', async () => {
  const project = (await call<Project>('POST', '/projects', { fileName: 'Shelf' })).json.data;
  const bundle = await bundleOf(project.id);
  const channelId = bundle.channel.id;
  const logoBytes = await sharp(await images.thumbnailCard('#C8102E', 'LOGO')).resize(320, 180).png().toBuffer();
  const hostBytes = await images.mechanicPhoto('#3A5A2B');
  const addAsset = (kind: string, name: string, fileName: string, data: Buffer) =>
    call<ChannelAsset>('POST', `/channels/${channelId}/assets?kind=${kind}&name=${encodeURIComponent(name)}&fileName=${fileName}`, undefined, { type: 'image/png', data });

  const logo = await addAsset('logo', 'Main logo', 'logo.png', logoBytes);
  assert.equal(logo.status, 201, JSON.stringify(logo.json.error));
  assert.equal(logo.json.data.sha256, sha(logoBytes), 'stored with its sha256');
  const host = await addAsset('person', 'Host', 'host.jpg', hostBytes);
  assert.equal(host.status, 201);
  assert.equal((await addAsset('sticker', 'x', 'x.png', logoBytes)).status, 400, 'an unknown kind is refused');
  assert.equal((await call('POST', `/channels/${channelId}/assets?kind=logo&name=x&fileName=x.png`, undefined, { type: 'image/png', data: Buffer.from('nope') })).json.error?.code, 'UNSUPPORTED_FILE');
  assert.deepEqual((await call<ChannelAsset[]>('GET', `/channels/${channelId}/assets`)).json.data.map((a) => a.name), ['Main logo', 'Host']);
  const renamed = await call<ChannelAsset>('PATCH', `/channel-assets/${host.json.data.id}`, { name: 'Host Minh' });
  assert.equal(renamed.json.data.name, 'Host Minh');
  assert.equal(renamed.json.data.fileId, host.json.data.fileId, 'renaming leaves the file alone');

  // Placed in a project: the same file, the cut-out zone for a person, a history note.
  const filesBefore = await fileCount();
  const placed = await call<SourceImage>('POST', `/projects/${project.id}/source-images/from-channel-asset`, { assetId: host.json.data.id });
  assert.equal(placed.status, 201, JSON.stringify(placed.json.error));
  assert.equal(await fileCount(), filesBefore, 'no new file');
  assert.equal(placed.json.data.fileId, host.json.data.fileId);
  assert.equal(placed.json.data.sha256, host.json.data.sha256);
  assert.equal(placed.json.data.layerKind, 'character');
  assert.equal(placed.json.data.channelAssetId, host.json.data.id);
  assert.equal(placed.json.data.originNote, 'from channel assets: Host Minh');
  assert.equal((await call<SourceImage>('POST', `/projects/${project.id}/source-images/from-channel-asset`, { assetId: host.json.data.id })).json.data.id, placed.json.data.id, 'placed twice is one record');
  const logoPlaced = await call<SourceImage>('POST', `/projects/${project.id}/source-images/from-channel-asset`, { assetId: logo.json.data.id });
  assert.equal(logoPlaced.json.data.layerKind, 'graphic', 'a logo is kept whole');
  assert.match((await eventsOf(project.id)).find((e) => e.action === 'source_image_added')?.summary ?? '', /from channel assets: "Host Minh" \(Person\)/);

  // Cut out once, in this project: the asset keeps the cut-out and the next project reuses it.
  assert.equal((await call('POST', `/projects/${project.id}/agent-runs`, { agentId: 'cutout' })).status, 202);
  await waitIdle(project.id);
  const cutAsset = (await call<ChannelAsset[]>('GET', `/channels/${channelId}/assets`)).json.data.find((a) => a.id === host.json.data.id);
  assert.ok(cutAsset?.maskFileId && cutAsset.cutoutFileId, 'the asset keeps the cut-out');
  assert.equal(cutAsset.cutoutMethod, 'simulated', 'labelled as it was made');
  assert.equal((await call<ChannelAsset[]>('GET', `/channels/${channelId}/assets`)).json.data.find((a) => a.id === logo.json.data.id)?.maskFileId, null, 'a logo is never cut');
  const next = (await call<Project>('POST', '/projects', { fileName: 'Shelf 2' })).json.data;
  const reused = await call<SourceImage>('POST', `/projects/${next.id}/source-images/from-channel-asset`, { assetId: host.json.data.id });
  assert.equal(reused.json.data.maskFileId, cutAsset.maskFileId, 'the cut-out is reused');
  assert.equal(reused.json.data.cutoutFileId, cutAsset.cutoutFileId);

  // The agents read the shelf in words: names, kinds, and the photo id when it is in the project.
  const sources = (await bundleOf(project.id)).sourceImages;
  const described = await runAs({ userId: bundle.me.id, organizationId: DIGINOVATE_ORG_ID, role: 'org_owner' }, () => describeChannelAssets(db, channelId, sources));
  assert.match(described, /"Main logo" \(logo\), in this project as photoId /);
  assert.match(described, /"Host Minh" \(person\), in this project as photoId /);
  assert.match(described, /you only propose/);

  // Removed from the shelf: gone from the list, kept in the project that uses it.
  assert.equal((await call('DELETE', `/channel-assets/${logo.json.data.id}`)).status, 204);
  assert.deepEqual((await call<ChannelAsset[]>('GET', `/channels/${channelId}/assets`)).json.data.map((a) => a.id), [host.json.data.id]);
  assert.equal((await call('POST', `/projects/${next.id}/source-images/from-channel-asset`, { assetId: logo.json.data.id })).status, 404);
  assert.ok((await bundleOf(project.id)).sourceImages.some((s) => s.id === logoPlaced.json.data.id));
});

test('a frame taken from a video file is stored as a normal original with its note', async () => {
  const project = (await call<Project>('POST', '/projects', { fileName: 'Frames' })).json.data;
  const frame = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#556677' } }).png().toBuffer();
  const note = shared.videoFrameNote(83.45, 'interview.mp4');
  assert.equal(note, 'frame 01:23.4 of interview.mp4');
  const res = await upload(project.id, 'background', 'interview-01-23.4.png', frame, note);
  assert.equal(res.status, 201, JSON.stringify(res.json.error));
  assert.equal(res.json.data.originNote, note);
  assert.equal(res.json.data.sha256, sha(frame));
  assert.equal((await bundleOf(project.id)).sourceImages[0]?.originNote, note);
  assert.match((await eventsOf(project.id)).at(-1)?.summary ?? '', /frame 01:23\.4 of interview\.mp4 · sha256/);
  assert.equal((await upload(project.id, 'background', 'x.png', frame, 'x'.repeat(300))).status, 400, 'an over-long note is refused');
  assert.equal(shared.formatFrameTime(0), '00:00.0');
  assert.equal(shared.formatFrameTime(59.99), '00:59.9');
  assert.equal(shared.formatFrameTime(3600), '60:00.0');
});


