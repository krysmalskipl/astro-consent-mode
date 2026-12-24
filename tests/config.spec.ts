import { expect, test } from '@playwright/test';
import { consent } from '../dist/index.js';
import { getTextVersion, getTranslations, runSetup } from './helpers';

test.describe('Config validation - point 1 (categories)', () => {
  test('throws when categories is not an array', () => {
    expect(() =>
      consent({ gtmId: 'GTM-TEST123', categories: 'analytics' } as unknown as Parameters<
        typeof consent
      >[0])
    ).toThrow(/\[@krysmalskipl\/astro-consent-mode\] Invalid "categories":/);
  });

  test('throws when categories contains an unknown category name', () => {
    expect(() =>
      consent({ gtmId: 'GTM-TEST123', categories: ['analytics', 'functional'] } as unknown as Parameters<
        typeof consent
      >[0])
    ).toThrow(/\[@krysmalskipl\/astro-consent-mode\] Invalid "categories":/);
  });

  test('throws when categories contains duplicate entries', () => {
    expect(() =>
      consent({ gtmId: 'GTM-TEST123', categories: ['analytics', 'analytics'] } as unknown as Parameters<
        typeof consent
      >[0])
    ).toThrow(/\[@krysmalskipl\/astro-consent-mode\] Invalid "categories":/);
  });

  test('throws when metaPixelId is configured without marketing', () => {
    expect(() =>
      consent({ metaPixelId: '1234567890', categories: ['analytics'] } as unknown as Parameters<
        typeof consent
      >[0])
    ).toThrow(/\[@krysmalskipl\/astro-consent-mode\] Invalid "categories":/);
  });

  test('throws when ga4Id (without gtmId) is configured without analytics', () => {
    expect(() =>
      consent({ ga4Id: 'G-TEST12345', categories: ['marketing'] } as unknown as Parameters<
        typeof consent
      >[0])
    ).toThrow(/\[@krysmalskipl\/astro-consent-mode\] Invalid "categories":/);
  });

  test('allows ga4Id when gtmId is also set and categories omits analytics', () => {
    const { clientConfig } = runSetup({
      gtmId: 'GTM-TEST123',
      ga4Id: 'G-TEST12345',
      categories: ['marketing'],
      lang: 'en',
    });
    expect(clientConfig.hasAnalytics).toBe(false);
    expect(clientConfig.hasMarketing).toBe(true);
  });

  test('throws when clarityId is configured without analytics', () => {
    expect(() =>
      consent({ clarityId: 'abc123', categories: ['marketing'] } as unknown as Parameters<
        typeof consent
      >[0])
    ).toThrow(/\[@krysmalskipl\/astro-consent-mode\] Invalid "categories":/);
  });

  for (const [label, opts] of [
    ['gtmId', { gtmId: 'GTM-TEST123', categories: [] }],
    ['ga4Id', { ga4Id: 'G-TEST12345', categories: [] }],
    ['metaPixelId', { metaPixelId: '1234567890', categories: [] }],
    ['clarityId', { clarityId: 'abc123', categories: [] }],
  ] as const) {
    test(`throws when categories is empty with ${label} configured`, () => {
      expect(() =>
        consent(opts as unknown as Parameters<typeof consent>[0])
      ).toThrow(/\[@krysmalskipl\/astro-consent-mode\] Invalid "categories":/);
    });
  }

  test('allows empty categories when no tracking IDs are configured', () => {
    const { clientConfig } = runSetup({ categories: [] });
    expect(clientConfig.enabled).toBe(false);
  });

  test('category listed without a known service omits the "(e.g. ...)" suffix', () => {
    const { clientConfig } = runSetup({
      ga4Id: 'G-TEST12345',
      categories: ['analytics', 'marketing'],
      lang: 'en',
    });
    const sections = getTranslations(clientConfig).en.preferencesModal.sections ?? [];
    const marketingSection = sections.find((s) => s.linkedCategory === 'marketing');
    expect(marketingSection).toBeDefined();
    expect(marketingSection?.description).toBe('Used to measure ads and for ads personalization.');
    expect(marketingSection?.description).not.toContain('(e.g.');
  });
});

test.describe('Config validation - point 3 (lang, autoDetect)', () => {
  test('throws when custom lang has no matching texts, listing available codes', () => {
    expect(() =>
      consent({ ga4Id: 'G-TEST12345', lang: 'fr' } as unknown as Parameters<typeof consent>[0])
    ).toThrow(/\[@krysmalskipl\/astro-consent-mode\] Invalid "lang":.*\bpl\b.*\ben\b/s);
  });

  test('error for invalid lang also lists custom language codes present in texts', () => {
    expect(() =>
      consent({
        ga4Id: 'G-TEST12345',
        lang: 'fr',
        texts: { de: { consentModal: { title: 'Datenschutz' } } },
      } as unknown as Parameters<typeof consent>[0])
    ).toThrow(/\[@krysmalskipl\/astro-consent-mode\] Invalid "lang":.*\bde\b/s);
  });

  test('throws on invalid autoDetect value', () => {
    expect(() =>
      consent({ ga4Id: 'G-TEST12345', autoDetect: 'url' } as unknown as Parameters<
        typeof consent
      >[0])
    ).toThrow(/\[@krysmalskipl\/astro-consent-mode\] Invalid "autoDetect":/);
  });

  test('accepts custom lang via texts[lang] and completes missing fields from English defaults', () => {
    const { clientConfig } = runSetup({
      ga4Id: 'G-TEST12345',
      lang: 'de',
      texts: {
        de: {
          consentModal: { title: 'Datenschutz' },
        },
      },
    });
    expect(clientConfig.lang).toBe('de');
    const translations = getTranslations(clientConfig);
    expect(translations.de.consentModal.title).toBe('Datenschutz');
    expect(translations.de.consentModal.acceptAllBtn).toBe('Accept all');
    expect(translations.de.preferencesModal.title).toBe('Cookie preferences');
  });

  test('accepts custom lang via direct texts form and completes missing fields from English defaults', () => {
    const { clientConfig } = runSetup({
      ga4Id: 'G-TEST12345',
      lang: 'de',
      texts: {
        consentModal: { title: 'Datenschutz direkt' },
      },
    });
    expect(clientConfig.lang).toBe('de');
    const translations = getTranslations(clientConfig);
    expect(translations.de.consentModal.title).toBe('Datenschutz direkt');
    expect(translations.de.consentModal.acceptAllBtn).toBe('Accept all');
  });

  test('pl-PL with partial texts["pl-PL"] completes remaining fields and default privacy link from Polish', () => {
    const { clientConfig, logs } = runSetup({
      ga4Id: 'G-TEST12345',
      lang: 'pl-PL',
      texts: {
        'pl-PL': {
          consentModal: { title: 'Własny tytuł PL' },
        },
      },
    });
    expect(clientConfig.lang).toBe('pl-PL');
    expect(logs.warn).toEqual([]);
    const t = getTranslations(clientConfig)['pl-PL'];
    expect(t.consentModal.title).toBe('Własny tytuł PL');
    expect(t.consentModal.acceptAllBtn).toBe('Akceptuję wszystkie');
    expect(t.preferencesModal.title).toBe('Ustawienia cookies');
    expect(t.consentModal.footer).toContain('href="/polityka-prywatnosci/"');
    expect(t.consentModal.footer).toContain('Polityka prywatności');
    expect(t.preferencesModal.sections?.[0]?.description).toContain(
      'href="/polityka-prywatnosci/"'
    );
  });
});

test.describe('Language resolution table', () => {
  test('explicit lang overrides i18n.defaultLocale', () => {
    const { clientConfig } = runSetup(
      { ga4Id: 'G-TEST12345', lang: 'en' },
      { i18n: { defaultLocale: 'pl-PL', locales: ['pl-PL', 'en-US'] } }
    );
    expect(clientConfig.lang).toBe('en');
  });

  test('i18n.defaultLocale = en-US resolves to en', () => {
    const { clientConfig, logs } = runSetup(
      { ga4Id: 'G-TEST12345' },
      { i18n: { defaultLocale: 'en-US', locales: ['en-US', 'pl-PL'] } }
    );
    expect(clientConfig.lang).toBe('en');
    expect(logs.warn).toEqual([]);
  });

  test('i18n.defaultLocale = pl-PL resolves to pl', () => {
    const { clientConfig, logs } = runSetup(
      { ga4Id: 'G-TEST12345' },
      { i18n: { defaultLocale: 'pl-PL', locales: ['pl-PL', 'en-US'] } }
    );
    expect(clientConfig.lang).toBe('pl');
    expect(logs.warn).toEqual([]);
  });

  test('i18n.defaultLocale = fr without texts falls back to en without warning', () => {
    const { clientConfig, logs } = runSetup(
      { ga4Id: 'G-TEST12345' },
      { i18n: { defaultLocale: 'fr', locales: ['fr'] } }
    );
    expect(clientConfig.lang).toBe('en');
    expect(logs.warn).toEqual([]);
  });

  test('i18n.defaultLocale = de with texts.de resolves to de (completed from English)', () => {
    const { clientConfig, logs } = runSetup(
      {
        ga4Id: 'G-TEST12345',
        texts: { de: { consentModal: { title: 'Datenschutz' } } },
      },
      { i18n: { defaultLocale: 'de', locales: ['de', 'en'] } }
    );
    expect(clientConfig.lang).toBe('de');
    expect(logs.warn).toEqual([]);
    const translations = getTranslations(clientConfig);
    expect(translations.de.consentModal.title).toBe('Datenschutz');
    expect(translations.de.consentModal.acceptAllBtn).toBe('Accept all');
  });

  test('i18n.defaultLocale = de-AT prefers exact match over base language', () => {
    const { clientConfig } = runSetup(
      {
        ga4Id: 'G-TEST12345',
        texts: {
          de: { consentModal: { title: 'DE base' } },
          'de-AT': { consentModal: { title: 'DE Austria' } },
        },
      },
      { i18n: { defaultLocale: 'de-AT', locales: ['de-AT'] } }
    );
    expect(clientConfig.lang).toBe('de-AT');
    expect(getTranslations(clientConfig)['de-AT'].consentModal.title).toBe('DE Austria');
  });

  test('i18n.defaultLocale = de-AT matches base language texts.de case-insensitively', () => {
    const { clientConfig } = runSetup(
      {
        ga4Id: 'G-TEST12345',
        texts: { de: { consentModal: { title: 'DE base' } } },
      },
      { i18n: { defaultLocale: 'DE-AT', locales: ['DE-AT'] } }
    );
    expect(clientConfig.lang).toBe('de');
  });

  test('no lang and no i18n resolves to pl', () => {
    const { clientConfig, logs } = runSetup({ ga4Id: 'G-TEST12345' });
    expect(clientConfig.lang).toBe('pl');
    expect(logs.warn).toEqual([]);
  });

  test('i18n.defaultLocale = polski with object locale { path: "polski", codes: ["pl"] } resolves to pl', () => {
    const { clientConfig, logs } = runSetup(
      { ga4Id: 'G-TEST12345' },
      {
        i18n: {
          defaultLocale: 'polski',
          locales: [{ path: 'polski', codes: ['pl'] }, 'en'],
        },
      }
    );
    expect(clientConfig.lang).toBe('pl');
    expect(logs.warn).toEqual([]);
  });

  test('i18n.defaultLocale = pl_PL resolves to pl', () => {
    const { clientConfig, logs } = runSetup(
      { ga4Id: 'G-TEST12345' },
      { i18n: { defaultLocale: 'pl_PL', locales: ['pl_PL', 'en_US'] } }
    );
    expect(clientConfig.lang).toBe('pl');
    expect(logs.warn).toEqual([]);
  });

  test('i18n.defaultLocale = pl_PL matches texts["pl-PL"] treating _ as -', () => {
    const { clientConfig, logs } = runSetup(
      {
        ga4Id: 'G-TEST12345',
        texts: { 'pl-PL': { consentModal: { title: 'Polski wariant' } } },
      },
      { i18n: { defaultLocale: 'pl_PL', locales: ['pl_PL'] } }
    );
    expect(clientConfig.lang).toBe('pl-PL');
    expect(logs.warn).toEqual([]);
  });
});

test.describe('privacyUrl string and record', () => {
  test('string privacyUrl applies to every shipped language', () => {
    const { clientConfig } = runSetup({
      ga4Id: 'G-TEST12345',
      autoDetect: 'document',
      privacyUrl: '/legal/privacy/',
    });
    const translations = getTranslations(clientConfig);
    expect(translations.pl.consentModal.footer).toContain('href="/legal/privacy/"');
    expect(translations.en.consentModal.footer).toContain('href="/legal/privacy/"');
    expect(translations.pl.preferencesModal.sections?.[0]?.description).toContain(
      'href="/legal/privacy/"'
    );
    expect(translations.en.preferencesModal.sections?.[0]?.description).toContain(
      'href="/legal/privacy/"'
    );
  });

  test('record privacyUrl maps per language and falls back to per-language defaults for missing keys', () => {
    const { clientConfig } = runSetup({
      ga4Id: 'G-TEST12345',
      autoDetect: 'document',
      texts: { de: { consentModal: { title: 'Datenschutz' } } },
      privacyUrl: { pl: '/prywatnosc/', de: '/datenschutz/' },
    });
    const translations = getTranslations(clientConfig);
    expect(translations.pl.consentModal.footer).toContain('href="/prywatnosc/"');
    expect(translations.de.consentModal.footer).toContain('href="/datenschutz/"');
    expect(translations.en.consentModal.footer).toContain('href="/privacy-policy/"');
  });

  test('record privacyUrl falls back to /polityka-prywatnosci/ when pl is omitted', () => {
    const { clientConfig } = runSetup({
      ga4Id: 'G-TEST12345',
      autoDetect: 'document',
      privacyUrl: { en: '/en/privacy/' },
    });
    const translations = getTranslations(clientConfig);
    expect(translations.en.consentModal.footer).toContain('href="/en/privacy/"');
    expect(translations.pl.consentModal.footer).toContain('href="/polityka-prywatnosci/"');
  });

  test('record privacyUrl matches exact language first, then base language', () => {
    const byBase = runSetup({
      ga4Id: 'G-TEST12345',
      autoDetect: 'document',
      texts: {
        'pl-PL': { consentModal: { title: 'Wariant PL' } },
        'de-AT': { consentModal: { title: 'Variante DE' } },
      },
      privacyUrl: { pl: '/pl/prywatnosc/', de: '/de/datenschutz/' },
    });
    expect(byBase.logs.warn).toEqual([]);
    const baseTrans = getTranslations(byBase.clientConfig);
    expect(baseTrans['pl-PL'].consentModal.footer).toContain('href="/pl/prywatnosc/"');
    expect(baseTrans['pl-PL'].preferencesModal.sections?.[0]?.description).toContain(
      'href="/pl/prywatnosc/"'
    );
    expect(baseTrans['de-AT'].consentModal.footer).toContain('href="/de/datenschutz/"');
    expect(baseTrans['de-AT'].preferencesModal.sections?.[0]?.description).toContain(
      'href="/de/datenschutz/"'
    );

    const exactWins = runSetup({
      ga4Id: 'G-TEST12345',
      autoDetect: 'document',
      texts: {
        'pl-PL': { consentModal: { title: 'Wariant PL' } },
      },
      privacyUrl: { pl: '/pl/base/', 'pl-PL': '/pl-pl/exact/' },
    });
    expect(exactWins.logs.warn).toEqual([]);
    const exactTrans = getTranslations(exactWins.clientConfig);
    expect(exactTrans.pl.consentModal.footer).toContain('href="/pl/base/"');
    expect(exactTrans['pl-PL'].consentModal.footer).toContain('href="/pl-pl/exact/"');
  });

  test('unknown privacyUrl keys produce one warning listing unknown keys and available codes; known keys produce none', () => {
    const unknownBuiltIn = runSetup({
      ga4Id: 'G-TEST12345',
      privacyUrl: { pl: '/pl/', fr: '/fr/', es: '/es/' },
    });
    expect(unknownBuiltIn.logs.warn).toHaveLength(1);
    expect(unknownBuiltIn.logs.warn[0]).toMatch(/\bfr\b/);
    expect(unknownBuiltIn.logs.warn[0]).toMatch(/\bes\b/);
    expect(unknownBuiltIn.logs.warn[0]).toMatch(/\bpl\b/);
    expect(unknownBuiltIn.logs.warn[0]).toMatch(/\ben\b/);

    const unknownWithCustom = runSetup({
      ga4Id: 'G-TEST12345',
      texts: { de: { consentModal: { title: 'Datenschutz' } } },
      privacyUrl: { fr: '/fr/' },
    });
    expect(unknownWithCustom.logs.warn).toHaveLength(1);
    expect(unknownWithCustom.logs.warn[0]).toMatch(/\bfr\b/);
    expect(unknownWithCustom.logs.warn[0]).toMatch(/\bde\b/);
    expect(unknownWithCustom.logs.warn[0]).toMatch(/\bpl\b/);
    expect(unknownWithCustom.logs.warn[0]).toMatch(/\ben\b/);

    const knownBuiltIn = runSetup({
      ga4Id: 'G-TEST12345',
      privacyUrl: { pl: '/pl/', en: '/en/' },
    });
    expect(knownBuiltIn.logs.warn).toEqual([]);

    const knownWithCustom = runSetup({
      ga4Id: 'G-TEST12345',
      texts: { de: { consentModal: { title: 'Datenschutz' } } },
      privacyUrl: { pl: '/pl/', en: '/en/', de: '/de/' },
    });
    expect(knownWithCustom.logs.warn).toEqual([]);
  });
});

test.describe('Shipped languages and autoDetect', () => {
  test('without autoDetect only the resolved language is shipped', () => {
    const enResult = runSetup({ ga4Id: 'G-TEST12345', lang: 'en' });
    expect(Object.keys(getTranslations(enResult.clientConfig))).toEqual(['en']);

    const plResult = runSetup({ ga4Id: 'G-TEST12345', lang: 'pl' });
    expect(Object.keys(getTranslations(plResult.clientConfig))).toEqual(['pl']);

    const deResult = runSetup({
      ga4Id: 'G-TEST12345',
      lang: 'de',
      texts: { de: { consentModal: { title: 'Datenschutz' } } },
    });
    expect(Object.keys(getTranslations(deResult.clientConfig))).toEqual(['de']);
  });

  test('with autoDetect all built-in and custom languages are shipped', () => {
    const { clientConfig } = runSetup({
      ga4Id: 'G-TEST12345',
      autoDetect: 'document',
      texts: { de: { consentModal: { title: 'Datenschutz' } } },
    });
    expect(Object.keys(getTranslations(clientConfig)).sort()).toEqual(['de', 'en', 'pl']);
  });
});

test.describe('textVersion stability and sensitivity', () => {
  test('textVersion is an 8-char hex hash, stable across runs, and changes when text changes', () => {
    const first = runSetup({ ga4Id: 'G-TEST12345', lang: 'en' });
    const second = runSetup({ ga4Id: 'G-TEST12345', lang: 'en' });
    const customText = runSetup({
      ga4Id: 'G-TEST12345',
      lang: 'en',
      texts: { en: { consentModal: { title: 'Updated privacy title' } } },
    });
    const customPrivacy = runSetup({
      ga4Id: 'G-TEST12345',
      lang: 'en',
      privacyUrl: '/custom-privacy/',
    });

    const v1 = getTextVersion(first.clientConfig, 'en');
    const v2 = getTextVersion(second.clientConfig, 'en');
    const vCustom = getTextVersion(customText.clientConfig, 'en');
    const vPrivacy = getTextVersion(customPrivacy.clientConfig, 'en');

    expect(v1).toMatch(/^[0-9a-f]{8}$/);
    expect(v2).toBe(v1);
    expect(vCustom).toMatch(/^[0-9a-f]{8}$/);
    expect(vCustom).not.toBe(v1);
    expect(vPrivacy).toMatch(/^[0-9a-f]{8}$/);
    expect(vPrivacy).not.toBe(v1);
  });

  test('with autoDetect every shipped language has its own 8-char hex textVersion', () => {
    const { clientConfig } = runSetup({
      ga4Id: 'G-TEST12345',
      autoDetect: 'document',
    });
    const plVersion = getTextVersion(clientConfig, 'pl');
    const enVersion = getTextVersion(clientConfig, 'en');
    expect(plVersion).toMatch(/^[0-9a-f]{8}$/);
    expect(enVersion).toMatch(/^[0-9a-f]{8}$/);
    expect(plVersion).not.toBe(enVersion);
  });
});

test.describe('Google privacy link presence', () => {
  const PL_LINK =
    ' Zobacz też, <a href="https://business.safety.google/privacy/" target="_blank" rel="noopener noreferrer">jak Google wykorzystuje dane</a>.';
  const EN_LINK =
    ' See also <a href="https://business.safety.google/privacy/" target="_blank" rel="noopener noreferrer">how Google uses data</a>.';

  test('included in first preferences section with ga4Id (PL and EN)', () => {
    const pl = runSetup({ ga4Id: 'G-TEST12345', lang: 'pl' });
    const en = runSetup({ ga4Id: 'G-TEST12345', lang: 'en' });
    expect(getTranslations(pl.clientConfig).pl.preferencesModal.sections?.[0]?.description).toContain(
      PL_LINK
    );
    expect(getTranslations(en.clientConfig).en.preferencesModal.sections?.[0]?.description).toContain(
      EN_LINK
    );
  });

  test('included in first preferences section with gtmId (PL and EN)', () => {
    const pl = runSetup({ gtmId: 'GTM-TEST123', lang: 'pl' });
    const en = runSetup({ gtmId: 'GTM-TEST123', lang: 'en' });
    expect(getTranslations(pl.clientConfig).pl.preferencesModal.sections?.[0]?.description).toContain(
      PL_LINK
    );
    expect(getTranslations(en.clientConfig).en.preferencesModal.sections?.[0]?.description).toContain(
      EN_LINK
    );
  });

  test('absent when only metaPixelId and clarityId are configured (PL and EN)', () => {
    const pl = runSetup({ metaPixelId: '1234567890', clarityId: 'abc123', lang: 'pl' });
    const en = runSetup({ metaPixelId: '1234567890', clarityId: 'abc123', lang: 'en' });
    expect(
      getTranslations(pl.clientConfig).pl.preferencesModal.sections?.[0]?.description
    ).not.toContain('business.safety.google/privacy');
    expect(
      getTranslations(en.clientConfig).en.preferencesModal.sections?.[0]?.description
    ).not.toContain('business.safety.google/privacy');
  });
});

test.describe('Dev flag in clientConfig', () => {
  test('sets dev: true in dev command and dev: false in build command', () => {
    const devRes = runSetup({ ga4Id: 'G-TEST12345' }, {}, 'dev');
    const buildRes = runSetup({ ga4Id: 'G-TEST12345' }, {}, 'build');
    expect(devRes.clientConfig.dev).toBe(true);
    expect(buildRes.clientConfig.dev).toBe(false);
  });
});
