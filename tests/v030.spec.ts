import type { Page } from '@playwright/test';
import {
  expect,
  expectNoBanner,
  getTextVersion,
  installExternalBlocker,
  openSite,
  runSetup,
  startAstroDevServer,
  startSwappableServer,
  test,
  waitForQuietFrames,
  type CcCookie,
} from './helpers';
import { VARIANTS } from './variants';

interface DecisionDetail {
  action: 'first' | 'change' | 'reconfirm';
  timestamp: string;
  consentId: string;
  consentTimestamp: string;
  revision: number;
  language: string;
  textVersion: string;
  acceptedCategories: string[];
  rejectedCategories: string[];
}

interface ConsentDetail {
  categories: string[];
  analytics: boolean;
  marketing: boolean;
  source: 'restore' | 'sync' | 'decision';
}

interface RecordedEvent {
  type: 'consent' | 'decision';
  detail: ConsentDetail | DecisionDetail;
}

const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const HEX8_RE = /^[0-9a-f]{8}$/;

async function installEventRecorders(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __acmLog: Array<{ type: string; detail: unknown }>;
      __acmDecisions: unknown[];
      __acmConsents: unknown[];
    };
    w.__acmLog = [];
    w.__acmDecisions = [];
    w.__acmConsents = [];

    window.addEventListener('acm:consent', (event) => {
      const detail = (event as CustomEvent).detail;
      w.__acmConsents.push(detail);
      w.__acmLog.push({ type: 'consent', detail });
    });

    window.addEventListener('acm:decision', (event) => {
      const detail = (event as CustomEvent).detail;
      w.__acmDecisions.push(detail);
      w.__acmLog.push({ type: 'decision', detail });
    });
  });
}

async function getDecisions(page: Page): Promise<DecisionDetail[]> {
  return page.evaluate(
    () => (window as unknown as { __acmDecisions: DecisionDetail[] }).__acmDecisions ?? []
  );
}

async function getConsents(page: Page): Promise<ConsentDetail[]> {
  return page.evaluate(
    () => (window as unknown as { __acmConsents: ConsentDetail[] }).__acmConsents ?? []
  );
}

async function getEventLog(page: Page): Promise<RecordedEvent[]> {
  return page.evaluate(
    () => (window as unknown as { __acmLog: RecordedEvent[] }).__acmLog ?? []
  );
}

async function clearRecordedEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __acmLog: unknown[];
      __acmDecisions: unknown[];
      __acmConsents: unknown[];
    };
    w.__acmLog = [];
    w.__acmDecisions = [];
    w.__acmConsents = [];
  });
}

function assertValidDecision(
  detail: DecisionDetail,
  expected: {
    action: 'first' | 'change' | 'reconfirm';
    acceptedCategories: string[];
    rejectedCategories: string[];
    revision: number;
    language: string;
  },
  cookie: CcCookie | null
): void {
  expect(detail.action).toBe(expected.action);
  expect(detail.acceptedCategories).toEqual(expected.acceptedCategories);
  expect(detail.rejectedCategories).toEqual(expected.rejectedCategories);
  expect(detail.revision).toBe(expected.revision);
  expect(detail.language).toBe(expected.language);
  expect(detail.textVersion).toMatch(HEX8_RE);

  expect(typeof detail.consentId).toBe('string');
  expect(detail.consentId.length).toBeGreaterThan(0);
  if (cookie?.consentId) {
    expect(detail.consentId).toBe(cookie.consentId);
  }

  expect(detail.timestamp).toMatch(ISO_TIMESTAMP_RE);
  const tsMs = Date.parse(detail.timestamp);
  expect(Number.isNaN(tsMs)).toBe(false);
  expect(Math.abs(Date.now() - tsMs)).toBeLessThan(60_000);

  expect(detail.consentTimestamp).toMatch(ISO_TIMESTAMP_RE);
  expect(Number.isNaN(Date.parse(detail.consentTimestamp))).toBe(false);
  if (cookie?.consentTimestamp) {
    expect(Date.parse(detail.consentTimestamp)).toBe(Date.parse(cookie.consentTimestamp));
  }
}

test.describe('0.3.0 - point 1: categories option', () => {
  test.use({ variant: 'gtm-analytics-only' });

  test('GTM with categories: ["analytics"] hides marketing, keeps ad_* denied, and re-prompts when marketing is added', async ({
    page,
    site,
  }) => {
    await page.goto(site.url);

    const bannerDesc = page.locator('#cc-main .cm .cm__desc');
    await expect(bannerDesc).toBeVisible();
    await expect(bannerDesc).not.toContainText(/marketing|ads/i);

    await page.locator('#cc-main .cm [data-role="show"]').click();
    const pm = page.locator('#cc-main .pm');
    await expect(pm).toBeVisible();
    await expect(pm.locator('input[value="analytics"]')).toHaveCount(1);
    await expect(pm.locator('input[value="marketing"]')).toHaveCount(0);
    await expect(pm).not.toContainText(/marketing|personalization/i);

    await pm.locator('.pm__close-btn').click();
    await expect(pm).toBeHidden();

    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();

    await expect
      .poll(() =>
        site.externalRequests.filter((u) =>
          u.includes('googletagmanager.com/gtm.js?id=GTM-TEST123')
        ).length
      )
      .toBe(1);

    const dl = await site.getDataLayer();
    const updateCall = dl.find((entry) => entry[0] === 'consent' && entry[1] === 'update');
    expect(updateCall).toBeDefined();
    expect(updateCall?.[2]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      personalization_storage: 'denied',
    });

    const state = await page.evaluate(() => {
      const w = window as unknown as { __acm: { hasConsent: (cat: string) => boolean } };
      return {
        analytics: w.__acm.hasConsent('analytics'),
        marketing: w.__acm.hasConsent('marketing'),
      };
    });
    expect(state).toEqual({ analytics: true, marketing: false });

    await expect
      .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
      .toBe('necessary,analytics');

    site.setVariant('gtm-both');
    await page.reload();
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();

    await expect
      .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
      .toBe('necessary,analytics,marketing');

    const dlAfter = await site.getDataLayer();
    const updatesAfter = dlAfter.filter((entry) => entry[0] === 'consent' && entry[1] === 'update');
    expect(updatesAfter[updatesAfter.length - 1]?.[2]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      personalization_storage: 'granted',
    });
  });

  test('window.__acm.apply drops unconfigured marketing from state, hasConsent, acm:consent detail, and dataLayer', async ({
    page,
    site,
  }) => {
    await installEventRecorders(page);
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await clearRecordedEvents(page);

    const state = await page.evaluate(() => {
      const w = window as unknown as {
        __acm: {
          categories: string[];
          hasConsent: (cat: string) => boolean;
          apply: (cats: string[], source?: string) => void;
        };
        __acmClient: {
          hasConsent: (cat: 'analytics' | 'marketing') => boolean;
        };
      };
      w.__acm.apply(['necessary', 'analytics', 'marketing']);
      return {
        categories: w.__acm.categories,
        acmHasAnalytics: w.__acm.hasConsent('analytics'),
        acmHasMarketing: w.__acm.hasConsent('marketing'),
        clientHasAnalytics: w.__acmClient.hasConsent('analytics'),
        clientHasMarketing: w.__acmClient.hasConsent('marketing'),
      };
    });

    expect(state).toEqual({
      categories: ['necessary', 'analytics'],
      acmHasAnalytics: true,
      acmHasMarketing: false,
      clientHasAnalytics: true,
      clientHasMarketing: false,
    });

    const consents = await getConsents(page);
    expect(consents).toHaveLength(1);
    expect(consents[0].categories).toEqual(['necessary', 'analytics']);
    expect(consents[0].categories).not.toContain('marketing');
    expect(consents[0].analytics).toBe(true);
    expect(consents[0].marketing).toBe(false);

    const dl = await site.getDataLayer();
    const updates = dl.filter((entry) => entry[0] === 'consent' && entry[1] === 'update');
    expect(updates).toHaveLength(1);
    expect(updates[0]?.[2]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      personalization_storage: 'denied',
    });
    expect(
      updates.some((entry) => (entry[2] as Record<string, unknown>)?.ad_storage === 'granted')
    ).toBe(false);
  });
});

test.describe('0.3.0 - point 2: acm:decision event', () => {
  test('accept all emits exactly one first decision after acm:consent', async ({ page, site }) => {
    await installEventRecorders(page);
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();

    await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
    await waitForQuietFrames(page, 200);

    const decisions = await getDecisions(page);
    expect(decisions).toHaveLength(1);
    const cookie = await site.getCcCookie();
    assertValidDecision(
      decisions[0],
      {
        action: 'first',
        acceptedCategories: ['necessary', 'analytics', 'marketing'],
        rejectedCategories: [],
        revision: 0,
        language: 'en',
      },
      cookie
    );

    const log = await getEventLog(page);
    const consentIdx = log.findIndex((e) => e.type === 'consent');
    const decisionIdx = log.findIndex((e) => e.type === 'decision');
    expect(consentIdx).toBeGreaterThanOrEqual(0);
    expect(decisionIdx).toBeGreaterThan(consentIdx);
  });

  test('necessary only emits one first decision with rejectedCategories', async ({
    page,
    site,
  }) => {
    await installEventRecorders(page);
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    await page.locator('#cc-main .cm [data-role="necessary"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();

    await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
    await waitForQuietFrames(page, 200);

    const decisions = await getDecisions(page);
    expect(decisions).toHaveLength(1);
    assertValidDecision(
      decisions[0],
      {
        action: 'first',
        acceptedCategories: ['necessary'],
        rejectedCategories: ['analytics', 'marketing'],
        revision: 0,
        language: 'en',
      },
      await site.getCcCookie()
    );
  });

  test.describe('necessary only with single configured category', () => {
    test.use({ variant: 'basic-ga4' });

    test('rejectedCategories contains only configured categories', async ({ page, site }) => {
      await installEventRecorders(page);
      await page.goto(site.url);
      await expect(page.locator('#cc-main .cm')).toBeVisible();

      await page.locator('#cc-main .cm [data-role="necessary"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();

      await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
      await waitForQuietFrames(page, 200);

      const decisions = await getDecisions(page);
      expect(decisions).toHaveLength(1);
      assertValidDecision(
        decisions[0],
        {
          action: 'first',
          acceptedCategories: ['necessary'],
          rejectedCategories: ['analytics'],
          revision: 0,
          language: 'en',
        },
        await site.getCcCookie()
      );
    });
  });

  test('change in preferences emits exactly one change decision', async ({ page, site }) => {
    await installEventRecorders(page);
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    await page.locator('#cc-main .cm [data-role="necessary"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
    const firstDecision = (await getDecisions(page))[0];

    await clearRecordedEvents(page);

    await page.locator('#open-prefs').click();
    await expect(page.locator('#cc-main .pm')).toBeVisible();
    await page
      .locator('#cc-main .pm label.section__toggle-wrapper:has(input[value="analytics"])')
      .click();
    await expect(page.locator('#cc-main .pm input[value="analytics"]')).toBeChecked();
    await page.locator('#cc-main .pm [data-role="save"]').click();
    await expect(page.locator('#cc-main .pm')).toBeHidden();

    await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
    await waitForQuietFrames(page, 200);

    const decisions = await getDecisions(page);
    expect(decisions).toHaveLength(1);
    assertValidDecision(
      decisions[0],
      {
        action: 'change',
        acceptedCategories: ['necessary', 'analytics'],
        rejectedCategories: ['marketing'],
        revision: 0,
        language: 'en',
      },
      await site.getCcCookie()
    );
    expect(decisions[0].consentId).toBe(firstDecision.consentId);
    expect(decisions[0].consentTimestamp).toBe(firstDecision.consentTimestamp);
  });

  test('withdrawal with _ga present fires acm:decision before reload and sendBeacon reaches server', async ({
    context,
    page,
    site,
  }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect.poll(() => site.getCcCookie()).not.toBeNull();

    await context.addCookies([
      {
        name: '_ga',
        value: 'GA1.1.123456.789012',
        url: site.url,
      },
    ]);

    await page.evaluate(() => {
      sessionStorage.removeItem('__acmSavedDecisions');
      window.addEventListener('acm:decision', (event) => {
        const detail = (event as CustomEvent).detail;
        const existing = JSON.parse(sessionStorage.getItem('__acmSavedDecisions') || '[]');
        existing.push(detail);
        sessionStorage.setItem('__acmSavedDecisions', JSON.stringify(existing));
        navigator.sendBeacon('/__beacon', JSON.stringify(detail));
      });
    });

    await installEventRecorders(page);

    await page.locator('#open-prefs').click();
    await expect(page.locator('#cc-main .pm')).toBeVisible();

    // Playwright's request interception drops most beacons sent right before a reload in WebKit (without it
    // none are lost). Nothing external is requested from here on: basic mode without consent loads no tags.
    await context.unrouteAll({ behavior: 'wait' });

    await Promise.all([
      page.waitForEvent('load'),
      page.locator('#cc-main .pm [data-role="necessary"]').click(),
    ]);

    await expect
      .poll(async () => (await context.cookies()).some((c) => c.name === '_ga'))
      .toBe(false);

    const stored = await page.evaluate(
      () =>
        JSON.parse(
          sessionStorage.getItem('__acmSavedDecisions') || '[]'
        ) as DecisionDetail[]
    );
    expect(stored).toHaveLength(1);
    const cookie = await site.getCcCookie();
    assertValidDecision(
      stored[0],
      {
        action: 'change',
        acceptedCategories: ['necessary'],
        rejectedCategories: ['analytics', 'marketing'],
        revision: 0,
        language: 'en',
      },
      cookie
    );

    await expect.poll(() => site.beacons.length).toBe(1);
    expect(site.beacons).toHaveLength(1);
    const beaconPayload = JSON.parse(site.beacons[0]) as DecisionDetail;
    assertValidDecision(
      beaconPayload,
      {
        action: 'change',
        acceptedCategories: ['necessary'],
        rejectedCategories: ['analytics', 'marketing'],
        revision: 0,
        language: 'en',
      },
      cookie
    );

    await expect
      .poll(() => getConsents(page).then((c) => c.some((e) => e.source === 'sync')))
      .toBe(true);
    await waitForQuietFrames(page, 200);
    expect(await getDecisions(page)).toEqual([]);
  });

  test.describe('re-prompt decisions', () => {
    test.use({ variant: 'basic-ga4' });

    test('re-prompt with the same choice emits exactly one reconfirm decision', async ({
      page,
      site,
    }) => {
      await page.goto(site.url);
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await page.locator('#cc-main .cm [data-role="all"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();
      await expect
        .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
        .toBe('necessary,analytics');

      site.setVariant('basic-ga4-meta');
      await installEventRecorders(page);
      await page.reload();
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await expect
        .poll(() => getConsents(page).then((c) => c.some((e) => e.source === 'sync')))
        .toBe(true);
      await waitForQuietFrames(page, 150);
      expect(await getDecisions(page)).toEqual([]);

      const updatesBeforeDecision = (await site.getDataLayer()).filter(
        (entry) => entry[0] === 'consent' && entry[1] === 'update'
      );
      expect(updatesBeforeDecision).toHaveLength(1);

      await page.locator('#cc-main .cm [data-role="show"]').click();
      await expect(page.locator('#cc-main .pm')).toBeVisible();
      await page.locator('#cc-main .pm [data-role="save"]').click();
      await expect(page.locator('#cc-main .pm')).toBeHidden();
      await expect(page.locator('#cc-main .cm')).toBeHidden();

      await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
      await waitForQuietFrames(page, 250);

      const decisions = await getDecisions(page);
      expect(decisions).toHaveLength(1);
      assertValidDecision(
        decisions[0],
        {
          action: 'reconfirm',
          acceptedCategories: ['necessary', 'analytics'],
          rejectedCategories: ['marketing'],
          revision: 0,
          language: 'en',
        },
        await site.getCcCookie()
      );

      const decisionConsents = (await getConsents(page)).filter((c) => c.source === 'decision');
      expect(decisionConsents).toEqual([
        {
          categories: ['necessary', 'analytics'],
          analytics: true,
          marketing: false,
          source: 'decision',
        },
      ]);

      const updatesAfterReconfirm = (await site.getDataLayer()).filter(
        (entry) => entry[0] === 'consent' && entry[1] === 'update'
      );
      expect(updatesAfterReconfirm).toHaveLength(2);
      expect(updatesAfterReconfirm[1]?.[2]).toMatchObject({
        analytics_storage: 'granted',
        ad_storage: 'denied',
      });

      // Returning visitor reload after reconfirm still gets one consent update.
      await page.reload();
      await expect
        .poll(() => getConsents(page).then((c) => c.some((e) => e.source === 'sync')))
        .toBe(true);
      await waitForQuietFrames(page, 150);
      const updatesAfterReturn = (await site.getDataLayer()).filter(
        (entry) => entry[0] === 'consent' && entry[1] === 'update'
      );
      expect(updatesAfterReturn).toHaveLength(1);
    });

    test('re-prompt with the same choice made in the banner emits one reconfirm decision and one decision consent update', async ({
      page,
      site,
    }) => {
      await page.goto(site.url);
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await page.locator('#cc-main .cm [data-role="necessary"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();
      await expect
        .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
        .toBe('necessary,analytics');

      site.setVariant('basic-ga4-meta');
      await installEventRecorders(page);
      await page.reload();
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await expect
        .poll(() => getConsents(page).then((c) => c.some((e) => e.source === 'sync')))
        .toBe(true);
      await waitForQuietFrames(page, 150);
      expect(await getDecisions(page)).toEqual([]);

      const updatesBefore = (await site.getDataLayer()).filter(
        (entry) => entry[0] === 'consent' && entry[1] === 'update'
      );
      expect(updatesBefore).toHaveLength(1);

      await page.locator('#cc-main .cm [data-role="necessary"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();

      await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
      await waitForQuietFrames(page, 250);

      const decisions = await getDecisions(page);
      expect(decisions).toHaveLength(1);
      assertValidDecision(
        decisions[0],
        {
          action: 'reconfirm',
          acceptedCategories: ['necessary'],
          rejectedCategories: ['analytics', 'marketing'],
          revision: 0,
          language: 'en',
        },
        await site.getCcCookie()
      );

      const decisionConsents = (await getConsents(page)).filter((c) => c.source === 'decision');
      expect(decisionConsents).toEqual([
        {
          categories: ['necessary'],
          analytics: false,
          marketing: false,
          source: 'decision',
        },
      ]);

      const updatesAfter = (await site.getDataLayer()).filter(
        (entry) => entry[0] === 'consent' && entry[1] === 'update'
      );
      expect(updatesAfter).toHaveLength(2);
      expect(updatesAfter[1]?.[2]).toMatchObject({
        analytics_storage: 'denied',
        ad_storage: 'denied',
      });

      await expect
        .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
        .toBe('necessary,analytics,marketing');

      await page.reload();
      await expect
        .poll(() => getConsents(page).then((c) => c.some((e) => e.source === 'sync')))
        .toBe(true);
      await waitForQuietFrames(page, 150);
      expect(
        (await site.getDataLayer()).filter(
          (entry) => entry[0] === 'consent' && entry[1] === 'update'
        )
      ).toHaveLength(1);
      await expectNoBanner(page);
    });

    test('re-prompt with a different choice emits one change decision and no reconfirm', async ({
      page,
      site,
    }) => {
      await page.goto(site.url);
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await page.locator('#cc-main .cm [data-role="all"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();
      await expect
        .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
        .toBe('necessary,analytics');

      site.setVariant('basic-ga4-meta');
      await installEventRecorders(page);
      await page.reload();
      await expect(page.locator('#cc-main .cm')).toBeVisible();

      await page.locator('#cc-main .cm [data-role="all"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();

      await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
      await waitForQuietFrames(page, 250);

      const decisions = await getDecisions(page);
      expect(decisions).toHaveLength(1);
      expect(decisions.some((d) => d.action === 'reconfirm')).toBe(false);
      assertValidDecision(
        decisions[0],
        {
          action: 'change',
          acceptedCategories: ['necessary', 'analytics', 'marketing'],
          rejectedCategories: [],
          revision: 0,
          language: 'en',
        },
        await site.getCcCookie()
      );

      const decisionConsents = (await getConsents(page)).filter((c) => c.source === 'decision');
      expect(decisionConsents).toEqual([
        {
          categories: ['necessary', 'analytics', 'marketing'],
          analytics: true,
          marketing: true,
          source: 'decision',
        },
      ]);

      const updates = (await site.getDataLayer()).filter(
        (entry) => entry[0] === 'consent' && entry[1] === 'update'
      );
      expect(updates).toHaveLength(2);
      expect(updates[1]?.[2]).toMatchObject({
        analytics_storage: 'granted',
        ad_storage: 'granted',
      });
    });

    test('re-prompt with a different choice saved in preferences emits one change decision and one decision acm:consent', async ({
      page,
      site,
    }) => {
      await page.goto(site.url);
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await page.locator('#cc-main .cm [data-role="all"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();
      await expect
        .poll(async () => (await site.getCcCookie())?.data?.acmCategories)
        .toBe('necessary,analytics');

      site.setVariant('basic-ga4-meta');
      await installEventRecorders(page);
      await page.reload();
      await expect(page.locator('#cc-main .cm')).toBeVisible();

      await page.locator('#cc-main .cm [data-role="show"]').click();
      await expect(page.locator('#cc-main .pm')).toBeVisible();
      await page
        .locator('#cc-main .pm label.section__toggle-wrapper:has(input[value="marketing"])')
        .click();
      await expect(page.locator('#cc-main .pm input[value="marketing"]')).toBeChecked();
      await page.locator('#cc-main .pm [data-role="save"]').click();
      await expect(page.locator('#cc-main .pm')).toBeHidden();
      await expect(page.locator('#cc-main .cm')).toBeHidden();

      await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
      await waitForQuietFrames(page, 250);

      const decisions = await getDecisions(page);
      expect(decisions).toHaveLength(1);
      expect(decisions.some((d) => d.action === 'reconfirm')).toBe(false);
      assertValidDecision(
        decisions[0],
        {
          action: 'change',
          acceptedCategories: ['necessary', 'analytics', 'marketing'],
          rejectedCategories: [],
          revision: 0,
          language: 'en',
        },
        await site.getCcCookie()
      );

      const decisionConsents = (await getConsents(page)).filter((c) => c.source === 'decision');
      expect(decisionConsents).toEqual([
        {
          categories: ['necessary', 'analytics', 'marketing'],
          analytics: true,
          marketing: true,
          source: 'decision',
        },
      ]);

      const updates = (await site.getDataLayer()).filter(
        (entry) => entry[0] === 'consent' && entry[1] === 'update'
      );
      expect(updates).toHaveLength(2);
      expect(updates[1]?.[2]).toMatchObject({
        analytics_storage: 'granted',
        ad_storage: 'granted',
      });
    });
  });

  test('decision after revision bump emits one first decision with new revision', async ({
    page,
    site,
  }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect.poll(() => site.getCcCookie()).not.toBeNull();

    site.setVariant('basic-ga4-meta-rev1');
    await installEventRecorders(page);
    await page.reload();
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await waitForQuietFrames(page, 150);
    expect(await getDecisions(page)).toEqual([]);

    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();

    await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
    await waitForQuietFrames(page, 200);

    const decisions = await getDecisions(page);
    expect(decisions).toHaveLength(1);
    assertValidDecision(
      decisions[0],
      {
        action: 'first',
        acceptedCategories: ['necessary', 'analytics', 'marketing'],
        rejectedCategories: [],
        revision: 1,
        language: 'en',
      },
      await site.getCcCookie()
    );
  });

  test('returning visitor load emits no acm:decision event', async ({ page, site }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect.poll(() => site.getCcCookie()).not.toBeNull();

    await installEventRecorders(page);
    await page.reload();

    await expect
      .poll(() => getConsents(page).then((c) => c.some((e) => e.source === 'sync')))
      .toBe(true);
    await waitForQuietFrames(page, 250);

    expect(await getDecisions(page)).toEqual([]);
  });
});

test.describe('0.3.0 - point 3: autoDetect document, ClientRouter, and per-language privacyUrl', () => {
  test.use({ variant: 'auto-detect-doc' });

  test('detects PL on / and EN on /en/, updates open banner and badge across ClientRouter in both directions', async ({
    page,
    site,
  }) => {
    await page.goto(`${site.url}/`);

    const banner = page.locator('#cc-main .cm');
    const title = page.locator('#cc-main .cm .cm__title');
    const footerLink = page.locator('#cc-main .cm .cm__footer a');
    const badge = page.locator('body > button[data-cc="show-preferencesModal"]');

    await expect(banner).toBeVisible();
    await expect(title).toHaveText('Szanujemy Twoją prywatność');
    await expect(footerLink).toHaveAttribute('href', '/polityka-pl/');
    await expect(badge).toHaveAttribute('aria-label', 'Ustawienia cookies');

    await page.evaluate(() => {
      (window as unknown as { __navAlive: boolean }).__navAlive = true;
    });

    await page.locator('nav a[href="/en/"]').click();
    await page.waitForURL('**/en/');

    expect(
      await page.evaluate(() => (window as unknown as { __navAlive?: boolean }).__navAlive)
    ).toBe(true);
    await expect(banner).toBeVisible();
    await expect(title).toHaveText('We value your privacy');
    await expect(footerLink).toHaveAttribute('href', '/en/privacy-en/');
    await expect(badge).toHaveAttribute('aria-label', 'Cookie preferences');

    await page.locator('nav a[href="/"]').click();
    await page.waitForURL(`${site.url}/`);

    expect(
      await page.evaluate(() => (window as unknown as { __navAlive?: boolean }).__navAlive)
    ).toBe(true);
    await expect(banner).toBeVisible();
    await expect(title).toHaveText('Szanujemy Twoją prywatność');
    await expect(footerLink).toHaveAttribute('href', '/polityka-pl/');
    await expect(badge).toHaveAttribute('aria-label', 'Ustawienia cookies');
  });

  test('direct load on /en/ renders EN banner, /en/privacy-en/ footer link, and records language "en"', async ({
    page,
    site,
  }) => {
    const { clientConfig } = runSetup(VARIANTS['auto-detect-doc'].consent);
    const expectedPlHash = getTextVersion(clientConfig, 'pl');
    const expectedEnHash = getTextVersion(clientConfig, 'en');
    expect(expectedEnHash).not.toBe(expectedPlHash);

    await installEventRecorders(page);
    await page.goto(`${site.url}/en/`);

    const banner = page.locator('#cc-main .cm');
    await expect(banner).toBeVisible();
    await expect(page.locator('#cc-main .cm .cm__title')).toHaveText('We value your privacy');
    await expect(page.locator('#cc-main .cm .cm__footer a')).toHaveAttribute(
      'href',
      '/en/privacy-en/'
    );

    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(banner).toBeHidden();
    await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
    const decision = (await getDecisions(page))[0];
    expect(decision.language).toBe('en');
    expect(decision.textVersion).toBe(expectedEnHash);
    expect(decision.textVersion).not.toBe(expectedPlHash);

    await page.locator('nav a[href="/"]').click();
    await page.waitForURL(`${site.url}/`);
    await page.locator('#open-prefs').click();
    await expect(page.locator('#cc-main .pm')).toBeVisible();
    await expect(page.locator('#cc-main .pm .pm__title')).toHaveText('Ustawienia cookies');
    await expect(page.locator('#cc-main .pm a[href="/polityka-pl/"]')).toHaveCount(1);
  });

  test('acm:decision textVersion matches the active language after ClientRouter language changes', async ({
    page,
    site,
  }) => {
    const { clientConfig } = runSetup(VARIANTS['auto-detect-doc'].consent);
    const expectedPlHash = getTextVersion(clientConfig, 'pl');
    const expectedEnHash = getTextVersion(clientConfig, 'en');
    expect(expectedEnHash).not.toBe(expectedPlHash);

    await installEventRecorders(page);
    await page.goto(`${site.url}/`);
    await expect(page.locator('#cc-main .cm .cm__title')).toHaveText('Szanujemy Twoją prywatność');

    await page.locator('nav a[href="/en/"]').click();
    await page.waitForURL('**/en/');
    await expect(page.locator('#cc-main .cm .cm__title')).toHaveText('We value your privacy');

    await page.locator('#cc-main .cm [data-role="necessary"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);

    const enDecision = (await getDecisions(page))[0];
    expect(enDecision.action).toBe('first');
    expect(enDecision.language).toBe('en');
    expect(enDecision.textVersion).toBe(expectedEnHash);
    expect(enDecision.textVersion).not.toBe(expectedPlHash);

    await clearRecordedEvents(page);
    await page.locator('nav a[href="/"]').click();
    await page.waitForURL(`${site.url}/`);

    await page.locator('#open-prefs').click();
    await expect(page.locator('#cc-main .pm .pm__title')).toHaveText('Ustawienia cookies');
    await page
      .locator('#cc-main .pm label.section__toggle-wrapper:has(input[value="analytics"])')
      .click();
    await expect(page.locator('#cc-main .pm input[value="analytics"]')).toBeChecked();
    await page.locator('#cc-main .pm [data-role="save"]').click();
    await expect(page.locator('#cc-main .pm')).toBeHidden();
    await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);

    const plDecision = (await getDecisions(page))[0];
    expect(plDecision.action).toBe('change');
    expect(plDecision.language).toBe('pl');
    expect(plDecision.textVersion).toBe(expectedPlHash);
    expect(plDecision.textVersion).not.toBe(expectedEnHash);
  });
});

test.describe('0.3.0 - point 4: one consent update per page and source on acm:consent', () => {
  test('returning visitor gets exactly one consent update in dataLayer and two acm:consent events (restore, sync)', async ({
    page,
    site,
  }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect.poll(() => site.getCcCookie()).not.toBeNull();

    await installEventRecorders(page);
    await page.reload();

    await expect.poll(() => getConsents(page).then((c) => c.length)).toBe(2);
    await waitForQuietFrames(page, 200);

    const consents = await getConsents(page);
    expect(consents).toEqual([
      {
        categories: ['necessary', 'analytics', 'marketing'],
        analytics: true,
        marketing: true,
        source: 'restore',
      },
      {
        categories: ['necessary', 'analytics', 'marketing'],
        analytics: true,
        marketing: true,
        source: 'sync',
      },
    ]);

    const dl = await site.getDataLayer();
    const consentUpdates = dl.filter((entry) => entry[0] === 'consent' && entry[1] === 'update');
    expect(consentUpdates).toHaveLength(1);
    expect(consentUpdates[0]?.[2]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      personalization_storage: 'granted',
    });
  });

  test('accept, withdraw one category, accept again: every change sends consent update', async ({
    page,
    site,
  }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    // 1. Accept all -> consent update (both granted).
    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();

    await expect
      .poll(async () => {
        const dl = await site.getDataLayer();
        return dl.filter((e) => e[0] === 'consent' && e[1] === 'update').length;
      })
      .toBe(1);

    const updatesStep1 = (await site.getDataLayer()).filter(
      (e) => e[0] === 'consent' && e[1] === 'update'
    );
    expect(updatesStep1[0]?.[2]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'granted',
    });

    // Record dataLayer pushes into sessionStorage so we also verify the withdrawal update sent before reload.
    await page.evaluate(() => {
      sessionStorage.removeItem('__acmWithdrawUpdates');
      const dl = (window as unknown as { dataLayer: unknown[] }).dataLayer;
      const origPush = dl.push.bind(dl);
      dl.push = (...items: unknown[]) => {
        for (const item of items) {
          const arr = Array.isArray(item)
            ? item
            : item && typeof item === 'object' && typeof (item as ArrayLike<unknown>).length === 'number'
              ? Array.from(item as ArrayLike<unknown>)
              : [item];
          if (arr[0] === 'consent' && arr[1] === 'update') {
            const list = JSON.parse(sessionStorage.getItem('__acmWithdrawUpdates') || '[]');
            list.push(arr[2]);
            sessionStorage.setItem('__acmWithdrawUpdates', JSON.stringify(list));
          }
        }
        return origPush(...items);
      };
    });

    // 2. Withdraw marketing in preferences -> sends update (analytics granted, ad denied) and reloads.
    await page.locator('#open-prefs').click();
    await expect(page.locator('#cc-main .pm')).toBeVisible();
    await page
      .locator('#cc-main .pm label.section__toggle-wrapper:has(input[value="marketing"])')
      .click();
    await expect(page.locator('#cc-main .pm input[value="marketing"]')).not.toBeChecked();

    await Promise.all([
      page.waitForEvent('load'),
      page.locator('#cc-main .pm [data-role="save"]').click(),
    ]);

    const preReloadWithdrawUpdates = await page.evaluate(
      () => JSON.parse(sessionStorage.getItem('__acmWithdrawUpdates') || '[]') as Record<string, string>[]
    );
    expect(preReloadWithdrawUpdates).toHaveLength(1);
    expect(preReloadWithdrawUpdates[0]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      personalization_storage: 'denied',
    });

    // After reload: 1 restore update with analytics granted, ad denied.
    await expectNoBanner(page);
    await page.locator('#cc-main .pm .pm__close-btn').click();
    await expect(page.locator('#cc-main .pm')).toBeHidden();
    await waitForQuietFrames(page, 150);

    const updatesAfterReload = (await site.getDataLayer()).filter(
      (e) => e[0] === 'consent' && e[1] === 'update'
    );
    expect(updatesAfterReload).toHaveLength(1);
    expect(updatesAfterReload[0]?.[2]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'denied',
    });

    // 3. Accept marketing again -> sends a 2nd consent update on this page (both granted).
    await page.locator('#open-prefs').click();
    await expect(page.locator('#cc-main .pm')).toBeVisible();
    await page
      .locator('#cc-main .pm label.section__toggle-wrapper:has(input[value="marketing"])')
      .click();
    await expect(page.locator('#cc-main .pm input[value="marketing"]')).toBeChecked();
    await page.locator('#cc-main .pm [data-role="save"]').click();
    await expect(page.locator('#cc-main .pm')).toBeHidden();

    await expect
      .poll(async () => {
        const dl = await site.getDataLayer();
        return dl.filter((e) => e[0] === 'consent' && e[1] === 'update').length;
      })
      .toBe(2);
    await waitForQuietFrames(page, 150);

    const updatesStep3 = (await site.getDataLayer()).filter(
      (e) => e[0] === 'consent' && e[1] === 'update'
    );
    expect(updatesStep3).toHaveLength(2);
    expect(updatesStep3[1]?.[2]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      personalization_storage: 'granted',
    });
  });

  test('necessary-only first decision sends exactly one consent update', async ({
    page,
    site,
  }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    await page.locator('#cc-main .cm [data-role="necessary"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();

    await expect
      .poll(async () => {
        const dl = await site.getDataLayer();
        return dl.filter((e) => e[0] === 'consent' && e[1] === 'update').length;
      })
      .toBe(1);
    await waitForQuietFrames(page, 150);

    const updates = (await site.getDataLayer()).filter(
      (e) => e[0] === 'consent' && e[1] === 'update'
    );
    expect(updates).toHaveLength(1);
    expect(updates[0]?.[2]).toMatchObject({
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      personalization_storage: 'denied',
    });
  });

  test('replacing window.dataLayer with a new array causes apply() with the same categories to send the update once to the new array', async ({
    page,
    site,
  }) => {
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();
    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();

    await expect
      .poll(async () => {
        const dl = await site.getDataLayer();
        return dl.filter((e) => e[0] === 'consent' && e[1] === 'update').length;
      })
      .toBe(1);

    await page.evaluate(() => {
      const w = window as unknown as {
        dataLayer: unknown[];
        __acm: { apply: (cats: string[], source?: string) => void };
      };
      w.dataLayer = [{ event: 'custom_reset' }];
      w.__acm.apply(['necessary', 'analytics', 'marketing']);
      w.__acm.apply(['necessary', 'analytics', 'marketing']);
    });

    const newDl = await site.getDataLayer();
    expect(newDl[0]).toEqual([{ event: 'custom_reset' }]);
    const updates = newDl.filter((e) => e[0] === 'consent' && e[1] === 'update');
    expect(updates).toHaveLength(1);
    expect(updates[0]?.[2]).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      personalization_storage: 'granted',
    });
  });
});

test.describe('0.3.0 - point 5: hideFromBots', () => {
  test('hideFromBots: true hides banner from Googlebot with no errors or requests, and shows banner to normal UA', async ({
    browser,
  }) => {
    const server = await startSwappableServer('hide-from-bots');
    try {
      // Googlebot user agent: no banner, no page errors, no external requests, showPreferences harmless.
      const botContext = await browser.newContext({
        userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      });
      try {
        await botContext.addInitScript(() => {
          Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
        });
        const { externalRequests } = await installExternalBlocker(botContext, server.url);
        const botPage = await botContext.newPage();
        const pageErrors: string[] = [];
        const consoleErrors: string[] = [];
        botPage.on('pageerror', (err) => pageErrors.push(err.message));
        botPage.on('console', (msg) => {
          if (
            msg.type() === 'error' &&
            msg.text().includes('[@krysmalskipl/astro-consent-mode]')
          ) {
            consoleErrors.push(msg.text());
          }
        });

        await botPage.goto(server.url);
        await waitForQuietFrames(botPage, 250);

        await expect(botPage.locator('#cc-main .cm')).toHaveCount(0);
        await expect(botPage.locator('html')).not.toHaveClass(/show--consent/);
        expect(externalRequests).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([]);

        const badge = botPage.locator('body > button[data-cc="show-preferencesModal"]');
        await expect(badge).toBeVisible();
        await badge.click();
        await waitForQuietFrames(botPage, 100);
        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([]);
        await expect(botPage.locator('#cc-main .pm')).toHaveCount(0);

        await botPage.evaluate(() => {
          (
            window as unknown as { __acmClient?: { showPreferences: () => void } }
          ).__acmClient?.showPreferences();
        });
        await waitForQuietFrames(botPage, 100);
        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([]);
        await expect(botPage.locator('#cc-main .pm')).toHaveCount(0);
      } finally {
        await botContext.close();
      }

      // Normal user agent (with webdriver hidden so automated browser simulates a real visitor): banner visible.
      const userContext = await browser.newContext({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      });
      try {
        await userContext.addInitScript(() => {
          Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
        });
        await installExternalBlocker(userContext, server.url);
        const userPage = await userContext.newPage();
        await userPage.goto(server.url);
        await expect(userPage.locator('#cc-main .cm')).toBeVisible();
      } finally {
        await userContext.close();
      }
    } finally {
      await server.close();
    }
  });
});

test.describe('0.3.0 - point 6: GTM acm_consent_update event', () => {
  test.describe('with gtmId', () => {
    test.use({ variant: 'gtm-both' });

    test('pushes acm_consent_update once per decision after consent update and gtm.start, before acm:consent, and not on returning load', async ({
      page,
      site,
    }) => {
      await page.addInitScript(() => {
        const w = window as unknown as {
          __dlLengthAtConsentEvent: number[];
        };
        w.__dlLengthAtConsentEvent = [];
        window.addEventListener('acm:consent', () => {
          const dl = (window as unknown as { dataLayer?: unknown[] }).dataLayer ?? [];
          w.__dlLengthAtConsentEvent.push(dl.length);
        });
      });

      await page.goto(site.url);
      await expect(page.locator('#cc-main .cm')).toBeVisible();

      const beforeDl = await site.getDataLayer();
      expect(
        beforeDl.filter(
          (entry) =>
            entry[0] &&
            typeof entry[0] === 'object' &&
            (entry[0] as Record<string, unknown>).event === 'acm_consent_update'
        )
      ).toEqual([]);

      await page.locator('#cc-main .cm [data-role="all"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();

      await expect
        .poll(async () => {
          const dl = await site.getDataLayer();
          return dl.filter(
            (entry) =>
              entry[0] &&
              typeof entry[0] === 'object' &&
              (entry[0] as Record<string, unknown>).event === 'acm_consent_update'
          ).length;
        })
        .toBe(1);
      await waitForQuietFrames(page, 200);

      const dl = await site.getDataLayer();
      const consentUpdateIdx = dl.findIndex(
        (entry) => entry[0] === 'consent' && entry[1] === 'update'
      );
      const gtmStartIdx = dl.findIndex(
        (entry) =>
          entry[0] &&
          typeof entry[0] === 'object' &&
          'gtm.start' in (entry[0] as Record<string, unknown>)
      );
      const acmEvents = dl
        .map((entry, idx) => ({ entry, idx }))
        .filter(
          ({ entry }) =>
            entry[0] &&
            typeof entry[0] === 'object' &&
            (entry[0] as Record<string, unknown>).event === 'acm_consent_update'
        );

      expect(acmEvents).toHaveLength(1);
      expect(acmEvents[0].entry[0]).toEqual({
        event: 'acm_consent_update',
        acm_analytics: true,
        acm_marketing: true,
      });
      expect(consentUpdateIdx).toBeGreaterThanOrEqual(0);
      expect(gtmStartIdx).toBeGreaterThanOrEqual(0);
      expect(acmEvents[0].idx).toBeGreaterThan(consentUpdateIdx);
      expect(acmEvents[0].idx).toBeGreaterThan(gtmStartIdx);

      const dlLengthsAtConsent = await page.evaluate(
        () => (window as unknown as { __dlLengthAtConsentEvent: number[] }).__dlLengthAtConsentEvent
      );
      expect(dlLengthsAtConsent[0]).toBeGreaterThan(acmEvents[0].idx);

      // Returning visitor load must NOT push acm_consent_update.
      await installEventRecorders(page);
      await page.reload();
      await expect
        .poll(() => getConsents(page).then((c) => c.some((e) => e.source === 'sync')))
        .toBe(true);
      await waitForQuietFrames(page, 200);

      const reloadDl = await site.getDataLayer();
      const reloadAcmEvents = reloadDl.filter(
        (entry) =>
          entry[0] &&
          typeof entry[0] === 'object' &&
          (entry[0] as Record<string, unknown>).event === 'acm_consent_update'
      );
      expect(reloadAcmEvents).toEqual([]);
    });

    test('pushes acm_consent_update once for each consecutive decision', async ({ page, site }) => {
      await page.goto(site.url);
      await expect(page.locator('#cc-main .cm')).toBeVisible();

      await page.locator('#cc-main .cm [data-role="necessary"]').click();
      await expect(page.locator('#cc-main .cm')).toBeHidden();
      await expect
        .poll(async () => {
          const dl = await site.getDataLayer();
          return dl.filter(
            (e) =>
              e[0] &&
              typeof e[0] === 'object' &&
              (e[0] as Record<string, unknown>).event === 'acm_consent_update'
          ).length;
        })
        .toBe(1);

      await page.locator('#open-prefs').click();
      await expect(page.locator('#cc-main .pm')).toBeVisible();
      await page
        .locator('#cc-main .pm label.section__toggle-wrapper:has(input[value="analytics"])')
        .click();
      await page.locator('#cc-main .pm [data-role="save"]').click();
      await expect(page.locator('#cc-main .pm')).toBeHidden();

      await expect
        .poll(async () => {
          const dl = await site.getDataLayer();
          return dl.filter(
            (e) =>
              e[0] &&
              typeof e[0] === 'object' &&
              (e[0] as Record<string, unknown>).event === 'acm_consent_update'
          ).length;
        })
        .toBe(2);
      await waitForQuietFrames(page, 200);

      const dl = await site.getDataLayer();
      const acmEvents = dl
        .map((entry, idx) => ({ entry, idx }))
        .filter(
          ({ entry }) =>
            entry[0] &&
            typeof entry[0] === 'object' &&
            (entry[0] as Record<string, unknown>).event === 'acm_consent_update'
        );
      expect(acmEvents).toHaveLength(2);
      expect(acmEvents[0].entry[0]).toEqual({
        event: 'acm_consent_update',
        acm_analytics: false,
        acm_marketing: false,
      });
      expect(acmEvents[1].entry[0]).toEqual({
        event: 'acm_consent_update',
        acm_analytics: true,
        acm_marketing: false,
      });

      const consentUpdateIndices = dl
        .map((entry, idx) => ({ entry, idx }))
        .filter(({ entry }) => entry[0] === 'consent' && entry[1] === 'update')
        .map(({ idx }) => idx);
      const gtmStartIdx = dl.findIndex(
        (entry) =>
          entry[0] &&
          typeof entry[0] === 'object' &&
          'gtm.start' in (entry[0] as Record<string, unknown>)
      );
      expect(consentUpdateIndices.length).toBeGreaterThanOrEqual(2);
      expect(gtmStartIdx).toBeGreaterThanOrEqual(0);
      expect(acmEvents[1].idx).toBeGreaterThan(consentUpdateIndices[consentUpdateIndices.length - 1]);
      expect(acmEvents[1].idx).toBeGreaterThan(gtmStartIdx);
    });
  });

  test('without gtmId (GA4 + Meta): never pushes acm_consent_update', async ({ page, site }) => {
    await installEventRecorders(page);
    await page.goto(site.url);
    await expect(page.locator('#cc-main .cm')).toBeVisible();

    await page.locator('#cc-main .cm [data-role="all"]').click();
    await expect(page.locator('#cc-main .cm')).toBeHidden();
    await expect.poll(() => getDecisions(page).then((d) => d.length)).toBe(1);
    await waitForQuietFrames(page, 200);

    const dl = await site.getDataLayer();
    const acmEvents = dl.filter(
      (entry) =>
        entry[0] &&
        typeof entry[0] === 'object' &&
        (entry[0] as Record<string, unknown>).event === 'acm_consent_update'
    );
    expect(acmEvents).toEqual([]);
  });
});

test.describe('0.3.0 - point 7: exact banner texts and Google privacy link', () => {
  const BANNER_CASES = [
    {
      variant: 'basic-ga4-meta-pl' as const,
      label: 'PL both',
      expected:
        'Używamy plików cookies, aby analizować ruch, mierzyć skuteczność reklam i personalizować reklamy. Cookies analityczne i marketingowe włączymy tylko za Twoją zgodą.',
    },
    {
      variant: 'basic-ga4-pl' as const,
      label: 'PL analytics only',
      expected:
        'Używamy plików cookies, aby analizować ruch i ulepszać stronę. Cookies analityczne włączymy tylko za Twoją zgodą.',
    },
    {
      variant: 'basic-meta-pl' as const,
      label: 'PL marketing only',
      expected:
        'Używamy plików cookies, aby mierzyć skuteczność reklam i personalizować reklamy. Cookies marketingowe włączymy tylko za Twoją zgodą.',
    },
    {
      variant: 'basic-ga4-meta' as const,
      label: 'EN both',
      expected:
        'We use cookies to understand how the site is used, to measure ads and for ads personalization. Analytics and marketing cookies will only be activated with your consent.',
    },
    {
      variant: 'basic-ga4' as const,
      label: 'EN analytics only',
      expected:
        'We use cookies to understand how the site is used and to improve it. Analytics cookies will only be activated with your consent.',
    },
    {
      variant: 'basic-meta' as const,
      label: 'EN marketing only',
      expected:
        'We use cookies to measure ads and for ads personalization. Marketing cookies will only be activated with your consent.',
    },
  ];

  for (const { variant, label, expected } of BANNER_CASES) {
    test(`exact banner description for ${label}`, async ({ context, page }) => {
      const site = await openSite(context, page, variant);
      try {
        await page.goto(site.url);
        const desc = page.locator('#cc-main .cm .cm__desc');
        await expect(desc).toBeVisible();
        await expect(desc).toHaveText(expected);
      } finally {
        await site.close();
      }
    });
  }

  test('preferences marketing description and Google privacy link present with GA4 (PL & EN)', async ({
    context,
    page,
  }) => {
    const cases = [
      {
        variant: 'basic-ga4-meta-pl' as const,
        marketingDesc: 'Służą do mierzenia skuteczności reklam i ich personalizacji (np. Meta Pixel).',
        googleLinkText: 'jak Google wykorzystuje dane',
      },
      {
        variant: 'basic-ga4-meta' as const,
        marketingDesc: 'Used to measure ads and for ads personalization (e.g. Meta Pixel).',
        googleLinkText: 'how Google uses data',
      },
    ];

    for (const c of cases) {
      const site = await openSite(context, page, c.variant);
      try {
        await page.goto(site.url);
        await expect(page.locator('#cc-main .cm')).toBeVisible();
        await page.locator('#cc-main .cm [data-role="show"]').click();
        await expect(page.locator('#cc-main .pm')).toBeVisible();

        const googleLink = page.locator(
          '#cc-main .pm a[href="https://business.safety.google/privacy/"]'
        );
        await expect(googleLink).toHaveCount(1);
        await expect(googleLink).toHaveText(c.googleLinkText);
        await expect(googleLink).toHaveAttribute('target', '_blank');
        await expect(googleLink).toHaveAttribute('rel', 'noopener noreferrer');

        await expect(page.locator('#cc-main .pm')).toContainText(c.marketingDesc);
      } finally {
        await site.close();
      }
    }
  });

  test('Google privacy link absent with only Meta Pixel and Clarity (PL & EN)', async ({
    context,
    page,
  }) => {
    for (const variant of ['basic-meta-clarity', 'basic-meta-clarity-pl'] as const) {
      const site = await openSite(context, page, variant);
      try {
        await page.goto(site.url);
        await expect(page.locator('#cc-main .cm')).toBeVisible();
        await page.locator('#cc-main .cm [data-role="show"]').click();
        await expect(page.locator('#cc-main .pm')).toBeVisible();

        await expect(
          page.locator('#cc-main .pm a[href="https://business.safety.google/privacy/"]')
        ).toHaveCount(0);
      } finally {
        await site.close();
      }
    }
  });
});

test.describe('0.3.0 - point 8: dev warning when no withdrawal control is present', () => {
  test('astro dev warns once on a page without a button and does not warn on a page with a button', async ({
    context,
    page,
  }) => {
    test.setTimeout(60_000);
    const devServer = await startAstroDevServer('dev-no-badge');
    try {
      await installExternalBlocker(context, devServer.url);

      // Page without a preferences button: expect exactly one console.warn after ~3 s.
      const warningsNoBtn: string[] = [];
      const onConsoleNoBtn = (msg: { type: () => string; text: () => string }): void => {
        if (msg.type() === 'warning' && msg.text().includes('[@krysmalskipl/astro-consent-mode]')) {
          warningsNoBtn.push(msg.text());
        }
      };
      page.on('console', onConsoleNoBtn);

      await page.goto(`${devServer.url}/`, { waitUntil: 'load' });
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await expect.poll(() => warningsNoBtn.length, { timeout: 10_000 }).toBe(1);
      await waitForQuietFrames(page, 300);

      expect(warningsNoBtn).toHaveLength(1);
      expect(warningsNoBtn[0]).toContain('data-cc="show-preferencesModal"');
      page.off('console', onConsoleNoBtn);

      // Page with a preferences button: expect no warning past the 3 s window.
      const warningsWithBtn: string[] = [];
      const onConsoleWithBtn = (msg: { type: () => string; text: () => string }): void => {
        if (msg.type() === 'warning' && msg.text().includes('[@krysmalskipl/astro-consent-mode]')) {
          warningsWithBtn.push(msg.text());
        }
      };
      page.on('console', onConsoleWithBtn);

      await page.goto(`${devServer.url}/with-button/`, { waitUntil: 'load' });
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await waitForQuietFrames(page, 3600);

      expect(warningsWithBtn).toEqual([]);
      page.off('console', onConsoleWithBtn);
    } finally {
      await devServer.close();
    }
  });

  test('astro dev does not warn when badge is enabled', async ({ context, page }) => {
    test.setTimeout(60_000);
    const devServer = await startAstroDevServer('dev-with-badge');
    try {
      await installExternalBlocker(context, devServer.url);

      const warnings: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'warning' && msg.text().includes('[@krysmalskipl/astro-consent-mode]')) {
          warnings.push(msg.text());
        }
      });

      await page.goto(`${devServer.url}/`, { waitUntil: 'load' });
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await expect(page.locator('body > button[data-cc="show-preferencesModal"]')).toBeVisible();
      await waitForQuietFrames(page, 3600);

      expect(warnings).toEqual([]);
    } finally {
      await devServer.close();
    }
  });

  test('production build does not warn even without a button or badge', async ({
    context,
    page,
  }) => {
    const site = await openSite(context, page, 'dev-no-badge');
    try {
      const warnings: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'warning' && msg.text().includes('[@krysmalskipl/astro-consent-mode]')) {
          warnings.push(msg.text());
        }
      });

      await page.goto(`${site.url}/`, { waitUntil: 'load' });
      await expect(page.locator('#cc-main .cm')).toBeVisible();
      await waitForQuietFrames(page, 3600);

      expect(warnings).toEqual([]);
    } finally {
      await site.close();
    }
  });
});

test.describe('0.3.0 - review R1: GA4 without GTM in basic mode', () => {
  const GA4_BASIC_CASES = [
    { variant: 'basic-ga4-meta' as const, hasMeta: true, label: 'GA4 + Meta' },
    {
      variant: 'basic-ga4-both-cats' as const,
      hasMeta: false,
      label: 'GA4 only with categories: ["analytics", "marketing"]',
    },
  ];

  for (const { variant, hasMeta, label } of GA4_BASIC_CASES) {
    test(`marketing only saved in preferences requests no gtag/js, also after reload (${label})`, async ({
      context,
      page,
    }) => {
      const site = await openSite(context, page, variant);
      try {
        await installEventRecorders(page);
        await page.goto(site.url);
        await expect(page.locator('#cc-main .cm')).toBeVisible();

        await page.locator('#cc-main .cm [data-role="show"]').click();
        await expect(page.locator('#cc-main .pm')).toBeVisible();
        await page
          .locator('#cc-main .pm label.section__toggle-wrapper:has(input[value="marketing"])')
          .click();
        await expect(page.locator('#cc-main .pm input[value="marketing"]')).toBeChecked();
        await expect(page.locator('#cc-main .pm input[value="analytics"]')).not.toBeChecked();
        await page.locator('#cc-main .pm [data-role="save"]').click();
        await expect(page.locator('#cc-main .pm')).toBeHidden();
        await expect(page.locator('#cc-main .cm')).toBeHidden();

        await expect
          .poll(() => getConsents(page).then((c) => c.some((e) => e.source === 'decision')))
          .toBe(true);
        if (hasMeta) {
          await expect
            .poll(
              () =>
                site.externalRequests.filter((u) =>
                  u.includes('connect.facebook.net/en_US/fbevents.js')
                ).length
            )
            .toBe(1);
        }
        await waitForQuietFrames(page, 200);
        expect(site.externalRequests.filter((u) => u.includes('gtag/js'))).toEqual([]);

        site.clearExternalRequests();
        await page.reload();
        await expect
          .poll(() => getConsents(page).then((c) => c.some((e) => e.source === 'sync')))
          .toBe(true);
        if (hasMeta) {
          await expect
            .poll(
              () =>
                site.externalRequests.filter((u) =>
                  u.includes('connect.facebook.net/en_US/fbevents.js')
                ).length
            )
            .toBe(1);
        }
        await waitForQuietFrames(page, 200);
        expect(site.externalRequests.filter((u) => u.includes('gtag/js'))).toEqual([]);
      } finally {
        await site.close();
      }
    });

    test(`analytics only saved in preferences requests gtag/js (${label})`, async ({
      context,
      page,
    }) => {
      const site = await openSite(context, page, variant);
      try {
        await page.goto(site.url);
        await expect(page.locator('#cc-main .cm')).toBeVisible();

        await page.locator('#cc-main .cm [data-role="show"]').click();
        await expect(page.locator('#cc-main .pm')).toBeVisible();
        await page
          .locator('#cc-main .pm label.section__toggle-wrapper:has(input[value="analytics"])')
          .click();
        await expect(page.locator('#cc-main .pm input[value="analytics"]')).toBeChecked();
        await expect(page.locator('#cc-main .pm input[value="marketing"]')).not.toBeChecked();
        await page.locator('#cc-main .pm [data-role="save"]').click();
        await expect(page.locator('#cc-main .pm')).toBeHidden();
        await expect(page.locator('#cc-main .cm')).toBeHidden();

        await expect
          .poll(
            () =>
              site.externalRequests.filter((u) =>
                u.includes('googletagmanager.com/gtag/js?id=G-TEST12345')
              ).length
          )
          .toBe(1);
        await waitForQuietFrames(page, 150);
        expect(site.externalRequests.filter((u) => u.includes('fbevents.js'))).toEqual([]);
      } finally {
        await site.close();
      }
    });
  }
});

test.describe('0.3.0 - review R1: autoDetect browser', () => {
  test('browser locale pl-PL shows Polish banner on an English site; fr-FR falls back to default language', async ({
    browser,
  }) => {
    const server = await startSwappableServer('auto-detect-browser');
    try {
      const plContext = await browser.newContext({ locale: 'pl-PL' });
      try {
        await installExternalBlocker(plContext, server.url);
        const plPage = await plContext.newPage();
        await plPage.goto(server.url);
        await expect(plPage.locator('#cc-main .cm')).toBeVisible();
        await expect(plPage.locator('#cc-main .cm .cm__title')).toHaveText(
          'Szanujemy Twoją prywatność'
        );
        await expect(plPage.locator('#cc-main .cm .cm__footer a')).toHaveAttribute(
          'href',
          '/polityka-prywatnosci/'
        );
      } finally {
        await plContext.close();
      }

      const frContext = await browser.newContext({ locale: 'fr-FR' });
      try {
        await installExternalBlocker(frContext, server.url);
        const frPage = await frContext.newPage();
        await frPage.goto(server.url);
        await expect(frPage.locator('#cc-main .cm')).toBeVisible();
        await expect(frPage.locator('#cc-main .cm .cm__title')).toHaveText(
          'We value your privacy'
        );
        await expect(frPage.locator('#cc-main .cm .cm__footer a')).toHaveAttribute(
          'href',
          '/privacy-policy/'
        );
      } finally {
        await frContext.close();
      }
    } finally {
      await server.close();
    }
  });
});
