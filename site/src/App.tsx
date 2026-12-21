import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layout } from './components/Layout.tsx';
import { en } from './i18n/en.ts';
import { CatalogContext, loadCatalog, type Catalog } from './lib/data.ts';
import { parseHash, useHash, type Route } from './lib/router.ts';
import { ArtifactPage } from './pages/ArtifactPage.tsx';
import { GettingStartedPage } from './pages/GettingStartedPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { PluginPage } from './pages/PluginPage.tsx';
import { SearchPage } from './pages/SearchPage.tsx';
import { WhatsNewPage } from './pages/WhatsNewPage.tsx';

function Page({ route }: { route: Route }) {
  switch (route.name) {
    case 'home': return <HomePage />;
    case 'search': return <SearchPage q={route.q} kind={route.kind} />;
    case 'plugin': return <PluginPage name={route.plugin} />;
    case 'artifact': return <ArtifactPage id={route.id} />;
    case 'whats-new': return <WhatsNewPage />;
    case 'getting-started': return <GettingStartedPage />;
    case 'not-found': return <NotFoundPage text={en.notFound.text(route.path)} />;
  }
}

function pageTitle(route: Route): string | null {
  switch (route.name) {
    case 'home': return null;
    case 'search': return route.q ? `${en.search.title}: ${route.q}` : en.search.title;
    case 'plugin': return route.plugin;
    case 'artifact': return route.id;
    case 'whats-new': return en.whatsNew.title;
    case 'getting-started': return en.start.title;
    case 'not-found': return en.notFound.title;
  }
}

/** The page, without the query: typing in the search box must not move the focus. */
const pageKey = (route: Route) => (route.name === 'plugin' ? `plugin/${route.plugin}` : route.name === 'artifact' ? `artifact/${route.id}` : route.name);

/** `/` focuses the search box, unless the user is typing somewhere. */
function useSearchShortcut() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const input = document.querySelector<HTMLInputElement>('[data-search-input]');
      if (!input) return;
      e.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const hash = useHash();
  const route = useMemo(() => parseHash(hash), [hash]);
  const key = pageKey(route);
  const firstPage = useRef(true);

  const load = useCallback(() => {
    setFailed(null);
    loadCatalog().then(setCatalog, (e: unknown) => setFailed(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(load, [load]);
  useSearchShortcut();

  useEffect(() => {
    if (catalog) document.title = en.documentTitle(pageTitle(route), catalog.index.marketplace.name);
  }, [catalog, route]);

  // A new page starts at the top, and keyboard and screen reader users land on its heading.
  useEffect(() => {
    if (!catalog) return;
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }, [catalog, key]);

  if (failed) {
    return (
      <main className="container main empty-page">
        <h1>{en.loadFailed}</h1>
        <p className="muted">{en.loadFailedHint}</p>
        <p><code>{failed}</code></p>
        <button type="button" className="button" onClick={load}>{en.retry}</button>
      </main>
    );
  }
  if (!catalog) return <main className="container main" aria-busy="true"><p className="muted">{en.loading}</p></main>;

  return (
    <CatalogContext.Provider value={catalog}>
      <Layout route={route}>
        <Page route={route} />
      </Layout>
    </CatalogContext.Provider>
  );
}
