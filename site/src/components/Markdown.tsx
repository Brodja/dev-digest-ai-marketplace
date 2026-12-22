import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { en } from '../i18n/en.ts';
import { loadBody, useCatalog } from '../lib/data.ts';
import { renderMarkdown } from '../lib/markdown.ts';

interface Props {
  text: string;
  /** The repository file the text comes from; relative links resolve against it. */
  source: string | null;
  headingOffset?: number;
  idPrefix?: string;
}

/** Sanitised Markdown (lib/markdown.ts). An in-page anchor scrolls inside this document and leaves the route alone. */
export function Markdown({ text, source, headingOffset, idPrefix }: Props) {
  const { repo } = useCatalog();
  const html = useMemo(() => renderMarkdown(text, { repo, source, headingOffset, idPrefix }), [text, repo, source, headingOffset, idPrefix]);
  const ref = useRef<HTMLDivElement>(null);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const link = e.target instanceof Element ? e.target.closest('a[data-anchor]') : null;
    if (!link || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const target = ref.current?.querySelector(`#${CSS.escape(link.getAttribute('data-anchor') ?? '')}`);
    if (target instanceof HTMLElement) {
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    }
  };

  // The HTML is sanitised by DOMPurify in renderMarkdown before it gets here.
  return <div ref={ref} className="markdown" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** A Markdown file under bodies/, loaded when it is first shown. */
export function MarkdownFile({ path, source, headingOffset }: { path: string | null; source: string | null; headingOffset?: number }) {
  const [state, setState] = useState<{ text?: string; failed?: boolean }>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path) return undefined;
    let live = true;
    setState({});
    loadBody(path).then(
      (text) => live && setState({ text }),
      () => live && setState({ failed: true }),
    );
    return () => {
      live = false;
    };
  }, [path, attempt]);

  if (!path) return <p className="muted">{en.plugin.noDocument}</p>;
  if (state.failed) {
    return (
      <p className="error">
        {en.bodyFailed} <button type="button" className="button button-small" onClick={() => setAttempt((n) => n + 1)}>{en.retry}</button>
      </p>
    );
  }
  if (state.text === undefined) return <p className="muted" aria-busy="true">{en.loading}</p>;
  return <Markdown text={state.text} source={source} headingOffset={headingOffset} />;
}
