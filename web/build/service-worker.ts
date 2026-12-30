import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { build } from 'vite';

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

/**
 * Збирає `src/sw.ts` у `sw.js` зі списком усіх файлів версії. Зміна будь-якого файлу
 * змінює версію кешу, тому телефон ніколи не змішує файли двох збірок.
 */
export function serviceWorker({ exclude }: { exclude: RegExp }): Plugin {
  let root = '';
  let outDir = '';
  return {
    name: 'astra-service-worker',
    apply: 'build',
    configResolved: (c) => {
      root = c.root;
      outDir = join(c.root, c.build.outDir);
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      async handler() {
        const files = walk(outDir)
          .map((f) => relative(outDir, f).replaceAll('\\', '/'))
          .filter((f) => f !== 'sw.js' && !exclude.test(f))
          .sort();
        const hash = createHash('sha256');
        files.forEach((f) => hash.update(f).update(readFileSync(join(outDir, f))));
        await build({
          root,
          configFile: false,
          publicDir: false,
          logLevel: 'warn',
          define: {
            __PRECACHE__: JSON.stringify(files.map((f) => (f === 'index.html' ? './' : f))),
            __CACHE_VERSION__: JSON.stringify(hash.digest('hex').slice(0, 12)),
          },
          build: {
            outDir,
            emptyOutDir: false,
            rollupOptions: {
              input: join(root, 'src/sw.ts'),
              output: { entryFileNames: 'sw.js', format: 'iife' },
            },
          },
        });
      },
    },
  };
}
