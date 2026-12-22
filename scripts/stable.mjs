#!/usr/bin/env node
// Moves the stable channel to a release (docs/RELEASES.md, "Stable channel").
//
//   node scripts/stable.mjs <release tag>           shows what would change; for example sdd-engineering--v1.0.0
//   node scripts/stable.mjs <release tag> --push    puts one new commit on the branch `stable` of origin
//
// The branch holds the files of the released commit; only .claude-plugin/marketplace.json differs, in name and description.
// Every move is a new commit on top, also back to an older release: the branch is never pushed by force. The commit is made
// from git objects, so your branch, index and working tree are not touched.
// Exit 0 = shown, moved, or already there; 1 = refused; 2 = wrong arguments. Node 20+, built-in modules only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, parseTag, readOrigin, readPlugins, ROOT, tagName, tryGit } from './release.mjs';
import { STABLE_BRANCH, stableName } from './validate-marketplace.mjs';

const CATALOG = '.claude-plugin/marketplace.json';

/** The catalog of a release as the stable channel publishes it. */
export function stableCatalog(text) {
  const catalog = JSON.parse(text);
  const description = `Stable channel of ${catalog.name}: a release that has proved itself, not always the latest. ${catalog.description ?? ''}`.trim();
  return `${JSON.stringify({ ...catalog, name: stableName(catalog.name), description }, null, 2)}\n`;
}

/** Fetch what is missing here, without creating a branch or a tag. */
function fetchCommits(root, refs) {
  const missing = refs.filter(([, commit]) => tryGit(root, ['cat-file', '-e', `${commit}^{commit}`]) === null).map(([ref]) => ref);
  if (missing.length) git(root, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', 'origin', ...missing]);
}

/** The tree of `commit` with the stable catalog in it. Uses an index of its own. */
function buildTree(root, commit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stable-'));
  const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, 'index') };
  try {
    const blob = git(root, ['hash-object', '-w', '--stdin'], { input: stableCatalog(git(root, ['show', `${commit}:${CATALOG}`])) });
    git(root, ['read-tree', commit], { env });
    git(root, ['update-index', '--cacheinfo', `100644,${blob},${CATALOG}`], { env });
    return git(root, ['write-tree'], { env });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

const pluginsAt = (root, commit) => readPlugins((rel) => git(root, ['show', `${commit}:${rel}`]));

/** Returns the exit code. */
export function moveStable({ root, tag, push = false, log = console.log }) {
  const wanted = parseTag(tag);
  if (!wanted) {
    log(`"${tag}" is not a release tag. Expected <plugin>--v<version>, for example sdd-engineering--v1.0.0`);
    return 2;
  }
  const refuse = (...lines) => {
    for (const l of lines) log(l);
    log('Nothing was changed.');
    return 1;
  };

  const origin = readOrigin(root);
  const commit = origin.tags.get(tag);
  if (!commit) {
    const known = [...origin.tags.keys()].filter(parseTag);
    return refuse(`The tag ${tag} is not on origin. Release tags there: ${known.join(', ') || 'none'}`);
  }
  const tip = origin.heads.get(STABLE_BRANCH);
  fetchCommits(root, [[`refs/tags/${tag}`, commit], ...(tip ? [[`refs/heads/${STABLE_BRANCH}`, tip]] : [])]);

  // Every plugin folder has to be exactly what its own tag holds: stable carries releases, not the state between them.
  const plugins = pluginsAt(root, commit);
  const tags = plugins.map((p) => tagName(p.name, p.version));
  fetchCommits(root, tags.filter((t) => origin.tags.has(t)).map((t) => [`refs/tags/${t}`, origin.tags.get(t)]));
  const problems = plugins.flatMap((p, i) => {
    if (!origin.tags.has(tags[i])) return [`  ✗ ${p.name} ${p.version} has no tag ${tags[i]} on origin`];
    const [here, released] = [commit, origin.tags.get(tags[i])].map((c) => tryGit(root, ['rev-parse', `${c}:${p.dir}`]));
    return here === released ? [] : [`  ✗ ${p.dir} differs from its tag ${tags[i]}`];
  });
  if (!tags.includes(tag)) problems.unshift(`  ✗ the commit of ${tag} does not hold ${wanted.plugin} ${wanted.version}`);
  if (problems.length) return refuse(`${tag} (${commit.slice(0, 7)}) cannot become stable:`, ...problems);

  const tree = buildTree(root, commit);
  const changed = git(root, ['diff', '--name-only', commit, tree]);
  if (changed !== CATALOG) return refuse(`Only ${CATALOG} may differ from the release, but this does: ${changed || 'nothing'}`);

  const before = new Map(tip ? pluginsAt(root, tip).map((p) => [p.name, p.version]) : []);
  log(`stable → ${tag}, commit ${commit.slice(0, 7)}`);
  for (const p of plugins) log(`  ${p.name}  ${before.has(p.name) && before.get(p.name) !== p.version ? `${before.get(p.name)} → ` : ''}${p.version}`);
  log(`\nDifference from the release:\n${git(root, ['diff', '--no-color', '--no-ext-diff', '--unified=0', commit, tree]).split('\n').filter((l) => /^[+-]/.test(l)).join('\n')}`);
  if (tip && git(root, ['rev-parse', `${tip}^{tree}`]) === tree) {
    log(`\nstable is already there (${tip.slice(0, 7)}).`);
    return 0;
  }
  log(tip ? `\nDifference from stable now (${tip.slice(0, 7)}):\n${git(root, ['diff', '--no-color', '--no-ext-diff', '--stat', tip, tree])}` : '\nThe branch stable does not exist on origin yet: it will be created.');
  if (!push) {
    log(`\nNothing was changed. To move the channel: node scripts/stable.mjs ${tag} --push`);
    return 0;
  }

  const message = `release: stable is ${tag}\n\nFiles of ${commit}, with the catalog name and description of the stable channel.`;
  const next = git(root, ['commit-tree', tree, '-p', tip ?? commit, '-m', message]);
  try {
    git(root, ['push', '--quiet', 'origin', `${next}:refs/heads/${STABLE_BRANCH}`]); // no force: a branch that moved meanwhile is refused
  } catch (e) {
    return refuse(`origin did not accept the commit:\n${String(e.stderr || e.message).trim()}`);
  }
  log(`\nstable is ${tag}: commit ${next.slice(0, 7)} is on origin. Check that the workflow validate is green for it.`);
  return 0;
}

// ------------------------------------------------------------------------------------------ command line

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const names = args.filter((a) => a !== '--push');
  if (names.length !== 1 || names[0].startsWith('-')) {
    console.error('usage: node scripts/stable.mjs <release tag> [--push]');
    process.exitCode = 2;
  } else {
    try {
      process.exitCode = moveStable({ root: ROOT, tag: names[0], push: args.includes('--push') });
    } catch (e) {
      console.error(`stable: ${String(e.stderr || e.message).trim()}`);
      process.exitCode = 1;
    }
  }
}
