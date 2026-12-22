import { CopyCommand } from '../components/CopyCommand.tsx';
import { MarkdownFile } from '../components/Markdown.tsx';
import { Breadcrumb, ExternalLink, KindBadge, Tags } from '../components/bits.tsx';
import { en } from '../i18n/en.ts';
import { useCatalog } from '../lib/data.ts';
import { githubUrl } from '../lib/links.ts';
import { artifactHref, href, pluginHref } from '../lib/router.ts';
import type { Artifact } from '../lib/types.ts';
import { NotFoundPage } from './NotFoundPage.tsx';

function usage(a: Artifact): string {
  if (a.kind === 'agent') return en.artifact.agentNote;
  if (a.kind === 'hook') return en.artifact.hookNote;
  if (a.kind === 'command') return en.artifact.commandNote;
  return a.manualOnly ? en.artifact.manualOnly : en.artifact.autoSkill;
}

function ToolList({ tools }: { tools: string[] | undefined }) {
  return tools && tools.length ? <Tags tags={tools} /> : <>{en.artifact.noneListed}</>;
}

export function ArtifactPage({ id }: { id: string }) {
  const { artifacts, plugins, repo } = useCatalog();
  const a = artifacts.get(id);
  if (!a) return <NotFoundPage text={en.artifact.notFound(id)} />;
  const plugin = plugins.get(a.plugin);
  const source = githubUrl(repo, a.source);
  const folder = a.kind === 'skill' ? a.source.replace(/\/SKILL\.md$/, '') : null;

  return (
    <article className="detail">
      <Breadcrumb items={[{ label: en.nav.home, href: href({ name: 'home' }) }, { label: a.plugin, href: pluginHref(a.plugin) }, { label: a.name }]} />
      <header className="detail-head">
        <div className="title-row">
          <KindBadge kind={a.kind} />
          <h1 tabIndex={-1}>{a.name}</h1>
          <span className="muted">{en.card.inPlugin(a.plugin)}</span>
        </div>
        <p className="lead">{a.description || en.card.noDescription}</p>
      </header>

      <section className="section" aria-labelledby="artifact-use">
        <h2 id="artifact-use">{en.artifact.use}</h2>
        <p>{usage(a)}</p>
        {a.invoke && <CopyCommand command={a.invoke} label={en.artifact.invoke} />}
        {a.argumentHint && <p>{en.artifact.arguments}: <code>{a.argumentHint}</code></p>}
        {plugin && <CopyCommand command={plugin.install.cli} label={en.artifact.installPlugin(plugin.name)} />}
      </section>

      <section className="section" aria-labelledby="artifact-details">
        <h2 id="artifact-details">{en.artifact.details}</h2>
        <dl className="facts">
          {a.kind === 'agent' && (
            <>
              <div><dt>{en.artifact.model}</dt><dd>{a.model ?? en.missing}</dd></div>
              <div className="facts-wide"><dt>{en.artifact.tools}</dt><dd><ToolList tools={a.tools} /></dd></div>
              {a.disallowedTools && a.disallowedTools.length > 0 && (
                <div className="facts-wide"><dt>{en.artifact.disallowedTools}</dt><dd><ToolList tools={a.disallowedTools} /></dd></div>
              )}
              <div className="facts-wide">
                <dt>{en.artifact.preloadedSkills}</dt>
                <dd>
                  {a.skills && a.skills.length ? (
                    <ul className="inline-list">
                      {a.skills.map((s) => <li key={s}>{artifacts.has(s) ? <a href={artifactHref(s)}>{s}</a> : <code>{s}</code>}</li>)}
                    </ul>
                  ) : en.artifact.noneListed}
                </dd>
              </div>
            </>
          )}
          {a.keywords && a.keywords.length > 0 && <div className="facts-wide"><dt>{en.plugin.keywords}</dt><dd><Tags tags={a.keywords} /></dd></div>}
          {source && <div className="facts-wide"><dt>{en.plugin.source}</dt><dd><ExternalLink href={source}>{a.source}</ExternalLink></dd></div>}
        </dl>

        {a.events && a.events.length > 0 && (
          <>
            <h3>{en.artifact.events}</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th scope="col">{en.artifact.event}</th><th scope="col">{en.artifact.matcher}</th><th scope="col">{en.artifact.commands}</th></tr></thead>
                <tbody>
                  {a.events.map((e, i) => (
                    <tr key={`${e.event}-${i}`}>
                      <td><code>{e.event}</code></td>
                      <td>{e.matcher ? <code>{e.matcher}</code> : en.artifact.anyTool}</td>
                      <td>{e.commands.map((c) => <code key={c} className="block-code">{c}</code>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {folder && a.files && a.files.length > 0 && (
          <>
            <h3>{en.artifact.files} <span className="count">{a.files.length}</span></h3>
            <ul className="file-list">
              {a.files.map((f) => {
                const url = githubUrl(repo, `${folder}/${f}`);
                return <li key={f}>{url ? <ExternalLink href={url}>{f}</ExternalLink> : <code>{f}</code>}</li>;
              })}
            </ul>
          </>
        )}
      </section>

      {a.body && (
        <section className="section" aria-labelledby="artifact-body">
          <h2 id="artifact-body">{en.artifact.body}</h2>
          <MarkdownFile path={a.body} source={a.source} headingOffset={2} />
        </section>
      )}
    </article>
  );
}
