import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VARIANTS, type VariantName } from './variants';

export interface VariantBuildRecord {
  ok: boolean;
  exitCode: number | null;
  outDir: string;
  stdout: string;
  stderr: string;
  skipped?: boolean;
  skipReason?: string;
}

const MAX_CONCURRENCY = 4;

function runAstroBuild(
  astroBin: string,
  siteDir: string,
  variantName: VariantName
): Promise<{ exitCode: number | null; stdout: string; stderr: string }> {
  const runDir = path.join(siteDir, 'runs', variantName);
  mkdirSync(runDir, { recursive: true });

  return new Promise((resolve) => {
    const child = spawn(
      astroBin,
      ['build', '--config', '../../astro.config.mjs'],
      {
        cwd: runDir,
        env: {
          ...process.env,
          ACM_VARIANT: variantName,
          ASTRO_TELEMETRY_DISABLED: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      resolve({ exitCode: 1, stdout, stderr: `${stderr}\n${err.message}` });
    });
    child.on('close', (code) => {
      resolve({ exitCode: code, stdout, stderr });
    });
  });
}

export default async function globalSetup(): Promise<void> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(here, '..');
  const tmpDir = path.join(rootDir, 'tests', '.tmp');
  const siteTemplateDir = path.join(rootDir, 'tests', 'site');
  const siteDir = path.join(tmpDir, 'site');

  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(siteDir, { recursive: true });
  cpSync(siteTemplateDir, siteDir, { recursive: true });

  const packOutput = execFileSync(
    'npm',
    ['pack', '--ignore-scripts', '--pack-destination', tmpDir],
    { cwd: rootDir, encoding: 'utf8' }
  );
  const tgzName = packOutput.trim().split(/\r?\n/).pop()?.trim();
  if (!tgzName) {
    throw new Error(`npm pack did not return a tarball name: ${packOutput}`);
  }
  const tgzPath = path.isAbsolute(tgzName) ? tgzName : path.join(tmpDir, tgzName);

  const pkgDest = path.join(siteDir, 'node_modules', '@krysmalskipl', 'astro-consent-mode');
  mkdirSync(pkgDest, { recursive: true });
  execFileSync('tar', ['-xzf', tgzPath, '--strip-components=1', '-C', pkgDest]);

  const astroPkg = JSON.parse(
    readFileSync(path.join(rootDir, 'node_modules', 'astro', 'package.json'), 'utf8')
  ) as { version: string };
  const astroMajor = Number.parseInt(String(astroPkg.version).split('.')[0], 10);

  const astroBin = path.join(rootDir, 'node_modules', '.bin', 'astro');
  const results: Record<string, VariantBuildRecord> = {};
  const queue: VariantName[] = [];

  for (const name of Object.keys(VARIANTS) as VariantName[]) {
    const outDir = path.join(siteDir, 'runs', name, 'dist');
    if (VARIANTS[name].requiresAstro6 && astroMajor < 6) {
      results[name] = {
        ok: false,
        exitCode: null,
        outDir,
        stdout: '',
        stderr: '',
        skipped: true,
        skipReason: `Requires Astro 6+ (installed: ${astroPkg.version})`,
      };
    } else {
      queue.push(name);
    }
  }

  let cursor = 0;
  const workerCount = Math.min(MAX_CONCURRENCY, queue.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < queue.length) {
        const idx = cursor++;
        const name = queue[idx];
        const outDir = path.join(siteDir, 'runs', name, 'dist');
        const { exitCode, stdout, stderr } = await runAstroBuild(astroBin, siteDir, name);
        results[name] = {
          ok: exitCode === 0,
          exitCode,
          outDir,
          stdout,
          stderr,
        };
      }
    })
  );

  writeFileSync(path.join(tmpDir, 'builds.json'), JSON.stringify(results, null, 2), 'utf8');
}
