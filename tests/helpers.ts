import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { VariantBuildRecord } from './global-setup';
import type { VariantName } from './variants';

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
  close: () => Promise<void>;
}

export async function startSwappableServer(initialVariant: VariantName): Promise<SwappableServer> {
  let currentRoot = assertVariantBuilt(initialVariant).outDir;

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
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
    close() {
      return new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        // Keep-alive sockets held by the browser would otherwise delay close() past the test timeout.
        server.closeAllConnections();
      });
    },
  };
}

export interface SiteSession {
  url: string;
  setVariant: (variant: VariantName) => void;
  externalRequests: string[];
  clearExternalRequests: () => void;
  getCcCookie: () => Promise<{
    categories?: string[];
    revision?: number;
    data?: Record<string, unknown>;
  } | null>;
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

export async function readCcCookie(
  context: BrowserContext
): Promise<{
  categories?: string[];
  revision?: number;
  data?: Record<string, unknown>;
} | null> {
  const cookies = await context.cookies();
  const cc = cookies.find((c) => c.name === 'cc_cookie');
  if (!cc) return null;
  return JSON.parse(decodeURIComponent(cc.value)) as {
    categories?: string[];
    revision?: number;
    data?: Record<string, unknown>;
  };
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
    getCcCookie: () => readCcCookie(context),
    getDataLayer: () => readDataLayer(page),
    close: server.close,
  };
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
