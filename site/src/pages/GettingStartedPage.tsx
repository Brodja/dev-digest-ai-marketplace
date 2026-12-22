import { useId, useState } from 'react';
import { CopyCommand } from '../components/CopyCommand.tsx';
import { ExternalLink } from '../components/bits.tsx';
import { en } from '../i18n/en.ts';
import { commands } from '../lib/commands.ts';
import { useCatalog } from '../lib/data.ts';
import { githubUrl } from '../lib/links.ts';

export function GettingStartedPage() {
  const { index, plugins, stats, repo } = useCatalog();
  const market = index.marketplace.name;
  const { add, stable } = index.marketplace;
  // The plugin with the most dependencies brings the most with it; the reader can pick another.
  const first = [...index.plugins].sort((a, b) => b.dependencies.length - a.dependencies.length)[0];
  const [chosen, setChosen] = useState(first?.name ?? '');
  const plugin = plugins.get(chosen);
  const selectId = useId();
  const localFolders = [...new Set(index.plugins.filter((p) => !p.external && p.source).map((p) => (p.source ?? '').split('/').slice(0, -1).join('/')))];
  const releasesDoc = githubUrl(repo, 'docs/RELEASES.md');

  return (
    <>
      <h1 tabIndex={-1}>{en.start.title}</h1>
      <p className="lead">{en.start.lead}</p>

      {stats.released === 0 && (
        <div className="note">
          <p>{en.start.notReleased}</p>
          {index.marketplace.repository && localFolders.length === 1 && localFolders[0] && (
            <>
              <p>{en.start.tryFromClone}</p>
              <CopyCommand command={commands.clone(index.marketplace.repository)} label={en.start.clone} />
              <CopyCommand command={commands.pluginDir(localFolders[0])} label={en.start.pluginDir} />
            </>
          )}
        </div>
      )}

      <ol className="steps">
        {add && (
          <li>
            <h2>{en.start.step1}</h2>
            <p>{en.start.step1Text}</p>
            <CopyCommand command={add.cli} label={en.plugin.installTerminal} />
            <CopyCommand command={add.session} label={en.plugin.installSession} />
          </li>
        )}
        <li>
          <h2>{en.start.step2}</h2>
          <p>{en.start.step2Text}</p>
          <p className="field">
            <label htmlFor={selectId}>{en.start.choosePlugin}</label>
            <select id={selectId} value={chosen} onChange={(e) => setChosen(e.target.value)}>
              {index.plugins.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
          </p>
          {plugin && (
            <>
              <CopyCommand command={plugin.install.cli} label={en.plugin.installTerminal} />
              <CopyCommand command={plugin.install.session} label={en.plugin.installSession} />
            </>
          )}
        </li>
        {plugin && (
          <li>
            <h2>{en.start.step3}</h2>
            <p>{en.start.step3Text}</p>
            <CopyCommand command={commands.updateCatalog(market)} label={en.start.updateCatalog} />
            <CopyCommand command={commands.updatePlugin(plugin.name, market)} label={en.start.updatePlugin} />
            <CopyCommand command={commands.reload()} label={en.start.updateSession} />
          </li>
        )}
        {plugin && (
          <li>
            <h2>{en.start.step4}</h2>
            <p>{en.start.step4Text}</p>
            <CopyCommand command={commands.uninstall(plugin.name, market)} label={en.plugin.installTerminal} />
          </li>
        )}
      </ol>

      {stable && plugin && (
        <section className="section" aria-labelledby="start-stable">
          <h2 id="start-stable">{en.start.stable}</h2>
          <p>{en.start.stableText}</p>
          <p>{en.start.stableOrder}</p>
          <CopyCommand command={commands.uninstall(plugin.name, market)} label={en.start.stableUninstall} />
          <CopyCommand command={stable.add} label={en.start.stableAdd} />
          <CopyCommand command={commands.install(plugin.name, stable.name)} label={en.start.stableInstall} />
          <CopyCommand command={commands.reload()} label={en.start.updateSession} />
        </section>
      )}

      {releasesDoc && <p>{en.start.more} <ExternalLink href={releasesDoc}>{en.start.releasesDoc}</ExternalLink>.</p>}
    </>
  );
}
