// Which commands of a plan's §9 may run, and as what. A plan is text, so this is an allowlist:
//   - scripts of the project's package.json files, through its package manager
//   - known test runners and the type check, started from node_modules without npx
//   - read-only git
// and nothing with a shell operator. Everything else is refused with a reason for the user. This module only reads.
import { binOf, checkOf, commandOf, inspectScript, KINDS, parsePm, runnerArgs, writeFlag } from '../../../scripts/project.mjs';

/** argv of a command, quotes and spaces as in a POSIX shell; null on a shell operator, a variable or an open quote. */
export function splitCommand(cmd) {
  const out = [];
  let cur = '';
  let started = false; // a quoted empty string is a token too
  let quote = null;
  for (const c of String(cmd ?? '')) {
    if (quote) {
      if (c === quote) quote = null;
      else cur += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      started = true;
    } else if ('|&;<>`$\n\r'.includes(c)) return null;
    else if (/\s/.test(c)) {
      if (started || cur) out.push(cur);
      cur = '';
      started = false;
    } else cur += c;
  }
  if (quote) return null;
  if (started || cur) out.push(cur);
  return out;
}

const refuse = (skip, extra = {}) => ({ skip, ...extra });

// ------------------------------------------------------------------------------------------ git

const READONLY_GIT = ['diff', 'ls-files', 'status', 'grep', 'log', 'show', 'rev-parse', 'merge-base'];
// `--out…` writes a file, `-O` and `--op…` open a pager; git also accepts shortened long options.
const GIT_WRITES = /^(-O|--out|--op)/;

function gitCommand(args) {
  if (!READONLY_GIT.includes(args[0])) return refuse(`git ${args[0] ?? '(no subcommand)'} is not on the read-only list (${READONLY_GIT.join(', ')})`);
  const bad = args.find((a) => GIT_WRITES.test(a));
  if (bad) return refuse(`git ${args[0]} with ${bad} writes a file or opens a pager`);
  return { action: 'git', args };
}

// ------------------------------------------------------------------------------------------ package.json scripts

// Names that start a server, publish, or change data: they are not checks, whatever a plan says.
const NOT_A_CHECK = /(^|[:_-])(dev|start|serve|watch|preview|storybook|deploy|release|publish|migrate|push|seed|reset|drop|generate|install|prepare)($|[:_-])/i;
const INTEGRATION_SCRIPT = /(^|[:_-])(it|int|integration)($|[:_-])/i;
// On Windows a package manager is a .cmd file and needs a shell, so its arguments may hold nothing a shell would read.
const SAFE_ARG = /^[\w@+=:,./\\*?-]+$/;
const WRITES_A_FILE = /^(--output|--output-file|--outputFile(\..+)?|--output-to|--out|--outDir|--outFile|-o)(=|$)/;

const badArg = (tool, args) => {
  const write = writeFlag(tool, args) ?? args.find((a) => WRITES_A_FILE.test(a));
  return write ? `${write} would modify files` : null;
};

function scriptCommand(project, pm) {
  const { script, args } = pm;
  const have = pm.pkgs.filter((p) => p.scripts[script] !== undefined);
  if (!have.length) return refuse(`no script '${script}' in ${pm.pkgs.map((p) => (p.dir === '.' ? 'package.json' : `${p.dir}/package.json`)).join(', ') || 'this project'}`);
  const unsafe = args.find((a) => !SAFE_ARG.test(a));
  if (unsafe !== undefined) return refuse(`argument ${JSON.stringify(unsafe)} cannot be passed safely`);
  for (const p of have) {
    const { segments } = inspectScript(project, p, script);
    const bad = ['', ...segments.map((s) => commandOf(s.tokens).tool)].map((tool) => badArg(tool, args)).find(Boolean);
    if (bad) return refuse(bad);
    const no = [script, ...segments.map((s) => s.script)].find((n) => NOT_A_CHECK.test(n));
    if (no) return refuse(`${no === script ? `script ${script}` : `script ${script} calls ${no}, which`} is not a check: it starts a server, publishes or changes data`);
  }
  const suites = args.length ? [] : have.map((p) => ({ pkg: p.dir, kind: KINDS.find((k) => checkOf(project, p, k)?.script === script) }));
  return {
    action: 'script', pkgs: have.map((p) => p.dir), script, args, integration: INTEGRATION_SCRIPT.test(script),
    suites: suites.length && suites.every((s) => s.kind) ? suites : null,
  };
}

// ------------------------------------------------------------------------------------------ test runners and type check

const RUNNERS = { mocha: 'mocha', ava: 'ava', tap: 'tap', jasmine: 'jasmine', uvu: 'uvu', playwright: '@playwright/test' };
const INTEGRATION_FILE = /(^|[./_-])(it|int|integration)([./_-]|$)/i;
const NEUTRAL_FLAGS = /^(--passWithNoTests|--runInBand|-i|--silent|--verbose|--bail|--no-coverage)$/;
export const ALLOWED = 'scripts of package.json, vitest, jest and other test runners, tsc --noEmit, read-only git';

function toolCommand(project, pkg, [tool, ...args]) {
  const local = (npmName, command) => binOf(project, pkg.dir, npmName, command);
  const missing = (name) => refuse(`${name} is not installed; dependencies are never installed for you`, { setup: true });
  const bad = badArg(tool, args);
  if (bad) return refuse(`${tool}: ${bad}`);

  if (tool === 'vitest' || tool === 'jest') {
    if (args.some((a) => /^(--watch|--watchAll|--ui|--init)(=|$)/.test(a)) || (tool === 'vitest' && args.includes('-w'))) return refuse(`${tool} in watch or setup mode never ends`);
    if (tool === 'vitest' && /^(bench|list|init|watch|dev|typecheck)$/.test(args[0])) return refuse(`vitest ${args[0]} is not a test run`);
    const { flags, filters } = runnerArgs(tool, args);
    const integration = filters.some((f) => INTEGRATION_FILE.test(f));
    // A part of the suite is covered by the suite. Another config or project is another set of tests.
    if (!integration && flags.every((f) => NEUTRAL_FLAGS.test(f)) && checkOf(project, pkg, 'test')?.runner === tool) return { action: 'tool', suites: [{ pkg: pkg.dir, kind: 'test' }], integration: false };
    const bin = local(tool);
    if (!bin) return missing(tool);
    return { action: 'tool', pkg: pkg.dir, bin, args: [...(tool === 'vitest' ? ['run'] : ['--ci']), ...flags, ...filters], suites: null, integration, tests: true };
  }
  if (tool === 'tsc' || tool === 'vue-tsc') {
    if (!args.includes('--noEmit')) return refuse(`${tool} without --noEmit writes files`);
    const no = args.find((a) => /^(-w|--watch|--init|-b|--build)$/.test(a));
    if (no) return refuse(`${tool} ${no} is not a type check`);
    if (args.length === 1 && checkOf(project, pkg, 'typecheck')?.state !== 'NOT FOUND') return { action: 'tool', suites: [{ pkg: pkg.dir, kind: 'typecheck' }], integration: false };
    const bin = tool === 'tsc' ? local('typescript', 'tsc') : local('vue-tsc');
    return bin ? { action: 'tool', pkg: pkg.dir, bin, args, suites: null, integration: false } : missing(tool === 'tsc' ? 'typescript' : tool);
  }
  if (tool === 'node' && args[0] === '--test') {
    const no = args.slice(1).find((a) => a.startsWith('-') && !/^--test-(name-pattern|skip-pattern|only|concurrency|timeout|reporter|force-exit|isolation|shard)(=|$)/.test(a));
    if (no) return refuse(`node --test with ${no} is not on the list`);
    return { action: 'tool', pkg: pkg.dir, bin: null, args, suites: null, integration: false, tests: true };
  }
  if (RUNNERS[tool]) {
    if (tool === 'playwright' && args[0] !== 'test') return refuse(`playwright ${args[0] ?? ''} is not a test run`);
    if (args.some((a) => /^(--ui|--watch|-w|--debug)$/.test(a))) return refuse(`${tool} in watch mode never ends`);
    const bin = local(RUNNERS[tool], tool) ?? local(tool);
    return bin ? { action: 'tool', pkg: pkg.dir, bin, args, suites: null, integration: false, tests: true } : missing(tool);
  }
  return refuse(`${tool} is not on the list: ${ALLOWED}`);
}

/**
 * One §9 command against the project:
 *   { skip: reason }                                  it may not run
 *   { action, suites: [{ pkg, kind }] }               a check of a package that a full run makes anyway
 *   { action: 'git' | 'script' | 'tool', … }          it runs on its own; `integration`: only when the run includes them
 */
export function readCommand(project, cmd) {
  const argv = splitCommand(cmd);
  if (!argv?.length) return refuse('not a plain command (shell operator, variable or open quote)');
  if (/^\w+=/.test(argv[0])) return refuse('sets an environment variable; put the command into a script of package.json');
  if (argv[0] === 'git') return gitCommand(argv.slice(1));
  const root = project.packages.find((p) => p.dir === '.') ?? { dir: '.', manifest: null, name: null, scripts: {}, pm: 'npm', deps: new Set() };
  const pm = parsePm(project, argv, root);
  if (!pm) {
    const { tool, args } = commandOf(argv);
    return toolCommand(project, root, [tool, ...args]);
  }
  if (pm.refuse) return refuse(/^no package/.test(pm.refuse) ? pm.refuse : `${pm.refuse} is not a script of package.json`);
  if (pm.script) return scriptCommand(project, pm);
  if (pm.recursive || pm.pkgs.length !== 1) return refuse('a tool in several packages at once; name one package or use a script');
  return toolCommand(project, pm.pkgs[0], pm.exec);
}
