// Results of the checks: tool output → failures, NEW or OLD against the baseline, compact lines. Pure functions: no
// files, no processes. checks.mjs writes the logs with these functions and workflow-retro reads them back with the same
// ones, so the two cannot disagree about a file name or a failure key.
//
// Failures are keyed without line numbers, so a baseline survives code moving around:
//   test       `<file relative to the package> › <full test name>`   (Vitest and Jest)
//   typecheck  `<file>: TS<code> <message>`
//   anything else gives only an exit code: `<kind>: exit code`

const ANSI = /\x1b\[[0-9;]*m/g;

/** First non-empty line, ANSI colours stripped, capped at `max` characters. */
export function firstLine(s, max = 160) {
  const line = String(s ?? '').replace(ANSI, '').split(/\r?\n/).map((x) => x.trim()).find(Boolean) ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** `file` relative to `dir` with `/` separators (case-insensitive prefix, as on NTFS). */
export function relTo(file, dir) {
  const f = String(file ?? '').replace(/\\/g, '/');
  const d = `${String(dir ?? '').replace(/\\/g, '/').replace(/\/$/, '')}/`;
  return d !== '/' && f.toLowerCase().startsWith(d.toLowerCase()) ? f.slice(d.length) : f;
}

/** JSON report of Vitest or Jest → counts and failures (a file that fails outside a test — import error, failing hook — counts as one). */
export function parseTestJson(report, pkgDir = '') {
  const failures = [];
  for (const file of report?.testResults ?? []) {
    const f = relTo(file.name, pkgDir);
    const failed = (file.assertionResults ?? []).filter((a) => a.status === 'failed');
    for (const a of failed) {
      const name = a.fullName || [...(a.ancestorTitles ?? []), a.title].filter(Boolean).join(' ');
      failures.push({ key: `${f} › ${name}`, where: f, message: firstLine(a.failureMessages?.[0]) });
    }
    if (file.status === 'failed' && failed.length === 0) {
      failures.push({ key: `${f} › (file failed outside a test)`, where: f, message: firstLine(file.message) });
    }
  }
  return {
    files: report?.testResults?.length ?? 0,
    passed: report?.numPassedTests ?? 0,
    failed: failures.length,
    skipped: (report?.numPendingTests ?? 0) + (report?.numTodoTests ?? 0),
    failures,
  };
}

/** `tsc --noEmit` output → one entry per error line. */
export function parseTsc(text) {
  const errors = [];
  for (const raw of String(text ?? '').replace(ANSI, '').split(/\r?\n/)) {
    const m = raw.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/) ?? raw.match(/^(.+?):(\d+):(\d+) - error (TS\d+): (.*)$/);
    if (m) {
      const file = m[1].trim().replace(/\\/g, '/');
      const message = `${m[4]} ${m[5].trim()}`;
      errors.push({ key: `${file}: ${message}`, where: `${file}:${m[2]}`, message });
      continue;
    }
    const g = raw.match(/^\s*error (TS\d+): (.*)$/);
    if (g) {
      const message = `${g[1]} ${g[2].trim()}`;
      errors.push({ key: message, where: '', message });
    }
  }
  return errors;
}

/**
 * The failures of one check: `report` is the JSON of Vitest or Jest when there is one, `output` the text of the run.
 * A run that failed without naming a failure is one failure, never a pass.
 */
export function failuresOf({ kind, exit, output = '', report = null, pkgDir = '' }) {
  if (kind === 'typecheck') {
    const errors = parseTsc(output);
    if (errors.length || exit === 0) return errors;
    return [{ key: 'typecheck: exit code', where: '', message: `exit ${exit}, no TypeScript error lines` }];
  }
  if (report) {
    const { failures } = parseTestJson(report, pkgDir);
    if (failures.length || exit === 0) return failures;
    return [{ key: 'test: the run failed outside the tests', where: '', message: `exit ${exit}` }];
  }
  return exit === 0 ? [] : [{ key: `${kind}: exit code`, where: '', message: `exit ${exit}` }];
}

// ------------------------------------------------------------------------------------------ log files

/** Name of a package inside file names: `packages/api` → `packages+api`, the root → `_root`. */
export const pkgSlug = (dir) => (dir === '.' ? '_root' : dir.replace(/\//g, '+').replace(/[^\w.+-]/g, '_'));

/** `<UTC time>-<package>-<kind>.log`, and `.json` next to it for the report of Vitest or Jest. */
export const logName = ({ tag, pkg, kind, ext = 'log' }) => `${tag}-${pkgSlug(pkg)}-${kind}.${ext}`;

export function parseLogName(name) {
  const m = /^(\d{4}-\d{2}-\d{2}T[\d-]+Z)-(.+)-(typecheck|lint|format|test)\.(log|json)$/.exec(name);
  return m && { tag: m[1], slug: m[2], kind: m[3], ext: m[4] };
}

/** A log starts with the command and its exit code; the output of the tool follows. */
export const logText = ({ label, exit, output }) => `$ ${label}\nexit ${exit}\n${output}`;

export function parseLog(text) {
  const m = /^\$ ([^\n]*)\nexit (-?\d+)\n([\s\S]*)$/.exec(String(text ?? '').replace(/\r/g, ''));
  return m ? { label: m[1], exit: Number(m[2]), output: m[3] } : null;
}

// ------------------------------------------------------------------------------------------ NEW and OLD

/** NEW = not in the baseline, OLD = in it. Without a baseline every failure is unclassified. */
export function classify(failures, baselineKeys) {
  if (!baselineKeys) return { NEW: [], OLD: [], unclassified: [...failures] };
  const base = new Set(baselineKeys);
  return {
    NEW: failures.filter((f) => !base.has(f.key)),
    OLD: failures.filter((f) => base.has(f.key)),
    unclassified: [],
  };
}

const cap = (s, max = 220) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * One head line per check, then up to `max` NEW (or unclassified) failures. A check that did not run (`state` NOT FOUND,
 * NOT RUN, BROKEN or NO TESTS) is its state with the reason. Files the check itself changed are always listed.
 */
export function formatCheck({ pkg, kind, state = 'RAN', exit, summary, reason = '', offer = '', cls = { NEW: [], OLD: [], unclassified: [] }, changed = [], log = '' }, max = 5) {
  const head = `${pkg.padEnd(13)} ${kind.padEnd(9)}`;
  const n = cls.NEW.length;
  const o = cls.OLD.length;
  const u = cls.unclassified.length;
  const tag = u ? `${u} unclassified — no baseline` : n || o ? `${n} NEW · ${o} OLD` : '';
  const out = [state === 'RAN' ? `${head} exit ${exit} · ${summary}${tag ? ` (${tag})` : ''}` : `${head} ${state} — ${reason}${n ? ' (NEW: it ran in the baseline)' : ''}`];
  if (offer) out.push(`  read-only variant: ${offer}`);
  if (changed.length) out.push(cap(`  FAIL the check changed ${changed.length} file${changed.length === 1 ? '' : 's'}: ${changed.join(', ')}`));
  if (state !== 'RAN') return out;
  const show = [...cls.NEW.map((f) => ['NEW', f]), ...cls.unclassified.map((f) => ['FAIL', f])];
  for (const [label, f] of show.slice(0, max)) {
    const what = kind === 'typecheck' ? `${f.where ? `${f.where} ` : ''}${f.message}` : `${f.key}${f.message ? ` — ${f.message}` : ''}`;
    out.push(cap(`  ${label.padEnd(4)} ${what}`));
  }
  if (show.length > max) out.push(`  … +${show.length - max} more${log ? ` — ${log}` : ''}`);
  return out;
}

// ------------------------------------------------------------------------------------------ §9 checks

/** Output of a package script without the lines the package manager itself prints around it. */
export function scriptOutput(text) {
  return String(text ?? '').replace(/\r/g, '').replace(/^\n?(?:> [^\n]*\n)+\n?/, '').replace(/^yarn run v[^\n]*\n(?:\$ [^\n]*\n)?/, '').replace(/(?:^|\n)Done in [\d.]+m?s\.?\n?$/, '\n');
}

/**
 * The outcome of one §9 check (see commands.mjs) against what the plan expects of it. PASS / FAIL when the plan states
 * an expectation (`prints nothing`, `0 errors, ≤ 20 warnings`); INFO when it states none and the command exited 0 (the
 * output is shown, the verifier judges it); FAIL on a non-zero exit.
 */
export function judgeCheck(expect, { exit, stdout = '', stderr = '' }) {
  const out = String(stdout).replace(ANSI, '').trim();
  const err = String(stderr).replace(ANSI, '').trim();
  const lines = out ? out.split(/\r?\n/).length : 0;
  if (expect?.kind === 'empty') {
    if (exit === 0 && !out) return { verdict: 'PASS', detail: 'printed nothing' };
    return { verdict: 'FAIL', detail: out ? `${lines} output line${lines === 1 ? '' : 's'}, first: ${firstLine(out, 100)}` : `exit ${exit}: ${firstLine(err, 100)}` };
  }
  if (expect?.kind === 'violations') {
    const m = `${out}\n${err}`.match(/\((\d+) errors?, (\d+) warnings?\)/);
    const none = /no dependency violations/i.test(out);
    if (!m && !none && exit === 0) return { verdict: 'INFO', detail: 'exit 0, but the output has no summary of errors and warnings' };
    if (!m && !none) return { verdict: 'FAIL', detail: `no violations summary in the output (exit ${exit}): ${firstLine(err || out, 100)}` };
    const [errors, warnings] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
    const ok = errors <= expect.errors && (expect.warnings == null || warnings <= expect.warnings);
    const limit = `allowed ≤ ${expect.errors} errors${expect.warnings == null ? '' : `, ≤ ${expect.warnings} warnings`}`;
    return { verdict: ok ? 'PASS' : 'FAIL', detail: `${errors} errors, ${warnings} warnings (${limit})` };
  }
  if (exit !== 0) return { verdict: 'FAIL', detail: `exit ${exit}: ${firstLine(err || out, 100)}` };
  return { verdict: 'INFO', detail: out ? `${lines} output line${lines === 1 ? '' : 's'}, first: ${firstLine(out, 100)}` : 'no output' };
}

/** One line per §9 check: `§9 check PASS  H21 NFR-8 · <command> — <detail>`; NOT RUN says why. */
export function formatExtra({ cmd, line = null, hs = [], ids = [], verdict, detail }) {
  const who = [...hs, ...ids.filter((id) => !/^H\d+$/.test(id))].join(' ') || '—';
  const what = cmd ?? line ?? 'no command'; // a §9 line without a command of its own shows its text
  const shown = what.length > 90 ? `${what.slice(0, 89)}…` : what;
  return cap(`§9 check ${verdict.padEnd(7)} ${who} · ${shown} — ${detail}`, 320);
}

/** Two `{ path: hash }` snapshots → what changed between them (`removed` = reverted or deleted). */
export function diffSnapshots(prev, cur) {
  const changed = [];
  const added = [];
  const removed = [];
  for (const [p, h] of Object.entries(cur)) {
    if (!(p in prev)) added.push(p);
    else if (prev[p] !== h) changed.push(p);
  }
  for (const p of Object.keys(prev)) if (!(p in cur)) removed.push(p);
  return { changed: changed.sort(), added: added.sort(), removed: removed.sort() };
}
