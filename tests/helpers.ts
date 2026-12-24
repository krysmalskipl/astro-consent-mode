import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import path from 'node:path';
import type { VariantBuildRecord } from './global-setup';
import type { VariantName } from './variants';
import { consent } from '../dist/index.js';

export interface VitePluginStub {
  name?: string;
  resolveId?: (id: string) => string | undefined;
  load?: (id: string) => string | undefined;
}

export interface SetupResult {
  clientConfig: Record<string, unknown>;
  injectedScripts: Array<{ stage: string; content: string }>;
  logs: { info: string[]; warn: string[]; error: string[] };
}

export interface AstroLocaleObject {
  path: string;
  codes: [string, ...string[]];
}

export interface AstroConfigStub {
  i18n?: {
    defaultLocale: string;
    locales?: Array<string | AstroLocaleObject>;
  };
}

export function runSetup(
  options: Record<string, unknown>,
  astroConfig: AstroConfigStub = {},
  command: 'dev' | 'build' | 'preview' = 'build'
): SetupResult {
  const integration = consent(options as Parameters<typeof consent>[0]);
  const hook = integration.hooks['astro:config:setup'];
  if (!hook) {
    throw new Error('astro:config:setup hook missing');
  }

  let vitePlugins: VitePluginStub[] = [];
  const injectedScripts: Array<{ stage: string; content: string }> = [];
  const logs = { info: [] as string[], warn: [] as string[], error: [] as string[] };

  const hookArgs = {
    config: astroConfig,
    command,
    isRestart: false,
    updateConfig(cfg: { vite?: { plugins?: VitePluginStub[] } }) {
      if (cfg?.vite?.plugins) {
        vitePlugins = vitePlugins.concat(cfg.vite.plugins);
      }
    },
    addRenderer() {},
    addWatchFile() {},
    injectScript(stage: string, content: string) {
      injectedScripts.push({ stage, content });
    },
    injectRoute() {},
    addClientDirective() {},
    addDevToolbarApp() {},
    addMiddleware() {},
    createCodegenDir: () => new URL('file:///tmp/'),
    logger: {
      info: (msg: string) => logs.info.push(msg),
      warn: (msg: string) => logs.warn.push(msg),
      error: (msg: string) => logs.error.push(msg),
      debug: () => {},
      options: {},
      label: 'test',
      fork: () => ({}),
    },
  };

  (hook as unknown as (args: unknown) => void)(hookArgs);

  const plugin = vitePlugins.find(
    (p) => typeof p.resolveId === 'function' && p.resolveId('virtual:astro-consent-mode/config')
  );
  if (!plugin || !plugin.resolveId || !plugin.load) {
    throw new Error('Virtual config Vite plugin was not registered');
  }

  const resolvedId = plugin.resolveId('virtual:astro-consent-mode/config');
  if (!resolvedId) {
    throw new Error('Virtual config plugin did not resolve virtual:astro-consent-mode/config');
  }
  const moduleCode = plugin.load(resolvedId);
  if (!moduleCode) {
    throw new Error('Virtual config plugin did not return module source');
  }

  const json = moduleCode.replace(/^export default\s*/, '').replace(/;\s*$/, '');
  const clientConfig = JSON.parse(json) as Record<string, unknown>;

  return { clientConfig, injectedScripts, logs };
}

export function getTranslations(clientConfig: Record<string, unknown>): Record<
  string,
  {
    consentModal: Record<string, string>;
    preferencesModal: {
      title?: string;
      sections?: Array<{ title?: string; description?: string; linkedCategory?: string }>;
      [key: string]: unknown;
    };
  }
> {
  return clientConfig.translations as Record<
    string,
    {
      consentModal: Record<string, string>;
      preferencesModal: {
        title?: string;
        sections?: Array<{ title?: string; description?: string; linkedCategory?: string }>;
        [key: string]: unknown;
      };
    }
  >;
}

export function getTextVersion(clientConfig: Record<string, unknown>, lang: string): string {
  const map = (clientConfig.textVersions ?? clientConfig.textVersion) as
    | Record<string, string>
    | string
    | undefined;
  if (typeof map === 'string') return map;
  if (map && typeof map === 'object' && typeof map[lang] === 'string') {
    return map[lang];
  }
  throw new Error(
    `Missing textVersion for "${lang}" in clientConfig (keys: ${Object.keys(clientConfig).join(', ')})`
  );
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

let cachedBuilds: Record<string, VariantBuildRecord> | null = null;

export function getBuilds(): Record<string, VariantBuildRecord> {
  if (!cachedBuilds) {
    const buildsPath = path.resolve(process.cwd(), 'tests', '.tmp', 'builds.json');
    cachedBuilds = JSON.parse(readFileSync(buildsPath, 'utf8')) as Record<string, VariantBuildRecord>;
  }
  return cachedBuilds;
}

export function getAstroVersion(): { version: string; major: number } {
  const pkgPath = path.resolve(process.cwd(), 'node_modules', 'astro', 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string };
  return {
    version: pkg.version,
    major: Number.parseInt(String(pkg.version).split('.')[0], 10),
  };
}

export function assertVariantBuilt(variant: VariantName): VariantBuildRecord {
  const record = getBuilds()[variant];
  if (!record) {
    throw new Error(`No build record found for variant "${variant}"`);
  }
  if (!record.ok) {
    throw new Error(
      `Astro build failed for variant "${variant}" (exit ${record.exitCode}):\n${record.stderr}\n${record.stdout}`
    );
  }
  return record;
}

function resolveStaticFile(rootDir: string, reqPath: string): string | null {
  const safePath = path.normalize(decodeURIComponent(reqPath)).replace(/^(\.\.[/\\])+/, '');
  const rel = safePath.replace(/^[/\\]+/, '');
  const candidates = [
    path.join(rootDir, rel),
    path.join(rootDir, rel, 'index.html'),
    path.join(rootDir, `${rel}.html`),
  ];

  for (const candidate of candidates) {
    if (!candidate.startsWith(rootDir)) continue;
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

export interface SwappableServer {
  url: string;
  setVariant: (variant: VariantName) => void;
  beacons: string[];
  clearBeacons: () => void;
  close: () => Promise<void>;
}

export async function startSwappableServer(initialVariant: VariantName): Promise<SwappableServer> {
  let currentRoot = assertVariantBuilt(initialVariant).outDir;
  const beacons: string[] = [];

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (req.method === 'POST' && reqUrl.pathname === '/__beacon') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        beacons.push(Buffer.concat(chunks).toString('utf8'));
        res.writeHead(204);
        res.end();
      });
      return;
    }

    const filePath = resolveStaticFile(currentRoot, reqUrl.pathname);

    if (!filePath) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    });
    res.end(readFileSync(filePath));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${address.port}`;

  return {
    url,
    setVariant(variant: VariantName) {
      currentRoot = assertVariantBuilt(variant).outDir;
    },
    beacons,
    clearBeacons() {
      beacons.length = 0;
    },
    close() {
      return new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        // Keep-alive sockets held by the browser would otherwise delay close() past the test timeout.
        server.closeAllConnections();
      });
    },
  };
}

export interface CcCookie {
  categories?: string[];
  revision?: number;
  data?: Record<string, unknown>;
  consentId?: string;
  consentTimestamp?: string;
  lastConsentTimestamp?: string;
}

export interface SiteSession {
  url: string;
  setVariant: (variant: VariantName) => void;
  externalRequests: string[];
  clearExternalRequests: () => void;
  beacons: string[];
  clearBeacons: () => void;
  getCcCookie: () => Promise<CcCookie | null>;
  getDataLayer: () => Promise<unknown[][]>;
}

export async function installExternalBlocker(
  context: BrowserContext,
  baseUrl: string
): Promise<{ externalRequests: string[]; clearExternalRequests: () => void }> {
  const baseOrigin = new URL(baseUrl).origin;
  const externalRequests: string[] = [];

  await context.route('**/*', async (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
      await route.continue();
      return;
    }
    let reqOrigin: string;
    try {
      reqOrigin = new URL(reqUrl).origin;
    } catch {
      await route.continue();
      return;
    }
    if (reqOrigin !== baseOrigin) {
      externalRequests.push(reqUrl);
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript; charset=utf-8',
        body: '',
      });
      return;
    }
    await route.continue();
  });

  return {
    externalRequests,
    clearExternalRequests() {
      externalRequests.length = 0;
    },
  };
}

export async function readCcCookie(context: BrowserContext): Promise<CcCookie | null> {
  const cookies = await context.cookies();
  const cc = cookies.find((c) => c.name === 'cc_cookie');
  if (!cc) return null;
  return JSON.parse(decodeURIComponent(cc.value)) as CcCookie;
}

export async function readDataLayer(page: Page): Promise<unknown[][]> {
  return page.evaluate(() => {
    const dl = (window as unknown as { dataLayer?: unknown[] }).dataLayer ?? [];
    return dl.map((entry) => {
      if (Array.isArray(entry)) return entry;
      if (
        entry !== null &&
        typeof entry === 'object' &&
        typeof (entry as ArrayLike<unknown>).length === 'number'
      ) {
        return Array.from(entry as ArrayLike<unknown>);
      }
      return [entry];
    });
  });
}

export async function openSite(
  context: BrowserContext,
  page: Page,
  initialVariant: VariantName
): Promise<SiteSession & { close: () => Promise<void> }> {
  const server = await startSwappableServer(initialVariant);
  const { externalRequests, clearExternalRequests } = await installExternalBlocker(
    context,
    server.url
  );

  return {
    url: server.url,
    setVariant: server.setVariant,
    externalRequests,
    clearExternalRequests,
    beacons: server.beacons,
    clearBeacons: server.clearBeacons,
    getCcCookie: () => readCcCookie(context),
    getDataLayer: () => readDataLayer(page),
    close: server.close,
  };
}

/**
 * Waits for at least `quietMs` of animation frames inside the page using
 * requestAnimationFrame timestamps (no fixed waitForTimeout sleeps).
 */
export async function waitForQuietFrames(page: Page, quietMs = 150): Promise<void> {
  await page.evaluate(
    (ms) =>
      new Promise<void>((resolve) => {
        let start: number | null = null;
        const step = (now: number): void => {
          if (start === null) start = now;
          if (now - start >= ms) {
            resolve();
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    quietMs
  );
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as AddressInfo;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

export interface AstroDevServer {
  url: string;
  close: () => Promise<void>;
}

export async function startAstroDevServer(variant: VariantName): Promise<AstroDevServer> {
  const rootDir = process.cwd();
  const siteDir = path.join(rootDir, 'tests', '.tmp', 'site');
  const astroBin = path.join(rootDir, 'node_modules', '.bin', 'astro');
  // Astro resolves `--config` relative to the working directory, also when the path is absolute.
  const astroConfig = '../../astro.config.mjs';
  const runDir = path.join(siteDir, 'runs', `dev-${variant}-${process.pid}-${randomUUID().slice(0, 8)}`);
  mkdirSync(runDir, { recursive: true });

  const port = await getFreePort();
  const url = `http://127.0.0.1:${port}`;

  const child = spawn(
    astroBin,
    ['dev', '--config', astroConfig, '--host', '127.0.0.1', '--port', String(port)],
    {
      cwd: runDir,
      env: {
        ...process.env,
        ACM_VARIANT: variant,
        ACM_RUN_DIR: runDir,
        ASTRO_TELEMETRY_DISABLED: '1',
        // Astro 7 detaches the dev server when it detects an AI agent: keep it in the foreground.
        ASTRO_DEV_BACKGROUND: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let stdout = '';
  let stderr = '';
  let exited = false;
  let exitCode: number | null = null;

  child.stdout.on('data', (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  child.on('close', (code) => {
    exited = true;
    exitCode = code;
  });

  const stop = async (): Promise<void> => {
    if (!exited) {
      await new Promise<void>((resolve) => {
        const killTimer = setTimeout(() => {
          if (!exited) {
            child.kill('SIGKILL');
          }
        }, 3000);
        child.once('close', () => {
          clearTimeout(killTimer);
          resolve();
        });
        child.kill('SIGTERM');
      });
    }
    rmSync(runDir, { recursive: true, force: true });
  };

  const deadline = Date.now() + 30_000;
  try {
    while (Date.now() < deadline) {
      if (exited) {
        throw new Error(
          `astro dev exited early (code ${exitCode}) for variant "${variant}":\n${stderr}\n${stdout}`
        );
      }
      try {
        const res = await fetch(`${url}/`, { signal: AbortSignal.timeout(1000) });
        if (res.ok) {
          return { url, close: stop };
        }
      } catch {
        // Server not accepting connections yet.
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(
      `Timed out waiting for astro dev at ${url} for variant "${variant}":\n${stderr}\n${stdout}`
    );
  } catch (err) {
    await stop();
    throw err;
  }
}

export async function serveOnHost(
  context: BrowserContext,
  baseUrl: string,
  host: string
): Promise<string> {
  // Later routes take precedence over installExternalBlocker's catch-all route.
  await context.route(`http://${host}/**`, async (route) => {
    const incoming = new URL(route.request().url());
    const target = new URL(`${incoming.pathname}${incoming.search}`, baseUrl);
    const response = await fetch(target);
    const body = Buffer.from(await response.arrayBuffer());
    const headers: Record<string, string> = {};
    const contentType = response.headers.get('content-type');
    if (contentType) headers['content-type'] = contentType;
    const cacheControl = response.headers.get('cache-control');
    if (cacheControl) headers['cache-control'] = cacheControl;
    await route.fulfill({
      status: response.status,
      headers,
      body,
    });
  });

  return `http://${host}/`;
}

export async function expectNoBanner(page: Page): Promise<void> {
  await page.locator('#open-prefs').click();
  await expect(page.locator('#cc-main .pm')).toBeVisible();
  await expect(page.locator('html')).not.toHaveClass(/show--consent/);
  await expect(page.locator('#cc-main .cm')).not.toBeVisible();
}

export const test = base.extend<{
  variant: VariantName;
  site: SiteSession;
}>({
  variant: ['basic-ga4-meta', { option: true }],
  site: async ({ context, page, variant }, use) => {
    const session = await openSite(context, page, variant);
    try {
      await use(session);
    } finally {
      await session.close();
    }
  },
});

export { expect };
