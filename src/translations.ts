import { createHash } from 'node:crypto';
import type {
  Translation,
  PreferencesSection,
  DeepPartial,
} from './types';

function isObject(item: unknown): item is Record<string, unknown> {
  return item !== null && typeof item === 'object' && !Array.isArray(item);
}

/**
 * Checks whether custom `texts` are provided in the direct single-language form.
 */
export function isDirectTexts(
  texts: unknown
): texts is DeepPartial<Translation> {
  return isObject(texts) && ('consentModal' in texts || 'preferencesModal' in texts);
}

/**
 * Returns language codes defined in a language-map `texts` object.
 */
export function getCustomLanguageCodes(texts: unknown): string[] {
  if (!isObject(texts) || isDirectTexts(texts)) {
    return [];
  }
  return Object.entries(texts)
    .filter(([, value]) => isObject(value))
    .map(([key]) => key);
}

/**
 * Normalizes a locale tag to lowercase with '-' separators for comparison.
 */
export function normalizeLocaleTag(tag: string): string {
  return tag.toLowerCase().replace(/_/g, '-');
}

/**
 * Extracts the lowercase base language subtag (before '-' or '_').
 */
export function getBaseLocale(tag: string): string {
  return tag.split(/[-_]/)[0].toLowerCase();
}

/**
 * Returns the built-in base language ('pl' when base is 'pl', otherwise 'en').
 */
function getBuiltInBase(lang: string): 'pl' | 'en' {
  return getBaseLocale(lang) === 'pl' ? 'pl' : 'en';
}

/**
 * Resolves the privacy policy URL for a specific language code.
 * Matches a record key exactly first, then by base language, then falls back
 * to the built-in default for that language's base ('pl' -> '/polityka-prywatnosci/', else '/privacy-policy/').
 */
export function getPrivacyUrlForLang(
  privacyUrl: string | Record<string, string> | undefined,
  lang: string
): string {
  if (typeof privacyUrl === 'string') {
    return privacyUrl;
  }
  if (isObject(privacyUrl)) {
    if (
      Object.prototype.hasOwnProperty.call(privacyUrl, lang) &&
      typeof privacyUrl[lang] === 'string'
    ) {
      return privacyUrl[lang];
    }

    const normalized = normalizeLocaleTag(lang);
    const exactMatch = Object.keys(privacyUrl).find(
      (key) => normalizeLocaleTag(key) === normalized && typeof privacyUrl[key] === 'string'
    );
    if (exactMatch) {
      return privacyUrl[exactMatch] as string;
    }

    const base = getBaseLocale(lang);
    const baseMatch = Object.keys(privacyUrl).find(
      (key) => normalizeLocaleTag(key) === base && typeof privacyUrl[key] === 'string'
    );
    if (baseMatch) {
      return privacyUrl[baseMatch] as string;
    }
  }
  return getBuiltInBase(lang) === 'pl' ? '/polityka-prywatnosci/' : '/privacy-policy/';
}

/**
 * Deep merge two objects recursively without mutating arguments.
 */
export function deepMerge<T extends Record<string, unknown>>(target: T, source: unknown): T {
  if (!source || typeof source !== 'object') return target;
  const output: Record<string, unknown> = { ...target };
  const sourceRecord = source as Record<string, unknown>;

  for (const key of Object.keys(sourceRecord)) {
    const sourceVal = sourceRecord[key];
    const targetVal = output[key];
    if (sourceVal === undefined) continue;

    if (isObject(sourceVal) && isObject(targetVal)) {
      output[key] = deepMerge(targetVal, sourceVal);
    } else {
      output[key] = sourceVal;
    }
  }

  return output as T;
}

export interface BuildTranslationsParams {
  privacyUrl?: string | Record<string, string>;
  hasAnalytics: boolean;
  hasMarketing: boolean;
  hasGoogle: boolean;
  analyticsServices: string[];
  marketingServices: string[];
}

interface BuildSingleLanguageParams {
  privacyUrl: string;
  hasAnalytics: boolean;
  hasMarketing: boolean;
  hasGoogle: boolean;
  analyticsServices: string[];
  marketingServices: string[];
}

const GOOGLE_PRIVACY_LINK_PL =
  ' Zobacz też, <a href="https://business.safety.google/privacy/" target="_blank" rel="noopener noreferrer">jak Google wykorzystuje dane</a>.';

const GOOGLE_PRIVACY_LINK_EN =
  ' See also <a href="https://business.safety.google/privacy/" target="_blank" rel="noopener noreferrer">how Google uses data</a>.';

/**
 * Builds default translation for a single built-in language ('pl' or 'en').
 */
function buildLanguageDefault(
  baseLang: 'pl' | 'en',
  params: BuildSingleLanguageParams
): Translation {
  const {
    privacyUrl,
    hasAnalytics,
    hasMarketing,
    hasGoogle,
    analyticsServices,
    marketingServices,
  } = params;

  if (baseLang === 'pl') {
    const analyticsSuffix =
      analyticsServices.length > 0 ? ` (np. ${analyticsServices.join(', ')})` : '';
    const marketingSuffix =
      marketingServices.length > 0 ? ` (np. ${marketingServices.join(', ')})` : '';
    const googleSuffix = hasGoogle ? GOOGLE_PRIVACY_LINK_PL : '';

    const sections: PreferencesSection[] = [
      {
        description: `Możesz w każdej chwili zmienić swoje wybory. Szczegóły znajdziesz w <a href="${privacyUrl}">polityce prywatności</a>.${googleSuffix}`,
      },
      {
        title: 'Niezbędne',
        description:
          'Wymagane do działania strony, np. zapamiętanie Twoich wyborów dotyczących cookies.',
        linkedCategory: 'necessary',
      },
    ];

    if (hasAnalytics) {
      sections.push({
        title: 'Analityczne',
        description: `Pomagają nam zrozumieć, jak korzystasz ze strony${analyticsSuffix}.`,
        linkedCategory: 'analytics',
      });
    }

    if (hasMarketing) {
      sections.push({
        title: 'Marketingowe',
        description: `Służą do mierzenia skuteczności reklam i ich personalizacji${marketingSuffix}.`,
        linkedCategory: 'marketing',
      });
    }

    let description: string;
    if (hasAnalytics && hasMarketing) {
      description =
        'Używamy plików cookies, aby analizować ruch, mierzyć skuteczność reklam i personalizować reklamy. Cookies analityczne i marketingowe włączymy tylko za Twoją zgodą.';
    } else if (hasAnalytics) {
      description =
        'Używamy plików cookies, aby analizować ruch i ulepszać stronę. Cookies analityczne włączymy tylko za Twoją zgodą.';
    } else if (hasMarketing) {
      description =
        'Używamy plików cookies, aby mierzyć skuteczność reklam i personalizować reklamy. Cookies marketingowe włączymy tylko za Twoją zgodą.';
    } else {
      description = 'Używamy tylko plików cookies niezbędnych do działania strony.';
    }

    return {
      consentModal: {
        title: 'Szanujemy Twoją prywatność',
        description,
        acceptAllBtn: 'Akceptuję wszystkie',
        acceptNecessaryBtn: 'Tylko niezbędne',
        showPreferencesBtn: 'Ustawienia',
        footer: `<a href="${privacyUrl}">Polityka prywatności</a>`,
      },
      preferencesModal: {
        title: 'Ustawienia cookies',
        acceptAllBtn: 'Akceptuję wszystkie',
        acceptNecessaryBtn: 'Tylko niezbędne',
        savePreferencesBtn: 'Zapisz wybór',
        closeIconLabel: 'Zamknij',
        sections,
      },
    };
  }

  const analyticsSuffix =
    analyticsServices.length > 0 ? ` (e.g. ${analyticsServices.join(', ')})` : '';
  const marketingSuffix =
    marketingServices.length > 0 ? ` (e.g. ${marketingServices.join(', ')})` : '';
  const googleSuffix = hasGoogle ? GOOGLE_PRIVACY_LINK_EN : '';

  const sections: PreferencesSection[] = [
    {
      description: `You can change your choices at any time. For more details, see our <a href="${privacyUrl}">privacy policy</a>.${googleSuffix}`,
    },
    {
      title: 'Necessary',
      description:
        'Required for the site to function properly, e.g. remembering your cookie choices.',
      linkedCategory: 'necessary',
    },
  ];

  if (hasAnalytics) {
    sections.push({
      title: 'Analytics',
      description: `Help us understand how you use the website${analyticsSuffix}.`,
      linkedCategory: 'analytics',
    });
  }

  if (hasMarketing) {
    sections.push({
      title: 'Marketing',
      description: `Used to measure ads and for ads personalization${marketingSuffix}.`,
      linkedCategory: 'marketing',
    });
  }

  let description: string;
  if (hasAnalytics && hasMarketing) {
    description =
      'We use cookies to understand how the site is used, to measure ads and for ads personalization. Analytics and marketing cookies will only be activated with your consent.';
  } else if (hasAnalytics) {
    description =
      'We use cookies to understand how the site is used and to improve it. Analytics cookies will only be activated with your consent.';
  } else if (hasMarketing) {
    description =
      'We use cookies to measure ads and for ads personalization. Marketing cookies will only be activated with your consent.';
  } else {
    description = 'We only use cookies required for the site to function.';
  }

  return {
    consentModal: {
      title: 'We value your privacy',
      description,
      acceptAllBtn: 'Accept all',
      acceptNecessaryBtn: 'Necessary only',
      showPreferencesBtn: 'Preferences',
      footer: `<a href="${privacyUrl}">Privacy policy</a>`,
    },
    preferencesModal: {
      title: 'Cookie preferences',
      acceptAllBtn: 'Accept all',
      acceptNecessaryBtn: 'Necessary only',
      savePreferencesBtn: 'Save preferences',
      closeIconLabel: 'Close',
      sections,
    },
  };
}

/**
 * Builds default Polish and English translations based on enabled categories and services.
 */
export function buildDefaultTranslations(
  params: BuildTranslationsParams
): Record<string, Translation> {
  return {
    pl: buildLanguageDefault('pl', {
      ...params,
      privacyUrl: getPrivacyUrlForLang(params.privacyUrl, 'pl'),
    }),
    en: buildLanguageDefault('en', {
      ...params,
      privacyUrl: getPrivacyUrlForLang(params.privacyUrl, 'en'),
    }),
  };
}

/**
 * Resolves translations by merging defaults with user-supplied texts.
 * Custom languages whose base is built in (e.g. 'pl-PL') inherit that built-in default;
 * other custom languages inherit English defaults, each with their resolved privacyUrl.
 */
export function resolveTranslations(
  params: BuildTranslationsParams,
  defaultLang: string,
  customTexts?: DeepPartial<Record<string, Translation>> | DeepPartial<Translation>
): Record<string, Translation> {
  const translations = buildDefaultTranslations(params);

  if (!customTexts) {
    return translations;
  }

  if (isDirectTexts(customTexts)) {
    const base =
      translations[defaultLang] ??
      buildLanguageDefault(getBuiltInBase(defaultLang), {
        ...params,
        privacyUrl: getPrivacyUrlForLang(params.privacyUrl, defaultLang),
      });
    translations[defaultLang] = deepMerge(
      base as unknown as Record<string, unknown>,
      customTexts
    ) as unknown as Translation;
    return translations;
  }

  const textsRecord = customTexts as Record<string, unknown>;
  for (const [langKey, langValue] of Object.entries(textsRecord)) {
    if (!isObject(langValue)) continue;

    const base =
      translations[langKey] ??
      buildLanguageDefault(getBuiltInBase(langKey), {
        ...params,
        privacyUrl: getPrivacyUrlForLang(params.privacyUrl, langKey),
      });
    translations[langKey] = deepMerge(
      base as unknown as Record<string, unknown>,
      langValue
    ) as unknown as Translation;
  }

  return translations;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (isObject(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        sorted[key] = canonicalize(value[key]);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Computes a short stable 8-character hex hash for a resolved translation object.
 */
export function computeTextVersion(translation: Translation): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(translation)))
    .digest('hex')
    .slice(0, 8);
}

/**
 * Computes `textVersion` hashes for all shipped translations.
 */
export function computeTextVersions(
  translations: Record<string, Translation>
): Record<string, string> {
  const versions: Record<string, string> = {};
  for (const [lang, translation] of Object.entries(translations)) {
    versions[lang] = computeTextVersion(translation);
  }
  return versions;
}
