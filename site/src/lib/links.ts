// Links from the site and from Markdown into the repository on GitHub.

export interface RepoRef {
  /** https://github.com/<owner>/<repo>, or null when the index has none */
  repository: string | null;
  branch: string;
}

/** Resolve `target` against the folder of `fromFile`, both relative to the repository root. null when it leaves the repository. */
export function resolveRepoPath(fromFile: string, target: string): string | null {
  const parts = target.startsWith('/') ? [] : fromFile.split('/').slice(0, -1);
  for (const segment of target.replace(/^\/+/, '').split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(segment);
  }
  return parts.join('/');
}

const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/** A file or folder of the repository on GitHub. GitHub turns a `blob` link to a folder into a `tree` link by itself. */
export function githubUrl(repo: RepoRef, repoPath: string, kind: 'blob' | 'tree' = 'blob'): string | null {
  if (!repo.repository) return null;
  return `${repo.repository}/${kind}/${encodeURIComponent(repo.branch)}/${encodePath(repoPath)}`;
}

/** The raw bytes of a repository file, for images in Markdown. */
export function rawUrl(repo: RepoRef, repoPath: string): string | null {
  const m = repo.repository ? /^https:\/\/github\.com\/([^/]+)\/([^/]+)$/.exec(repo.repository) : null;
  return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${encodeURIComponent(repo.branch)}/${encodePath(repoPath)}` : null;
}
