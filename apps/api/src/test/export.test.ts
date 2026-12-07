/**
 * End-to-end check of the trust rules on a seeded project, through the HTTP API:
 * append-only hash chain, approval gate, export refusal, manifest hashes, provenance.
 * Uses TEST_DATABASE_URL (wiped and migrated here) and a temporary storage folder.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { readZip } from './zip-reader.js';
import { withMustHaves } from './critic-stub.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to run the API tests');
process.env.DATABASE_URL = testDatabaseUrl;
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'thumbdesk-test-'));
process.env.FAKE_AGENT_DELAY_MS = '0';
// This test runs on fake agents, whatever .env switches on.
process.env.REAL_AGENTS = '';
process.env.TEXT_PROVIDER = 'claude-api';
process.env.AB_TEST_DAY_MS = '20';

const { sqlClient, db } = await import('../db/client.js');
const { migrate } = await import('drizzle-orm/postgres-js/migrator');
const shared = await import('@thumbdesk/shared');
const images = await import('../lib/placeholder-images.js');

// The approval gate refuses simulated scores (evaluation-gate.test.ts), so the critic alone is
// the real one here, answered by a stub in place of the model: option C gets 72, the others 84.
const { configureFonts } = await import('../lib/render/fonts.js');
configureFonts();
const providers = await import('../modules/agents/providers/index.js');
const registry = await import('../modules/agents/registry.js');
registry.AGENTS.critic = registry.pickAgents(['critic']).critic;
providers.setProvidersForTests({
  text: {
    async generate<T>(request: import('../modules/agents/providers/index.js').TextRequest<T>): Promise<T> {
      assert.equal(request.purpose, 'critic.score');
      let left = request.images?.some((i) => i.caption.startsWith('Option C')) ? 72 : 84;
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
type Doc = import('@thumbdesk/shared').DesignDocument;
type HistoryEvent = import('@thumbdesk/shared').DesignEvent & { documentAfter: Doc | null };

// Response bodies are parsed JSON; each call site names the shape it expects.
async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH', url: string, body?: unknown, raw?: { type: string; data: Buffer }): Promise<{ status: number; json: Json<T> }> {
  const res = await app.inject({
    method,
    url: `/api${url}`,
    ...(raw ? { payload: raw.data, headers: { 'content-type': raw.type } } : body !== undefined ? { payload: body as object } : {}),
  });
  return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Json<T> };
}

async function waitIdle(projectId: string): Promise<void> {
  for (let i = 0; i < 300; i += 1) {
    const { json } = await call<import('@thumbdesk/shared').AgentState>('GET', `/projects/${projectId}/agent-state`);
    if (!json.data.runningAgentId && json.data.activeTeamRun?.status !== 'running') return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('agents did not finish');
}

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

before(async () => {
  await sqlClient.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname });
  await sqlClient.unsafe(`INSERT INTO channels (id, organization_id, updated_by, name, style_notes) VALUES ('${shared.uuidv7()}', '01930000-0000-7000-8000-000000000001', 'system', 'Garage Zero', '')`);
  const { buildApp } = await import('../app.js');
  app = await buildApp({ logger: false });
});

after(async () => {
  await app?.close();
  await sqlClient.end();
});

test('a seeded project goes from resources to a verifiable export', async () => {
  // Resources
  const project = (await call<{ id: string }>('POST', '/projects', { fileName: 'Barn first start' })).json.data;
  const pid = project.id;
  const blocked = await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  assert.equal(blocked.status, 400, 'Create with AI needs a description and photos');

  await call('PATCH', `/projects/${pid}`, { description: 'Mặt người thợ ngạc nhiên. Chữ tối đa 3 từ, màu đỏ.', videoTitle: 'First start after 20 years' });
  const uploads: Array<[string, string, Buffer]> = [
    ['character', 'IMG_2041.jpg', await images.mechanicPhoto('#2F4A6B')],
    ['background', 'IMG_2033.jpg', await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' })],
    ['prop', 'IMG_2038.jpg', await images.truckPhoto('#8A2B22')],
  ];
  const uploaded: Record<string, string> = {};
  for (const [kind, name, data] of uploads) {
    const res = await call<{ sha256: string }>('POST', `/projects/${pid}/source-images?layerKind=${kind}&fileName=${name}`, undefined, { type: 'image/jpeg', data });
    assert.equal(res.status, 201);
    assert.equal(res.json.data.sha256, sha(data), 'original stored with its sha256');
    uploaded[name] = sha(data);
  }
  const notImage = await call('POST', `/projects/${pid}/source-images?layerKind=prop&fileName=x.jpg`, undefined, { type: 'image/jpeg', data: Buffer.from('nope') });
  assert.equal(notImage.json.error?.code, 'UNSUPPORTED_FILE');

  const ref = (await call<{ id: string }>('POST', '/files?kind=image', undefined, { type: 'image/jpeg', data: await images.thumbnailCard('#7A3FC4', 'Dead?') })).json.data;
  const noPicture = await call('POST', `/projects/${pid}/idea-references`, { learnNote: 'Học bố cục' });
  assert.equal(noPicture.status, 400, 'an idea reference needs a picture or a YouTube link');
  assert.equal((await call('POST', `/projects/${pid}/idea-references`, { fileId: ref.id, learnNote: 'Học bố cục: mặt trái, xe phải' })).status, 201);

  await call('POST', `/projects/${pid}/team-runs`, { team: 'create' });
  await waitIdle(pid);
  const bundle = (await call<import('@thumbdesk/shared').ProjectBundle>('GET', `/projects/${pid}`)).json.data;
  assert.equal(bundle.options.length, 3);
  // The cutout agent is simulated here, and every label says so.
  const cutSources = bundle.sourceImages.filter((s) => s.maskFileId);
  assert.ok(cutSources.length > 0 && cutSources.every((s) => s.cutoutMethod === 'simulated'));
  const notes = bundle.options.flatMap((o) => o.document.layers).map((l) => l.provenance.note).filter(Boolean);
  assert.ok(notes.length > 0 && notes.every((n) => n === 'Simulated cut-out'), `cut-out notes: ${notes.join(', ')}`);
  const optionB = bundle.options.find((o) => o.label === 'B');
  const optionC = bundle.options.find((o) => o.label === 'C');
  assert.ok(optionB && optionC);

  // Export before approval is refused.
  // A photo-like composite, so the size fitting has real work to do.
  const sharp = (await import('sharp')).default;
  const scene = await images.barnPhoto({ sky: '#7A2A22', wall: '#5A3A1E', floor: '#3A2A1A' });
  const png = await sharp(scene).resize(1280, 720, { fit: 'fill' }).png().toBuffer();
  const hdPng = await sharp(scene).resize(1920, 1080, { fit: 'fill' }).png().toBuffer();
  const composite = (await call<{ id: string }>('POST', '/files?kind=png', undefined, { type: 'image/png', data: png })).json.data;
  const hdComposite = (await call<{ id: string }>('POST', '/files?kind=png', undefined, { type: 'image/png', data: hdPng })).json.data;
  // A stand-in PSD: a real 26-byte header (version 1, 720 high, 1280 wide) and nothing after it.
  const psdHeader = (width: number, height: number) => {
    const header = Buffer.alloc(90);
    header.write('8BPS', 0, 'latin1');
    header.writeUInt16BE(1, 4);
    header.writeUInt16BE(4, 12);
    header.writeUInt32BE(height, 14);
    header.writeUInt32BE(width, 18);
    header.writeUInt16BE(8, 22);
    header.writeUInt16BE(3, 24);
    return header;
  };
  const uploadPsd = async (data: Buffer) => (await call<{ id: string }>('POST', '/files?kind=psd', undefined, { type: 'application/octet-stream', data })).json.data;
  const psd = await uploadPsd(psdHeader(1280, 720));
  const exportBody = {
    selectedFiles: ['youtube', 'png', 'psd', 'originals', 'history', 'ownership', 'reference'],
    psdOptions: { embedOriginals: true, keepTextEditable: true, keepMasks: true },
    youtubeOptions: { sizes: ['1280x720', '1920x1080'], formats: ['jpg', 'png'], target: 'balanced' },
    compositeFileId: composite.id,
    hdCompositeFileId: hdComposite.id,
    psdFileId: psd.id,
  };
  assert.equal((await call('POST', `/projects/${pid}/exports`, exportBody)).json.error?.code, 'PROJECT_NOT_APPROVED');
  // The Upload agent is removed: its id stays readable in old history but no longer runs.
  assert.equal((await call('POST', `/projects/${pid}/agent-runs`, { agentId: 'upload' })).json.error?.code, 'VALIDATION_FAILED');

  // Design: a manual edit, an agent proposal kept, one discarded.
  const text = optionB.document.layers.find((l) => l.kind === 'text');
  assert.ok(text);
  await call('POST', `/design-options/${optionB.id}/patches`, {
    baseVersion: optionB.documentVersion,
    patch: [{ op: 'updateLayer', layerId: text.id, changes: { transform: { ...text.transform, x: 90 } } }],
    summary: 'Moved the text',
  });
  // The installed app's updater reads this: it restarts only while no agent is working.
  assert.deepEqual((await call('GET', '/health')).json.data, { status: 'ok', version: 'dev', builtAt: null, isBusy: false });
  // Tools: a drawn shape and an area adjustment are the user's own layers, whatever the client claims.
  const base = { isVisible: true, isLocked: false, opacity: 1, transform: { x: 100, y: 80, scaleX: 1, scaleY: 1, rotation: 0 } };
  const drawn = await call<{ option: import('@thumbdesk/shared').DesignOption; event: { summary: string; actorType: string } }>('POST', `/design-options/${optionB.id}/patches`, {
    baseVersion: optionB.documentVersion + 1,
    patch: [
      {
        op: 'addLayer',
        index: 0,
        layer: { ...base, id: 'shape-1', kind: 'shape', name: 'Shape · arrow', shape: 'arrow', width: 300, height: 90, isFilled: true, fill: '#ff2d2d', strokeColor: '#000000', strokeWidth: 0, provenance: { origin: 'agent', agentId: 'idea' } },
      },
      {
        op: 'addLayer',
        index: 0,
        layer: { ...base, id: 'area-1', kind: 'adjustment', name: 'Adjustment · area', brightness: 0, contrast: 0, saturation: 0, hue: 0, region: { x: 200, y: 100, width: 400, height: 300 }, provenance: { origin: 'user' } },
      },
    ],
    summary: 'Drew an arrow',
  });
  assert.equal(drawn.status, 200);
  assert.equal(drawn.json.data.event.actorType, 'user');
  assert.deepEqual(drawn.json.data.option.document.layers.find((l) => l.id === 'shape-1')?.provenance, { origin: 'user' }, 'a forged agent label on a hand-drawn shape is dropped');
  const offCanvas = await call('POST', `/design-options/${optionB.id}/patches`, {
    baseVersion: optionB.documentVersion + 2,
    patch: [{ op: 'updateLayer', layerId: 'area-1', changes: { region: { x: 1200, y: 0, width: 2000, height: 10 } } }],
    summary: 'Moved the area',
  });
  assert.equal(offCanvas.json.error?.code, 'VALIDATION_FAILED', 'an area wider than the canvas is refused');
  assert.equal(
    (await call('POST', `/design-options/${optionB.id}/patches`, { baseVersion: optionB.documentVersion + 2, patch: [{ op: 'updateLayer', layerId: 'shape-1', changes: { fontSize: 40 } }], summary: 'x' })).json.error?.code,
    'VALIDATION_FAILED',
    'a text field does not apply to a shape',
  );
  const color = (await call<{ id: string }>('POST', `/projects/${pid}/agent-runs`, { agentId: 'color', optionId: optionB.id })).json.data;
  await waitIdle(pid);
  assert.equal((await call('POST', `/agent-runs/${color.id}/decision`, { decision: 'kept' })).status, 200);
  const afterColor = (await call<import('@thumbdesk/shared').DesignOption>('GET', `/design-options/${optionB.id}`)).json.data.document.layers;
  const areaLayer = afterColor.find((l) => l.id === 'area-1');
  assert.ok(areaLayer?.kind === 'adjustment' && areaLayer.brightness === 0 && areaLayer.region?.width === 400, 'the Color agent leaves the area adjustment alone');
  assert.ok(afterColor.some((l) => l.kind === 'adjustment' && !l.region && l.provenance.origin === 'agent'), 'and adds its own whole-canvas layer');
  const layout = (await call<{ id: string }>('POST', `/projects/${pid}/agent-runs`, { agentId: 'layout', optionId: optionB.id })).json.data;
  await waitIdle(pid);
  assert.equal((await call('POST', `/agent-runs/${layout.id}/decision`, { decision: 'discarded' })).status, 200);

  // The user deletes every layer made from one photo (docs/08 #19: Maeve deleted before export).
  const beforeRemoval = (await call<import('@thumbdesk/shared').DesignOption>('GET', `/design-options/${optionB.id}`)).json.data;
  type Source = import('@thumbdesk/shared').SourceImage;
  const layersOf = (s: Source) => beforeRemoval.document.layers.filter((l) => l.kind === 'image' && (l.provenance.sourceImageId === s.id || l.fileId === s.fileId || l.fileId === s.cutoutFileId));
  const removedSource = bundle.sourceImages.find((s) => s.layerKind === 'prop' && layersOf(s).length > 0) ?? bundle.sourceImages.find((s) => layersOf(s).length > 0);
  assert.ok(removedSource, 'option B shows at least one of the uploaded photos');
  const removed = await call('POST', `/design-options/${optionB.id}/patches`, {
    baseVersion: beforeRemoval.documentVersion,
    patch: layersOf(removedSource).map((l) => ({ op: 'removeLayer', layerId: l.id })),
    summary: `Deleted ${removedSource.originalFileName}`,
  });
  assert.equal(removed.status, 200, JSON.stringify(removed.json.error));

  // Evaluate: option C is under 75 and cannot be approved, even through the API.
  await call('POST', `/projects/${pid}/select-option`, { optionId: optionC.id });
  await call('POST', `/design-options/${optionC.id}/evaluations`);
  await waitIdle(pid);
  const low = await call('POST', `/projects/${pid}/approve`);
  assert.equal(low.json.error?.code, 'SCORE_BELOW_THRESHOLD');

  await call('POST', `/projects/${pid}/select-option`, { optionId: optionB.id });
  await call('POST', `/design-options/${optionB.id}/evaluations`);
  await waitIdle(pid);
  const latest = (await call<{ evaluation: import('@thumbdesk/shared').Evaluation }>('GET', `/design-options/${optionB.id}/evaluations/latest`)).json.data.evaluation;
  assert.equal(latest.total, latest.criteria.reduce((sum, c) => sum + c.score, 0), 'total is the sum of the criteria');
  assert.ok(latest.criteria.every((c) => c.reason.length > 0), 'every criterion has a reason');
  assert.equal((await call('POST', `/projects/${pid}/approve`)).status, 200);

  // Export: the files the browser made are read back first. A composite of the wrong size, a damaged
  // PNG or a PSD with the wrong header never reaches the zip.
  const refusedExport = async (change: Record<string, unknown>) => (await call('POST', `/projects/${pid}/exports`, { ...exportBody, ...change })).json.error;
  assert.match((await refusedExport({ compositeFileId: hdComposite.id }))?.message ?? '', /phải là 1280 × 720, ảnh nhận được là 1920 × 1080/);
  assert.match((await refusedExport({ hdCompositeFileId: composite.id }))?.message ?? '', /phải là 1920 × 1080/);
  assert.equal((await refusedExport({ psdFileId: (await uploadPsd(Buffer.concat([Buffer.from('8BPS'), Buffer.alloc(64)]))).id }))?.code, 'VALIDATION_FAILED', 'a signature alone is not a PSD');
  assert.match((await refusedExport({ psdFileId: (await uploadPsd(psdHeader(1920, 1080))).id }))?.message ?? '', /File PSD phải là 1280 × 720/);
  assert.equal((await call('GET', `/projects/${pid}/exports/latest`)).json.data, null, 'a refused export leaves no export behind');

  const started = await call<{ export: { id: string } }>('POST', `/projects/${pid}/exports`, exportBody);
  assert.equal(started.status, 202);
  await waitIdle(pid);
  const exp = (await call<import('@thumbdesk/shared').Export>('GET', `/exports/${started.json.data.export.id}`)).json.data;
  // The learning loop starts by itself once the files are ready (docs/02 §8). Without a real
  // model the coach proposes nothing and says so; it never invents a lesson.
  const coach = (await call<import('@thumbdesk/shared').AgentState>('GET', `/projects/${pid}/agent-state`)).json.data.latest.find((r) => r.agentId === 'coach');
  assert.equal(coach?.status, 'done', 'the coach ran after the export');
  assert.match(coach?.resultNote ?? '', /chưa nối AI thật/);
  assert.deepEqual((await call<import('@thumbdesk/shared').ProjectLessons>('GET', `/projects/${pid}/lessons`)).json.data.proposed, []);
  assert.equal(exp.status, 'active', exp.errorMessage ?? '');
  const zipRes = await app.inject({ method: 'GET', url: `/api/exports/${exp.id}/download` });
  const entries = readZip(zipRes.rawPayload);
  const file = (path: string) => {
    const data = entries.get(`barn-first-start/${path}`);
    assert.ok(data, `${path} is in the zip`);
    return data;
  };

  // 7. Every file's sha256 matches the manifest.
  const manifest = shared.manifestSchema.parse(JSON.parse(file('manifest.json').toString('utf8')));
  assert.ok(manifest.files.length >= 9);
  for (const f of manifest.files) assert.equal(sha(file(f.path)), f.sha256, `${f.path} hash matches manifest`);
  // Images for YouTube: every size in every format, under the chosen size target, also downloadable one by one.
  for (const size of ['1280x720', '1920x1080'] as const) {
    for (const format of ['jpg', 'png'] as const) {
      const path = shared.youtubeImagePath(size, format);
      const data = file(path);
      const meta = await sharp(data).metadata();
      assert.equal(`${meta.width}x${meta.height}`, size, `${path} size`);
      assert.equal(meta.format, format === 'jpg' ? 'jpeg' : 'png', `${path} format`);
      assert.ok(data.byteLength <= shared.YOUTUBE_SIZE_TARGETS.balanced.maxBytes, `${path} is ${data.byteLength} bytes`);
      const single = await app.inject({ method: 'GET', url: `/api/exports/${exp.id}/youtube-images/${path}` });
      assert.equal(single.statusCode, 200);
      assert.equal(sha(single.rawPayload), sha(data), `${path} downloads on its own`);
    }
  }
  assert.equal((await app.inject({ method: 'GET', url: `/api/exports/${exp.id}/youtube-images/design.psd` })).statusCode, 400);
  // 8. Originals match the upload hashes, byte for byte. The photos the approved design uses
  // are apart from the project's other photos, in the zip and in the manifest (docs/08 #19).
  const removedName = removedSource.originalFileName;
  for (const [name, hash] of Object.entries(uploaded)) {
    const folder = name === removedName ? shared.ORIGINALS_OTHER_FOLDER : shared.ORIGINALS_USED_FOLDER;
    assert.equal(sha(file(`${folder}/${name}`)), hash, `${name} is in ${folder}, unchanged`);
  }
  const originalsInZip = [...entries.keys()].filter((k) => k.startsWith('barn-first-start/originals/'));
  assert.equal(originalsInZip.length, bundle.sourceImages.length, 'one file per uploaded original, as the Export button counts them');
  assert.ok(originalsInZip.every((k) => k.startsWith(`barn-first-start/${shared.ORIGINALS_USED_FOLDER}/`) || k.startsWith(`barn-first-start/${shared.ORIGINALS_OTHER_FOLDER}/`)), 'no original outside the two folders');
  assert.deepEqual(manifest.originals?.otherProjectPhotos.map((o) => [o.path, o.originalFileName, o.sha256]), [[`${shared.ORIGINALS_OTHER_FOLDER}/${removedName}`, removedName, uploaded[removedName]]]);
  assert.deepEqual(manifest.originals?.usedInDesign.map((o) => o.originalFileName).sort(), Object.keys(uploaded).filter((n) => n !== removedName).sort());
  for (const o of [...(manifest.originals?.usedInDesign ?? []), ...(manifest.originals?.otherProjectPhotos ?? [])]) {
    assert.equal(manifest.files.find((f) => f.path === o.path)?.sha256, o.sha256, `${o.path}: the bytes in the zip are the upload`);
    assert.equal(o.uploadedAt, bundle.sourceImages.find((s) => s.originalFileName === o.originalFileName)?.uploadedAt);
  }
  assert.equal(manifest.humanWork.originalPhotos, 3);
  assert.ok(manifest.humanWork.manualEdits >= 1 && manifest.humanWork.decisions >= 4 && manifest.humanWork.agentSteps >= 5);

  // 9. The history chain re-computes from the first row, with an independent implementation.
  const history = JSON.parse(file('edit-history.json').toString('utf8')) as { events: HistoryEvent[] };
  let prev = '0'.repeat(64);
  for (const e of history.events) {
    const content = shared.canonicalJson({
      projectId: e.projectId, optionId: e.optionId, seq: e.seq, actorType: e.actorType, actorUserId: e.actorUserId, agentId: e.agentId,
      action: e.action, summary: e.summary, patch: e.patch, documentAfter: e.documentAfter, approvedBy: e.approvedBy,
      documentVersion: e.documentVersion, createdAt: e.createdAt,
    });
    assert.equal(e.prevHash, prev, `prevHash at seq ${e.seq}`);
    assert.equal(sha(prev + content), e.hash, `hash at seq ${e.seq}`);
    prev = e.hash;
  }
  assert.equal(prev, manifest.historyHeadHash);

  // A changed row breaks the chain.
  const { verifyChain, listProjectEvents } = await import('../modules/history/history.service.js');
  const rows = await listProjectEvents(db, pid);
  assert.deepEqual(verifyChain(rows), { isValid: true });
  const tampered = rows.map((r, i) => (i === 3 ? { ...r, summary: 'I did it all by hand' } : r));
  assert.deepEqual(verifyChain(tampered), { isValid: false, brokenAtSeq: rows[3]?.seq });

  // The database refuses to rewrite history.
  await assert.rejects(sqlClient.unsafe(`UPDATE design_events SET summary = 'x' WHERE project_id = '${pid}'`), /append-only/);
  await assert.rejects(sqlClient.unsafe(`DELETE FROM design_events WHERE project_id = '${pid}'`), /append-only/);

  // 10. Nothing an agent made is labelled as made by a person.
  const option = (await call<import('@thumbdesk/shared').DesignOption>('GET', `/design-options/${optionB.id}`)).json.data;
  const agentAdded = new Set<string>();
  for (const e of history.events) {
    if (e.actorType === 'agent' && e.patch) for (const op of e.patch) if (op.op === 'addLayer') agentAdded.add(op.layer.id);
    if (e.action === 'options_created' && e.documentAfter) for (const l of e.documentAfter.layers) if (l.provenance.origin === 'agent') agentAdded.add(l.id);
  }
  assert.ok(agentAdded.size > 0);
  for (const layer of option.document.layers) {
    if (agentAdded.has(layer.id)) assert.equal(layer.provenance.origin, 'agent', `${layer.name} stays an agent layer`);
  }
  const kept = history.events.find((e) => e.action === 'proposal_kept');
  assert.equal(kept?.actorType, 'agent');
  assert.ok(kept?.approvedBy, 'a kept agent change records who approved it');
  assert.ok(history.events.some((e) => e.action === 'decision' && e.summary.startsWith('Discarded')), 'a discard is logged');

  // YouTube test, run by the user in YouTube Studio: images under 2 MB, then results typed in.
  const optionA = bundle.options.find((o) => o.label === 'A');
  assert.ok(optionA);
  await call('POST', `/design-options/${optionA.id}/evaluations`);
  await waitIdle(pid);
  const composites = { [optionA.id]: composite.id, [optionB.id]: composite.id, [optionC.id]: composite.id };
  const belowGate = await call('POST', `/projects/${pid}/ab-tests`, { method: 'youtube_test', optionAId: optionB.id, optionBId: optionC.id, compositeFileIds: composites });
  assert.equal(belowGate.json.error?.code, 'SCORE_BELOW_THRESHOLD', 'option C (under 75) cannot go on the live video');
  const startedTest = await call('POST', `/projects/${pid}/ab-tests`, { method: 'youtube_test', optionAId: optionA.id, optionBId: optionB.id, compositeFileIds: composites });
  assert.equal(startedTest.status, 202, JSON.stringify(startedTest.json));
  await waitIdle(pid);
  const abTest = (await call<import('@thumbdesk/shared').AbTest>('GET', `/projects/${pid}/ab-tests/latest`)).json.data;
  assert.equal(abTest.status, 'active');
  assert.equal(abTest.isSimulated, false);
  assert.equal(abTest.arms.length, 2);
  for (const arm of abTest.arms) assert.ok(arm.imageBytes !== null && arm.imageBytes <= 2_000_000 && arm.watchTimeShareBp === null);
  const image = await app.inject({ method: 'GET', url: `/api/ab-tests/${abTest.id}/images/${optionA.id}` });
  assert.equal(image.statusCode, 200);
  assert.match(String(image.headers['content-disposition']), /thumbnail-option-A\.jpg/);
  const imageMeta = await sharp(image.rawPayload).metadata();
  assert.deepEqual([imageMeta.format, imageMeta.width, imageMeta.height], ['jpeg', 1280, 720]);
  const resultsUrl = `/ab-tests/${abTest.id}/results`;
  const badSum = await call('POST', resultsUrl, { results: [{ optionId: optionA.id, watchTimeShareBp: 4000 }, { optionId: optionB.id, watchTimeShareBp: 5000 }], winnerOptionId: optionB.id });
  assert.equal(badSum.json.error?.code, 'VALIDATION_FAILED', 'shares must add up to about 100%');
  const saved = await call<import('@thumbdesk/shared').AbTest>('POST', resultsUrl, {
    results: [
      { optionId: optionA.id, watchTimeShareBp: 4630, impressions: 12400 },
      { optionId: optionB.id, watchTimeShareBp: 5370, impressions: 12350, ctrBp: 610 },
    ],
    winnerOptionId: optionB.id,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.data.status, 'archived');
  assert.equal(saved.json.data.winnerOptionId, optionB.id);
  assert.ok(saved.json.data.resultsEnteredAt);
  assert.equal(saved.json.data.arms.find((a) => a.optionId === optionB.id)?.ctrBp, 610);
  assert.equal((await call('POST', resultsUrl, { results: [{ optionId: optionA.id, watchTimeShareBp: 5000 }, { optionId: optionB.id, watchTimeShareBp: 5000 }], winnerOptionId: null })).json.error?.code, 'CONFLICT');
  const resultEvent = (await listProjectEvents(db, pid)).find((e) => e.action === 'ab_test_results');
  assert.equal(resultEvent?.actorType, 'user', 'results typed in by a person are logged as theirs');
  assert.match(resultEvent?.summary ?? '', /A 46\.3%, B 53\.7%; option B won/);
});
