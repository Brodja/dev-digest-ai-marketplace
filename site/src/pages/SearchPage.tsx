import { useId, useMemo } from 'react';
import { ResultCard } from '../components/Cards.tsx';
import { en } from '../i18n/en.ts';
import { useCatalog } from '../lib/data.ts';
import { navigate, searchHref, type KindFilter } from '../lib/router.ts';
import { KINDS } from '../lib/types.ts';

/** Results update while you type; the query and the kind stay in the URL, so a search can be shared. */
export function SearchPage({ q, kind }: { q: string; kind: KindFilter }) {
  const { search } = useCatalog();
  const hits = useMemo(() => search.search(q, kind), [search, q, kind]);
  const counts = useMemo(() => search.counts(q), [search, q]);
  const id = useId();
  const filters = (['all', ...KINDS] as KindFilter[]).filter((k) => k === 'all' || k === kind || counts[k] > 0);

  return (
    <>
      <h1 tabIndex={-1}>{en.search.title}</h1>
      <form role="search" className="search-form search-large" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor={id} className="visually-hidden">{en.search.label}</label>
        <input
          id={id} type="search" value={q} placeholder={en.search.placeholder} autoComplete="off" spellCheck={false}
          aria-keyshortcuts="/" data-search-input
          onChange={(e) => navigate(searchHref(e.target.value, kind), { replace: true })}
        />
      </form>

      <nav aria-label={en.search.filter} className="filters">
        <ul>
          {filters.map((k) => (
            <li key={k}>
              <a href={searchHref(q, k)} className="chip" aria-current={k === kind ? 'true' : undefined}>
                {en.kindsPlural[k]} <span className="chip-count">{counts[k]}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <p role="status" className="result-count">{en.search.resultCount(hits.length, q.trim())}</p>

      {hits.length === 0 ? (
        <div className="empty">
          <p>{en.search.noResults(q.trim())}</p>
          <p className="muted">{en.search.noResultsHint}</p>
          <a href={searchHref('')}>{en.search.showAll}</a>
        </div>
      ) : (
        <ul className="cards">
          {hits.map((h) => <li key={h.entry.key}><ResultCard hit={h} /></li>)}
        </ul>
      )}
    </>
  );
}
