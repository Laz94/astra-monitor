import { readFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { serviceWorker } from './build/service-worker.ts';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const packageDir = (name: string) => dirname(createRequire(import.meta.url).resolve(`${name}/package.json`));

/**
 * Розпізнавання чеків працює в телефоні, тож рушій і польський словник їдуть разом
 * із програмою, а не вантажаться з чужого сервера.
 */
function ocrFiles(): Plugin {
  const files: [from: string, to: string][] = [
    [join(packageDir('tesseract.js'), 'dist/worker.min.js'), 'worker.min.js'],
    // SIMD є в iOS від 16.4 і Chrome від 91, тож повільніший запасний рушій не возимо
    [
      join(packageDir('tesseract.js-core'), 'tesseract-core-simd-lstm.wasm.js'),
      'tesseract-core-simd-lstm.wasm.js',
    ],
    [join(packageDir('@tesseract.js-data/pol'), '4.0.0_best_int/pol.traineddata.gz'), 'pol.traineddata'],
  ];
  let outDir = 'dist';
  return {
    name: 'astra-ocr-files',
    apply: 'build',
    configResolved: (c) => {
      outDir = join(c.root, c.build.outDir);
    },
    closeBundle: async () => {
      for (const [from, to] of files) await cp(from, join(outDir, 'ocr', to));
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(process.env.APP_VERSION ?? version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10).split('-').reverse().join('.')),
  },
  build: { target: 'es2022', assetsInlineLimit: 0, sourcemap: false, chunkSizeWarningLimit: 600 },
  plugins: [ocrFiles(), serviceWorker({ exclude: /^ocr\// })],
});
