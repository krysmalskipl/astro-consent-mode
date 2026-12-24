import { expect, expectNoBanner, getAstroVersion, openSite, serveOnHost, test } from './helpers';

test.describe('Release 0.2.1 features', () => {
  test('9. [new] disabled integration with client imports: build succeeds, no banner/style/requests/errors', async ({
    context,
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const site = await openSite(context, page, 'disabled');
    try {
      await page.goto(site.url);
      await expect
        .poll(() =>
          page.evaluate(() => Boolean((window as unknown as { __disabledClient?: unknown }).__disabledClient))
        )
        .toBe(true);

      await page.locator('#open-prefs').click();

      expect(pageErrors).toEqual([]);
      await expect(page.locator('#cc-main .cm')).toHaveCount(0);
      await expect(page.locator('#cc-main .pm')).toHaveCount(0);
      await expect(page.locator('#acm-style')).toHaveCount(0);
      expect(site.externalRequests).toEqual([]);

      const state = await page.evaluate(
        () =>
          (window as unknown as {
            __disabledClient: { hasAnalytics: boolean; onConsentCalled: boolean };
          }).__disabledClient
      );
      expect(state).toEqual({ hasAnalytics: false, onConsentCalled: false });
    } finally {
      await site.close();
    }
  });

  test('10. [new] Astro CSP (security.csp: true): banner styled with white bg & fixed position, no CSP violations', async ({
    context,
    page,
  }) => {
    const { major, version } = getAstroVersion();
    test.skip(major < 6, `Requires Astro 6 or newer for security.csp (installed: ${version})`);

    const cspConsoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /content security policy|csp/i.test(msg.text())) {
        cspConsoleErrors.push(msg.text());
      }
    });
    await page.addInitScript(() => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${event.violatedDirective}: ${event.blockedURI}`
        );
      });
    });

    const site = await openSite(context, page, 'csp');
    try {
      await page.goto(site.url);
      const banner = page.locator('#cc-main .cm');
      await expect(banner).toBeVisible();
      await expect(banner).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(banner).toHaveCSS('position', 'fixed');

      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations
      );
      expect(violations).toEqual([]);
      expect(cspConsoleErrors).toEqual([]);
    } finally {
      await site.close();
    }
  });

  test.describe('11. [new] ClientRouter', () => {
    test.use({ variant: 'client-router' });

    test('banner, style, badge and footer preferences survive client-side navigation', async ({
      page,
      site,
    }) => {
      await page.goto(site.url);
      const banner = page.locator('#cc-main .cm');
      const badge = page.locator('body > button[data-cc="show-preferencesModal"]');

      await expect(banner).toBeVisible();
      await expect(badge).toHaveCount(1);

      await page.evaluate(() => {
        (window as unknown as { __navMarker: string }).__navMarker = 'alive';
      });

      await page.locator('a[href="/page2/"]').click();
      await page.waitForURL('**/page2/');

      expect(
        await page.evaluate(() => (window as unknown as { __navMarker?: string }).__navMarker)
      ).toBe('alive');
      await expect(banner).toBeVisible();
      await expect(banner).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(banner).toHaveCSS('position', 'fixed');
      await expect(badge).toHaveCount(1);

      await page.locator('main a[href="/"]').click();
      await page.waitForURL(`${site.url}/`);
      expect(
        await page.evaluate(() => (window as unknown as { __navMarker?: string }).__navMarker)
      ).toBe('alive');

      await page.locator('#cc-main .cm [data-role="all"]').click();
      await expect(banner).toBeHidden();
      await expect
        .poll(() =>
          page.evaluate(() =>
            (window as unknown as { __acm: { hasConsent: (cat: string) => boolean } }).__acm.hasConsent('marketing')
          )
        )
        .toBe(true);

      await page.locator('a[href="/page2/"]').click();
      await page.waitForURL('**/page2/');
      expect(
        await page.evaluate(() => (window as unknown as { __navMarker?: string }).__navMarker)
      ).toBe('alive');

      await page.locator('footer button[data-cc="show-preferencesModal"]').click();
      await expect(page.locator('#cc-main .pm')).toBeVisible();

      await page.locator('#cc-main .pm [data-role="necessary"]').click();
      await expect(page.locator('#cc-main .pm')).toBeHidden();
      await expect
        .poll(async () => {
          try {
            return await page.evaluate(() => {
              const w = window as unknown as {
                __acm?: { hasConsent: (cat: string) => boolean };
              };
              if (!w.__acm) return null;
              return {
                analytics: w.__acm.hasConsent('analytics'),
                marketing: w.__acm.hasConsent('marketing'),
              };
            });
          } catch {
            return null;
          }
        })
        .toEqual({ analytics: false, marketing: false });
    });

    test('footer anchor with data-cc="show-preferencesModal" opens preferences without navigating', async ({
      page,
      site,
    }) => {
      await page.goto(site.url);
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await page.locator('#cc-main .cm [data-role="all"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();

      await page.locator('a[href="/page2/"]').click();
      await page.waitForURL(`${site.url}/page2/`);

      await page.evaluate(() => {
        (window as unknown as { __navStarted: boolean }).__navStarted = false;
        const heading = document.querySelector('h1');
        if (heading) heading.dataset.pageMarker = 'page2';
        document.addEventListener('astro:before-preparation', () => {
          (window as unknown as { __navStarted: boolean }).__navStarted = true;
        });
      });

      await page.locator('footer a[data-cc="show-preferencesModal"]').click();
      await expect(page.locator('#cc-main .pm')).toBeVisible();

      expect(page.url()).toBe(`${site.url}/page2/`);
      await expect(page.locator('h1')).toHaveText('Page 2');
      await expect(page.locator('h1')).toHaveAttribute('data-page-marker', 'page2');
      expect(
        await page.evaluate(() => (window as unknown as { __navStarted: boolean }).__navStarted)
      ).toBe(false);
    });

    test('without View Transitions: banner and badge stay connected in gap, and preferences closed in gap stay closed', async ({
      page,
      site,
    }) => {
      await page.addInitScript(() => {
        delete (Document.prototype as { startViewTransition?: unknown }).startViewTransition;

        const w = window as unknown as {
          __afterSwapCount: number;
          __gapChecks: Array<{
            duringGap: boolean;
            ccMainConnected: boolean;
            cmVisible: boolean;
            badgeConnected: boolean;
          }>;
        };
        w.__afterSwapCount = 0;
        w.__gapChecks = [];

        document.addEventListener('astro:after-swap', () => {
          w.__afterSwapCount += 1;
        });

        document.addEventListener('astro:before-swap', () => {
          const countAtBeforeSwap = w.__afterSwapCount;
          setTimeout(() => {
            const ccMain = document.getElementById('cc-main');
            const cm = document.querySelector('#cc-main .cm');
            const badge = document.querySelector('body > button[data-cc="show-preferencesModal"]');
            const cmStyle = cm ? window.getComputedStyle(cm) : null;
            const cmVisible = Boolean(
              cm &&
                cm.isConnected &&
                cmStyle &&
                cmStyle.display !== 'none' &&
                cmStyle.visibility !== 'hidden' &&
                cm.getBoundingClientRect().height > 0
            );
            w.__gapChecks.push({
              duringGap: w.__afterSwapCount === countAtBeforeSwap,
              ccMainConnected: Boolean(ccMain?.isConnected),
              cmVisible,
              badgeConnected: Boolean(badge?.isConnected),
            });
          }, 0);
        });
      });

      await page.goto(site.url);
      expect(
        await page.evaluate(
          () => typeof (document as { startViewTransition?: unknown }).startViewTransition
        )
      ).toBe('undefined');

      const banner = page.locator('#cc-main .cm');
      const badge = page.locator('body > button[data-cc="show-preferencesModal"]');
      await expect(banner).toBeVisible();
      await expect(badge).toHaveCount(1);

      await page.evaluate(() => {
        (window as unknown as { __navMarker: string }).__navMarker = 'alive';
      });

      await page.locator('a[href="/page2/"]').click();
      await page.waitForURL(`${site.url}/page2/`);

      expect(
        await page.evaluate(() => (window as unknown as { __navMarker?: string }).__navMarker)
      ).toBe('alive');

      const gapChecks = await page.evaluate(
        () =>
          (
            window as unknown as {
              __gapChecks: Array<{
                duringGap: boolean;
                ccMainConnected: boolean;
                cmVisible: boolean;
                badgeConnected: boolean;
              }>;
            }
          ).__gapChecks
      );
      expect(gapChecks).toHaveLength(1);
      expect(gapChecks[0]).toEqual({
        duringGap: true,
        ccMainConnected: true,
        cmVisible: true,
        badgeConnected: true,
      });

      await expect(page.locator('#cc-main')).toHaveCount(1);
      await expect(banner).toBeVisible();
      await expect(banner).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(banner).toHaveCSS('position', 'fixed');
      await expect(badge).toHaveCount(1);
      await expect(badge).toBeVisible();

      await page.locator('footer button[data-cc="show-preferencesModal"]').click();
      await expect(page.locator('#cc-main .pm')).toBeVisible();
      await expect(page.locator('html')).toHaveClass(/show--preferences/);

      // Wait for the first navigation's fallback animation to finish so its cleanup
      // does not strip data-astro-transition-fallback during the back navigation.
      await expect(page.locator('html')).not.toHaveAttribute('data-astro-transition-fallback');

      await page.evaluate(() => {
        const w = window as unknown as {
          __afterSwapCount: number;
          __closedInGap?: boolean;
        };
        document.addEventListener(
          'astro:before-swap',
          () => {
            const countAtBeforeSwap = w.__afterSwapCount;
            // Close from inside the page: a round trip through Playwright could miss the short gap.
            setTimeout(() => {
              const inGap = w.__afterSwapCount === countAtBeforeSwap;
              document.querySelector<HTMLElement>('#cc-main .pm__close-btn')?.click();
              const closedNow = !document.documentElement.classList.contains('show--preferences');
              w.__closedInGap = inGap && closedNow;
            }, 0);
          },
          { once: true }
        );
      });

      await page.evaluate(() => history.back());
      await page.waitForURL(`${site.url}/`);
      await expect
        .poll(() =>
          page.evaluate(() => (window as unknown as { __afterSwapCount: number }).__afterSwapCount)
        )
        .toBe(2);

      const closedInGap = await page.evaluate(
        () => (window as unknown as { __closedInGap?: boolean }).__closedInGap
      );
      expect(closedInGap).toBe(true);
      await expect(page.locator('html')).not.toHaveClass(/show--preferences/);
      await expect(page.locator('#cc-main .pm')).toBeHidden();
    });
  });

  test('12. [new] dynamically appended [data-cc="show-preferencesModal"] button opens preferences', async ({
    page,
    site,
  }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();

    await page.evaluate(() => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'dynamic-prefs';
      btn.setAttribute('data-cc', 'show-preferencesModal');
      btn.textContent = 'Dynamic preferences';
      document.body.appendChild(btn);
    });

    await page.locator('#dynamic-prefs').click();
    await expect(page.locator('#cc-main .pm')).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/show--preferences/);
  });

  test.describe('13. [new] public/ CSS override', () => {
    test.use({ variant: 'public-css' });

    test('site CSS from public/ linked in <head> wins over library', async ({ page, site }) => {
      await page.goto(site.url);
      const acceptAllBtn = page.locator('#cc-main .cm [data-role="all"]');
      await expect(acceptAllBtn).toBeVisible();
      await expect(acceptAllBtn).toHaveCSS('background-color', 'rgb(1, 2, 3)');
    });
  });

  test.describe('14. [new] banner text matches configured categories', () => {
    test('ga4 only (PL) does not mention marketing', async ({ context, page }) => {
      const site = await openSite(context, page, 'basic-ga4-pl');
      try {
        await page.goto(site.url);
        const desc = page.locator('#cc-main .cm .cm__desc');
        await expect(desc).toBeVisible();
        await expect(desc).toContainText(/analityczn/i);
        await expect(desc).not.toContainText(/marketing/i);
      } finally {
        await site.close();
      }
    });

    test('ga4 only (EN) does not mention marketing', async ({ context, page }) => {
      const site = await openSite(context, page, 'basic-ga4');
      try {
        await page.goto(site.url);
        const desc = page.locator('#cc-main .cm .cm__desc');
        await expect(desc).toBeVisible();
        await expect(desc).toContainText(/analytics/i);
        await expect(desc).not.toContainText(/marketing/i);
      } finally {
        await site.close();
      }
    });

    test('ga4 + meta (PL) mentions both analytics and marketing', async ({ context, page }) => {
      const site = await openSite(context, page, 'basic-ga4-meta-pl');
      try {
        await page.goto(site.url);
        const desc = page.locator('#cc-main .cm .cm__desc');
        await expect(desc).toBeVisible();
        await expect(desc).toContainText(/analityczn/i);
        await expect(desc).toContainText(/marketingow/i);
      } finally {
        await site.close();
      }
    });

    test('ga4 + meta (EN) mentions both analytics and marketing', async ({ context, page }) => {
      const site = await openSite(context, page, 'basic-ga4-meta');
      try {
        await page.goto(site.url);
        const desc = page.locator('#cc-main .cm .cm__desc');
        await expect(desc).toBeVisible();
        await expect(desc).toContainText(/analytics/i);
        await expect(desc).toContainText(/marketing/i);
      } finally {
        await site.close();
      }
    });
  });

  test.describe('15. [new] badge accessibility and CSS variable color', () => {
    test('text badge has no aria-label and uses --cc-btn-secondary-color', async ({
      context,
      page,
    }) => {
      const site = await openSite(context, page, 'badge-text');
      try {
        await page.goto(site.url);
        const badge = page.locator('body > button[data-cc="show-preferencesModal"]');
        await expect(badge).toBeVisible();
        await expect(badge).toHaveText('Cookies');
        expect(await badge.getAttribute('aria-label')).toBeNull();
        await expect(badge).toHaveCSS('color', 'rgb(10, 20, 30)');
      } finally {
        await site.close();
      }
    });

    test('emoji badge has aria-label and uses --cc-btn-secondary-color', async ({
      context,
      page,
    }) => {
      const site = await openSite(context, page, 'badge-emoji');
      try {
        await page.goto(site.url);
        const badge = page.locator('body > button[data-cc="show-preferencesModal"]');
        await expect(badge).toBeVisible();
        const ariaLabel = await badge.getAttribute('aria-label');
        expect(ariaLabel).toBeTruthy();
        await expect(badge).toHaveCSS('color', 'rgb(10, 20, 30)');
      } finally {
        await site.close();
      }
    });
  });

  test('16. [new] hanging banner CSS request does not block banner', async ({ page, site }) => {
    let hungCssRequests = 0;
    await page.route('**/cookieconsent*.css', () => {
      hungCssRequests += 1;
    });

    try {
      await page.goto(site.url, { waitUntil: 'domcontentloaded' });
      await expect.poll(() => hungCssRequests).toBeGreaterThan(0);

      const banner = page.locator('#cc-main .cm');
      await expect(page.locator('html')).toHaveClass(/show--consent/, { timeout: 6000 });
      await expect(banner).toBeVisible();

      await page.locator('#cc-main .cm [data-role="all"]').click();
      await expect(page.locator('html')).not.toHaveClass(/show--consent/);
      await expect.poll(() => site.getCcCookie()).not.toBeNull();
      expect((await site.getCcCookie())?.categories).toEqual([
        'necessary',
        'analytics',
        'marketing',
      ]);

      // vanilla-cookieconsent 3.3 runs its callbacks shortly after the click, not synchronously.
      await expect
        .poll(() =>
          page.evaluate(() => {
            const w = window as unknown as {
              __acm: { hasConsent: (cat: string) => boolean };
            };
            return {
              analytics: w.__acm.hasConsent('analytics'),
              marketing: w.__acm.hasConsent('marketing'),
            };
          })
        )
        .toEqual({ analytics: true, marketing: true });
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
});

test.describe('Release 0.2.2 features', () => {
  test.describe('17. withdrawal on a subdomain clears parent-domain tracking cookies', () => {
    for (const host of ['shop.acmtest.test', 'a.b.acmtest.test', 'www.acmtest.test']) {
      test(`clears tracking cookies on .acmtest.test from ${host}`, async ({
        context,
        page,
        site,
      }) => {
        const hostUrl = await serveOnHost(context, site.url, host);
        await page.goto(hostUrl);
        await expect(page.locator('#cc-main .cm')).toBeVisible();

        await page.locator('#cc-main .cm [data-role="all"]').click();
        await expect(page.locator('#cc-main .cm')).toBeHidden();
        await expect.poll(() => site.getCcCookie()).not.toBeNull();

        const trackingCookies = ['_ga', '_ga_TEST12345', '_fbp', '_gcl_au'];
        await context.addCookies(
          [...trackingCookies, 'basket'].map((name) => ({
            name,
            value: 'test-value',
            domain: '.acmtest.test',
            path: '/',
          }))
        );

        const beforeNames = (await context.cookies()).map((c) => c.name);
        for (const name of [...trackingCookies, 'basket']) {
          expect(beforeNames).toContain(name);
        }

        await page.locator('#open-prefs').click();
        await expect(page.locator('#cc-main .pm')).toBeVisible();

        await Promise.all([
          page.waitForEvent('load'),
          page.locator('#cc-main .pm [data-role="necessary"]').click(),
        ]);

        const afterNames = (await context.cookies()).map((c) => c.name);
        for (const name of trackingCookies) {
          expect(afterNames).not.toContain(name);
        }
        expect(afterNames).toContain('basket');
        expect(afterNames).toContain('cc_cookie');

        const categories = await page.evaluate(
          () => (window as unknown as { __acm?: { categories: string[] } }).__acm?.categories
        );
        expect(categories).toEqual(['necessary']);
      });
    }
  });

  test('18. first decision necessary only on shop.acmtest.test clears pre-existing _ga without reload loop', async ({
    context,
    page,
    site,
  }) => {
    const hostUrl = await serveOnHost(context, site.url, 'shop.acmtest.test');
    await context.addCookies([
      {
        name: '_ga',
        value: 'GA1.1.123456.789012',
        domain: '.acmtest.test',
        path: '/',
      },
    ]);

    await page.goto(hostUrl);
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    let navigationsAfterClick = 0;
    const onNav = (frame: unknown): void => {
      if (frame === page.mainFrame()) {
        navigationsAfterClick += 1;
      }
    };
    page.on('framenavigated', onNav);

    await page.locator('#cc-main .cm [data-role="necessary"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect.poll(() => site.getCcCookie()).not.toBeNull();

    await expect
      .poll(async () => (await context.cookies()).some((c) => c.name === '_ga'))
      .toBe(false);

    expect(navigationsAfterClick).toBeLessThanOrEqual(1);
    page.off('framenavigated', onNav);

    await page.reload();
    await expectNoBanner(page);
  });

  test('19. head script blocked by CSP logs one console error and leaves window.__acm undefined', async ({
    context,
    page,
    site,
  }) => {
    const blockedErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && msg.text().includes('[@krysmalskipl/astro-consent-mode]')) {
        blockedErrors.push(msg.text());
      }
    });

    await page.route(`${site.url}/`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: {
          ...response.headers(),
          'content-security-policy': "script-src 'self'; style-src 'self'",
        },
      });
    });

    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    const hasAcmBlocked = await page.evaluate(
      () => typeof (window as unknown as { __acm?: unknown }).__acm !== 'undefined'
    );
    expect(hasAcmBlocked).toBe(false);
    await expect.poll(() => blockedErrors.length).toBe(1);
    expect(blockedErrors).toHaveLength(1);

    const normalPage = await context.newPage();
    try {
      const normalErrors: string[] = [];
      normalPage.on('console', (msg) => {
        if (msg.type() === 'error' && msg.text().includes('[@krysmalskipl/astro-consent-mode]')) {
          normalErrors.push(msg.text());
        }
      });

      await normalPage.goto(site.url);
      await expect(normalPage.locator('#cc-main .cm')).toBeVisible();

      const hasAcmNormal = await normalPage.evaluate(
        () => typeof (window as unknown as { __acm?: unknown }).__acm !== 'undefined'
      );
      expect(hasAcmNormal).toBe(true);
      expect(normalErrors).toEqual([]);
    } finally {
      await normalPage.close();
    }
  });
});
