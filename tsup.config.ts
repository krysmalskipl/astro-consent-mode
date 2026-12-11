import { rmSync } from 'node:fs';
import { defineConfig } from 'tsup';

export default defineConfig(() => {
  // Clean dist once up front so parallel entry builds cannot delete each other's outputs.
  rmSync('dist', { recursive: true, force: true });

  return [
    {
      entry: ['src/index.ts'],
      format: ['esm'],
      dts: true,
      platform: 'node',
      target: 'node18',
      clean: false,
      external: [
        'astro',
        'astro/config',
        'vanilla-cookieconsent',
        'virtual:astro-consent-mode/config',
        'vanilla-cookieconsent/dist/cookieconsent.css',
        'vanilla-cookieconsent/dist/cookieconsent.css?inline',
      ],
    },
    {
      entry: ['src/client.ts'],
      format: ['esm'],
      dts: true,
      platform: 'browser',
      target: 'es2022',
      clean: false,
      external: [
        'astro',
        'astro/config',
        'vanilla-cookieconsent',
        'virtual:astro-consent-mode/config',
        'vanilla-cookieconsent/dist/cookieconsent.css',
        'vanilla-cookieconsent/dist/cookieconsent.css?inline',
      ],
    },
  ];
});
