import { describe, expect, it } from 'vitest';
import { renderMarkdown, slugify } from './markdown.ts';

const repo = { repository: 'https://github.com/owner/market', branch: 'main' };
const render = (md: string, source: string | null = 'plugins/flow/README.md') => renderMarkdown(md, { repo, source });

/** The rendered HTML as nodes, to check attributes rather than text. */
const dom = (html: string) => {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el;
};

describe('untrusted Markdown is sanitised', () => {
  const attack = [
    '# Title',
    '<script>alert("script")</script>',
    '<img src="x.png" onerror="alert(\'img\')">',
    '<a href="javascript:alert(1)">js link</a> and [md link](javascript:alert(2))',
    '[data link](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
    '<div onclick="alert(3)" style="position:fixed">styled</div>',
    '<iframe src="https://example.com"></iframe><form action="https://example.com"><input name="q"></form>',
    '<svg><script>alert(4)</script><a xlink:href="javascript:alert(5)">svg</a></svg>',
    '<style>body { display: none }</style>',
    '<details open ontoggle="alert(6)"><summary>more</summary>text</details>',
  ].join('\n\n');
  const html = render(attack);
  const root = dom(html);

  it('removes scripts, event handlers and active URLs', () => {
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/\son\w+=/i);
    expect(html).not.toMatch(/javascript:/i);
    expect(html).not.toMatch(/data:text/i);
    expect(root.querySelectorAll('[onerror], [onclick], [ontoggle]')).toHaveLength(0);
  });

  it('removes frames, forms, styles and style attributes', () => {
    expect(root.querySelector('iframe, form, input, style, [style]')).toBeNull();
  });

  it('keeps the harmless text', () => {
    expect(root.querySelector('h1')?.textContent).toBe('Title');
    expect(html).toContain('js link');
    expect(html).toContain('styled');
    expect(root.querySelector('details summary')?.textContent).toBe('more');
  });
});

describe('links', () => {
  it('opens a relative file link on GitHub, resolved against the folder of the document', () => {
    const a = dom(render('[changelog](CHANGELOG.md) [release](../../docs/RELEASES.md#versions)')).querySelectorAll('a');
    expect(a[0]?.getAttribute('href')).toBe('https://github.com/owner/market/blob/main/plugins/flow/CHANGELOG.md');
    expect(a[1]?.getAttribute('href')).toBe('https://github.com/owner/market/blob/main/docs/RELEASES.md#versions');
    expect(a[0]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(a[0]?.getAttribute('target')).toBe('_blank');
  });

  it('drops a link that leaves the repository', () => {
    expect(dom(render('[out](../../../secret.md)')).querySelector('a')?.hasAttribute('href')).toBe(false);
  });

  it('turns an in-page anchor into a scroll target with a GitHub fallback', () => {
    const root = dom(render('## Work on the plugins\n\n[below](#work-on-the-plugins)'));
    expect(root.querySelector('h2')?.id).toBe('md-work-on-the-plugins');
    const a = root.querySelector('a');
    expect(a?.getAttribute('data-anchor')).toBe('md-work-on-the-plugins');
    expect(a?.getAttribute('href')).toBe('https://github.com/owner/market/blob/main/plugins/flow/README.md#work-on-the-plugins');
  });

  it('opens an external link in a new tab without a referrer', () => {
    const a = dom(render('[docs](https://code.claude.com/docs)')).querySelector('a');
    expect(a?.getAttribute('href')).toBe('https://code.claude.com/docs');
    expect(a?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('loads a relative image from the raw file', () => {
    expect(dom(render('![diagram](images/flow.png)')).querySelector('img')?.getAttribute('src'))
      .toBe('https://raw.githubusercontent.com/owner/market/main/plugins/flow/images/flow.png');
  });
});

describe('headings', () => {
  it('slugs like GitHub and numbers repeated headings', () => {
    expect(slugify('Going back to 1.0.0')).toBe('going-back-to-100');
    const root = dom(render('## Added\n\n## Added'));
    expect([...root.querySelectorAll('h2')].map((h) => h.id)).toEqual(['md-added', 'md-added-1']);
  });

  it('moves heading levels down by the offset', () => {
    expect(dom(renderMarkdown('# README', { repo, source: null, headingOffset: 2 })).querySelector('h3')?.textContent).toBe('README');
  });

  it('shows a Mermaid block as code', () => {
    expect(dom(render('```mermaid\nflowchart TD\n  a --> b\n```')).querySelector('pre code.language-mermaid')?.textContent).toContain('a --> b');
  });
});
