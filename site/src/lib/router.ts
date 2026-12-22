// Hash routing (docs/SITE-SPEC.md, section 3): GitHub Pages serves one file, so the route lives after "#".
import { useSyncExternalStore } from 'react';
import { KINDS, type Kind } from './types.ts';

export type KindFilter = Kind | 'all';

export type Route =
  | { name: 'home' }
  | { name: 'search'; q: string; kind: KindFilter }
  | { name: 'plugin'; plugin: string }
  | { name: 'artifact'; id: string }
  | { name: 'whats-new' }
  | { name: 'getting-started' }
  | { name: 'not-found'; path: string };

const decode = (s: string) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

/** A path segment, readable in the address bar: `:` stays as it is. */
const encode = (s: string) => encodeURIComponent(s).replace(/%3A/gi, ':');

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const at = raw.indexOf('?');
  const pathPart = (at === -1 ? raw : raw.slice(0, at)) || '/';
  const params = new URLSearchParams(at === -1 ? '' : raw.slice(at + 1));
  const segments = pathPart.split('/').filter(Boolean).map(decode);
  const [first, second, ...rest] = segments;
  if (segments.length === 0) return { name: 'home' };
  if (first === 'search' && segments.length === 1) {
    const kind = params.get('kind');
    return { name: 'search', q: params.get('q') ?? '', kind: kind && (KINDS as readonly string[]).includes(kind) ? (kind as Kind) : 'all' };
  }
  if (first === 'plugin' && second && rest.length === 0) return { name: 'plugin', plugin: second };
  if (first === 'artifact' && second && rest.length === 0) return { name: 'artifact', id: second };
  if (first === 'whats-new' && segments.length === 1) return { name: 'whats-new' };
  if (first === 'getting-started' && segments.length === 1) return { name: 'getting-started' };
  return { name: 'not-found', path: pathPart };
}

export function href(route: Route): string {
  switch (route.name) {
    case 'home': return '#/';
    case 'search': {
      const params = new URLSearchParams();
      if (route.q) params.set('q', route.q);
      if (route.kind !== 'all') params.set('kind', route.kind);
      const query = params.toString();
      return `#/search${query ? `?${query}` : ''}`;
    }
    case 'plugin': return `#/plugin/${encode(route.plugin)}`;
    case 'artifact': return `#/artifact/${encode(route.id)}`;
    case 'whats-new': return '#/whats-new';
    case 'getting-started': return '#/getting-started';
    case 'not-found': return `#${route.path}`;
  }
}

export const pluginHref = (plugin: string) => href({ name: 'plugin', plugin });
export const artifactHref = (id: string) => href({ name: 'artifact', id });
export const searchHref = (q: string, kind: KindFilter = 'all') => href({ name: 'search', q, kind });

// ---- the current route as a React store; replaceState does not fire hashchange, so it notifies by itself

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('hashchange', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('hashchange', listener);
  };
}

const currentHash = () => window.location.hash;

/** The hash, not the parsed route: a string keeps useSyncExternalStore stable between renders. */
export function useHash(): string {
  return useSyncExternalStore(subscribe, currentHash, () => '');
}

/** Go to `to`. With `replace` the history gets no new entry, for example while the user types a query. */
export function navigate(to: string, { replace = false } = {}) {
  if (to === window.location.hash) return;
  if (replace) {
    window.history.replaceState(window.history.state, '', to);
    notify();
  } else {
    window.location.hash = to;
  }
}
