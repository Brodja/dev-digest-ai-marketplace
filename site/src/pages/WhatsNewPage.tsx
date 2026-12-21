import { Markdown } from '../components/Markdown.tsx';
import { ReleaseStatus } from '../components/bits.tsx';
import { en } from '../i18n/en.ts';
import { releaseOf, useCatalog } from '../lib/data.ts';
import { pluginHref } from '../lib/router.ts';

export function WhatsNewPage() {
  const { releases, plugins } = useCatalog();
  return (
    <>
      <h1 tabIndex={-1}>{en.whatsNew.title}</h1>
      <p className="lead">{en.whatsNew.lead}</p>
      {releases.length === 0 ? <p className="muted">{en.whatsNew.empty}</p> : (
        <ol className="release-feed">
          {releases.map((r) => {
            const key = `${r.plugin}-${r.version}`;
            const source = plugins.get(r.plugin)?.source;
            return (
              <li key={key}>
                <article className="release" aria-labelledby={`release-${key}`}>
                  <header className="release-head">
                    <h2 id={`release-${key}`}>
                      <a href={pluginHref(r.plugin)}>{r.plugin}</a> <span className="version">{en.card.version(r.version)}</span>
                    </h2>
                    <p className="release-meta">
                      <ReleaseStatus release={releaseOf(r)} />
                      {r.date && <time dateTime={r.date}>{r.date}</time>}
                      {r.tag && <code>{r.tag}</code>}
                    </p>
                  </header>
                  <Markdown text={r.body} source={source ? `${source}/CHANGELOG.md` : null} idPrefix={`md-${key}-`} />
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
