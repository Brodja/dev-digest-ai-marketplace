// Markdown of the repository → safe HTML (docs/SITE-SPEC.md, section 7). The text is untrusted: marked renders it, DOMPurify
// removes everything active, and only then are links pointed at GitHub. Every Markdown on the site goes through here.
import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import { githubUrl, rawUrl, resolveRepoPath, type RepoRef } from './links.ts';

export interface MarkdownOptions {
  repo: RepoRef;
  /** The file the text comes from, relative to the repository root; relative links resolve against its folder. */
  source: string | null;
  /** Added to every heading level (# → h1 + offset), so that a document fits under the headings of the page. */
  headingOffset?: number;
  /** Prefix of heading ids; unique per document when one page shows several. */
  idPrefix?: string;
}

const FORBID_TAGS = ['style', 'form', 'input', 'button', 'select', 'option', 'textarea', 'iframe', 'frame', 'frameset', 'object', 'embed', 'link', 'meta', 'base'];
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

const decode = (s: string) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

/** Heading text → the id GitHub gives it: lower case, punctuation removed, each space a hyphen. */
export function slugify(text: string): string {
  return text.toLowerCase().trim().replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
}

export function renderMarkdown(markdown: string, options: MarkdownOptions): string {
  const { headingOffset = 0, idPrefix = 'md-' } = options;
  const seen = new Map<string, number>();
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth, text }) {
        const base = slugify(text) || 'section';
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        const level = Math.min(6, depth + headingOffset);
        return `<h${level} id="${idPrefix}${n ? `${base}-${n}` : base}">${this.parser.parseInline(tokens)}</h${level}>\n`;
      },
    },
  });
  const html = marked.parse(markdown, { async: false });
  const body = DOMPurify.sanitize(html, { FORBID_TAGS, FORBID_ATTR: ['style'], ALLOW_DATA_ATTR: false, RETURN_DOM: true });
  if (!body) return '';
  pointLinks(body, options, idPrefix);
  return body.innerHTML;
}

/** Runs on sanitised nodes and writes only URLs it builds itself. */
function pointLinks(root: Element, { repo, source }: MarkdownOptions, idPrefix: string) {
  const inRepo = (target: string) => (source === null ? null : resolveRepoPath(source, decode(target)));
  for (const a of Array.from(root.querySelectorAll('a[href]'))) {
    const raw = a.getAttribute('href') ?? '';
    if (raw.startsWith('#')) {
      // An anchor in the same document: the page scrolls to it, the route stays (Markdown.tsx). The href is for "open in a new tab".
      a.setAttribute('data-anchor', `${idPrefix}${decode(raw.slice(1)).toLowerCase()}`);
      a.setAttribute('href', (source && githubUrl(repo, source)) ? `${githubUrl(repo, source)}${raw}` : '#');
      continue;
    }
    if (SCHEME.test(raw) || raw.startsWith('//')) {
      if (/^(https?:)?\/\//i.test(raw)) external(a);
      continue;
    }
    const cut = raw.search(/[?#]/);
    const path = inRepo(cut === -1 ? raw : raw.slice(0, cut));
    const url = path === null ? null : githubUrl(repo, path, path === '' ? 'tree' : 'blob');
    if (url) {
      a.setAttribute('href', `${url}${cut === -1 ? '' : raw.slice(cut)}`);
      external(a);
    } else a.removeAttribute('href');
  }
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const src = img.getAttribute('src') ?? '';
    const path = SCHEME.test(src) || src.startsWith('//') ? null : inRepo(src);
    const url = /^https:\/\//i.test(src) ? src : path ? rawUrl(repo, path) : null;
    if (!url) { img.remove(); continue; }
    img.setAttribute('src', url);
    img.setAttribute('loading', 'lazy');
    img.setAttribute('referrerpolicy', 'no-referrer');
  }
}

function external(a: Element) {
  a.setAttribute('target', '_blank');
  a.setAttribute('rel', 'noopener noreferrer');
}
