import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Fold any emitted CSS assets (widget-specific stylesheets) into the entry JS
// so the panel ships as ONE file — required for painless HACS distribution.
const inlineCssIntoJs = (): Plugin => ({
  name: 'dashable-inline-css',
  enforce: 'post',
  generateBundle(_opts, bundle) {
    let css = '';
    for (const [name, item] of Object.entries(bundle)) {
      if (item.type === 'asset' && name.endsWith('.css')) {
        css += String(item.source);
        delete bundle[name];
      }
    }
    if (!css) return;
    for (const item of Object.values(bundle)) {
      if (item.type === 'chunk' && item.isEntry) {
        const inject = `(function(){try{var d=document;if(!d.querySelector('style[data-dashable-widget-css]')){var s=d.createElement('style');s.setAttribute('data-dashable-widget-css','');s.textContent=${'JSON_CSS'};d.head.appendChild(s);}}catch(e){}})();`.replace('JSON_CSS', JSON.stringify(css));
        item.code = inject + item.code;
      }
    }
  },
});

// Fail the build if any Firebase module reaches the panel bundle.
//
// The panel has no Dashable/Firebase connectivity by design, and the stub
// aliases below are what keep the SDK out of it — but an alias only covers the
// specifiers it names. Before this guard existed, `import { doc, setDoc } from
// 'firebase/firestore'` in a store (eight modules did it) pulled the whole of
// Firestore + RTDB in behind the stubbed `@/lib/firebase`: 24.4% of the
// shipped file, operating on an object no call could succeed against. A new
// import of a subpath nobody stubbed would do it again, silently. This turns
// that into a build failure instead. POT-2781.
const forbidFirebaseInBundle = (): Plugin => ({
  name: 'dashable-forbid-firebase',
  enforce: 'post',
  generateBundle(_opts, bundle) {
    const offenders = new Map<string, string[]>();
    for (const item of Object.values(bundle)) {
      if (item.type !== 'chunk') continue;
      for (const id of Object.keys(item.modules)) {
        if (!/node_modules\/(@firebase|firebase)\//.test(id)) continue;
        const info = this.getModuleInfo(id);
        const importers = [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])]
          .filter((i) => !i.includes('node_modules'));
        offenders.set(id, importers);
      }
    }
    if (offenders.size === 0) return;
    const lines = [...offenders].map(([id, importers]) => {
      const mod = id.split('node_modules/').pop();
      return importers.length
        ? `  ${mod}\n    imported by: ${importers.join(', ')}`
        : `  ${mod}`;
    });
    throw new Error(
      `${offenders.size} Firebase module(s) reached the panel bundle:\n` +
        `${lines.join('\n')}\n\n` +
        `The panel ships no Firebase connectivity. Add a stub for the subpath under ` +
        `viewer/src/stubs/firebase-sdk/ and alias it in viewer/vite.config.ts — and make the stub ` +
        `fail the way the real SDK already failed against the inert db (see that directory's _inert.ts).`
    );
  },
});

// Builds the Home Assistant panel viewer (<dashable-panel>) from the SAME
// widget engine the web app uses (src/components/dashboard, src/stores).
// Dashable-only integrations are swapped for inert stubs at the module level:
// no Firebase, no auth, no Next runtime in the bundle.
export default defineConfig({
  plugins: [react(), inlineCssIntoJs(), forbidFirebaseInBundle()],
  publicDir: false, // never copy the Next app's public/ (sw.js etc.) into the panel dist
  resolve: {
    alias: [
      // Order matters: specific stubs before the catch-all '@' alias.
      { find: '@/lib/firebase', replacement: path.resolve(__dirname, 'src/stubs/firebase.ts') },
      // The SDK itself, not just our wrapper: stores import `doc`/`setDoc`/
      // `goOffline` straight from the SDK to operate on the inert `db` above,
      // which bundled 1.48 MB of Firestore + RTDB for calls that could only
      // ever throw. These stubs throw the same way. forbidFirebaseInBundle()
      // above fails the build if a subpath slips past them. POT-2781.
      { find: 'firebase/firestore', replacement: path.resolve(__dirname, 'src/stubs/firebase-sdk/firestore.ts') },
      { find: 'firebase/database', replacement: path.resolve(__dirname, 'src/stubs/firebase-sdk/database.ts') },
      { find: 'firebase/auth', replacement: path.resolve(__dirname, 'src/stubs/firebase-sdk/auth.ts') },
      { find: 'firebase/storage', replacement: path.resolve(__dirname, 'src/stubs/firebase-sdk/storage.ts') },
      { find: 'firebase/analytics', replacement: path.resolve(__dirname, 'src/stubs/firebase-sdk/analytics.ts') },
      { find: 'firebase/app', replacement: path.resolve(__dirname, 'src/stubs/firebase-sdk/app.ts') },
      { find: '@/ai/flows/tts-flow', replacement: path.resolve(__dirname, 'src/stubs/tts-flow.ts') },
      { find: '@/contexts/AuthContext', replacement: path.resolve(__dirname, 'src/stubs/auth-context.tsx') },
      { find: 'next/image', replacement: path.resolve(__dirname, 'src/stubs/next-image.tsx') },
      { find: 'next/navigation', replacement: path.resolve(__dirname, 'src/stubs/next-navigation.ts') },
      { find: 'next/link', replacement: path.resolve(__dirname, 'src/stubs/next-link.tsx') },
      { find: '@', replacement: path.resolve(__dirname, '../src') },
    ],
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    'process.env': '{}',
  },
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2020',
    cssCodeSplit: false,
    rollupOptions: {
      input: path.resolve(__dirname, 'src/main.tsx'),
      output: {
        format: 'es',
        inlineDynamicImports: true,
        entryFileNames: 'dashable-panel.js',
        assetFileNames: 'dashable-panel.[ext]',
      },
    },
  },
});
