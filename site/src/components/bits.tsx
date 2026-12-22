// Small pieces shared by the pages.
import type { ReactNode } from 'react';
import { en } from '../i18n/en.ts';
import { highlight } from '../lib/search.ts';
import type { Kind } from '../lib/types.ts';

export function KindBadge({ kind }: { kind: Kind }) {
  return <span className={`badge badge-${kind}`}>{en.kinds[kind]}</span>;
}

export function ReleaseStatus({ release }: { release: { tag: string; date: string } | null }) {
  return release
    ? <span className="status status-released" title={`${en.release.tag}: ${release.tag}`}>{en.release.released(release.date)}</span>
    : <span className="status status-pending">{en.release.notReleased}</span>;
}

export function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  return <>{highlight(text, terms).map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
}

/** A link that leaves the site: new tab, no opener, no referrer, and a hint for screen readers. */
export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
      <span className="visually-hidden"> {en.nav.external}</span>
    </a>
  );
}

export interface Crumb {
  label: string;
  href?: string;
}

export function Breadcrumb({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label={en.nav.breadcrumb} className="breadcrumb">
      <ol>
        {items.map((c) => (
          <li key={c.label}>{c.href ? <a href={c.href}>{c.label}</a> : <span aria-current="page">{c.label}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}

export function Tags({ tags }: { tags: string[] }) {
  return (
    <ul className="tags">
      {tags.map((t) => <li key={t} className="tag">{t}</li>)}
    </ul>
  );
}
