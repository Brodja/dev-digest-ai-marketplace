// Search in the browser (docs/SITE-SPEC.md, section 5): MiniSearch over every plugin and component of index.json.
import MiniSearch from 'minisearch';
import type { KindFilter } from './router.ts';
import type { CatalogIndex, Kind } from './types.ts';

export interface Entry {
  /** `plugin/<name>` or `artifact/<plugin:component>`: plugins and components never share a key */
  key: string;
  kind: Kind;
  name: string;
  /** the plugin of a component; null for a plugin */
  plugin: string | null;
  version: string | null;
  description: string;
  keywords: string[];
  href: string;
}

export interface Hit {
  entry: Entry;
  /** terms of the entry that matched, for marking them */
  terms: string[];
}

export interface CatalogSearch {
  entries: Entry[];
  /** Hits for `query`; with an empty query, every entry. Filtered by `kind`. */
  search(query: string, kind: KindFilter): Hit[];
  /** How many hits each kind has for `query`, before the kind filter. */
  counts(query: string): Record<KindFilter, number>;
}

// Words that would match almost every document ("I need a skill for zod").
const STOP_WORDS = new Set(['a', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does', 'for', 'from', 'how', 'i', 'in', 'is', 'it', 'its',
  'me', 'my', 'need', 'of', 'on', 'or', 'please', 'some', 'that', 'the', 'this', 'to', 'want', 'we', 'what', 'which', 'with']);

const processTerm = (term: string) => {
  const t = term.toLowerCase();
  return STOP_WORDS.has(t) ? null : t;
};

// "a skill for zod": the kind word says what to rank first, it is not a word to look for.
const KIND_WORDS = new Map<string, Kind>([
  ['plugin', 'plugin'], ['plugins', 'plugin'], ['skill', 'skill'], ['skills', 'skill'], ['agent', 'agent'], ['agents', 'agent'],
  ['subagent', 'agent'], ['subagents', 'agent'], ['hook', 'hook'], ['hooks', 'hook'], ['command', 'command'], ['commands', 'command'],
]);
const KIND_BOOST = 3;

/** The words to search for, and the kinds the query names. A query of kind words only is searched as it is. */
export function readQuery(query: string): { text: string; kinds: Set<Kind> } {
  const words = query.split(/[\s,.;:!?]+/).filter(Boolean);
  const kinds = new Set<Kind>();
  const rest = words.filter((w) => {
    const kind = KIND_WORDS.get(w.toLowerCase());
    if (kind) kinds.add(kind);
    return !kind;
  });
  return rest.some((w) => processTerm(w)) ? { text: rest.join(' '), kinds } : { text: query, kinds: new Set() };
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function buildSearch(index: CatalogIndex, hrefs: { plugin: (name: string) => string; artifact: (id: string) => string }): CatalogSearch {
  const entries: Entry[] = [
    ...index.plugins.map((p) => ({
      key: `plugin/${p.name}`, kind: 'plugin' as const, name: p.name, plugin: null, version: p.version, description: p.description,
      keywords: p.keywords, href: hrefs.plugin(p.name),
    })),
    ...[...index.artifacts].sort((a, b) => byText(a.name, b.name) || byText(a.plugin, b.plugin)).map((a) => ({
      key: `artifact/${a.id}`, kind: a.kind, name: a.name, plugin: a.plugin, version: null, description: a.description,
      keywords: a.keywords ?? [], href: hrefs.artifact(a.id),
    })),
  ];
  const texts = new Map<string, string>([
    ...index.plugins.map((p) => [`plugin/${p.name}`, p.text] as const),
    ...index.artifacts.map((a) => [`artifact/${a.id}`, a.text] as const),
  ]);
  const byKey = new Map(entries.map((e) => [e.key, e]));

  const mini = new MiniSearch<Entry>({
    idField: 'key',
    fields: ['name', 'keywords', 'description', 'text'],
    storeFields: [],
    extractField: (doc, field) => {
      if (field === 'keywords') return doc.keywords.join(' ');
      if (field === 'text') return texts.get(doc.key) ?? '';
      return String(doc[field as keyof Entry] ?? '');
    },
    processTerm,
    searchOptions: {
      boost: { name: 4, keywords: 3, description: 2, text: 1 },
      prefix: (term) => term.length >= 2,
      fuzzy: (term) => (term.length >= 4 ? 0.2 : false),
      combineWith: 'OR',
      processTerm,
    },
  });
  mini.addAll(entries);

  const hits = (query: string): Hit[] => {
    if (!query.trim()) return entries.map((entry) => ({ entry, terms: [] }));
    const { text, kinds } = readQuery(query);
    const boostDocument = (key: unknown) => {
      const kind = byKey.get(String(key))?.kind;
      return kind && kinds.has(kind) ? KIND_BOOST : 1;
    };
    return mini.search(text, { boostDocument }).flatMap((r) => {
      const entry = byKey.get(String(r.id));
      return entry ? [{ entry, terms: r.terms }] : [];
    });
  };

  return {
    entries,
    search: (query, kind) => hits(query).filter((h) => kind === 'all' || h.entry.kind === kind),
    counts: (query) => {
      const counts: Record<KindFilter, number> = { all: 0, plugin: 0, skill: 0, agent: 0, hook: 0, command: 0 };
      for (const h of hits(query)) {
        counts.all++;
        counts[h.entry.kind]++;
      }
      return counts;
    },
  };
}

export interface Piece {
  text: string;
  mark: boolean;
}

/** Split `text` so that words starting with a matched term can be marked. Plain text in, plain text out: nothing becomes HTML. */
export function highlight(text: string, terms: string[]): Piece[] {
  const usable = [...new Set(terms.map((t) => t.toLowerCase()).filter((t) => t.length >= 2))].sort((a, b) => b.length - a.length);
  if (usable.length === 0 || !text) return [{ text, mark: false }];
  const escaped = usable.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join('|')})`, 'giu');
  const pieces: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) pieces.push({ text: text.slice(last, at), mark: false });
    pieces.push({ text: m[0], mark: true });
    last = at + m[0].length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last), mark: false });
  return pieces;
}
