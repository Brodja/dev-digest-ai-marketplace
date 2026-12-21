import { en } from '../i18n/en.ts';
import { pluginHref } from '../lib/router.ts';
import type { Hit } from '../lib/search.ts';
import type { Plugin } from '../lib/types.ts';
import { Highlighted, KindBadge, ReleaseStatus } from './bits.tsx';

/** A search result. The whole card is one link. */
export function ResultCard({ hit }: { hit: Hit }) {
  const { entry, terms } = hit;
  const meta = entry.kind === 'plugin' ? (entry.version ? en.card.version(entry.version) : en.card.noVersion) : en.card.inPlugin(entry.plugin ?? '');
  return (
    <a className="card" href={entry.href}>
      <span className="card-head">
        <KindBadge kind={entry.kind} />
        <span className="card-meta">{meta}</span>
      </span>
      <h3 className="card-title"><Highlighted text={entry.name} terms={terms} /></h3>
      <span className="card-desc"><Highlighted text={entry.description || en.card.noDescription} terms={terms} /></span>
      {entry.keywords.length > 0 && (
        <span className="card-tags">
          {entry.keywords.map((k) => <span key={k} className="tag">{k}</span>)}
        </span>
      )}
    </a>
  );
}

/** A plugin on the home page: version, release status, what it contains and what it needs. */
export function PluginCard({ plugin }: { plugin: Plugin }) {
  const c = plugin.components;
  const counts = [
    en.counts.skills(c.skills.length), en.counts.agents(c.agents.length), en.counts.hooks(c.hooks.length), en.counts.commands(c.commands.length),
  ].filter(Boolean);
  return (
    <a className="card card-plugin" href={pluginHref(plugin.name)}>
      <span className="card-head">
        <span className="version">{plugin.version ? en.card.version(plugin.version) : en.card.noVersion}</span>
        <ReleaseStatus release={plugin.release} />
      </span>
      <h3 className="card-title">{plugin.name}</h3>
      <span className="card-desc">{plugin.description || en.card.noDescription}</span>
      <span className="card-foot">
        {counts.join(' · ')}
        {plugin.dependencies.length > 0 && <span className="card-deps">{en.counts.dependsOn(plugin.dependencies.map((d) => d.name))}</span>}
      </span>
    </a>
  );
}
