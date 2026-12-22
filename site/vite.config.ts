import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { en } from './src/i18n/en.ts';

// Built pages accept scripts, styles and data from the site itself only. Images may also come from raw GitHub files, which
// Markdown links to. Not applied to the dev server: its React refresh needs an inline script.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https://raw.githubusercontent.com",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The interface text of index.html comes from the one strings file, like every other text of the site. */
function htmlText(): Plugin {
  return {
    name: 'catalog-html-text',
    transformIndexHtml: (html) => html.replace('%TITLE%', escapeHtml(en.siteTitle)).replace('%NOSCRIPT%', escapeHtml(en.noscript)),
  };
}

function contentSecurityPolicy(): Plugin {
  return {
    name: 'catalog-csp',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
  };
}

export default defineConfig({
  // Relative paths: the site works under any GitHub Pages path, and hash routing needs no rewrites.
  base: './',
  plugins: [react(), htmlText(), contentSecurityPolicy()],
  build: { target: 'es2022', sourcemap: false },
  server: { port: 5173 },
  preview: { port: 4173 },
});
