// Loading the generated files. All paths are relative, so the site works under any GitHub Pages path.
import { createContext, useContext } from 'react';
import type { RepoRef } from './links.ts';
import { artifactHref, pluginHref } from './router.ts';
import { buildSearch, type CatalogSearch } from './search.ts';
import { SCHEMA, type Artifact, type CatalogIndex, type Plugin, type Release, type Stats } from './types.ts';

export interface Catalog {
  index: CatalogIndex;
  releases: Release[];
  stats: Stats;
  repo: RepoRef;
  plugins: Map<string, Plugin>;
  artifacts: Map<string, Artifact>;
  search: CatalogSearch;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

export async function loadCatalog(): Promise<Catalog> {
  const [index, releases, stats] = await Promise.all([
    getJson<CatalogIndex>('./index.json'),
    getJson<Release[]>('./releases.json'),
    getJson<Stats>('./stats.json'),
  ]);
  if (index.schema !== SCHEMA) throw new Error(`index.json has schema ${index.schema}, the site reads ${SCHEMA}`);
  return {
    index,
    releases,
    stats,
    repo: { repository: index.marketplace.repository, branch: index.marketplace.branch },
    plugins: new Map(index.plugins.map((p) => [p.name, p])),
    artifacts: new Map(index.artifacts.map((a) => [a.id, a])),
    search: buildSearch(index, { plugin: pluginHref, artifact: artifactHref }),
  };
}

const bodies = new Map<string, Promise<string>>();

/** A Markdown file under bodies/, fetched once per page load. */
export function loadBody(path: string): Promise<string> {
  let body = bodies.get(path);
  if (!body) {
    body = fetch(`./${path}`).then((r) => {
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
      return r.text();
    });
    body.catch(() => bodies.delete(path));
    bodies.set(path, body);
  }
  return body;
}

/** The release of a changelog entry: only a tag makes it released. */
export const releaseOf = (r: Release) => (r.tag && r.date ? { tag: r.tag, date: r.date } : null);

export const CatalogContext = createContext<Catalog | null>(null);

export function useCatalog(): Catalog {
  const catalog = useContext(CatalogContext);
  if (!catalog) throw new Error('useCatalog outside CatalogContext');
  return catalog;
}
