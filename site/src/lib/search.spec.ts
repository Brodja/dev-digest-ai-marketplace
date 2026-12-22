import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { artifactHref, pluginHref } from './router.ts';
import { buildSearch, highlight, readQuery } from './search.ts';
import type { Artifact, CatalogIndex, Plugin } from './types.ts';

const plugin = (name: string, description: string, text: string, keywords: string[] = []): Plugin => ({
  name, description, version: '1.0.0', author: null, license: 'MIT', keywords, homepage: null, dependencies: [], dependents: [],
  components: { skills: [], agents: [], hooks: [], commands: [] }, release: null, docs: { readme: null, changelog: null, compatibility: null },
  install: { cli: '', session: '' }, source: `plugins/${name}`, external: false, text,
});

const artifact = (plugin: string, name: string, kind: Artifact['kind'], description: string, text: string): Artifact => ({
  id: `${plugin}:${name}`, kind, name, plugin, description, source: '', body: null, invoke: null, text,
});

const fixture: CatalogIndex = {
  schema: 1,
  marketplace: { name: 'm', description: '', owner: null, repository: null, branch: 'main', add: null, stable: null },
  plugins: [
    plugin('standards', 'Shared engineering skills.', 'Skills about Zod and Fastify.', ['skills', 'typescript']),
    plugin('research', 'A read-only research agent.', 'Answers one question with evidence.'),
  ],
  artifacts: [
    artifact('standards', 'zod', 'skill', 'Zod schema validation best practices.', 'Use safeParse for input.'),
    artifact('research', 'researcher', 'agent', 'Use proactively for any research task.', 'Read the instructions first.'),
    artifact('flow', 'hooks', 'hook', 'Keeps the agents inside their own paths.', 'PreToolUse Write|Bash agent-guard.mjs'),
  ],
};

const search = buildSearch(fixture, { plugin: pluginHref, artifact: artifactHref });
const keys = (query: string, kind: Parameters<typeof search.search>[1] = 'all') => search.search(query, kind).map((h) => h.entry.key);

describe('search', () => {
  it('finds a skill by its name first, and ignores filler words', () => {
    expect(keys('I need a skill for zod')[0]).toBe('artifact/standards:zod');
  });

  it('finds an agent, a plugin and a hook', () => {
    expect(keys('researcher')).toContain('artifact/research:researcher');
    expect(keys('research')[0]).toBe('plugin/research');
    expect(keys('guard')).toEqual(['artifact/flow:hooks']);
  });

  it('ranks the kind a query names, without searching for the kind word', () => {
    expect(readQuery('a skill for zod')).toEqual({ text: 'a for zod', kinds: new Set(['skill']) });
    expect(readQuery('agents')).toEqual({ text: 'agents', kinds: new Set() });
    expect(keys('research agent')[0]).toBe('artifact/research:researcher');
  });

  it('matches prefixes and small typos', () => {
    expect(keys('valid')).toContain('artifact/standards:zod');
    expect(keys('fastfy')).toContain('plugin/standards');
  });

  it('filters by kind and counts every kind', () => {
    expect(keys('research', 'agent')).toEqual(['artifact/research:researcher']);
    expect(search.counts('research')).toMatchObject({ plugin: 1, agent: 1, skill: 0 });
  });

  it('lists everything for an empty query: plugins first', () => {
    expect(keys('')).toEqual(['plugin/standards', 'plugin/research', 'artifact/flow:hooks', 'artifact/research:researcher', 'artifact/standards:zod']);
  });

  it('gives links to the pages', () => {
    expect(search.search('zod', 'skill')[0]?.entry.href).toBe('#/artifact/standards:zod');
  });
});

describe('highlight', () => {
  it('marks words that start with a matched term, whatever their case', () => {
    expect(highlight('Zod schema validation', ['zod', 'valid'])).toEqual([
      { text: 'Zod', mark: true }, { text: ' schema ', mark: false }, { text: 'valid', mark: true }, { text: 'ation', mark: false },
    ]);
  });

  it('keeps text with markup characters as plain text', () => {
    expect(highlight('<b>zod</b>', ['zod']).map((p) => p.text).join('')).toBe('<b>zod</b>');
  });
});

// The data of this repository, written by `npm run build:index` (CI runs it before these tests).
describe('the index of this repository', () => {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/index.json');
  const index: CatalogIndex | null = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;

  it('exists: run npm run build:index first', () => expect(index).not.toBeNull());
  if (!index) return;
  const real = buildSearch(index, { plugin: pluginHref, artifact: artifactHref });

  it('finds the plugin, a nested skill and an agent of the same plugin', () => {
    const p = index.plugins.find((x) => x.components.skills.length > 0 && x.components.agents.length > 0);
    expect(p).toBeDefined();
    if (!p) return;
    const skill = index.artifacts.find((a) => a.id === p.components.skills[0]);
    const agent = index.artifacts.find((a) => a.id === p.components.agents[0]);
    expect(real.search(p.name, 'plugin').map((h) => h.entry.key)).toContain(`plugin/${p.name}`);
    expect(real.search(skill?.name ?? '', 'all').slice(0, 3).map((h) => h.entry.key)).toContain(`artifact/${skill?.id}`);
    expect(real.search(agent?.name ?? '', 'all').slice(0, 3).map((h) => h.entry.key)).toContain(`artifact/${agent?.id}`);
  });

  it('finds every component by its own name among the first results', () => {
    for (const a of index.artifacts.filter((x) => x.kind !== 'hook')) {
      expect(real.search(a.name, a.kind).slice(0, 3).map((h) => h.entry.key), a.id).toContain(`artifact/${a.id}`);
    }
  });
});
