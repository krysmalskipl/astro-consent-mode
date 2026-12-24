import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import consent from '@krysmalskipl/astro-consent-mode';

const require = createRequire(import.meta.url);
const astroPkg = require('astro/package.json');
const astroMajor = Number.parseInt(String(astroPkg.version).split('.')[0], 10);

const here = path.dirname(fileURLToPath(import.meta.url));
const variants = JSON.parse(
  readFileSync(path.resolve(here, '..', '..', 'variants.json'), 'utf8')
);

const variantName = process.env.ACM_VARIANT;
if (!variantName || !(variantName in variants)) {
  throw new Error(`Unknown or missing ACM_VARIANT: "${variantName ?? ''}"`);
}

const variant = variants[variantName];
const runRoot = process.env.ACM_RUN_DIR
  ? path.resolve(process.env.ACM_RUN_DIR)
  : path.resolve(here, 'runs', variantName);

export default defineConfig({
  srcDir: path.resolve(here, variant.srcDir),
  publicDir: path.resolve(here, 'public'),
  outDir: path.join(runRoot, 'dist'),
  cacheDir: path.join(runRoot, '.cache'),
  ...(variant.requiresAstro6 && astroMajor >= 6 ? { security: { csp: true } } : {}),
  vite: {
    cacheDir: path.join(runRoot, '.vite'),
  },
  integrations: [consent(variant.consent)],
});
