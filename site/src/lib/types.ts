// The files that scripts/build-index.mjs writes into site/public (docs/SITE-SPEC.md, section 4).

export const SCHEMA = 1;

export type ComponentKind = 'skill' | 'agent' | 'hook' | 'command';
export type Kind = 'plugin' | ComponentKind;
export const KINDS: readonly Kind[] = ['plugin', 'skill', 'agent', 'hook', 'command'];

export interface Person {
  name: string | null;
  url: string | null;
}

export interface Commands {
  cli: string;
  session: string;
}

export interface Marketplace {
  name: string;
  description: string;
  owner: Person | null;
  repository: string | null;
  branch: string;
  add: Commands | null;
  /** the stable channel: a second catalog, on the branch `stable` */
  stable: { name: string; add: string } | null;
}

export interface Dependency {
  name: string;
  range: string | null;
  version: string | null;
  /** null: the range is written in a form the build cannot check */
  satisfied: boolean | null;
}

export interface Plugin {
  name: string;
  description: string;
  version: string | null;
  author: Person | null;
  license: string | null;
  keywords: string[];
  homepage: string | null;
  dependencies: Dependency[];
  dependents: string[];
  components: { skills: string[]; agents: string[]; hooks: string[]; commands: string[] };
  release: { tag: string; date: string } | null;
  docs: { readme: string | null; changelog: string | null; compatibility: string | null };
  install: Commands;
  source: string | null;
  external: boolean;
  text: string;
}

export interface HookEvent {
  event: string;
  matcher: string | null;
  commands: string[];
}

export interface Artifact {
  id: string;
  kind: ComponentKind;
  name: string;
  plugin: string;
  description: string;
  source: string;
  body: string | null;
  invoke: string | null;
  text: string;
  model?: string | null;
  tools?: string[];
  disallowedTools?: string[];
  skills?: string[];
  argumentHint?: string | null;
  manualOnly?: boolean;
  keywords?: string[];
  files?: string[];
  events?: HookEvent[];
}

export interface CatalogIndex {
  schema: number;
  marketplace: Marketplace;
  plugins: Plugin[];
  artifacts: Artifact[];
}

export interface Release {
  plugin: string;
  version: string;
  label: string;
  date: string | null;
  tag: string | null;
  summary: string;
  body: string;
}

export interface Stats {
  plugins: number;
  released: number;
  skills: number;
  agents: number;
  hooks: number;
  commands: number;
  dependencies: number;
}
