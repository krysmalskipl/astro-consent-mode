import type { AstroIntegration } from 'astro';
import type {
  BannerPreset,
  ConsentCategory,
  ConsentOptions,
  GuiOptions,
  ResolvedConsentOptions,
  ClientConfig,
} from './types';
import { buildHeadScript } from './head';
import {
  computeTextVersions,
  getBaseLocale,
  getCustomLanguageCodes,
  getPrivacyUrlForLang,
  isDirectTexts,
  normalizeLocaleTag,
  resolveTranslations,
} from './translations';

export * from './types';

const VALID_CATEGORIES = new Set<string>(['analytics', 'marketing']);

/**
 * Creates Vite plugin that exposes configuration as a virtual module.
 */
function virtualConfigPlugin(clientConfig: ClientConfig) {
  const virtualModuleId = 'virtual:astro-consent-mode/config';
  const resolvedVirtualModuleId = '\0' + virtualModuleId;

  return {
    name: 'vite-plugin-astro-consent-mode-config',
    resolveId(id: string) {
      if (id === virtualModuleId) {
        return resolvedVirtualModuleId;
      }
    },
    load(id: string) {
      if (id === resolvedVirtualModuleId) {
        return `export default ${JSON.stringify(clientConfig)};`;
      }
    },
  };
}

/**
 * Validates options that do not depend on Astro config.
 */
function validateOptions(options: ConsentOptions): void {
  if (options.gtmId && !/^GTM-[A-Z0-9]+$/i.test(options.gtmId)) {
    throw new Error(
      `[@krysmalskipl/astro-consent-mode] Invalid "gtmId": expected format "GTM-XXXXXX", received "${options.gtmId}".`
    );
  }

  if (options.ga4Id && !/^G-[A-Z0-9]+$/i.test(options.ga4Id)) {
    throw new Error(
      `[@krysmalskipl/astro-consent-mode] Invalid "ga4Id": expected format "G-XXXXXX", received "${options.ga4Id}".`
    );
  }

  if (options.metaPixelId && !/^\d+$/.test(options.metaPixelId)) {
    throw new Error(
      `[@krysmalskipl/astro-consent-mode] Invalid "metaPixelId": expected numeric string, received "${options.metaPixelId}".`
    );
  }

  if (options.clarityId && !/^[a-z0-9]+$/i.test(options.clarityId)) {
    throw new Error(
      `[@krysmalskipl/astro-consent-mode] Invalid "clarityId": expected alphanumeric string, received "${options.clarityId}".`
    );
  }

  if (options.mode !== undefined && options.mode !== 'basic' && options.mode !== 'advanced') {
    throw new Error(
      `[@krysmalskipl/astro-consent-mode] Invalid "mode": expected "basic" | "advanced", received "${String(options.mode)}".`
    );
  }

  if (options.categories !== undefined) {
    if (!Array.isArray(options.categories)) {
      throw new Error(
        '[@krysmalskipl/astro-consent-mode] Invalid "categories": expected an array of "analytics" | "marketing".'
      );
    }

    const seen = new Set<ConsentCategory>();
    for (const cat of options.categories) {
      if (typeof cat !== 'string' || !VALID_CATEGORIES.has(cat)) {
        throw new Error(
          `[@krysmalskipl/astro-consent-mode] Invalid "categories": unknown category "${String(cat)}". Expected "analytics" | "marketing".`
        );
      }
      if (seen.has(cat as ConsentCategory)) {
        throw new Error(
          `[@krysmalskipl/astro-consent-mode] Invalid "categories": duplicate category "${cat}".`
        );
      }
      seen.add(cat as ConsentCategory);
    }

    const hasAnyId = Boolean(
      options.gtmId || options.ga4Id || options.metaPixelId || options.clarityId
    );
    if (options.categories.length === 0 && hasAnyId) {
      throw new Error(
        '[@krysmalskipl/astro-consent-mode] Invalid "categories": cannot be empty when tracking IDs are configured.'
      );
    }

    if (options.metaPixelId && !seen.has('marketing')) {
      throw new Error(
        '[@krysmalskipl/astro-consent-mode] Invalid "categories": "marketing" is required when "metaPixelId" is set.'
      );
    }

    if (!options.gtmId && options.ga4Id && !seen.has('analytics')) {
      throw new Error(
        '[@krysmalskipl/astro-consent-mode] Invalid "categories": "analytics" is required when "ga4Id" is set.'
      );
    }

    if (options.clarityId && !seen.has('analytics')) {
      throw new Error(
        '[@krysmalskipl/astro-consent-mode] Invalid "categories": "analytics" is required when "clarityId" is set.'
      );
    }
  }

  if (options.lang !== undefined) {
    if (typeof options.lang !== 'string' || !options.lang.trim()) {
      throw new Error(
        `[@krysmalskipl/astro-consent-mode] Invalid "lang": expected a non-empty language code, received "${String(options.lang)}".`
      );
    }

    const customCodes = getCustomLanguageCodes(options.texts);
    const availableCodes = Array.from(new Set(['pl', 'en', ...customCodes]));
    const isBuiltIn = options.lang === 'pl' || options.lang === 'en';
    const hasCustomTranslation =
      isDirectTexts(options.texts) || customCodes.includes(options.lang);

    if (!isBuiltIn && !hasCustomTranslation) {
      throw new Error(
        `[@krysmalskipl/astro-consent-mode] Invalid "lang": "${options.lang}" is not available. Available codes: ${availableCodes.join(', ')}. Provide translations in "texts.${options.lang}" or direct "texts".`
      );
    }
  }

  if (
    options.autoDetect !== undefined &&
    options.autoDetect !== 'document' &&
    options.autoDetect !== 'browser'
  ) {
    throw new Error(
      `[@krysmalskipl/astro-consent-mode] Invalid "autoDetect": expected "document" | "browser", received "${String(options.autoDetect)}".`
    );
  }

  if (options.privacyUrl !== undefined && typeof options.privacyUrl !== 'string') {
    if (
      options.privacyUrl === null ||
      typeof options.privacyUrl !== 'object' ||
      Array.isArray(options.privacyUrl)
    ) {
      throw new Error(
        '[@krysmalskipl/astro-consent-mode] Invalid "privacyUrl": expected string or Record<string, string>.'
      );
    }
    for (const [key, value] of Object.entries(options.privacyUrl)) {
      if (typeof value !== 'string') {
        throw new Error(
          `[@krysmalskipl/astro-consent-mode] Invalid "privacyUrl": expected string value for language "${key}".`
        );
      }
    }
  }

  if (options.hideFromBots !== undefined && typeof options.hideFromBots !== 'boolean') {
    throw new Error(
      `[@krysmalskipl/astro-consent-mode] Invalid "hideFromBots": expected boolean, received "${typeof options.hideFromBots}".`
    );
  }

  if (options.banner !== undefined && !(options.banner in BANNER_PRESETS)) {
    throw new Error(
      `[@krysmalskipl/astro-consent-mode] Invalid "banner": expected one of ${Object.keys(BANNER_PRESETS)
        .map((k) => `"${k}"`)
        .join(' | ')}, received "${String(options.banner)}".`
    );
  }
}

type AstroI18nLocale = string | { path: string; codes: readonly string[] };

interface AstroI18nLike {
  defaultLocale: string;
  locales?: readonly AstroI18nLocale[];
}

function matchLocale(candidate: string, available: string[]): string | undefined {
  const normalized = normalizeLocaleTag(candidate);
  const exact = available.find((code) => normalizeLocaleTag(code) === normalized);
  if (exact) {
    return exact;
  }

  const base = getBaseLocale(candidate);
  return available.find((code) => normalizeLocaleTag(code) === base);
}

/**
 * Resolves the default language from options, Astro i18n config, and available translations.
 * Supports object entries `{ path, codes }` in `i18n.locales` where `defaultLocale` is the `path`.
 */
function resolveLanguage(
  optionLang: string | undefined,
  i18n: AstroI18nLike | undefined,
  customTexts: ConsentOptions['texts']
): string {
  if (optionLang !== undefined) {
    return optionLang;
  }

  if (i18n !== undefined) {
    const available = Array.from(new Set(['pl', 'en', ...getCustomLanguageCodes(customTexts)]));

    const directMatch = matchLocale(i18n.defaultLocale, available);
    if (directMatch) {
      return directMatch;
    }

    if (Array.isArray(i18n.locales)) {
      const normalizedDefault = normalizeLocaleTag(i18n.defaultLocale);
      const localeObj = i18n.locales.find(
        (entry): entry is { path: string; codes: readonly string[] } =>
          typeof entry === 'object' &&
          entry !== null &&
          normalizeLocaleTag(entry.path) === normalizedDefault
      );
      if (localeObj && Array.isArray(localeObj.codes)) {
        for (const code of localeObj.codes) {
          const codeMatch = matchLocale(code, available);
          if (codeMatch) {
            return codeMatch;
          }
        }
      }
    }

    return 'en';
  }

  return 'pl';
}

/**
 * Finds keys in a `privacyUrl` record that are neither an available language
 * nor the base language of an available language.
 */
function findUnknownPrivacyUrlKeys(
  privacyUrl: string | Record<string, string> | undefined,
  availableCodes: string[]
): string[] {
  if (!privacyUrl || typeof privacyUrl !== 'object') {
    return [];
  }
  const normalizedAvailable = new Set(availableCodes.map(normalizeLocaleTag));
  const availableBases = new Set(availableCodes.map(getBaseLocale));
  return Object.keys(privacyUrl).filter((key) => {
    const normalized = normalizeLocaleTag(key);
    return !normalizedAvailable.has(normalized) && !availableBases.has(normalized);
  });
}

/**
 * Resolves active categories and service lists from options.
 */
function resolveCategories(options: ConsentOptions): {
  hasAnalytics: boolean;
  hasMarketing: boolean;
  analyticsServices: string[];
  marketingServices: string[];
} {
  const derivedAnalytics: string[] = [];
  if (options.gtmId) {
    derivedAnalytics.push('Google Tag Manager');
  } else if (options.ga4Id) {
    derivedAnalytics.push('Google Analytics');
  }
  if (options.clarityId) {
    derivedAnalytics.push('Microsoft Clarity');
  }

  const derivedMarketing: string[] = [];
  if (options.gtmId) {
    derivedMarketing.push('Google Tag Manager');
  }
  if (options.metaPixelId) {
    derivedMarketing.push('Meta Pixel');
  }

  const hasAnalytics =
    options.categories !== undefined
      ? options.categories.includes('analytics')
      : derivedAnalytics.length > 0;
  const hasMarketing =
    options.categories !== undefined
      ? options.categories.includes('marketing')
      : derivedMarketing.length > 0;

  return {
    hasAnalytics,
    hasMarketing,
    analyticsServices: hasAnalytics ? derivedAnalytics : [],
    marketingServices: hasMarketing ? derivedMarketing : [],
  };
}

const BOX_PREFERENCES = { layout: 'box', equalWeightButtons: true };

/** Maps `banner` presets to vanilla-cookieconsent guiOptions. */
const BANNER_PRESETS: Record<BannerPreset, Required<GuiOptions>> = {
  'box-left': {
    consentModal: { layout: 'box', position: 'bottom left', equalWeightButtons: true },
    preferencesModal: BOX_PREFERENCES,
  },
  'box-right': {
    consentModal: { layout: 'box', position: 'bottom right', equalWeightButtons: true },
    preferencesModal: BOX_PREFERENCES,
  },
  'box-center': {
    consentModal: { layout: 'box', position: 'bottom center', equalWeightButtons: true },
    preferencesModal: BOX_PREFERENCES,
  },
  'box-wide': {
    consentModal: { layout: 'box wide', position: 'bottom left', equalWeightButtons: true },
    preferencesModal: BOX_PREFERENCES,
  },
  cloud: {
    consentModal: { layout: 'cloud inline', position: 'bottom center', equalWeightButtons: true },
    preferencesModal: BOX_PREFERENCES,
  },
  'bar-bottom': {
    consentModal: { layout: 'bar inline', position: 'bottom', equalWeightButtons: true },
    preferencesModal: BOX_PREFERENCES,
  },
  'bar-top': {
    consentModal: { layout: 'bar inline', position: 'top', equalWeightButtons: true },
    preferencesModal: BOX_PREFERENCES,
  },
  modal: {
    consentModal: { layout: 'box', position: 'middle center', equalWeightButtons: true },
    preferencesModal: BOX_PREFERENCES,
  },
};

/**
 * Astro integration for Google Consent Mode v2 + cookie consent banner + GTM / GA4 / Meta Pixel / Clarity.
 *
 * @param options Integration options
 * @returns Astro integration definition
 */
export function consent(options: ConsentOptions = {}): AstroIntegration {
  validateOptions(options);

  return {
    name: '@krysmalskipl/astro-consent-mode',
    hooks: {
      'astro:config:setup'({ config, command, injectScript, updateConfig, logger }) {
        const hasAnyId = Boolean(
          options.gtmId || options.ga4Id || options.metaPixelId || options.clarityId
        );
        const isEnabled = options.enabled !== undefined ? options.enabled : hasAnyId;

        const mode = options.mode ?? 'basic';
        const lang = resolveLanguage(options.lang, config.i18n, options.texts);
        const autoDetect = options.autoDetect;
        const privacyUrl = getPrivacyUrlForLang(options.privacyUrl, lang);
        const revision = options.revision ?? 0;
        const urlPassthrough = options.urlPassthrough ?? true;
        const adsDataRedaction = options.adsDataRedaction ?? true;
        const waitForUpdate = options.waitForUpdate ?? 500;
        const hideFromBots = options.hideFromBots ?? false;

        const {
          hasAnalytics,
          hasMarketing,
          analyticsServices,
          marketingServices,
        } = resolveCategories(options);
        const hasGoogle = Boolean(options.gtmId || options.ga4Id);

        const resolvedOptions: ResolvedConsentOptions = {
          gtmId: options.gtmId,
          ga4Id: options.gtmId ? undefined : options.ga4Id,
          metaPixelId: options.metaPixelId,
          clarityId: options.clarityId,
          mode,
          lang,
          autoDetect,
          privacyUrl,
          texts: options.texts,
          gui: options.gui || {},
          revision,
          urlPassthrough,
          adsDataRedaction,
          waitForUpdate,
          hideFromBots,
          enabled: isEnabled,
          hasAnalytics,
          hasMarketing,
          analyticsServices,
          marketingServices,
        };

        const allTranslations = resolveTranslations(
          {
            privacyUrl: options.privacyUrl,
            hasAnalytics,
            hasMarketing,
            hasGoogle,
            analyticsServices,
            marketingServices,
          },
          lang,
          options.texts
        );

        const availableLanguageCodes = Object.keys(allTranslations);
        const unknownPrivacyKeys = findUnknownPrivacyUrlKeys(
          options.privacyUrl,
          availableLanguageCodes
        );
        if (unknownPrivacyKeys.length > 0) {
          logger.warn(
            `Unknown "privacyUrl" language key(s): ${unknownPrivacyKeys.join(', ')}. Available languages: ${availableLanguageCodes.join(', ')}.`
          );
        }

        const translations = autoDetect
          ? allTranslations
          : { [lang]: allTranslations[lang] };
        const textVersions = computeTextVersions(translations);

        const banner = options.banner ?? 'box-left';
        const overlay = options.overlay ?? banner === 'modal';
        const badge = options.badge ?? false;
        const badgePosition = options.badgePosition ?? 'bottom-left';
        const preset = BANNER_PRESETS[banner];
        const gui: GuiOptions = {
          consentModal: { ...preset.consentModal, ...options.gui?.consentModal },
          preferencesModal: { ...preset.preferencesModal, ...options.gui?.preferencesModal },
        };

        const clientConfig: ClientConfig = {
          enabled: isEnabled,
          hasAnalytics,
          hasMarketing,
          analyticsServices,
          marketingServices,
          lang,
          autoDetect,
          privacyUrl,
          translations,
          textVersions,
          gui,
          overlay,
          badge,
          badgePosition,
          revision,
          mode,
          hideFromBots,
          dev: command === 'dev',
        };

        updateConfig({
          vite: {
            plugins: [virtualConfigPlugin(clientConfig)],
            optimizeDeps: {
              exclude: ['@krysmalskipl/astro-consent-mode'],
              include: ['@krysmalskipl/astro-consent-mode > vanilla-cookieconsent'],
            },
          },
        });

        if (!isEnabled) {
          logger.info(
            'Astro Consent Mode is disabled (no tracking IDs configured or enabled: false).'
          );
          return;
        }

        injectScript('head-inline', buildHeadScript(resolvedOptions));
        injectScript('page', "import '@krysmalskipl/astro-consent-mode/client';");
      },
    },
  };
}

export default consent;
