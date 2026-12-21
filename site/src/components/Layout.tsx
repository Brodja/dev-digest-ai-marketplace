import { useState, useId, type ReactNode } from 'react';
import { en } from '../i18n/en.ts';
import { useCatalog } from '../lib/data.ts';
import { githubUrl } from '../lib/links.ts';
import { href, navigate, searchHref, type Route } from '../lib/router.ts';
import { useTheme } from '../lib/theme.ts';
import { ExternalLink } from './bits.tsx';

/** A search box that opens the search page. The search page has its own box, which searches while you type. */
export function SearchForm({ size = 'compact', initial = '' }: { size?: 'compact' | 'large'; initial?: string }) {
  const [q, setQ] = useState(initial);
  const id = useId();
  return (
    <form role="search" className={`search-form search-${size}`} onSubmit={(e) => { e.preventDefault(); navigate(searchHref(q.trim())); }}>
      <label htmlFor={id} className="visually-hidden">{en.search.label}</label>
      <input
        id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={en.search.placeholder}
        autoComplete="off" spellCheck={false} aria-keyshortcuts="/" data-search-input
      />
      <button type="submit" className="button">{en.search.submit}</button>
    </form>
  );
}

function Header({ route }: { route: Route }) {
  const { index } = useCatalog();
  const [theme, toggleTheme] = useTheme();
  const repository = index.marketplace.repository;
  const current = (name: Route['name']) => (route.name === name ? 'page' : undefined);
  return (
    <header className="site-header">
      <div className="container header-inner">
        <a className="brand" href={href({ name: 'home' })}>
          <img src="./favicon.svg" alt="" width="24" height="24" />
          <span>{index.marketplace.name}</span>
        </a>
        {route.name !== 'home' && route.name !== 'search' && <SearchForm />}
        <nav aria-label={en.nav.label} className="main-nav">
          <ul>
            <li><a href={searchHref('')} aria-current={current('search')}>{en.nav.search}</a></li>
            <li><a href={href({ name: 'whats-new' })} aria-current={current('whats-new')}>{en.nav.whatsNew}</a></li>
            <li><a href={href({ name: 'getting-started' })} aria-current={current('getting-started')}>{en.nav.gettingStarted}</a></li>
            {repository && <li><ExternalLink href={repository}>{en.nav.github}</ExternalLink></li>}
          </ul>
        </nav>
        <button type="button" className="button theme-toggle" onClick={toggleTheme} aria-label={theme === 'dark' ? en.theme.toLight : en.theme.toDark}>
          {theme === 'dark' ? en.theme.light : en.theme.dark}
        </button>
      </div>
    </header>
  );
}

function Footer() {
  const { index, repo } = useCatalog();
  const repository = index.marketplace.repository;
  const spec = githubUrl(repo, 'docs/SITE-SPEC.md');
  return (
    <footer className="site-footer">
      <div className="container">
        <p>
          {repository && <>{en.footer.builtFrom} <ExternalLink href={repository}>{repository.replace(/^https:\/\/github\.com\//, '')}</ExternalLink>. </>}
          {en.footer.noBackend}
          {spec && <> <ExternalLink href={spec}>{en.footer.spec}</ExternalLink></>}
        </p>
      </div>
    </footer>
  );
}

export function Layout({ route, children }: { route: Route; children: ReactNode }) {
  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>{en.skipLink}</a>
      <Header route={route} />
      <main id="main" tabIndex={-1} className="container main">{children}</main>
      <Footer />
    </>
  );
}
