// Claude Code commands built from names in the index, as docs/RELEASES.md and the plugin READMEs write them.
// The install commands themselves come from index.json (build-index), so the site and the tests share one source.

export const commands = {
  install: (plugin: string, marketplace: string) => `claude plugin install ${plugin}@${marketplace} --scope project`,
  updateCatalog: (marketplace: string) => `claude plugin marketplace update ${marketplace}`,
  updatePlugin: (plugin: string, marketplace: string) => `claude plugin update ${plugin}@${marketplace}`,
  reload: () => '/reload-plugins',
  uninstall: (plugin: string, marketplace: string) => `claude plugin uninstall ${plugin}@${marketplace} --scope project --prune`,
  clone: (repository: string) => `git clone ${repository}`,
  pluginDir: (folder: string) => `claude --plugin-dir ./${folder}`,
};
