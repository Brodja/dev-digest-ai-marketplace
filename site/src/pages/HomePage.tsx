import { PluginCard } from '../components/Cards.tsx';
import { SearchForm } from '../components/Layout.tsx';
import { ReleaseStatus } from '../components/bits.tsx';
import { en } from '../i18n/en.ts';
import { releaseOf, useCatalog } from '../lib/data.ts';
import { href, pluginHref, searchHref, type KindFilter } from '../lib/router.ts';

export function HomePage() {
  const { index, stats, releases } = useCatalog();
  const counts: [KindFilter, string, number][] = [
    ['plugin', en.kindsPlural.plugin, stats.plugins],
    ['skill', en.kindsPlural.skill, stats.skills],
    ['agent', en.kindsPlural.agent, stats.agents],
    ['hook', en.kindsPlural.hook, stats.hooks],
    ['command', en.kindsPlural.command, stats.commands],
  ];
  return (
    <>
      <section className="hero">
        <p className="eyebrow">{index.marketplace.name}</p>
        <h1 tabIndex={-1}>{en.home.title}</h1>
        <p className="lead">{index.marketplace.description || en.home.lead}</p>
        <SearchForm size="large" />
        <p className="hint">{en.search.shortcut}</p>
      </section>

      <section aria-label={en.home.statsLabel}>
        <ul className="stats">
          {counts.filter(([, , n]) => n > 0).map(([kind, label, n]) => (
            <li key={kind}>
              <a href={searchHref('', kind)} className="stat">
                <span className="stat-number">{n}</span>
                <span className="stat-label">{label}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="section" aria-labelledby="home-plugins">
        <h2 id="home-plugins">{en.home.plugins}</h2>
        <p className="muted">{en.home.pluginsLead}</p>
        <ul className="cards">
          {index.plugins.map((p) => <li key={p.name}><PluginCard plugin={p} /></li>)}
        </ul>
      </section>

      <section className="section" aria-labelledby="home-latest">
        <div className="section-head">
          <h2 id="home-latest">{en.home.latest}</h2>
          <a href={href({ name: 'whats-new' })}>{en.home.allReleases}</a>
        </div>
        {releases.length === 0 ? <p className="muted">{en.home.noReleases}</p> : (
          <ul className="release-list">
            {releases.slice(0, 5).map((r) => (
              <li key={`${r.plugin}@${r.version}`} className="release-row">
                <span className="release-row-head">
                  <a href={pluginHref(r.plugin)}>{r.plugin}</a>
                  <span className="version">{en.card.version(r.version)}</span>
                  <ReleaseStatus release={releaseOf(r)} />
                  {r.date && <time dateTime={r.date} className="muted">{r.date}</time>}
                </span>
                {r.summary && <span className="release-summary">{r.summary}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section callout" aria-labelledby="home-start">
        <h2 id="home-start">{en.home.start}</h2>
        <p>{en.home.startText}</p>
        <a className="button button-primary" href={href({ name: 'getting-started' })}>{en.home.startLink}</a>
      </section>
    </>
  );
}
