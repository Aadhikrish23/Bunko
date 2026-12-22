import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import autoprefixer from 'autoprefixer';
import tailwindcss from 'tailwindcss';
import { defineConfig } from 'vite';

/**
 * Builds Bunko's screens for Hina's shell: `dist-hina/plugin.js`, a classic script that reuses the shell's React
 * and router through `window.HinaShared`, and `plugin.css`. The standalone site (vite.config.ts) is not touched.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = '#bunko-root';

interface Node {
  type: string;
  name?: string;
  selector: string;
  selectors: string[];
  nodes?: Node[];
  parent?: Node;
  replaceWith: (...nodes: Node[]) => void;
  remove: () => void;
}

/** `html`, `body` and `:root` rules become rules about the plugin's own root element. */
function scopeSelector(selector: string): string[] {
  const sel = selector.trim();
  if (sel.startsWith(ROOT)) return [sel];
  // The theme sits on the root element itself, and the reader also sets one on its page.
  const themed = /^(?::root)?(\[data-theme=[^\]]+\])$/.exec(sel);
  if (themed) return [`${ROOT}${themed[1]}`, `${ROOT} ${themed[1]}`];
  if (sel === ':root' || sel === ':host' || sel === 'html' || sel === 'body') return [ROOT];
  const rest = /^(?::root|html|body)\s+(.*)$/.exec(sel);
  if (rest) return [`${ROOT} ${rest[1]}`];
  // Preflight's universal rules apply to the root element too.
  if (sel === '*' || sel === '::before' || sel === '::after') return [`${ROOT}${sel === '*' ? '' : sel}`, `${ROOT} ${sel}`];
  return [`${ROOT} ${sel}`];
}

/** Keeps the stylesheet inside `#bunko-root`, out of cascade layers, so it neither restyles nor loses to the shell. */
const scopeToRoot = {
  postcssPlugin: 'bunko-scope-to-root',
  OnceExit(input: unknown) {
    const root = input as { walkAtRules(name: string, fn: (at: Node) => void): void; walkRules(fn: (rule: Node) => void): void };
    for (;;) {
      let found = false;
      root.walkAtRules('layer', (at) => {
        found = true;
        if (at.nodes) at.replaceWith(...at.nodes);
        else at.remove();
      });
      if (!found) break;
    }
    root.walkRules((rule) => {
      for (let parent = rule.parent; parent; parent = parent.parent) {
        if (parent.type === 'atrule' && /keyframes$/i.test(parent.name ?? '')) return;
      }
      rule.selector = [...new Set(rule.selectors.flatMap(scopeSelector))].join(', ');
    });
  },
};

export default defineConfig({
  plugins: [react()],
  base: './',
  publicDir: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  resolve: { alias: [{ find: /^react-router-dom$/, replacement: path.join(here, 'src/hina/router.tsx') }] },
  css: { postcss: { plugins: [tailwindcss(), autoprefixer(), scopeToRoot] } },
  build: {
    outDir: 'dist-hina',
    emptyOutDir: true,
    cssCodeSplit: false,
    // Fonts stay files, as on the standalone site.
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
    rollupOptions: {
      input: 'src/hina/plugin-entry.ts',
      external: ['react', 'react-dom', 'react/jsx-runtime', 'hina-shared-router'],
      output: {
        format: 'iife',
        name: 'HinaPluginBunko',
        inlineDynamicImports: true,
        entryFileNames: 'plugin.js',
        assetFileNames: (asset) => ((asset.name ?? '').endsWith('.css') ? 'plugin.css' : 'assets/[name]-[hash][extname]'),
        globals: {
          react: 'HinaShared.React',
          'react-dom': 'HinaShared.ReactDOM',
          'react/jsx-runtime': 'HinaShared.ReactJSXRuntime',
          'hina-shared-router': 'HinaShared.ReactRouterDOM',
        },
      },
    },
  },
});
