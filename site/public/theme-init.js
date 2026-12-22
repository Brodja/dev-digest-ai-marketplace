// Applies the saved theme before the first paint; dark is the default. The key must equal THEME_KEY in src/lib/theme.ts.
try {
  if (window.localStorage.getItem('catalog-theme') === 'light') document.documentElement.dataset.theme = 'light';
} catch {
  // storage is blocked: keep the default
}
