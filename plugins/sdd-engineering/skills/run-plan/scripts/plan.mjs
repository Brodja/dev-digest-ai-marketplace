// Plan and spec parsing for run-plan: text in, data out. The command lines (preflight.mjs, slice.mjs, checks.mjs) read
// the files. `project` is what scripts/project.mjs found out about the repository; without it a plan has no packages.
// The plan format is defined by the implementation-planner agent, the spec format by the spec-creator agent.
import path from 'node:path';
import { dependentsOf, findPackages, packageAt, parsePm, providerOf, checkOf, describeCheck, testFilesOf, KINDS } from '../../../scripts/project.mjs';
import { globToRegExp, isDoc, isInsightsLog, isMigration, isTestPath, normPath, TEST_PATHS_TEXT } from '../../../scripts/paths.mjs';
import { readCommand, splitCommand } from './commands.mjs';

export { normPath };
const NO_PROJECT = { root: '.', workspaces: false, pnp: false, files: [], packages: [{ dir: '.', manifest: null, name: null, scripts: {}, pm: 'npm', deps: new Set() }] };

const splitLines = (text) => String(text ?? '').replace(/\r/g, '').split('\n');

// A range separator between two IDs of one kind: `...`, `…`, `–`, `—`, optionally inside bold (`**H1**...**H10**`).
const SEP = String.raw`\s*(?:\.\.\.|…|–|—)\s*`;
const RANGE_SEP = String.raw`(?:\*\*)?${SEP}(?:\*\*)?`;
const MAX_RANGE = 500;

/** `prefix` + a…b inclusive; just the two ends when b < a (a reversed range is not expanded) or the span is huge. */
function span(prefix, a, b) {
  if (b === undefined || b === a) return [`${prefix}${a}`];
  if (b < a || b - a > MAX_RANGE) return [`${prefix}${a}`, `${prefix}${b}`];
  return Array.from({ length: b - a + 1 }, (_, i) => `${prefix}${a + i}`);
}

/** IDs a regex finds — group 1 the kind prefix, 2 the number, 3 the range end — once each, in order. */
function expandAll(text, re) {
  const out = [];
  for (const m of String(text ?? '').matchAll(re)) {
    for (const id of span(m[1], Number(m[2]), m[3] === undefined ? undefined : Number(m[3]))) if (!out.includes(id)) out.push(id);
  }
  return out;
}

const ID_RE = new RegExp(String.raw`\b((?:AC|NFR|EC|C|U)-)(\d+)(?:${RANGE_SEP}\1(\d+))?\b`, 'g');
const H_RE = new RegExp(String.raw`\b(H)(\d+)(?:${RANGE_SEP}H(\d+))?\b`, 'g');

/**
 * Every requirement ID a text cites, in order of first appearance: AC-n, NFR-n, EC-n, C-n, U-n.
 * A range of one kind is expanded: `AC-29...AC-45`, `C-8…C-15`, `AC-3–AC-6` → every ID between, inclusive.
 */
export function idsIn(text) {
  return expandAll(text, ID_RE);
}

/** Every H item a text names, in order, ranges expanded like idsIn: `H1...H10`, `**H11**…**H28**`. */
export function hsIn(text) {
  return expandAll(text, H_RE);
}

const KIND_ORDER = ['AC', 'NFR', 'EC', 'C', 'U'];
const idKey = (id) => {
  const [kind, n] = id.split('-');
  return [KIND_ORDER.indexOf(kind), Number(n)];
};
const byId = (a, b) => {
  const [ka, na] = idKey(a);
  const [kb, nb] = idKey(b);
  return ka - kb || na - nb;
};

const backticks = (s) => [...String(s ?? '').matchAll(/`([^`]+)`/g)].map((m) => normPath(m[1]));

/** `## N. Title` sections → Map(N → { title, lines }). An unnumbered `## ` heading ends a section. */
export function sectionsOf(text) {
  const out = new Map();
  let cur = null;
  for (const l of splitLines(text)) {
    const m = l.match(/^## (\d+)\.\s*(.*)$/);
    if (m) {
      cur = { num: Number(m[1]), title: m[2].trim(), lines: [] };
      out.set(cur.num, cur);
      continue;
    }
    if (/^## /.test(l)) { cur = null; continue; }
    if (cur) cur.lines.push(l);
  }
  return out;
}

// The fields of a task. With the colon outside the bold text only these names end a field: `(**new**: the contract)` in
// *Owns* is a remark, not the next field.
const TASK_FIELDS = 'Surface|AC|Owns|Depends on|Skills|INSIGHTS|Steps|Acceptance|Verify';
const NEXT_FIELD = new RegExp(String.raw`\*\*(?:[A-Za-z][A-Za-z ]*:\*\*|(?:${TASK_FIELDS})\*\*\s*:)`);

/**
 * Text of a bold field of a task block, `**Name:**` or `**Name**:`: the rest of its line up to the next field on the
 * same line, plus the indented continuation lines under it. null when the field is absent.
 */
export function fieldText(blockLines, name) {
  const tag = new RegExp(String.raw`\*\*${name}(?::\*\*|\*\*\s*:)`);
  const i = blockLines.findIndex((l) => tag.test(l));
  if (i === -1) return null;
  const at = tag.exec(blockLines[i]);
  let first = blockLines[i].slice(at.index + at[0].length);
  const next = first.search(NEXT_FIELD);
  if (next !== -1) first = first.slice(0, next).replace(/[·\s]+$/, '');
  const rest = [];
  for (let j = i + 1; j < blockLines.length && /^\s+\S/.test(blockLines[j]); j++) rest.push(blockLines[j]);
  return [first.trim(), ...rest].join('\n').trim();
}

function finishTask(t) {
  const body = t.lines;
  while (body.length && !body[body.length - 1].trim()) body.pop();
  delete t.lines;
  t.text = body.join('\n');
  t.ids = idsIn(fieldText(body, 'AC') ?? '');
  t.owns = backticks(fieldText(body, 'Owns'));
  t.dependsOn = (fieldText(body, 'Depends on') ?? '').match(/T\d+/g) ?? [];
  t.insights = fieldText(body, 'INSIGHTS');
  t.verify = backticks(fieldText(body, 'Verify'));
  t.hasAcceptance = fieldText(body, 'Acceptance') !== null;
  t.stack = STACK_RE.test([fieldText(body, 'Verify'), fieldText(body, 'Acceptance')].join(' '));
  t.generatesMigrations = GENERATES_MIGRATIONS.test(t.text);
  t.skills = skillNames(fieldText(body, 'Skills'));
  return t;
}

// A task that runs a migration generator owns the files it writes, whose names nobody knows beforehand.
const GENERATES_MIGRATIONS = /\b(?:db:generate|migrations?:(?:generate|create|make|new|add)|migrate:(?:make|create|generate)|prisma migrate dev|(?:drizzle-kit|kysely|knex|typeorm|mikro-orm)[^\n`]*\b(?:generate|make|create))\b/;

/** Skill names of a *Skills* line, with or without the plugin: `engineering-standards:zod, zod — for the route`. */
function skillNames(text) {
  return String(text ?? '').split(/[,·;\n]/).map((x) => x.replace(/`/g, '').trim().split(/[\s(]/)[0]).filter((x) => /^(?:[a-z][a-z0-9-]*:)?[a-z][a-z0-9-]+$/.test(x) && x !== 'none');
}

/** §8 tasks: `#### Tn — title` blocks, grouped by the `### Implementer X — …` heading above them. */
export function parseTasks(sectionLines) {
  const tasks = [];
  let group = null;
  let cur = null;
  const close = () => {
    if (cur) tasks.push(finishTask(cur));
    cur = null;
  };
  for (const l of sectionLines) {
    const g = l.match(/^###\s+(.*)$/);
    if (g) {
      close();
      group = g[1].match(/^Implementer\s+([A-Z])\b/)?.[1] ?? null;
      continue;
    }
    const t = l.match(/^####\s+(T\d+)\b\s*[—–-]*\s*(.*)$/);
    if (t) {
      close();
      cur = { id: t[1], title: t[2].trim(), group, lines: [l] };
      continue;
    }
    if (/^####\s/.test(l)) { close(); continue; }
    if (cur) cur.lines.push(l);
  }
  close();
  return tasks;
}

const H_ITEM_RE = new RegExp(String.raw`\*\*H(\d+)\*\*(?:${SEP}\*\*H(\d+)\*\*)?`, 'g');

/**
 * §10 test-writer items: every `**Hn**` with the text up to the next `**Hm**` on the same line.
 * A group `**Hn**...**Hm**` (`...`, `…`, `–`, `—`) becomes the items Hn…Hm, each with the group's text
 * (`group: true`). When the text has a forward ID range as long as the group (`**H4**...**H20** AC-29...AC-45`),
 * the IDs go one per item in order (H4 ↔ AC-29 … H20 ↔ AC-45; `paired: true`), plus any ID of the text outside
 * that range; otherwise every item gets every ID of the text. A reversed group keeps just its two ends.
 */
export function parseHandoff(sectionLines) {
  const items = [];
  for (const l of sectionLines) {
    const ms = [...l.matchAll(H_ITEM_RE)];
    ms.forEach((m, k) => {
      const end = k + 1 < ms.length ? ms[k + 1].index : l.length;
      const text = l.slice(m.index, end).replace(/[;,·\s]+$/, '').trim();
      const ids = idsIn(text);
      const hs = span('H', Number(m[1]), m[2] === undefined ? undefined : Number(m[2]));
      if (hs.length === 1) {
        items.push({ id: hs[0], text, ids });
        return;
      }
      const pair = [...text.matchAll(ID_RE)]
        .filter((r) => r[3] !== undefined && Number(r[3]) > Number(r[2]))
        .map((r) => span(r[1], Number(r[2]), Number(r[3])))
        .find((r) => r.length === hs.length);
      const rest = pair ? ids.filter((id) => !pair.includes(id)) : ids;
      hs.forEach((id, i) => items.push({ id, text, ids: pair ? [pair[i], ...rest] : ids, group: true, paired: Boolean(pair) }));
    });
  }
  return items;
}

/** A §10 item as the test-writer slice shows it: a group's item names itself (and its own ID) before the group text. */
const handoffLine = (h) => (h.group ? `**${h.id}**${h.paired ? ` ${h.ids[0]}` : ''} (one of: ${h.text})` : h.text);

/** Task IDs a text names, ranges expanded: `T2`, `(T2, T4)`, `T1…T5`, `T1...T5`, `T1–T5`. */
export function taskRefs(text) {
  const out = new Set();
  const s = String(text ?? '');
  for (const m of s.matchAll(/\bT(\d+)\s*(?:…|\.\.\.|–|—|-)\s*T(\d+)\b/g)) {
    const [a, b] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y);
    for (let n = a; n <= b && n - a < 50; n++) out.add(`T${n}`);
  }
  for (const m of s.matchAll(/\bT\d+\b/g)) out.add(m[0]);
  return [...out].sort((x, y) => Number(x.slice(1)) - Number(y.slice(1)));
}

/**
 * The `- **Decisions:**` line of §12, also with a note: `- **Decisions** (the user's answers, 2026-12-10):`
 * or `- **Decisions (2026-12-10):**`. Group 1 the indent, group 2 the text after the colon.
 */
const DECISIONS_HEAD = /^(\s*)- \*\*Decisions?(?:\s*\([^)]*\))?(?::\*\*|\*\*(?:\s*\([^)]*\))?\s*:)\s*(.*)$/;

/**
 * §12 decisions: the entries under `- **Decisions:**` (or its form with a note, DECISIONS_HEAD) — its own
 * text when it has any (the template's one-line form) and every bullet indented under it with its
 * continuation lines (the nested form).
 * Each entry: verbatim text, the tasks it names (ranges expanded) and the H items it names.
 */
export function parseDecisions(sectionLines) {
  const out = [];
  const add = (lines) => {
    const text = lines.join('\n').trim();
    if (text && !/^- none\.?$/i.test(text)) out.push({ text, tasks: taskRefs(text), hs: hsIn(text) });
  };
  const indent = (l) => l.match(/^\s*/)[0].length;
  for (let i = 0; i < sectionLines.length; i++) {
    const head = sectionLines[i].match(DECISIONS_HEAD);
    if (!head) continue;
    const base = head[1].length;
    if (head[2].trim()) add([`- ${head[2].trim()}`]);
    let cur = null;
    let curIndent = 0;
    for (let j = i + 1; j < sectionLines.length; j++) {
      const l = sectionLines[j];
      if (!l.trim()) continue;
      if (indent(l) <= base) break;
      if (/^\s*- /.test(l) && (cur === null || indent(l) <= curIndent)) {
        if (cur) add(cur);
        cur = [l.trim()];
        curIndent = indent(l);
      } else if (cur) cur.push(l.trim());
    }
    if (cur) add(cur);
  }
  return out;
}

/** Decisions for a set of tasks: those naming one of them, plus those naming no task and no H item. */
export function decisionsFor(decisions, taskIds) {
  return decisions.filter((d) => d.tasks.some((t) => taskIds.includes(t)) || (!d.tasks.length && !d.hs.length));
}

/**
 * §9 or task checks that need the running application: tagged `(stack)`, a curl, a localhost URL, a browser check.
 */
export const STACK_RE = /\(stack\)|\bcurl(?:\.exe)?\b|\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d+|\bbrowser\b/i;

/** §9 lines that need the running stack, without the bullet. */
export function stackChecks(s9Lines) {
  return s9Lines.filter((l) => l.trim() && STACK_RE.test(l)).map((l) => l.replace(/^\s*- /, '').trim());
}

// ------------------------------------------------------------------------------------ §9 extra checks

// Commands a §9 line may name in backticks. Most of them never run (commands.mjs decides); the list only tells a command
// from a file name or a flag, so that a line with a command is reported with that command.
const KNOWN_EXE = new Set([
  'git', 'npm', 'pnpm', 'yarn', 'bun', 'node', 'npx', 'bunx', 'bash', 'sh', 'make', 'docker', 'docker-compose', 'curl', 'rg', 'grep', 'cd', 'tsc', 'vue-tsc', 'vitest',
  'jest', 'mocha', 'ava', 'tap', 'playwright', 'cypress', 'eslint', 'prettier', 'biome', 'stylelint', 'depcruise', 'turbo', 'nx', 'lerna', 'python', 'pytest', 'go', 'cargo', 'dotnet',
  'mvn', 'gradle', 'php', 'composer', 'ruby', 'bundle', 'rake',
]);

/** What the plan says a check must show: `prints nothing`, or `0 errors, ≤ 20 warnings` (both are maxima). */
function expectOf(text) {
  if (/\b(prints? nothing|no output|empty output|is empty)\b/i.test(text)) return { kind: 'empty' };
  const m = text.match(/(\d+)\s+errors?(?:[^\d]*?(\d+)\s+warnings?)?/i);
  if (m) return { kind: 'violations', errors: Number(m[1]), warnings: m[2] != null ? Number(m[2]) : null };
  return null;
}

const isCheckItem = (h) => /(?:·|—|–)\s*check\s*(?:·|—|–|$)/i.test(h.text);

const S9_ITEM = /^\s*(?:(?:[-*+]|\d+[.)])\s+|\|)/;

/**
 * §9 as entries: every bullet, numbered item, table row or paragraph, its continuation lines joined to it.
 * `nested`: it has bullets of its own. `hand`: why a person does it, not the script (a manual or stack line;
 * bullets under such a line belong to it — `inherited`).
 */
function s9Entries(lines) {
  const out = [];
  let open = []; // the bullets around the current line, outermost first
  let last = null; // the entry a continuation line belongs to
  let blank = false;
  for (const l of lines) {
    if (!l.trim()) { blank = true; continue; }
    if (/^#/.test(l) || /^\s*\|?[\s:|-]+$/.test(l)) { open = []; last = null; continue; } // a heading, a rule
    const indent = l.match(/^\s*/)[0].length;
    if (S9_ITEM.test(l)) {
      while (open.length && open[open.length - 1].indent >= indent) open.pop();
      last = { text: l.replace(S9_ITEM, '').trim(), indent, parent: open[open.length - 1] ?? null, nested: false };
      if (last.parent) last.parent.nested = true;
      open.push(last);
      out.push(last);
    } else if (last && (!blank || (open.length && indent > 0))) last.text += ` ${l.trim()}`;
    else {
      open = [];
      last = { text: l.trim(), indent, parent: null, nested: false };
      out.push(last);
    }
    blank = false;
  }
  for (const e of out) {
    e.inherited = Boolean(e.parent?.hand);
    if (e.inherited) e.hand = e.parent.hand;
    else if (/manual/i.test(e.text)) e.hand = 'a manual check — a person does it';
    else if (STACK_RE.test(e.text.replace(/`[^`]*`/g, ''))) e.hand = 'needs the running stack — a person does it';
    else e.hand = null;
  }
  return out;
}

const commandsIn = (text) => [...text.matchAll(/`([^`]+)`([^`]*)/g)].map((m) => ({ cmd: m[1].trim(), after: m[2] }));

// `checks.mjs baseline` or `full` in §9 is this run itself; with --packages it is another one.
const isSelf = (cmd) => /(?:^|[\s/])checks\.mjs["']?\s+(?:baseline|full)\b/.test(cmd) && !/--packages/.test(cmd);

const isCommand = (cmd) => {
  const exe = cmd.replace(/^(?:\w+=\S*\s+)+/, '').split(/\s+/)[0]; // `CI=1 pnpm …`
  return KNOWN_EXE.has(exe) || /^\.\/\S+\.(?:sh|ps1)$/.test(exe); // not a file name, a flag, `checks.mjs …`
};

/**
 * The project as this plan sees it: when §9 names `test:unit`, that script is the test of the package in every check of
 * the run, not the usual `test`.
 */
function preferNamedScripts(project, s9Lines) {
  const named = new Map();
  for (const { cmd } of s9Entries(s9Lines).filter((e) => !e.hand).flatMap((e) => commandsIn(e.text))) {
    const argv = splitCommand(cmd);
    const pm = argv?.length ? parsePm(project, argv) : null;
    if (pm?.script && !pm.args.length) for (const p of pm.pkgs) named.set(p.dir, [...(named.get(p.dir) ?? []), pm.script]);
  }
  return { ...project, packages: project.packages.map((p) => ({ ...p, prefer: named.get(p.dir) ?? [] })) };
}

/** The checks of packages that §9 names: what a full run makes anyway. Their packages are checked even when no task owns them. */
export function s9Suites(s9Lines, project = NO_PROJECT) {
  const out = new Map();
  for (const e of s9Entries(s9Lines)) {
    if (e.hand) continue;
    for (const { cmd } of commandsIn(e.text)) {
      for (const s of (isCommand(cmd) && readCommand(project, cmd).suites) || []) {
        const key = `${s.pkg}:${s.kind}`;
        if (!out.has(key)) out.set(key, { cmd, ...s, ids: idsIn(e.text) });
      }
    }
  }
  return [...out.values()];
}

/** The §9 suites that a run with `--packages` leaves out, as NOT RUN checks. */
export function uncoveredSuites(suites, packages) {
  return suites.filter((s) => !packages.includes(s.pkg)).map((s) => ({ cmd: s.cmd, run: null, ids: s.ids, hs: [], expect: null, skip: `${s.pkg} is not in this run's --packages` }));
}

/**
 * The §9 checks besides the package suites (s9Suites — `checks.mjs full` runs those): a `git diff` that must print
 * nothing, another script of package.json, one test file with its own config, and the command of a check-type §10 item
 * (`H21 … check · §9 command` = the §9 line that cites its IDs).
 * Each: { cmd, run, ids, hs, expect, skip } — `run` is what commands.mjs allowed, `skip` says why it is not run. No §9
 * entry is dropped: a manual or stack line, and one without a command the script knows, come with cmd null, their text
 * in `line` and the reason in `skip`. A check-type item that no §9 command backs has cmd null and no `line`.
 */
export function extraChecks(s9Lines, handoff = [], project = NO_PROJECT) {
  const checks = [];
  const add = (cmd, ids, expect, hs = []) => {
    const found = checks.find((c) => c.cmd === cmd);
    if (found) {
      for (const h of hs) if (!found.hs.includes(h)) found.hs.push(h);
      return;
    }
    const read = readCommand(project, cmd);
    checks.push({ cmd, run: read.skip ? null : read, ids, hs: [...hs], expect, skip: read.skip ?? null });
  };
  const covered = (cmd) => isSelf(cmd) || Boolean(readCommand(project, cmd).suites);
  const worth = (cmd) => isCommand(cmd) && !covered(cmd);
  const notRun = (e, skip) => checks.push({ cmd: null, run: null, line: e.text, ids: idsIn(e.text), hs: [], expect: null, skip });
  for (const e of s9Entries(s9Lines)) {
    if (e.hand) {
      if (!e.inherited) notRun(e, e.hand);
      continue;
    }
    const cmds = commandsIn(e.text);
    for (const { cmd, after } of cmds) if (worth(cmd)) add(cmd, idsIn(e.text), expectOf(after));
    // a bullet that only introduces the bullets under it is not a check of its own
    if (!e.nested && !cmds.some(({ cmd }) => isCommand(cmd) || isSelf(cmd))) notRun(e, 'no command the script knows on this line — a note, or a check for a person');
  }
  for (const h of handoff.filter(isCheckItem)) {
    const own = commandsIn(h.text).map((c) => c.cmd).filter(worth);
    for (const cmd of own) add(cmd, h.ids, null, [h.id]);
    const linked = checks.filter((c) => c.cmd && c.ids.some((id) => h.ids.includes(id)));
    for (const c of linked) if (!c.hs.includes(h.id)) c.hs.push(h.id);
    if (!own.length && !linked.length) {
      checks.push({ cmd: null, run: null, ids: h.ids, hs: [h.id], expect: null, skip: `no §9 command cites ${h.ids.join(', ') || 'its IDs'}` });
    }
  }
  return checks;
}

/** §10 planner notes for test-writer: what a `- test-writer …` line says before its first H item. */
export function handoffNotes(sectionLines) {
  return sectionLines
    .filter((l) => /^\s*- test-writer\b/i.test(l))
    .map((l) => l.split(/\*\*H\d+\*\*/)[0].replace(/^\s*- test-writer\b/i, '').replace(/^[\s:—–-]+|[\s:—–-]+$/g, '').replace(/^\((.*)\)$/, '$1').trim())
    .filter(Boolean);
}

/**
 * §4 path aliases: `` `CE/` = `web/src/app/orders/[id]/_components/CartEditor/` `` pairs → Map(alias → path), so
 * that Owns can say `CE/…`. The alias is one folder name with its `/`; both sides end in `/`.
 */
export function pathAliases(sectionLines) {
  const out = new Map();
  for (const m of sectionLines.join('\n').matchAll(/`([^`\s/]+\/)`\s*=\s*`([^`\s]+\/)`/g)) out.set(normPath(m[1]), normPath(m[2]));
  return out;
}

/** An Owns entry with its alias prefix replaced by the aliased path; any other entry unchanged. */
export function expandAlias(entry, aliases) {
  for (const [alias, full] of aliases ?? []) if (entry.startsWith(alias)) return full + entry.slice(alias.length);
  return entry;
}

/** Parse a development plan. */
export function parsePlan(text, planPath = '', found = NO_PROJECT) {
  const lines = splitLines(text);
  const head = lines.slice(0, 8).join('\n');
  const heading = lines.find((l) => l.startsWith('# '))?.slice(2).trim() ?? '';
  const nnn = path.posix.basename(normPath(planPath)).match(/^(\d{3})-/)?.[1] ?? heading.match(/Plan (\d{3})/)?.[1] ?? null;
  const title = heading.replace(/^Plan \d{3}\s*[—–-]+\s*/, '');
  const specLine = lines.find((l) => /^Spec:/.test(l)) ?? '';
  const sections = sectionsOf(text);
  const sec = (n) => sections.get(n)?.lines ?? [];
  const s9 = sec(9).join('\n');
  const handoff = parseHandoff(sec(10));
  const aliases = pathAliases(sec(4));
  const tasks = parseTasks(sec(8));
  for (const t of tasks) t.owns = t.owns.map((o) => expandAlias(o, aliases));
  const project = preferNamedScripts(found, sec(9));
  const checks = extraChecks(sec(9), handoff, project);
  return {
    project,
    nnn,
    title,
    status: head.match(/^Status:\s*([A-Za-z-]+)/m)?.[1] ?? null,
    mode: head.match(/Mode:\s*(multi-agent|single-agent)/)?.[1] ?? null,
    specId: specLine.match(/SPEC-[A-Za-z0-9-]+/)?.[0] ?? null,
    specLink: {
      text: specLine.match(/Path:\s*\[([^\]]+)\]/)?.[1] ?? specLine.match(/Path:\s*`([^`]+)`/)?.[1] ?? null,
      href: specLine.match(/Path:\s*\[[^\]]*\]\(([^)\s]+)\)/)?.[1] ?? null,
    },
    specStatusAtPlanning: specLine.match(/Spec status at planning:\s*([A-Za-z-]+)/)?.[1] ?? null,
    sections,
    pathAliases: aliases,
    tasks,
    handoff,
    handoffNotes: handoffNotes(sec(10)),
    decisions: parseDecisions(sec(12)),
    contracts: sec(6).join('\n').trim(),
    s9: {
      text: s9.trim(),
      it: checks.some((c) => c.run?.integration),
      manual: sec(9).filter((l) => /manual/i.test(l) || STACK_RE.test(l)).length,
      stack: stackChecks(sec(9)),
      suites: s9Suites(sec(9), project),
      checks,
    },
  };
}

/**
 * Where the spec of a plan may live, best guess first: the header link's href resolved against the
 * plan's folder, then the link text read as a repo-relative path. The CLI takes the first that exists.
 */
export function specCandidates(planRel, specLink) {
  const out = [];
  const { href, text } = specLink ?? {};
  if (href && !/^[a-z]+:/i.test(href)) out.push(path.posix.normalize(path.posix.join(path.posix.dirname(normPath(planRel)), normPath(href))));
  if (text) out.push(path.posix.normalize(normPath(text)));
  return [...new Set(out)].filter((p) => p && !p.startsWith('..'));
}

/** Parse a spec: status, ID, open markers and every item with an ID. */
export function parseSpec(text) {
  const clean = String(text ?? '').replace(/\r/g, '');
  const lines = clean.split('\n');
  const items = new Map();
  let trace = false; // the *Traceability* table lists the IDs again: its `| C-1 | …` row is not a field of the contract
  for (let i = 0; i < lines.length; i++) {
    if (/^## /.test(lines[i])) trace = /^## (?:\d+\.\s*)?Traceability\b/i.test(lines[i]);
    const b = lines[i].match(/^- \*\*((AC|NFR|EC|U)-\d+)\*\*/);
    if (b) {
      // An item runs to the next unindented line: a bullet of its level, a heading, a paragraph between items.
      // A blank line does not end it — *Verify:*, a table or a paragraph may follow a nested list after one.
      const block = [lines[i]];
      for (let j = i + 1; j < lines.length && !/^\S/.test(lines[j]); j++) block.push(lines[j]);
      while (!block[block.length - 1].trim()) block.pop();
      items.set(b[1], { id: b[1], kind: b[2], text: block.join('\n') });
      continue;
    }
    const c = !trace && lines[i].match(/^\|\s*(C-\d+)\s*\|/);
    if (c) {
      let it = items.get(c[1]);
      if (!it) {
        let s = i;
        while (s > 0 && lines[s - 1].trimStart().startsWith('|')) s--;
        const header = lines.slice(s, Math.min(s + 2, i)).filter((r) => !/^\|\s*C-\d+\s*\|/.test(r));
        it = { id: c[1], kind: 'C', header, rows: [] };
        items.set(c[1], it);
      }
      it.rows.push(lines[i]);
    }
  }
  for (const it of items.values()) {
    if (it.kind === 'C') it.text = [...it.header, ...it.rows].join('\n');
    it.links = it.kind === 'EC' ? idsIn(it.text.split('→').slice(1).join('→')).filter((id) => /^(AC|NFR)-/.test(id)) : [];
  }
  return {
    status: clean.match(/^Status:\s*([A-Za-z-]+)/m)?.[1] ?? null,
    specId: clean.match(/^Spec ID:\s*(SPEC-[A-Za-z0-9-]+)/m)?.[1] ?? null,
    clarifications: lines.flatMap((l, i) => (l.includes('[NEEDS CLARIFICATION') ? [{ line: i + 1, text: l.trim() }] : [])),
    items,
  };
}

/** Verbatim spec text for the IDs, plus every edge case that maps to one of the ACs or NFRs. */
export function specText(spec, ids) {
  const want = [...new Set(ids)].filter((id) => !/^H\d+$/.test(id));
  for (const it of spec.items.values()) {
    if (it.kind === 'EC' && it.links.some((l) => want.includes(l)) && !want.includes(it.id)) want.push(it.id);
  }
  want.sort(byId);
  const found = want.filter((id) => spec.items.has(id));
  const missing = want.filter((id) => !spec.items.has(id));
  const out = found.map((id) => spec.items.get(id).text);
  if (missing.length) out.push(`(not in the spec: ${missing.join(', ')})`);
  return out.join('\n') || '(no spec items cited)';
}

const headerLines = (plan, meta, spec) => [
  `Plan: ${meta.planPath} · Status: ${plan.status ?? 'missing'} · Mode: ${plan.mode ?? 'missing'}`,
  `Spec: ${plan.specId ?? 'none'} · ${meta.specPath ?? 'not found'} · Status: ${spec?.status ?? 'missing'}`,
];

/** Copied reference files of the skills (refs.mjs): an agent may read them without a permission prompt. */
const refLines = (meta) => (meta.refs?.length ? [`References of the skills: ${meta.refs.map((r) => `\`${r}\``).join(', ')}`] : []);

const decisionLines = (ds) => (ds.length ? ds.map((d) => d.text) : ['none']);

/** Implementer slice: the plan header, the tasks verbatim, the spec text they cite, plan §6, §12 decisions. */
export function sliceTasks(plan, spec, taskIds, meta = {}) {
  const tasks = taskIds.map((id) => plan.tasks.find((t) => t.id === id) ?? null);
  const unknown = taskIds.filter((_, i) => !tasks[i]);
  if (unknown.length) throw new Error(`no such task in §8: ${unknown.join(', ')}`);
  const ids = tasks.flatMap((t) => t.ids);
  return [
    `# Slice — Plan ${plan.nnn ?? '?'} · ${taskIds.join(', ')}`,
    ...headerLines(plan, meta, spec),
    ...refLines(meta),
    '',
    '## Tasks (plan §8, verbatim)',
    ...tasks.map((t) => t.text),
    '',
    '## Plan §12 — decisions for these tasks (verbatim): the user\'s answers, they settle how to build it',
    ...decisionLines(decisionsFor(plan.decisions ?? [], taskIds)),
    '',
    '## Spec text for the IDs these tasks cite (verbatim)',
    specText(spec, ids),
    '',
    '## Plan §6 — Contracts & data (verbatim)',
    plan.contracts || 'none',
  ].join('\n');
}

// ------------------------------------------------------------------------------------ packages of a plan

const literalPrefix = (e) => normPath(e).split('*')[0];
const isDocs = (p) => isDoc(p) || /^docs(\/|$)/.test(p);

/** Packages an Owns entry touches: the nearest one, and those inside a folder or a glob that spans several. */
function packagesOfEntry(entry, project) {
  const prefix = literalPrefix(entry);
  if (!prefix ? !entry.includes('*') : isDocs(prefix)) return [];
  const spans = entry.includes('*') || entry.endsWith('/');
  const inside = spans ? project.packages.filter((p) => p.dir !== '.' && p.dir.startsWith(prefix)).map((p) => p.dir) : [];
  const near = packageAt(project, prefix.replace(/\/$/, '') || '.')?.dir;
  return near === undefined || (inside.length && near === '.') ? inside : [near, ...inside];
}

const inOrder = (project, dirs) => project.packages.map((p) => p.dir).filter((d) => dirs.has(d));

/** Packages whose code a set of tasks owns: the sides test-writer works on. */
export function ownPackages(tasks, project) {
  return inOrder(project, new Set(tasks.flatMap((t) => t.owns.flatMap((e) => packagesOfEntry(e, project)))));
}

/** Packages whose checks the paths trigger: their own and those that depend on them in the workspace. */
export function packagesOf(paths, project) {
  const own = [...new Set(paths.flatMap((p) => packagesOfEntry(p, project)))];
  return inOrder(project, new Set([...own, ...dependentsOf(project, own)]));
}

/** The packages a run checks: those the tasks' Owns trigger and those whose checks §9 names. */
export function planPackages(plan) {
  return inOrder(plan.project, new Set([...packagesOf(plan.tasks.flatMap((t) => t.owns), plan.project), ...plan.s9.suites.map((s) => s.pkg)]));
}

/** Files that belong to no package: no check is known for them. */
export function outsidePackages(plan) {
  if (!plan.project.packages[0].manifest) return [];
  return [...new Set(plan.tasks.flatMap((t) => t.owns).filter((o) => !isDocs(literalPrefix(o)) && !packagesOfEntry(o, plan.project).length))];
}

/** Where the test-writer of a side may write, in words. */
export const testPathsOf = (side) => (side === '.' ? TEST_PATHS_TEXT : `${side}/ (${TEST_PATHS_TEXT})`);

const names = (text, p) => [p.dir, p.name].filter((n) => n && n !== '.').some((n) => new RegExp(`(^|[\\s\`(\\[])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s\`)\\],;:/])`).test(text));

/**
 * Sides of one §10 item, a side being a package: the packages its text names, else those of the tasks that cite its
 * IDs, else every package the plan's tasks own.
 */
export function itemSides(h, tasks, project = NO_PROJECT) {
  const named = project.packages.filter((p) => names(h.text, p)).map((p) => p.dir);
  if (named.length) return named;
  const own = ownPackages(tasks.filter((t) => t.ids.some((id) => h.ids.includes(id))), project);
  if (own.length) return own;
  const all = ownPackages(tasks, project);
  return all.length ? all : [project.packages[0].dir];
}

/** §10 items per side (`{ 'packages/api': ['H1', …] }`); a side with no item is left out. */
export function handoffSides(plan) {
  const out = {};
  for (const h of plan.handoff) for (const s of itemSides(h, plan.tasks, plan.project)) (out[s] ??= []).push(h.id);
  return Object.fromEntries(inOrder(plan.project, new Set(Object.keys(out))).map((s) => [s, out[s]]));
}

/** Test-writers that run at the same time: one per side, at most two in a wave. */
export function testWaves(sides) {
  const list = Object.keys(sides);
  return Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => list.slice(2 * i, 2 * i + 2));
}

/** A side given on the command line, by folder or by package name. */
export function sideOf(plan, ref) {
  const found = findPackages(plan.project, ref);
  if (found.length !== 1) throw new Error(`unknown side '${ref}' (known: ${plan.project.packages.map((p) => p.dir).join(', ')})`);
  return found[0].dir;
}

/**
 * test-writer slice: the §10 items, the planner's test-writer notes, §12 decisions, the spec text the
 * items cite plus every C-n, and where the code is. With `side`, only that side's items and Owns.
 */
export function sliceHandoff(plan, spec, meta = {}, { side: ref = null } = {}) {
  const side = ref === null ? null : sideOf(plan, ref);
  const sidesOf = new Map(plan.handoff.map((h) => [h.id, itemSides(h, plan.tasks, plan.project)]));
  const items = side ? plan.handoff.filter((h) => sidesOf.get(h.id).includes(side)) : plan.handoff;
  const contracts = [...spec.items.values()].filter((i) => i.kind === 'C').map((i) => i.id);
  const ids = [...items.flatMap((h) => h.ids), ...contracts];
  const owns = (t) => (side ? t.owns.filter((o) => packagesOfEntry(o, plan.project).includes(side)) : t.owns);
  const others = Object.keys(handoffSides(plan)).filter((s) => s !== side);
  return [
    `# Handoff slice — Plan ${plan.nnn ?? '?'} (test-writer${side ? ` · ${side}` : ''})`,
    ...headerLines(plan, meta, spec),
    ...refLines(meta),
    ...(side
      ? [`Your side: ${side} — test files only in ${testPathsOf(side)}. Other sides: ${others.join(', ') || 'none'}. An item marked (several sides) is in each of their slices: test only this side's part.`]
      : [`Test files only in ${testPathsOf('.')}.`]),
    '',
    '## Test-writer items (plan §10, verbatim)',
    ...(plan.handoffNotes ?? []).map((n) => `Note: ${n}`),
    ...(items.length ? items.map((h) => `- ${handoffLine(h)}${side && sidesOf.get(h.id).length > 1 ? ' (several sides)' : ''}`) : ['none']),
    '',
    '## Plan §12 — decisions (verbatim): the user\'s reading of the plan and spec — expected values follow them',
    ...decisionLines(plan.decisions ?? []),
    '',
    '## Spec text for the cited IDs and every contract (verbatim)',
    specText(spec, ids),
    '',
    `## Code under test (Owns per task${side ? `, ${side}` : ''})`,
    ...plan.tasks.filter((t) => owns(t).length || !side).map((t) => `- ${t.id}: ${owns(t).map((o) => `\`${o}\``).join(', ') || '—'}`),
  ].join('\n');
}

export function sliceIds(spec, ids) {
  return specText(spec, ids);
}

// ------------------------------------------------------------------------------------ owned paths

/** Does an Owns entry cover the path? A file, a folder (with or without a trailing `/`) or a glob. */
export function ownsMatch(p, entry) {
  const f = normPath(p);
  const e = normPath(entry);
  if (!e) return false;
  if (e.includes('*')) return globToRegExp(e).test(f);
  if (e.endsWith('/')) return f.startsWith(e);
  return f === e || f.startsWith(`${e}/`);
}

/** Changed paths a set of tasks owns; a task that runs a migration generator also owns the migrations it writes. */
export function ownedBy(changed, tasks) {
  return changed.filter((p) => tasks.some((t) => t.owns.some((e) => ownsMatch(p, e)) || (t.generatesMigrations && isMigration(normPath(p)))));
}

/**
 * Changed paths that no task explains: not owned, not generated by a named command, not a test path. With `allowTests`
 * (the check after test-writer) a test path is fine, and so is an INSIGHTS.md that existed before the run (`logs`).
 */
export function untraced(changed, tasks, { exclude = [], allowTests = false, logs = [] } = {}) {
  const skip = new Set(exclude.map(normPath));
  return changed
    .map(normPath)
    .filter((p) => !skip.has(p) && !p.startsWith('.run-plan/'))
    .filter((p) => ownedBy([p], tasks).length === 0)
    .filter((p) => !(allowTests && (isTestPath(p) || (isInsightsLog(p) && logs.includes(p)))));
}

/**
 * Can the Implementer groups run in parallel? Their Owns must not overlap (literal prefixes compared
 * both ways — conservative: a false overlap only costs parallelism) and no task may depend on a task of
 * another group.
 */
export function groupsDisjoint(tasks) {
  const conflicts = [];
  const groupOf = new Map(tasks.map((t) => [t.id, t.group]));
  const groups = [...new Set(tasks.map((t) => t.group))];
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const a = tasks.filter((t) => t.group === groups[i]);
      const b = tasks.filter((t) => t.group === groups[j]);
      for (const ta of a) for (const tb of b) for (const ea of ta.owns) for (const eb of tb.owns) {
        const pa = literalPrefix(ea);
        const pb = literalPrefix(eb);
        if (pa.startsWith(pb) || pb.startsWith(pa)) conflicts.push(`Owns overlap: ${ta.id} \`${ea}\` (${groups[i]}) ↔ ${tb.id} \`${eb}\` (${groups[j]})`);
      }
    }
  }
  for (const t of tasks) {
    for (const d of t.dependsOn) {
      if (groupOf.has(d) && groupOf.get(d) !== t.group) conflicts.push(`${t.id} (${t.group}) depends on ${d} (${groupOf.get(d)})`);
    }
  }
  return { ok: conflicts.length === 0, conflicts };
}

// ------------------------------------------------------------------------------------ preflight

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** What each package of the plan offers: a short text per kind, its runner and how many test files it has. */
function packageChecks(plan, dirs) {
  const { project } = plan;
  return dirs.map((dir) => {
    const pkg = project.packages.find((p) => p.dir === dir);
    const parts = KINDS.flatMap((kind) => {
      const by = providerOf(project, pkg, kind);
      const check = checkOf(project, by, kind);
      if (!check) return [];
      const text = check.state === 'ok' ? describeCheck(by, check) : `${check.state} (${clip(check.reason.replace(/;.*$/, ''), 70)})`;
      return [`${kind}: ${text}${by !== pkg ? ' [root]' : ''}`];
    });
    const test = checkOf(project, providerOf(project, pkg, 'test'), 'test');
    const runner = test.state === 'NOT FOUND' ? null : (test.tool ?? test.runner ?? 'unknown runner');
    const usable = test.state === 'ok' || Boolean(test.setup);
    return { dir, pm: pkg.pm, text: parts.join(' · '), runner, usable, reason: test.reason ?? '', setup: Boolean(test.setup), testFiles: test.runner === 'other' && test.testFiles ? test.testFiles : testFilesOf(project, pkg).length };
  });
}

/**
 * The gate before a run. result: OK | BLOCKED | DECISION (the user decides; `decisions` holds the questions).
 * `dirty` excludes the plan and its spec, which the user may have just approved. `tests` is the user's answer about a
 * package without tests: `write` (test-writer adds the first ones), `off`, or null when nobody asked yet.
 */
export function preflightReport({ plan, spec, specPath = null, dirty = [], modeFlag = null, acceptDirty = false, tests = null }) {
  const blockers = [];
  const warnings = [];
  if (plan.status !== 'approved') blockers.push(`plan Status is '${plan.status ?? 'missing'}' — the user approves the plan first`);
  if (!plan.specId) {
    blockers.push('the plan header names no spec — run-plan needs an approved spec with AC IDs');
  } else if (!spec) {
    blockers.push(`spec not found at the plan header's Path (${specPath ?? 'no Path'})`);
  } else {
    if (spec.status !== 'approved') blockers.push(`spec Status is '${spec.status ?? 'missing'}' — the decision goes back to the user`);
    if (spec.clarifications.length) {
      blockers.push(`spec has ${spec.clarifications.length} open [NEEDS CLARIFICATION] (line ${spec.clarifications.map((c) => c.line).join(', ')})`);
    }
    if (spec.specId && spec.specId !== plan.specId) blockers.push(`spec ID ${spec.specId} does not match the plan header's ${plan.specId}`);
  }
  if (!plan.tasks.length) blockers.push('no tasks (#### Tn) in §8');
  for (const t of plan.tasks) {
    if (!t.owns.length) blockers.push(`${t.id} has no Owns paths`);
    if (!t.hasAcceptance) warnings.push(`${t.id} has no Acceptance`);
    if (!t.verify.length) warnings.push(`${t.id} has no Verify command`);
    if (!t.ids.length) warnings.push(`${t.id} cites no AC, NFR, C or U`);
    if (t.stack) warnings.push(`${t.id} Verify/Acceptance needs the running application — such checks belong in §9 as manual (stack)`);
    if (spec) for (const id of t.ids) if (!spec.items.has(id)) warnings.push(`${t.id} cites ${id}, which the spec does not have`);
  }

  const letters = [...new Set(plan.tasks.map((t) => t.group).filter(Boolean))];
  const ungrouped = plan.tasks.filter((t) => !t.group).map((t) => t.id);
  let reason = '';
  if (modeFlag === 'single') reason = 'mode=single';
  else if (plan.mode !== 'multi-agent') reason = `plan Mode is ${plan.mode ?? 'missing'}`;
  else if (letters.length < 2) reason = 'fewer than two Implementer groups in §8';
  else if (ungrouped.length) reason = `tasks outside an Implementer group: ${ungrouped.join(', ')}`;
  else {
    const d = groupsDisjoint(plan.tasks);
    if (!d.ok) reason = d.conflicts.join('; ');
  }
  const parallel = reason === '';
  const run = parallel
    ? Object.fromEntries(letters.map((g) => [g, plan.tasks.filter((t) => t.group === g).map((t) => t.id)]))
    : { single: plan.tasks.map((t) => t.id) };

  const packages = planPackages(plan);
  const checks = packageChecks(plan, packages);
  const own = checks.filter((c) => ownPackages(plan.tasks, plan.project).includes(c.dir));
  const untested = own.filter((c) => c.runner && c.usable && !c.testFiles);
  const runnerless = own.filter((c) => !c.runner);
  if (!plan.project.packages[0].manifest) warnings.push('no package.json in this project: typecheck, lint and tests are NOT FOUND');
  else if (runnerless.length && tests !== 'off') warnings.push(`no test runner in ${runnerless.map((c) => c.dir).join(', ')}: test-writer can only return BLOCKED there`);
  for (const c of own.filter((x) => x.runner && !x.usable)) warnings.push(`the tests of ${c.dir} cannot run: ${c.reason}`);
  const outside = outsidePackages(plan);
  if (outside.length) warnings.push(`no package.json above ${outside.slice(0, 3).join(', ')}: no checks are known for these files`);
  if (checks.some((c) => c.setup)) warnings.push(`a test runner is not installed in ${checks.filter((c) => c.setup).map((c) => c.dir).join(', ')}: install the dependencies first, this script never does`);

  const decisions = [];
  if (dirty.length && !acceptDirty) decisions.push('the working tree has other changes: stop, or go on with --accept-dirty and count them as there before the run');
  if (untested.length && tests === null) {
    decisions.push(`no tests yet in ${untested.map((c) => `${c.dir} (${c.runner})`).join(', ')}: let test-writer add the first ones (--tests write), run without tests (--tests off), or stop`);
  }

  const cited = new Set(plan.tasks.flatMap((t) => t.ids));
  const specIds = spec ? [...spec.items.values()].filter((i) => i.kind !== 'EC').map((i) => i.id).sort(byId) : [];
  const result = blockers.length ? 'BLOCKED' : decisions.length ? 'DECISION' : 'OK';
  const testSides = handoffSides(plan);
  return {
    result,
    blockers,
    decisions,
    warnings,
    parallel,
    reason,
    run,
    specIds,
    notCited: specIds.filter((id) => !cited.has(id)),
    packages,
    checks,
    tests: { mode: tests ?? 'on', packages: Object.fromEntries(checks.map((c) => [c.dir, { runner: c.runner, files: c.testFiles }])) },
    it: plan.s9.it,
    manual: plan.s9.manual,
    stack: plan.s9.stack ?? [],
    testSides,
    testWaves: testWaves(testSides),
    dirty,
  };
}

/** The `tests` line: one test-writer, or one per package, at most two at a time. */
function testsLine(r, handoffCount) {
  const sides = Object.entries(r.testSides ?? {});
  if (r.tests?.mode === 'off') return 'off: no test-writer in this run';
  if (!handoffCount) return 'no §10 test-writer items';
  if (sides.length < 2) return `1 test-writer: ${handoffCount} H (${sides[0]?.[0] ?? '—'})`;
  const counts = new Map();
  for (const [, hs] of sides) for (const h of hs) counts.set(h, (counts.get(h) ?? 0) + 1);
  const several = [...counts.values()].filter((n) => n > 1).length;
  const waves = r.testWaves.map((w) => w.map((s) => `${s} ${r.testSides[s].length} H`).join(' ∥ ')).join(' → ');
  return `${sides.length} test-writers: ${waves} (${several} in several)`;
}

/** The `stack` line: the §9 checks that need the running stack, so the user can start it before the run. */
function stackLine(stack) {
  if (!stack.length) return 'none — no §9 check needs the running application';
  const shown = stack.slice(0, 2).map((s) => clip(s, 60)).join(' · ');
  return `${stack.length} manual check${stack.length === 1 ? '' : 's'} need the running application (start it yourself, as the project describes): ${shown}${stack.length > 2 ? ` · +${stack.length - 2} more` : ''}`;
}

/** Console lines for a preflight report (about 20 at most). */
export function formatPreflight(r, { plan, spec, planPath, specPath, stateNote = '', refsNote = '' }) {
  const count = (k) => r.specIds.filter((id) => id.startsWith(`${k}-`)).length;
  const ec = spec ? [...spec.items.values()].filter((i) => i.kind === 'EC').length : 0;
  const runLine = r.parallel
    ? `parallel: ${Object.entries(r.run).map(([g, ids]) => `${g} [${ids.join(', ')}]`).join(' ∥ ')}`
    : `sequential: ${r.run.single.join(' → ')}${r.reason ? ` (${r.reason})` : ''}`;
  const out = [
    `run-plan preflight · Plan ${plan.nnn ?? '?'} — ${plan.title}`,
    `plan    ${planPath} · Status ${plan.status ?? 'missing'} · Mode ${plan.mode ?? 'missing'}`,
    `spec    ${specPath ?? 'not found'} · ${plan.specId ?? 'no Spec ID'} · Status ${spec?.status ?? '—'} · [NEEDS CLARIFICATION] ${spec?.clarifications.length ?? '—'}`,
    `ids     AC ${count('AC')} · NFR ${count('NFR')} · C ${count('C')} · U ${count('U')} · EC ${ec} — not cited by any task: ${r.notCited.join(', ') || 'none'}`,
    `tasks   ${plan.tasks.map((t) => `${t.id}${t.group ? ` (${t.group})` : ''}`).join(' · ') || 'none'} · packages ${r.packages.join(', ') || 'none'}`,
    `run     ${runLine}`,
    ...r.checks.slice(0, 3).map((c) => clip(`checks  ${c.dir} (${c.pm}) ${c.text}${c.runner ? ` · ${c.testFiles} test file${c.testFiles === 1 ? '' : 's'}` : ''}`, 400)),
    ...(r.checks.length > 3 ? [`checks  … +${r.checks.length - 3} more packages`] : []),
    `§9      integration tests: ${r.it ? 'yes' : 'no'} · manual checks: ${r.manual}`,
    `stack   ${stackLine(r.stack ?? [])}`,
    `tests   ${testsLine(r, plan.handoff.length)}`,
    `tree    ${r.dirty.length ? `dirty (${r.dirty.length}): ${r.dirty.slice(0, 6).join(', ')}${r.dirty.length > 6 ? ', …' : ''}` : 'clean'} (plan and spec not counted)`,
    ...(refsNote ? [`refs    ${refsNote}`] : []),
  ];
  for (const w of r.warnings.slice(0, 3)) out.push(`warn    ${w}`);
  if (r.warnings.length > 3) out.push(`warn    … +${r.warnings.length - 3} more`);
  for (const b of r.blockers) out.push(`block   ${b}`);
  if (r.result === 'DECISION') for (const d of r.decisions) out.push(`decide  ${d}`);
  const verdict = {
    OK: `OK${stateNote ? ` — ${stateNote}` : ''}`,
    BLOCKED: 'BLOCKED — nothing runs; the reasons above go to the user',
    DECISION: 'NEEDS DECISION — ask the user about the lines above, then run preflight again with the flags they chose, or stop',
  }[r.result];
  out.push(`result  ${verdict}`);
  return out;
}
