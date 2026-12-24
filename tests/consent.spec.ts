import type { Page } from '@playwright/test';
import { expect, expectNoBanner, openSite, test, type SiteSession } from './helpers';

test.describe('Consent mode core', () => {
  test('1. basic mode before choice: banner visible, no external request, default denied', async ({
    page,
    site,
  }) => {
    await page.goto(site.url);

    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/show--consent/);
    expect(site.externalRequests).toEqual([]);

    const dl = await site.getDataLayer();
    const defaultCall = dl.find((entry) => entry[0] === 'consent' && entry[1] === 'default');
    expect(defaultCall).toBeDefined();
    expect(defaultCall?.[2]).toMatchObject({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
      personalization_storage: 'denied',
    });
  });

  test('2. accept all (ga4 + meta): gtag & fbevents once, update granted, acm:consent detail', async ({
    page,
    site,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __acmEvents: unknown[] }).__acmEvents = [];
      window.addEventListener('acm:consent', (event) => {
        (window as unknown as { __acmEvents: unknown[] }).__acmEvents.push(
          (event as CustomEvent).detail
        );
      });
    });

    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect(page.locator('html')).not.toHaveClass(/show--consent/);

    await expect
      .poll(() => site.externalRequests.filter((u) => u.includes('googletagmanager.com/gtag/js')).length)
      .toBe(1);
    await expect
      .poll(() => site.externalRequests.filter((u) => u.includes('connect.facebook.net/en_US/fbevents.js')).length)
      .toBe(1);
    expect(site.externalRequests).toHaveLength(2);

    const dl = await site.getDataLayer();
    const updateCall = dl.find((entry) => entry[0] === 'consent' && entry[1] === 'update');
    expect(updateCall?.[2]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      personalization_storage: 'granted',
    });

    const events = await page.evaluate(
      () => (window as unknown as { __acmEvents: unknown[] }).__acmEvents
    );
    expect(events).toEqual([
      {
        categories: ['necessary', 'analytics', 'marketing'],
        analytics: true,
        marketing: true,
        source: 'decision',
      },
    ]);
  });

  test('3. necessary only: no external request, hasConsent false, no banner after reload', async ({
    page,
    site,
  }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    await page.locator('#cc-main .cm [data-role="necessary"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect.poll(() => site.getCcCookie()).not.toBeNull();

    expect(site.externalRequests).toEqual([]);

    const initialConsent = await page.evaluate(() => {
      const w = window as unknown as {
        __acm: { hasConsent: (cat: string) => boolean };
        __acmClient: { hasConsent: (cat: string) => boolean };
      };
      return {
        headAnalytics: w.__acm.hasConsent('analytics'),
        headMarketing: w.__acm.hasConsent('marketing'),
        clientAnalytics: w.__acmClient.hasConsent('analytics'),
        clientMarketing: w.__acmClient.hasConsent('marketing'),
      };
    });
    expect(initialConsent).toEqual({
      headAnalytics: false,
      headMarketing: false,
      clientAnalytics: false,
      clientMarketing: false,
    });

    await page.reload();
    await expectNoBanner(page);
    expect(site.externalRequests).toEqual([]);
  });

  test.describe('advanced mode', () => {
    test.use({ variant: 'advanced-gtm-meta' });

    test('4. advanced mode with GTM: gtm.js requested before choice, default denied, Meta not requested', async ({
      page,
      site,
    }) => {
      await page.goto(site.url);
      await expect(page.locator('#cc-main .cm')).toBeVisible();

      await expect
        .poll(() =>
          site.externalRequests.filter((u) =>
            u.includes('googletagmanager.com/gtm.js?id=GTM-TEST123')
          ).length
        )
        .toBe(1);
      expect(site.externalRequests.some((u) => u.includes('fbevents.js'))).toBe(false);

      const dl = await site.getDataLayer();
      const defaultCall = dl.find((entry) => entry[0] === 'consent' && entry[1] === 'default');
      expect(defaultCall?.[2]).toMatchObject({
        analytics_storage: 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        personalization_storage: 'denied',
      });
      const grantedUpdate = dl.find(
        (entry) =>
          entry[0] === 'consent' &&
          entry[1] === 'update' &&
          (entry[2] as Record<string, unknown>)?.analytics_storage === 'granted'
      );
      expect(grantedUpdate).toBeUndefined();
    });
  });

  test('5. returning visitor: consent applied by head script, no banner', async ({
    page,
    site,
  }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect.poll(() => site.getCcCookie()).not.toBeNull();

    site.clearExternalRequests();
    await page.addInitScript(() => {
      (window as unknown as { __headEvents: unknown[] }).__headEvents = [];
      window.addEventListener('acm:consent', (event) => {
        (window as unknown as { __headEvents: unknown[] }).__headEvents.push({
          detail: (event as CustomEvent).detail,
          readyState: document.readyState,
        });
      });
    });

    await page.reload();

    await expect
      .poll(() => site.externalRequests.filter((u) => u.includes('googletagmanager.com/gtag/js')).length)
      .toBe(1);
    await expect
      .poll(() => site.externalRequests.filter((u) => u.includes('connect.facebook.net/en_US/fbevents.js')).length)
      .toBe(1);

    await expectNoBanner(page);

    const headEvents = await page.evaluate(
      () => (window as unknown as { __headEvents: Array<{ detail: unknown; readyState: string }> }).__headEvents
    );
    expect(headEvents[0]).toEqual({
      detail: {
        categories: ['necessary', 'analytics', 'marketing'],
        analytics: true,
        marketing: true,
        source: 'restore',
      },
      readyState: 'loading',
    });

    const dl = await site.getDataLayer();
    const updateCall = dl.find((entry) => entry[0] === 'consent' && entry[1] === 'update');
    expect(updateCall?.[2]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'granted',
    });
  });

  test('6. withdrawal: cookies cleared and consent denied after choosing necessary only in preferences', async ({
    context,
    page,
    site,
  }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect
      .poll(() => site.externalRequests.filter((u) => u.includes('fbevents.js')).length)
      .toBe(1);

    const targetCookies = ['_ga', '_gid', '_fbp', '_gcl_au'];
    await context.addCookies(
      targetCookies.map((name) => ({
        name,
        value: 'test-value',
        url: site.url,
      }))
    );

    const beforeNames = (await context.cookies()).map((c) => c.name);
    for (const name of targetCookies) {
      expect(beforeNames).toContain(name);
    }

    await page.locator('#open-prefs').click();
    await expect(page.locator('#cc-main .pm')).toBeVisible();
    await page.locator('#cc-main .pm [data-role="necessary"]').click();

    await expect
      .poll(async () => {
        const names = (await context.cookies()).map((c) => c.name);
        return targetCookies.some((t) => names.includes(t));
      })
      .toBe(false);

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

    // The withdrawal reloads the page, so a read can hit a destroyed context: retry until it settles.
    await expect(async () => {
      const dl = await site.getDataLayer();
      const consentCalls = dl.filter((entry) => entry[0] === 'consent');
      const lastConsent = consentCalls[consentCalls.length - 1];
      expect(lastConsent?.[2]).toMatchObject({
        analytics_storage: 'denied',
        ad_storage: 'denied',
      });
    }).toPass({ timeout: 5000 });
  });

  async function acceptOnGa4ThenSwitchToGa4Meta(page: Page, site: SiteSession): Promise<void> {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect
      .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
      .toBe('necessary,analytics');

    site.setVariant('basic-ga4-meta');
    site.clearExternalRequests();
    await page.reload();
    await expect(page.locator('#cc-main .cm')).toBeVisible();
  }

  test.describe('7. re-prompt when site gains a category', () => {
    test.use({ variant: 'basic-ga4' });

    test('7. initial re-prompt: banner back, analytics granted, marketing denied, no Meta request', async ({
      page,
      site,
    }) => {
      await acceptOnGa4ThenSwitchToGa4Meta(page, site);

      await expect
        .poll(() => site.externalRequests.filter((u) => u.includes('googletagmanager.com/gtag/js')).length)
        .toBe(1);
      expect(site.externalRequests.some((u) => u.includes('fbevents.js'))).toBe(false);

      const state = await page.evaluate(() => {
        const w = window as unknown as {
          __acm: { hasConsent: (cat: string) => boolean };
        };
        return {
          analytics: w.__acm.hasConsent('analytics'),
          marketing: w.__acm.hasConsent('marketing'),
        };
      });
      expect(state).toEqual({ analytics: true, marketing: false });

      const dl = await site.getDataLayer();
      const updateCall = dl.find((entry) => entry[0] === 'consent' && entry[1] === 'update');
      expect(updateCall?.[2]).toMatchObject({
        analytics_storage: 'granted',
        ad_storage: 'denied',
      });
    });

    test('7a. re-prompt accept all: no banner after reload, both categories granted', async ({
      page,
      site,
    }) => {
      await acceptOnGa4ThenSwitchToGa4Meta(page, site);

      await page.locator('#cc-main .cm [data-role="all"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();
      await expect
        .poll(() => site.externalRequests.filter((u) => u.includes('fbevents.js')).length)
        .toBe(1);
      await expect
        .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
        .toBe('necessary,analytics,marketing');

      await page.reload();
      await expectNoBanner(page);

      const cookie = await site.getCcCookie();
      expect(cookie?.categories).toEqual(['necessary', 'analytics', 'marketing']);
    });

    test('7b. re-prompt necessary only: no banner after reload, only necessary kept', async ({
      page,
      site,
    }) => {
      await acceptOnGa4ThenSwitchToGa4Meta(page, site);

      await page.locator('#cc-main .cm [data-role="necessary"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();
      await expect
        .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
        .toBe('necessary,analytics,marketing');

      await page.reload();
      await expectNoBanner(page);

      const cookie = await site.getCcCookie();
      expect(cookie?.categories).toEqual(['necessary']);
    });

    test('7c. re-prompt save same choice in preferences: no banner after reload, analytics kept', async ({
      page,
      site,
    }) => {
      await acceptOnGa4ThenSwitchToGa4Meta(page, site);

      await page.locator('#cc-main .cm [data-role="show"]').click();
      await expect(page.locator('#cc-main .pm')).toBeVisible();
      await page.locator('#cc-main .pm [data-role="save"]').click();

      await expect(page.locator('#cc-main .pm')).toBeHidden();
      await expect(page.locator('#cc-main .cm')).toBeHidden();
      await expect
        .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
        .toBe('necessary,analytics,marketing');

      await page.reload();
      await expectNoBanner(page);

      const cookie = await site.getCcCookie();
      expect(cookie?.categories).toEqual(['necessary', 'analytics']);
    });

    test('7d. re-prompt closing preferences with Escape: banner comes back after reload', async ({
      page,
      site,
    }) => {
      await acceptOnGa4ThenSwitchToGa4Meta(page, site);

      await page.locator('#cc-main .cm [data-role="show"]').click();
      await expect(page.locator('#cc-main .pm')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('html')).not.toHaveClass(/show--preferences/);

      await page.reload();
      await expect(page.locator('#cc-main .cm')).toBeVisible();
    });
  });

  test("8. onConsent('marketing') runs once after consent; revision bump shows banner again", async ({
    context,
    page,
  }) => {
    const site = await openSite(context, page, 'basic-ga4-meta');
    try {
      await page.goto(site.url);
      await expect(page.locator('#cc-main .cm')).toBeVisible();

      const beforeCount = await page.evaluate(
        () => (window as unknown as { __marketingOnConsentCount: number }).__marketingOnConsentCount
      );
      expect(beforeCount).toBe(0);

      await page.locator('#cc-main .cm [data-role="all"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as unknown as { __marketingOnConsentCount: number })
                .__marketingOnConsentCount
          )
        )
        .toBe(1);

      await page.locator('#open-prefs').click();
      await expect(page.locator('#cc-main .pm')).toBeVisible();
      await page.locator('#cc-main .pm [data-role="save"]').click();
      await expect(page.locator('#cc-main .pm')).toBeHidden();

      await page.evaluate(() => {
        const w = window as unknown as {
          __acm: { apply: (categories: string[]) => void };
        };
        w.__acm.apply(['necessary', 'analytics', 'marketing']);
      });

      const afterReapplyCount = await page.evaluate(
        () => (window as unknown as { __marketingOnConsentCount: number }).__marketingOnConsentCount
      );
      expect(afterReapplyCount).toBe(1);

      site.setVariant('basic-ga4-meta-rev1');
      await page.reload();
      await expect(page.locator('#cc-main .cm')).toBeVisible();
    } finally {
      await site.close();
    }
  });
});
