// Path rules shared by the run-plan scripts, the scope scripts and the guard hook. Pure functions: no files, no
// processes. There is one copy on purpose: what the hook lets test-writer write is exactly what a run accepts as a test.
//
// Every function takes a path relative to the root of the project, with `/` separators.

/** The same path with `/` separators, without surrounding spaces and a leading `./`. */
export const normPath = (p) => String(p).trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');

/** Where test-writer may write. Case-sensitive: a case variant is not a test path. */
export const TEST_PATHS = [
  /(^|\/)(test|tests|__tests__)\/.+/,
  /(^|\/)[^/]+\.(test|spec)\.[^/]+$/,
];
export const TEST_PATHS_TEXT = '*.test.*, *.spec.* and files in test/, tests/ and __tests__/ folders';
export const isTestPath = (p) => TEST_PATHS.some((re) => re.test(p));

/** A file that Vitest and Jest pick up by default. Narrower than TEST_PATHS: helpers and e2e specs do not count. */
export const isUnitTestFile = (p) => /(?:(^|\/)__tests__\/.+|[^/]\.(?:test|spec))\.[cm]?[jt]sx?$/.test(p);

export const isDoc = (p) => /\.mdx?$/i.test(p);
export const isCode = (p) => /\.(?:[cm]?[jt]sx?|vue|svelte)$/i.test(p) && !/\.d\.[cm]?ts$/i.test(p);

export const isLockfile = (p) =>
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|deno\.lock|composer\.lock|gemfile\.lock|cargo\.lock|poetry\.lock|uv\.lock|pdm\.lock|pipfile\.lock|go\.sum|packages\.lock\.json)$/i.test(p);

/** `.env`, `.env.local`, … but not the samples people commit: `.env.example`, `.env.sample`, `.env.template`. */
export const isEnvFile = (p) => /(^|\/)\.env(\.[^/]*)?$/i.test(p) && !/\.(example|sample|template)$/i.test(p);

/** Output of tools: nobody edits it by hand. `.run-plan/` is the state of our own run. */
export const isGenerated = (p) => /(^|\/)(node_modules|dist|\.next|\.nuxt|\.svelte-kit|\.output|\.turbo|\.run-plan)\//i.test(p);
/** Folder names that are output in one project and source in another: they count only when git ignores the file. */
export const maybeGenerated = (p) => /(^|\/)(build|out|coverage|generated|\.cache)\//i.test(p);

/**
 * A database migration: SQL, a snapshot in `meta/`, or a numbered file in a migrations folder (also `db/migrate` and
 * `drizzle`). The code around them (`migrations/index.ts`, a runner) is not a migration.
 */
export function isMigration(p) {
  const inside = /(?:^|\/)(?:migrations?|db\/migrate|drizzle)\/(.+)$/i.exec(p)?.[1];
  return inside !== undefined && !isTestPath(p) && /\.sql$|(^|\/)meta\/|(^|\/)(?:v?\d{3,}|migration_?\d{3,})/i.test(inside);
}

export const isInsightsLog = (p) => /(^|\/)INSIGHTS\.md$/.test(p);

const escapeRe = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** A glob with `*` (inside one folder) and `**` (any depth) as an anchored RegExp; every other character is literal. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
    } else if (c === '*') re += '[^/]*';
    else re += escapeRe(c);
  }
  return new RegExp(`^${re}$`);
}
