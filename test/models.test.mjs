// Model identity, order, model in use, and mentions of outdated models.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isOutdated, modelId, modelsInUse, newestModels, outdatedMentions, parseModel, scanOutdated } from '../lib/models.mjs';
import { tmpCoachHome, writeAsset } from './_helpers.mjs';

const T0 = Date.parse('2026-10-10T00:00:00Z');
const O55 = 'claude-opus-5-5';
const O56 = 'claude-opus-5-6';
const usage = (model, n, from = T0) =>
  Array.from({ length: n }, (_, i) => ({ source: 'omp', sessionId: 's', ts: from + i * 1000, kind: 'usage', model }));
const NEWEST = newestModels([...usage(O55, 20), ...usage(O56, 20, T0 + 1e6)]);

test('modelId strips the context tag and release date; empty and synthetic models are null', () => {
  assert.deepEqual(
    ['claude-opus-5-6[1m]', 'claude-haiku-4-5-20251001', 'gpt-6-sol', '<synthetic>', '', null, undefined].map(modelId),
    [O56, 'claude-haiku-4-5', 'gpt-6-sol', null, null, null, null],
  );
});

test('parseModel orders Claude ids only; a release date is not a minor version', () => {
  const version = (id) => parseModel(id)?.version ?? null;
  assert.deepEqual(parseModel(O56), { family: 'opus', version: 506 });
  assert.deepEqual(
    ['claude-sonnet-4-20250514', 'claude-opus-4-5-20251001', 'anthropic/claude-opus-5.6', 'gpt-6-sol', 'claude-test', 'claude-3-5-sonnet-20241022', null].map(version),
    [400, 405, 506, null, null, null, null],
  );
});

test('newestModels: 19 usage events are a trial, 20 make the model the newest', () => {
  const at = (n) => newestModels([...usage(O55, 30), ...usage(O56, n, T0 + 1e6)]).get('opus');
  assert.deepEqual(at(19), { model: O55, version: 505, sinceMs: T0, previous: null });
  assert.deepEqual(at(20), { model: O56, version: 506, sinceMs: T0 + 1e6, previous: O55 });
});

test('newestModels: tagged and dated ids of one model count together', () => {
  const top = newestModels([...usage('claude-opus-5-6[1m]', 10, T0 + 5), ...usage(O56, 10, T0)]).get('opus');
  assert.deepEqual([top.model, top.sinceMs], [O56, T0]);
});

test('isOutdated compares within a family that is in use', () => {
  assert.deepEqual([O55, O56, 'claude-opus-5-7', 'claude-sonnet-4-5', 'gpt-6-sol', null].map((id) => isOutdated(id, NEWEST)), [true, false, false, false, false, false]);
});

test('modelsInUse: latest usage at or before the event; leading events take the first model', () => {
  const p = (ts) => ({ kind: 'prompt', ts });
  const u = (ts, model) => ({ kind: 'usage', ts, model });
  const skill = (ts) => ({ kind: 'skill', ts });
  assert.deepEqual(modelsInUse([p(1), u(2, O55), p(3), skill(4), u(4, O56), u(5, '<synthetic>'), p(6)]), [O55, O55, O55, O56, O56, O56, O56]);
  assert.deepEqual(modelsInUse([p(1), p(2)]), [null, null]);
});

test('outdatedMentions: ids and names of older versions, once each; aliases and the current model never match', () => {
  const text = ['model: anthropic/claude-opus-5-5', 'Opus 5.5', 'opus', 'inherit', 'opus[1m]', O56, 'anthropic/claude-opus-5.6', 'x-opus-5-6', 'claude-sonnet-4-5'].join('\n');
  assert.deepEqual(outdatedMentions(text, NEWEST), [
    { line: 1, text: O55, model: O55, newest: O56 },
    { line: 2, text: 'Opus 5.5', model: O55, newest: O56 },
  ]);
  assert.deepEqual(outdatedMentions(text, new Map()), []);
});

test('outdatedMentions: a number followed by a letter is not a version', () => {
  assert.deepEqual(outdatedMentions('Opus 1M context\nopus-1m\nopus 2x', NEWEST), []);
  assert.deepEqual(
    outdatedMentions('claude-opus-5-5 and Opus 5.5 and claude-opus-4-5-20251001', NEWEST).map((h) => h.model),
    [O55, O55, 'claude-opus-4-5'],
  );
});

test('scanOutdated reads editable assets and both config files, and skips memories, read-only and missing files', async () => {
  const home = tmpCoachHome();
  const asset = (rel, kind, editable = true) => {
    const file = writeAsset(home, rel, { name: 'x', description: `Pinned to ${O55}` });
    return { kind, name: 'x', path: file, editable, origin: 'claude', mtimeMs: 1 };
  };
  const agent = asset('.claude/agents/x.md', 'agent');
  const assets = [agent, asset('ro/SKILL.md', 'skill', false), asset('mem/m.md', 'memory'), { ...agent, path: path.join(home, 'gone.md') }];
  fs.writeFileSync(path.join(home, '.claude/settings.json'), `{"model":"${O55}"}`);
  const found = await scanOutdated({ home, assets, newest: NEWEST });
  assert.deepEqual(found.map((x) => [x.asset.kind, x.asset.name, x.hits.length]), [['agent', 'x', 1], ['config', 'settings.json (claude)', 1]]);
});
