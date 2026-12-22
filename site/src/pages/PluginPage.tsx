import { CopyCommand } from '../components/CopyCommand.tsx';
import { MarkdownFile } from '../components/Markdown.tsx';
import { Tabs } from '../components/Tabs.tsx';
import { Breadcrumb, ExternalLink, KindBadge, ReleaseStatus, Tags } from '../components/bits.tsx';
import { en } from '../i18n/en.ts';
import { useCatalog } from '../lib/data.ts';
import { githubUrl } from '../lib/links.ts';
import { artifactHref, href, pluginHref } from '../lib/router.ts';
import type { ComponentKind, Dependency } from '../lib/types.ts';
import { NotFoundPage } from './NotFoundPage.tsx';

function RangeCheck({ dependency }: { dependency: Dependency }) {
  if (dependency.satisfied === true) return <span className="check check-ok" title={en.plugin.satisfied}><span aria-hidden="true">{en.plugin.okMark}</span><span className="visually-hidden">{en.plugin.satisfied}</span></span>;
  if (dependency.satisfied === false) return <span className="check check-bad">{en.plugin.unsatisfied}</span>;
  return <span className="check check-unknown">{en.plugin.unknownRange}</span>;
}

export function PluginPage({ name }: { name: string }) {
  const { index, plugins, artifacts, repo } = useCatalog();
  const plugin = plugins.get(name);
  if (!plugin) return <NotFoundPage text={en.plugin.notFound(name)} />;

  const add = index.marketplace.add;
  const folder = plugin.source ? githubUrl(repo, plugin.source, 'tree') : null;
  const doc = (file: string) => (plugin.source ? `${plugin.source}/${file}` : null);
  const groups: [ComponentKind, string[]][] = [
    ['skill', plugin.components.skills], ['agent', plugin.components.agents], ['hook', plugin.components.hooks], ['command', plugin.components.commands],
  ];

  return (
    <article className="detail">
      <Breadcrumb items={[{ label: en.nav.home, href: href({ name: 'home' }) }, { label: plugin.name }]} />
      <header className="detail-head">
        <div className="title-row">
          <KindBadge kind="plugin" />
          <h1 tabIndex={-1}>{plugin.name}</h1>
          {plugin.version && <span className="version version-large">{en.card.version(plugin.version)}</span>}
          <ReleaseStatus release={plugin.release} />
        </div>
        <p className="lead">{plugin.description || en.card.noDescription}</p>
      </header>
      {plugin.external && <p className="note">{en.plugin.external}</p>}

      <section aria-label={en.plugin.facts}>
        <dl className="facts">
          <div><dt>{en.plugin.version}</dt><dd>{plugin.version ?? en.missing}</dd></div>
          <div>
            <dt>{en.plugin.owner}</dt>
            <dd>{plugin.author?.name ? (plugin.author.url ? <ExternalLink href={plugin.author.url}>{plugin.author.name}</ExternalLink> : plugin.author.name) : en.missing}</dd>
          </div>
          <div><dt>{en.plugin.license}</dt><dd>{plugin.license ?? en.missing}</dd></div>
          <div>
            <dt>{en.plugin.status}</dt>
            <dd><ReleaseStatus release={plugin.release} />{plugin.release && <> <code>{plugin.release.tag}</code></>}</dd>
          </div>
          <div className="facts-wide"><dt>{en.plugin.keywords}</dt><dd>{plugin.keywords.length ? <Tags tags={plugin.keywords} /> : en.missing}</dd></div>
          {folder && <div className="facts-wide"><dt>{en.plugin.source}</dt><dd><ExternalLink href={folder}>{plugin.source}</ExternalLink></dd></div>}
        </dl>
      </section>

      <section className="section" aria-labelledby="plugin-install">
        <h2 id="plugin-install">{en.plugin.install}</h2>
        <p className="muted">{en.plugin.installNote}</p>
        <div className="install-grid">
          <div>
            <h3>{en.plugin.installTerminal}</h3>
            {add && <CopyCommand command={add.cli} label={en.plugin.addMarketplace} />}
            <CopyCommand command={plugin.install.cli} label={en.plugin.installPlugin} />
          </div>
          <div>
            <h3>{en.plugin.installSession}</h3>
            {add && <CopyCommand command={add.session} label={en.plugin.addMarketplace} />}
            <CopyCommand command={plugin.install.session} label={en.plugin.installPlugin} />
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="plugin-deps">
        <h2 id="plugin-deps">{en.plugin.dependencies}</h2>
        {plugin.dependencies.length === 0 ? <p className="muted">{en.plugin.noDependencies}</p> : (
          <ul className="deps">
            {plugin.dependencies.map((d) => (
              <li key={d.name}>
                {plugins.has(d.name) ? <a href={pluginHref(d.name)} className="dep-name">{d.name}</a> : <span className="dep-name">{d.name}</span>}
                <span className="dep-range"><span className="visually-hidden">{en.plugin.range} </span><code>{d.range ?? en.plugin.anyVersion}</code></span>
                <span className="muted">{en.plugin.current(d.version)}</span>
                <RangeCheck dependency={d} />
              </li>
            ))}
          </ul>
        )}
        {plugin.dependents.length > 0 && (
          <>
            <h3>{en.plugin.usedBy}</h3>
            <ul className="deps">
              {plugin.dependents.map((n) => <li key={n}><a href={pluginHref(n)} className="dep-name">{n}</a></li>)}
            </ul>
          </>
        )}
      </section>

      <section className="section" aria-labelledby="plugin-contents">
        <h2 id="plugin-contents">{en.plugin.contents}</h2>
        {groups.every(([, ids]) => ids.length === 0) && <p className="muted">{en.plugin.noContents}</p>}
        {groups.filter(([, ids]) => ids.length > 0).map(([kind, ids]) => (
          <div key={kind} className="component-group">
            <h3>{en.kindsPlural[kind]} <span className="count">{ids.length}</span></h3>
            <ul className="component-list">
              {ids.map((id) => {
                const a = artifacts.get(id);
                return a ? (
                  <li key={id}>
                    <a href={artifactHref(id)}>
                      <span className="component-name">{a.name}</span>
                      <span className="component-desc">{a.description || en.card.noDescription}</span>
                    </a>
                  </li>
                ) : null;
              })}
            </ul>
          </div>
        ))}
      </section>

      <section className="section" aria-labelledby="plugin-docs">
        <h2 id="plugin-docs">{en.plugin.documents}</h2>
        <Tabs
          label={en.plugin.documents}
          tabs={[
            { id: 'readme', label: en.plugin.readme, content: () => <MarkdownFile path={plugin.docs.readme} source={doc('README.md')} headingOffset={2} /> },
            { id: 'compatibility', label: en.plugin.compatibility, content: () => <MarkdownFile path={plugin.docs.compatibility} source={doc('COMPATIBILITY.md')} headingOffset={2} /> },
            { id: 'changelog', label: en.plugin.changelog, content: () => <MarkdownFile path={plugin.docs.changelog} source={doc('CHANGELOG.md')} headingOffset={2} /> },
          ]}
        />
      </section>
    </article>
  );
}
