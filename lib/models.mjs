// Model identity: ids, the order of Claude versions, the newest model in use, and mentions of older ones.
// Only Claude ids have an order; there is no list of released models, only what the history shows.

import fs from 'node:fs';
import path from 'node:path';

// Fewer events than this are a trial, not a switch.
const MIN_MODEL_EVENTS = 20;
const SCANNED = ['skill', 'agent', 'command', 'context'];
// `-` in Anthropic's own ids, `.` in names and in some providers' ids (`anthropic/claude-opus-5.6`). A letter
// right after the number means that it is not a version (`Opus 1M context`, `opus 2x`).
const VERSION = '(\\d{1,2})(?:[-.](\\d{1,2}))?(?![a-z\\d])';
const CLAUDE_ID = new RegExp(`claude-([a-z]+)-${VERSION}`, 'i');

const versionOf = (major, minor) => Number(major) * 100 + Number(minor ?? 0);

/** Model id without a context-size tag (`[1m]`) or release date; null when empty or synthetic (`<synthetic>`). */
export function modelId(model) {
  const id = String(model ?? '').replace(/\[[^\]]*\]$/, '').replace(/-\d{8}$/, '');
  return !id || id.startsWith('<') ? null : id;
}

/** `{ family, version }` of a Claude id (`claude-opus-5-6` → `{ family: 'opus', version: 506 }`), else null. */
export function parseModel(id) {
  const m = CLAUDE_ID.exec(id ?? '');
  return m && { family: m[1].toLowerCase(), version: versionOf(m[2], m[3]) };
}

/** Map family → `{ model, version, sinceMs, previous }`: the highest version with >= MIN_MODEL_EVENTS usage events. */
export function newestModels(events) {
  const seen = new Map(); // raw model -> { count, sinceMs }
  for (const ev of events) {
    if (ev.kind !== 'usage') continue;
    const s = seen.get(ev.model);
    if (!s) seen.set(ev.model, { count: 1, sinceMs: ev.ts });
    else {
      s.count++;
      if (ev.ts < s.sinceMs) s.sinceMs = ev.ts;
    }
  }
  const byId = new Map();
  for (const [raw, s] of seen) {
    const model = modelId(raw);
    const parsed = parseModel(model);
    if (!parsed) continue;
    const m = byId.get(model);
    if (!m) byId.set(model, { model, ...parsed, ...s });
    else {
      m.count += s.count;
      m.sinceMs = Math.min(m.sinceMs, s.sinceMs);
    }
  }
  const newest = new Map();
  const ranked = [...byId.values()].filter((m) => m.count >= MIN_MODEL_EVENTS).sort((a, b) => b.version - a.version || b.count - a.count);
  for (const { family, model, version, sinceMs } of ranked) {
    const top = newest.get(family);
    if (!top) newest.set(family, { model, version, sinceMs, previous: null });
    else if (top.previous === null && version < top.version) top.previous = model;
  }
  return newest;
}

/** True when `id` is an older version of a family in `newest`. */
export function isOutdated(id, newest) {
  const parsed = parseModel(id);
  return parsed !== null && parsed.version < (newest.get(parsed.family)?.version ?? 0);
}

/**
 * Model in use at each event of one session: that of the latest usage event at or before it (readers emit a
 * message's skill and agent events just before its usage, with the same time), else the first one's. Usage
 * without a model (`<synthetic>` error messages) does not change the model in use.
 */
export function modelsInUse(evs) {
  const out = new Array(evs.length).fill(null);
  let raw;
  let current = null;
  let first = -1; // index of the first event with a known model
  let j = 0;
  for (let i = 0; i < evs.length; i++) {
    for (; j < evs.length && (j <= i || evs[j].ts <= evs[i].ts); j++) {
      if (evs[j].kind !== 'usage' || evs[j].model === raw) continue;
      const id = modelId(evs[j].model);
      if (id === null) continue;
      raw = evs[j].model;
      current = id;
    }
    if (current !== null && first < 0) first = i;
    out[i] = current;
  }
  return first > 0 ? out.fill(out[first], 0, first) : out;
}

/** Mentions of outdated models in `text`: `[{ line, text, model, newest }]`. */
export function outdatedMentions(text, newest) {
  if (!newest.size) return [];
  const pattern = new RegExp(`(?<![\\w-])claude-([a-z]+)-${VERSION}|\\b(${[...newest.keys()].join('|')})[ -]${VERSION}`, 'gi');
  const hits = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(pattern)) {
      const family = (m[1] ?? m[4]).toLowerCase();
      const major = m[2] ?? m[5];
      const minor = m[3] ?? m[6];
      const top = newest.get(family);
      if (!top || versionOf(major, minor) >= top.version) continue;
      hits.push({ line: i + 1, text: m[0], model: `claude-${family}-${major}${minor === undefined ? '' : `-${minor}`}`, newest: top.model });
    }
  });
  return hits;
}

/**
 * Outdated mentions in editable assets and the two CLI config files: `[{ asset, hits }]`. Only the matched
 * model names leave this function, never a whole line: config files can hold secrets.
 */
export async function scanOutdated({ home, assets, newest }) {
  if (!newest.size) return [];
  const config = (origin, ...rel) => ({ kind: 'config', name: `${rel.at(-1)} (${origin})`, path: path.join(home, ...rel), editable: true, origin });
  const targets = [
    ...assets.filter((a) => a.editable && SCANNED.includes(a.kind)),
    config('omp', '.omp', 'agent', 'config.yml'),
    config('claude', '.claude', 'settings.json'),
  ];
  const scanned = await Promise.all(
    targets.map(async (asset) => {
      try {
        const hits = outdatedMentions(await fs.promises.readFile(asset.path, 'utf8'), newest);
        if (!hits.length) return null;
        return { asset: asset.kind === 'config' ? { ...asset, mtimeMs: (await fs.promises.stat(asset.path)).mtimeMs } : asset, hits };
      } catch {
        return null; // missing or unreadable
      }
    }),
  );
  return scanned.filter(Boolean);
}
