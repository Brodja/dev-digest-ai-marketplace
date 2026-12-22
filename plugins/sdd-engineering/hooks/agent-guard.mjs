#!/usr/bin/env node
// PreToolUse guard for the agents of this plugin. hooks.json starts it in every session and for every agent, so the first
// question is who calls:
//
//   no agent_type (the main session), any other agent, a bare `implementer`, unreadable input → exit 0, no output,
//   with one exception: a change that takes the marker of an uncovered requirement out of a spec → "ask", see below
//   exactly `sdd-engineering:<role>`, a role below → the rules of that role; a violation is exit 2 with the reason
//   an error after the caller is known to be ours → exit 2: our agents fail closed
//
//   spec-creator            writes docs/specs/**/*.md except TEMPLATE.md and README.md; starts only research-tools:researcher; no shell
//   implementation-planner  writes docs/plans/**/*.md; starts only research-tools:researcher; no shell
//   implementer             writes project files except lockfiles, .env*, migrations tracked in git, .claude/, specs, plans
//                           and generated output; shell without git commands that change history or the branch
//   test-writer             writes only test files (scripts/paths.mjs), minus everything the implementer may not write;
//                           the same shell rules
//   plan-verifier           nothing: every routed tool is blocked
//   Skill                   the first four agents load the skills of engineering-standards and engineering-insights of this plugin
//
// The exception. `[NEEDS CLARIFICATION: R-n has no acceptance criterion` in docs/specs/ is a question that only a person can
// close, and it is all that stops the planner and preflight. When anybody but spec-creator removes it with a file tool, the
// person is asked first; without a person (`claude -p`) Claude Code refuses the call. An error here is silent.
//
// The hook blocks or asks: it never prints a decision that allows a call, so it cannot widen permissions. Deny checks ignore
// letter case, because Windows and macOS do. Allow lists are case-sensitive, so a variant is blocked, except docs/plans/:
// there the variant is the same folder. It is a guardrail against mistakes, not a sandbox: a shell command can still
// write any file.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, writeSync } from 'node:fs';
import path from 'node:path';

const PREFIX = 'sdd-engineering:';
const RESEARCHER = 'research-tools:researcher';
const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const AGENT_TOOLS = new Set(['Agent', 'Task']);

const ROLES = {
  'spec-creator': { file: specFile, agent: onlyResearcher, skill: ownSkills },
  'implementation-planner': { file: planFile, agent: onlyResearcher, skill: ownSkills },
  implementer: { file: projectFile, shell: safeShell, skill: ownSkills },
  'test-writer': { file: testFile, shell: safeShell, skill: ownSkills },
  'plan-verifier': {},
};

const block = (reason) => { throw new Error(reason); };

let rules; // ../scripts/paths.mjs, loaded only for our agents: a broken file must not disturb anybody else

// ------------------------------------------------------------------------------------------ paths

const real = (p) => { try { return realpathSync.native(p); } catch { return path.resolve(p); } };
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, LC_ALL: 'C' } });

/** The project around the session: { base, roots, inGit }. The root has up to two spellings: as opened, and without links. */
function projectOf(event) {
  const base = path.resolve(process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd());
  let out;
  try {
    out = git(base, ['rev-parse', '--show-cdup', '--show-toplevel']).replace(/\r/g, '').split('\n');
  } catch (err) {
    if (!/not a git repository/i.test(String(err.stderr ?? ''))) block(`git could not name the root of the project (${firstLine(err)})`);
    return { base, roots: [base, real(base)], inGit: false };
  }
  const top = path.resolve(out[1]);
  const opened = path.resolve(base, out[0]);
  return { base, roots: [...(same(real(opened), real(top)) ? [opened] : []), top, real(top)], inGit: true };
}

const fold = (p) => p.toLowerCase().split('/').map((s) => s.replace(/[. ]+$/, '') || s).join('/');
const firstLine = (err) => String(err.stderr || err.message).trim().split('\n')[0];

/**
 * The file a tool wants to write: `rel` from the root of the project with `/` separators, `lc` the same path for deny
 * checks — lower-cased and without the dots and spaces that Windows drops from the end of a name.
 */
function target(input, event, tool) {
  const raw = input.file_path ?? input.notebook_path;
  if (typeof raw !== 'string' || !raw) block(`${tool} without a file path`);
  const project = projectOf(event);
  const given = raw.replace(/\\/g, '/');
  const foreign = /^~(\/|$)/.test(given) || (process.platform !== 'win32' && /^[A-Za-z]:/.test(given));
  const abs = path.resolve(project.base, typeof event.cwd === 'string' ? event.cwd : '', given);
  const rels = foreign ? [] : project.roots.map((root) => path.relative(root, abs)).filter((r) => r && r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r));
  if (!rels.length) block(`'${raw}' is outside the project — write only inside it`);
  const rel = rels[0].split(path.sep).join('/');
  if (process.platform === 'win32' && rel.includes(':')) block(`'${raw}' names a stream of a file — write the file itself`);
  return { rel, lc: fold(rel), root: project.roots[0], inGit: project.inGit };
}

/** Does git say yes? Exit 1 is a no; any other failure is an error, so our agent is blocked. */
function gitSays(root, args) {
  try {
    return git(root, args);
  } catch (err) {
    if (err.status === 1) return false;
    return block(`git could not check the path (${firstLine(err)})`);
  }
}

function denyTouched({ rel, lc, root, inGit }) {
  if (rules.isLockfile(lc)) block(`'${rel}' is a lockfile — only the package manager changes it; report the need for a dependency`);
  if (rules.isEnvFile(lc)) block(`'${rel}' may hold secrets — leave it alone and name the variable you need in the report`);
  if (rules.isGenerated(lc)) block(`'${rel}' is generated output — change its source instead`);
  if (inGit && rules.maybeGenerated(lc) && gitSays(root, ['check-ignore', '--', rel]) !== false) block(`'${rel}' is generated output that git ignores — change its source instead`);
}

function denyForCode(t) {
  denyTouched(t);
  const { rel, lc, root, inGit } = t;
  if (/(^|\/)\.claude\//.test(lc)) block(`'${rel}' is configuration of Claude Code — report the change it needs`);
  if (lc.startsWith('docs/specs/')) block(`'${rel}' is a spec, read-only for you — report the difference as a deviation`);
  if (lc.startsWith('docs/plans/')) block(`'${rel}' is a plan, read-only for you — report the difference as a deviation`);
  if (inGit && rules.isMigration(lc) && gitSays(root, ['ls-files', '--', `:(icase,literal)${lc}`])) {
    block(`'${rel}' is a migration that is already in git — never edit it, generate a new one with the command of the project`);
  }
}

// ------------------------------------------------------------------------------------------ files per role

function specFile(t) {
  denyTouched(t);
  if (!/^docs\/specs\/(.+\/)?[^/]+\.md$/.test(t.rel)) block(`'${t.rel}' — spec-creator writes only docs/specs/**/*.md; report any other change`);
  if (t.lc.endsWith('/template.md')) block(`'${t.rel}' is the spec template of the project — people edit it; report the change it needs`);
  if (t.lc.endsWith('/readme.md')) block(`'${t.rel}' describes the specs of the project — people edit it; report the change it needs`);
}

function planFile(t) {
  if (!/^docs\/plans\/.+\.md$/.test(t.lc)) block(`'${t.rel}' — implementation-planner writes only docs/plans/**/*.md; report any other change`);
}

function projectFile(t) {
  denyForCode(t);
}

function testFile(t) {
  denyForCode(t);
  if (!rules.isTestPath(t.rel)) {
    block(`'${t.rel}' — test-writer writes only test files: ${rules.TEST_PATHS_TEXT}. Report what production code, configs or package files need`);
  }
}

// ------------------------------------------------------------------------------------------ a requirement nobody can check

const NO_CRITERION = /\[NEEDS CLARIFICATION:\s*(R-\d+)\s+has\s+no\s+acceptance\s+criterion/g;

/** Text as the Edit tool compares it: line ends and curly quotes make no difference. */
const plain = (text) => text.replace(/\r\n/g, '\n').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
const uncovered = (text) => new Set([...text.matchAll(NO_CRITERION)].map((m) => m[1]));

/** The text after the edits, one after the other. The same text when the tool will refuse one of them: then nothing changes. */
function edited(text, edits) {
  let out = text;
  for (const { old_string: from, new_string: to, replace_all: all } of edits) {
    const parts = from ? out.split(plain(from)) : [];
    if (parts.length < 2 || (parts.length > 2 && !all)) return text;
    out = parts.join(plain(to));
  }
  return out;
}

/** The requirement in the user's words, from its row in *Requirements coverage*. */
function inWords(text, id) {
  const row = text.split('\n').find((line) => new RegExp(`^\\s*\\|[\\s*]*${id}[\\s*]*\\|`).test(line));
  const words = (row?.split(/(?<!\\)\|/)[2] ?? '').trim().replace(/^"|"$/g, '');
  if (!words) return id;
  return `${id} "${words.length > 300 ? `${words.slice(0, 300)}…` : words}"`;
}

/** Why a person has to confirm this call of somebody who is not ours, or nothing. Reads a file only in docs/specs/. */
function whyAsk({ tool_name: tool, tool_input: input, cwd }) {
  if (!['Write', 'Edit', 'MultiEdit'].includes(tool)) return '';
  const file = path.resolve(cwd ?? '', input.file_path.replace(/\\/g, '/'));
  if (!/\/docs\/specs\/.*[^/]\.md$/.test(fold(file.split(path.sep).join('/')))) return '';
  const before = plain(readFileSync(file, 'utf8')); // a new file: an error, so silence
  const open = uncovered(before);
  if (!open.size) return '';
  const left = uncovered(tool === 'Write' ? plain(input.content) : edited(before, input.edits ?? [input]));
  const closed = [...open].filter((id) => !left.has(id));
  if (!closed.length) return '';
  return `This change to ${path.basename(file)} removes the open marker of ${closed.map((id) => inWords(before, id)).join(' and of ')}: mandatory, and without an `
    + 'acceptance criterion. Only a person can close that: with a measure, by dropping the requirement or by making it optional. An approval in advance, or a '
    + 'measure that the assistant chose, does not. For the person: confirm only if you gave that answer yourself. For the assistant, when this is refused: keep the marker '
    + 'and `Status: draft`, start no plan, and put the question to the person.';
}

// ------------------------------------------------------------------------------------------ agents and skills

function onlyResearcher(input) {
  const type = input.subagent_type ?? 'the default agent';
  if (type !== RESEARCHER) block(`'${type}' — you may start only ${RESEARCHER}`);
}

function ownSkills(input) {
  const skill = input.skill ?? input.command ?? 'no name';
  if (!/^engineering-standards:[a-z0-9]+(-[a-z0-9]+)*$/.test(skill) && skill !== `${PREFIX}engineering-insights`) {
    block(`skill '${skill}' — you may load only the skills of engineering-standards, by full name, and ${PREFIX}engineering-insights`);
  }
}

// ------------------------------------------------------------------------------------------ shell

const GIT_VALUE_OPTIONS = new Set(['-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix']); // -C, lower-cased, is -c
const GIT_ALWAYS = new Set([
  'commit', 'push', 'checkout', 'switch', 'reset', 'rebase', 'merge', 'restore', 'clean', 'cherry-pick', 'revert', 'am', 'pull', 'bisect',
  'update-ref', 'filter-branch', 'filter-repo', 'fast-import',
]);
const named = (args) => args.filter((a) => !a.startsWith('-'));
const LISTS_REFS = /^(-l|--list|-n\d*|-v|--verify|--contains|--no-contains|--merged|--no-merged|--points-at|--sort|--format)(=.*)?$/;

/** Is this git command one that changes history, the branch or files outside the agent's own edits? Words are lower-cased. */
function changesHistory(sub, args) {
  if (GIT_ALWAYS.has(sub)) return true;
  switch (sub) {
    case 'stash': return !['list', 'show'].includes(args[0]);
    case 'worktree': return args[0] !== 'list';
    case 'reflog': return ['expire', 'delete', 'drop'].includes(args[0]);
    case 'replace': return !args.some((a) => /^(-l|--list)$/.test(a));
    case 'symbolic-ref': return named(args).length > 1 || args.some((a) => /^(-d|--delete)$/.test(a));
    case 'branch':
      if (args.some((a) => /^-[a-z]*[dmcfu][a-z]*$|^--(delete|move|copy|force|set-upstream-to|unset-upstream|edit-description)/.test(a))) return true;
      return named(args).length > 0 && !args.some((a) => LISTS_REFS.test(a) && a !== '-v');
    case 'tag':
      if (args.some((a) => /^-[a-z]*[dasfmeu]$|^--(delete|annotate|sign|force|message|file|edit|local-user)/.test(a))) return true;
      return args.length > 0 && !args.some((a) => LISTS_REFS.test(a));
    case 'fetch': return named(args).some((a) => a.includes(':') && !/^[a-z+]+:\/\/|@/.test(a));
    default: return false;
  }
}

function safeShell(input) {
  if (typeof input.command !== 'string') block('a shell call without a command');
  // Joined lines and redirects first: neither `git \<newline> commit` nor `git branch 2>/dev/null` may change the answer.
  const text = input.command.replace(/\\\r?\n/g, ' ').replace(/(?:\d|&)?>{1,2}\s*(?:&\d|[^\s;|&()`]+)/g, ' ');
  for (const segment of text.split(/&&|\|\||\$\(|[;|&\r\n`()]/)) {
    const words = segment.trim().split(/\s+/).map((w) => w.replace(/^["'{\\]+|["'}]+$/g, '').toLowerCase()).filter(Boolean);
    const g = words.findIndex((w) => /(^|[\\/])git(\.exe)?$/.test(w));
    if (g !== -1) {
      let i = g + 1;
      for (; words[i]?.startsWith('-'); i++) {
        const option = words[i];
        const value = GIT_VALUE_OPTIONS.has(option) ? words[++i] ?? '' : option.replace(/^[^=]*=/, '');
        if (/^(-c|--config-env)(=|$)/.test(option) && value.replace(/^["']/, '').startsWith('alias.')) block('a git alias on the command line — write the git command itself');
      }
      const sub = words[i] ?? '';
      if (changesHistory(sub, words.slice(i + 1))) {
        block(`'git ${sub}' here changes history, the branch or the working tree — stay on the current branch, never commit, and leave that to the caller; read-only git is fine`);
      }
    }
    const isCompose = words.some((w) => /(^|[\\/])docker-compose(\.exe)?$/.test(w)) || (words.includes('docker') && words.includes('compose'));
    if (isCompose && words.includes('down') && words.some((w) => /^(-v|--volumes)(=.*)?$/.test(w))) {
      block("'docker compose down -v' deletes the volumes with the data of the project — use 'docker compose down' or 'stop'");
    }
  }
}

// ------------------------------------------------------------------------------------------ main

function readEvent() {
  try { return JSON.parse(readFileSync(0, 'utf8')); } catch { return null; }
}

const event = readEvent();
const caller = typeof event?.agent_type === 'string' && event.agent_type.startsWith(PREFIX) ? event.agent_type.slice(PREFIX.length) : '';

if (Object.hasOwn(ROLES, caller)) {
  try {
    rules = await import('../scripts/paths.mjs');
    const role = ROLES[caller];
    const tool = event.tool_name;
    const input = event.tool_input ?? {};
    const kind = FILE_TOOLS.has(tool) ? 'file' : AGENT_TOOLS.has(tool) ? 'agent' : { Bash: 'shell', Skill: 'skill' }[tool];
    if (typeof tool !== 'string') block('a call without a tool name');
    if (kind && !role[kind]) block(`${tool} is not available to ${caller}${caller === 'plan-verifier' ? ', which only reads' : ''}`);
    if (kind === 'file') role.file(target(input, event, tool));
    else if (kind) role[kind](input);
  } catch (err) {
    writeSync(2, `agent-guard[${caller}] BLOCKED: ${String(err?.message ?? err).replace(/\s*[\r\n]+\s*/g, ' ')}\n`);
    process.exitCode = 2;
  }
} else {
  try {
    const reason = whyAsk(event);
    if (reason) {
      writeSync(1, JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: `agent-guard: ${reason}` } }));
    }
  } catch { /* not our agent: whatever went wrong here must not disturb anybody */ }
}
