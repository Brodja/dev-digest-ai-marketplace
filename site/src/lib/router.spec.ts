import { describe, expect, it } from 'vitest';
import { resolveRepoPath } from './links.ts';
import { href, parseHash, type Route } from './router.ts';

describe('routes', () => {
  const routes: [string, Route][] = [
    ['#/', { name: 'home' }],
    ['#/search?q=zod%20schema&kind=skill', { name: 'search', q: 'zod schema', kind: 'skill' }],
    ['#/plugin/sdd-engineering', { name: 'plugin', plugin: 'sdd-engineering' }],
    ['#/artifact/sdd-engineering:run-plan', { name: 'artifact', id: 'sdd-engineering:run-plan' }],
    ['#/whats-new', { name: 'whats-new' }],
    ['#/getting-started', { name: 'getting-started' }],
  ];

  for (const [hash, route] of routes) {
    it(`reads and writes ${hash}`, () => {
      expect(parseHash(hash)).toEqual(route);
      expect(href(route)).toBe(hash.replace('%20', '+'));
    });
  }

  it('treats an empty hash as home, an unknown kind as all, and anything else as not found', () => {
    expect(parseHash('')).toEqual({ name: 'home' });
    expect(parseHash('#/search?kind=widget')).toEqual({ name: 'search', q: '', kind: 'all' });
    expect(parseHash('#/plugin/a/b')).toEqual({ name: 'not-found', path: '/plugin/a/b' });
  });
});

describe('repository paths', () => {
  it('resolves against the folder of the file and refuses to leave the root', () => {
    expect(resolveRepoPath('plugins/a/README.md', '../../docs/X.md')).toBe('docs/X.md');
    expect(resolveRepoPath('plugins/a/README.md', './skills/s/SKILL.md')).toBe('plugins/a/skills/s/SKILL.md');
    expect(resolveRepoPath('plugins/a/README.md', '/LICENSE')).toBe('LICENSE');
    expect(resolveRepoPath('plugins/a/README.md', '../../../x')).toBeNull();
  });
});
