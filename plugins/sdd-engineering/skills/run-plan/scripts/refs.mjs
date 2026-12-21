// Reference files of skills for the agents of a run. An agent cannot read a plugin folder without a permission prompt,
// so preflight copies the files the plan needs into `.run-plan/<NNN>/refs/<plugin>/<skill>/`. The SKILL.md itself is not
// copied: agents load it with the Skill tool. The step never fails a run: without an installation it is skipped.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const STANDARDS = 'engineering-standards'; // where a skill without a plugin name comes from
const OWN = 'sdd-engineering:'; // our own skills hold scripts, not references: they run from the plugin folder
const MAX_FILE = 512 * 1024;

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const samePath = (a, b) => (process.platform === 'win32' ? real(a).toLowerCase() === real(b).toLowerCase() : real(a) === real(b));

/** Skills an agent of this plugin preloads, from its own file; none when the file is not there. */
function preloaded(agent) {
  let text;
  try { text = fs.readFileSync(path.join(PLUGIN_ROOT, 'agents', `${agent}.md`), 'utf8').replace(/\r/g, ''); } catch { return []; }
  const list = /^skills:[^\n]*\n((?:[ \t]+[^\n]*\n)*)/m.exec(text)?.[1] ?? '';
  return [...list.matchAll(/^\s+-\s+['"]?([\w:-]+)/gm)].map((m) => m[1]);
}

/** Full names of the skills of a run: those the tasks name and those implementer and test-writer preload. */
export function wantedSkills(plan) {
  const names = [...plan.tasks.flatMap((t) => t.skills ?? []), ...preloaded('implementer'), ...preloaded('test-writer')];
  return [...new Set(names.filter((n) => /^(?:[a-z0-9][a-z0-9-]*:)?[a-z0-9][a-z0-9-]*$/.test(n)).map((n) => (n.includes(':') ? n : `${STANDARDS}:${n}`)).filter((n) => !n.startsWith(OWN)))].sort();
}

/** `claude plugin list --json` → [{ name, marketplace, path }] of the enabled plugins, or { error }. */
function installedPlugins(cwd) {
  const opts = { cwd, encoding: 'utf8', timeout: 30_000, maxBuffer: 16 << 20, stdio: ['ignore', 'pipe', 'pipe'] };
  // On Windows claude may be a .cmd file, which only starts through a shell; the command line is a constant.
  const r = process.platform === 'win32' ? spawnSync('claude plugin list --json', { ...opts, shell: true }) : spawnSync('claude', ['plugin', 'list', '--json'], opts);
  if (r.error || r.status !== 0) return { error: 'the claude command is not available' };
  try {
    const list = JSON.parse(r.stdout.slice(r.stdout.indexOf('[')));
    return { plugins: list.filter((p) => p.installPath && p.enabled !== false).map((p) => ({ name: String(p.id).split('@')[0], marketplace: String(p.id).split('@')[1] ?? '', path: p.installPath })) };
  } catch {
    return { error: 'claude plugin list --json printed something else' };
  }
}

function copyFolder(from, to) {
  let n = 0;
  for (const e of fs.readdirSync(from, { withFileTypes: true })) { // a link is neither a file nor a folder here: skipped
    const src = path.join(from, e.name);
    if (e.isDirectory()) n += copyFolder(src, path.join(to, e.name));
    else if (e.isFile() && e.name !== 'SKILL.md' && fs.statSync(src).size <= MAX_FILE) {
      fs.mkdirSync(to, { recursive: true });
      fs.copyFileSync(src, path.join(to, e.name));
      n++;
    }
  }
  return n;
}

/**
 * Copy the reference files into `<dir>/refs/`. Returns `{ skills: { "<plugin>:<skill>": files }, missing: [names],
 * skipped: reason | null }`; never throws.
 */
export function copyRefs(plan, dir, cwd) {
  const wanted = wantedSkills(plan);
  const none = (skipped) => ({ skills: {}, missing: [], skipped });
  const refs = path.join(dir, 'refs');
  try {
    fs.rmSync(refs, { recursive: true, force: true });
    if (!wanted.length) return none('the tasks name no skills');
    const { error, plugins } = installedPlugins(cwd);
    if (error) return none(error);
    const self = plugins.find((p) => samePath(p.path, PLUGIN_ROOT));
    if (!self) return none('this plugin runs from a folder (--plugin-dir), not from an installation');
    const out = { skills: {}, missing: [], skipped: null };
    for (const name of wanted) {
      const [plugin, skill] = name.split(':');
      const found = plugins.filter((p) => p.name === plugin).sort((a) => (a.marketplace === self.marketplace ? -1 : 1))
        .map((p) => path.join(p.path, 'skills', skill)).find((d) => fs.existsSync(path.join(d, 'SKILL.md')));
      if (!found) { out.missing.push(name); continue; }
      const files = copyFolder(found, path.join(refs, plugin, skill));
      if (files) out.skills[name] = files;
    }
    return out;
  } catch (err) {
    return none(`copying failed: ${err.message.split('\n')[0]}`);
  }
}
