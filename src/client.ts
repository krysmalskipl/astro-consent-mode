import cssUrl from 'vanilla-cookieconsent/dist/cookieconsent.css?url';
import * as CookieConsent from 'vanilla-cookieconsent';
import config from 'virtual:astro-consent-mode/config';
import type { ConsentCategory, ConsentEventDetail } from './types';

export type { ConsentCategory, ConsentEventDetail } from './types';

declare global {
  interface Window {
    __acm?: {
      categories: string[];
      hasConsent(category: string): boolean;
      apply(categories: string[]): void;
    };
  }
  interface WindowEventMap {
    'acm:consent': CustomEvent<ConsentEventDetail>;
  }
}

interface AstroBeforeSwapEvent extends Event {
  newDocument: Document;
  swap: () => void;
}

const noop = (): void => {};

const STYLE_LOAD_TIMEOUT_MS = 3000;

const HTML_CLASSES = [
  'show--consent',
  'show--preferences',
  'disable--interaction',
  'cc--anim',
] as const;

let styleLink: HTMLLinkElement | null = null;
let badgeButton: HTMLButtonElement | null = null;
let capturedHtmlClasses: (typeof HTML_CLASSES)[number][] = [];
let capturedCcMain: HTMLElement | null = null;
let isReady = false;
let initPromise: Promise<void> | null = null;

// Banner styles are linked as a stylesheet file (CSP-compatible) and prepended so site CSS keeps overriding them.
const ready: Promise<void> =
  config.enabled && typeof document !== 'undefined'
    ? new Promise<void>((resolve) => {
        const existing = document.getElementById('acm-style');
        if (existing) {
          if (existing instanceof HTMLLinkElement) {
            styleLink = existing;
          }
          resolve();
          return;
        }
        const link = document.createElement('link');
        link.id = 'acm-style';
        link.rel = 'stylesheet';
        link.href = cssUrl;
        const done = (): void => resolve();
        link.addEventListener('load', done, { once: true });
        link.addEventListener('error', done, { once: true });
        setTimeout(done, STYLE_LOAD_TIMEOUT_MS);
        document.head.prepend(link);
        styleLink = link;
      })
    : Promise.resolve();

/**
 * Returns whether the visitor has currently granted consent for the given category.
 * Returns `false` on the server, when disabled, or when the head script has not initialized.
 */
export function hasConsent(category: ConsentCategory): boolean {
  if (!config.enabled || typeof window === 'undefined' || !window.__acm) {
    return false;
  }
  return window.__acm.hasConsent(category);
}

/**
 * Invokes `callback` once when consent for `category` is granted.
 * If already granted, calls `callback` synchronously and returns a no-op.
 * Otherwise listens for `acm:consent`, removes the listener when granted, and
 * calls `callback` once. Returns an idempotent unsubscribe function.
 */
export function onConsent(category: ConsentCategory, callback: () => void): () => void {
  if (!config.enabled || typeof window === 'undefined') {
    return noop;
  }
  if (hasConsent(category)) {
    callback();
    return noop;
  }

  let active = true;
  const unsubscribe = (): void => {
    if (!active) return;
    active = false;
    window.removeEventListener('acm:consent', handler);
  };

  const handler = (event: CustomEvent<ConsentEventDetail>): void => {
    if (event.detail?.[category]) {
      unsubscribe();
      callback();
    }
  };

  window.addEventListener('acm:consent', handler);
  return unsubscribe;
}

/**
 * Programmatically shows the cookie preferences modal.
 * If called before CookieConsent finishes initializing, waits until run() completes.
 */
export function showPreferences(): void {
  if (!config.enabled || typeof window === 'undefined') {
    return;
  }
  if (isReady) {
    CookieConsent.showPreferences();
    return;
  }
  initPromise?.then(() => {
    if (isReady) {
      CookieConsent.showPreferences();
    }
  }, noop);
}

// Google and Meta set tracking cookies on the registrable parent domain (e.g. .example.com),
// so clearing only the current subdomain host leaves them intact after consent withdrawal.
const getParentDomains = (hostname: string): string[] => {
  if (!hostname || hostname.includes(':') || hostname.startsWith('[') || /^\d+(\.\d+)*$/.test(hostname)) {
    return [];
  }
  const labels = hostname.split('.');
  if (labels.some((label) => !label)) {
    return [];
  }
  const parents: string[] = [];
  for (let i = 1; i < labels.length - 1; i++) {
    parents.push(labels.slice(i).join('.'));
  }
  return parents;
};

const withParentDomainCookies = (
  cookies: CookieConsent.CookieItem[],
  hostname: string
): CookieConsent.CookieItem[] => {
  const parents = getParentDomains(hostname);
  if (parents.length === 0) return cookies;
  return cookies.flatMap((entry) => [
    entry,
    ...parents.map((domain) => ({ ...entry, domain })),
  ]);
};

// Build dynamic categories based on configured services
const categories: Record<string, CookieConsent.Category> = {
  necessary: {
    enabled: true,
    readOnly: true,
  },
};

if (config.hasAnalytics) {
  categories.analytics = {
    autoClear: {
      cookies: [
        { name: /^_ga/ },
        { name: '_gid' },
        { name: /^_gat/ },
        { name: /^_clck/ },
        { name: /^_clsk/ },
        { name: 'CLID' },
      ],
      reloadPage: true,
    },
  };
}

if (config.hasMarketing) {
  categories.marketing = {
    autoClear: {
      cookies: [
        { name: /^_gcl/ },
        { name: /^_fbp/ },
        { name: /^_fbc/ },
      ],
      reloadPage: true,
    },
  };
}

/**
 * Automatic re-prompt when new consent categories are added to the site config.
 * We persist the configured category list in cookie `data.acmCategories` (falling back
 * to `cookie.services` keys for legacy cookies saved before this marker existed).
 * If a returning visitor has valid consent but a newly configured non-necessary category
 * was not yet known when they decided, we keep their existing grants active and re-open
 * the consent modal. The marker is only updated once they answer (including when they
 * re-confirm the exact same choice and vanilla-cookieconsent skips writing the cookie).
 * Stored grants apply only to currently configured categories known at the last decision.
 */
const CATEGORY_MARKER_KEY = 'acmCategories';
const configuredCategories = Object.keys(categories);
const categoryMarker = configuredCategories.join(',');

const knownCategories = (): string[] | null => {
  const data = CookieConsent.getCookie('data');
  if (data && typeof data === 'object' && typeof data[CATEGORY_MARKER_KEY] === 'string') {
    return data[CATEGORY_MARKER_KEY].split(',');
  }
  const services = CookieConsent.getCookie('services');
  if (services && typeof services === 'object' && !Array.isArray(services)) {
    return Object.keys(services);
  }
  return null;
};

const newCategories = (): string[] => {
  if (!CookieConsent.validConsent()) return [];
  const known = knownCategories();
  if (!known) return [];
  return configuredCategories.filter((cat) => cat !== 'necessary' && !known.includes(cat));
};

let reconsentAnswered = false;

const rememberCategories = (): void => {
  if (!CookieConsent.validConsent()) return;
  if (!reconsentAnswered && newCategories().length > 0) return;
  CookieConsent.setCookieData({
    value: { [CATEGORY_MARKER_KEY]: categoryMarker },
    mode: 'update',
  });
};

const syncConsent = (): void => {
  const preferences = CookieConsent.getUserPreferences();
  const acceptedCategories = preferences.acceptedCategories || [];
  const pending = reconsentAnswered ? [] : newCategories();
  window.__acm?.apply(
    acceptedCategories.filter((c) => configuredCategories.includes(c) && !pending.includes(c)),
  );
};

const handleConsent = (): void => {
  syncConsent();
  rememberCategories();
};

if (config.enabled && typeof window !== 'undefined') {
  if (!window.__acm) {
    console.error(
      '[@krysmalskipl/astro-consent-mode] The head script did not run - consent choices have no effect and tags will not load. Most likely a Content Security Policy blocked it without the script hash; see the README CSP section.'
    );
  }

  for (const category of Object.values(categories)) {
    if (category.autoClear) {
      category.autoClear.cookies = withParentDomainCookies(
        category.autoClear.cookies,
        location.hostname
      );
    }
  }

  initPromise = ready
    .then(() =>
      CookieConsent.run({
        revision: config.revision,
        // Resolved at build time from the `banner` preset merged with `gui`.
        guiOptions: config.gui as CookieConsent.GuiOptions,
        disablePageInteraction: config.overlay,
        hideFromBots: false,
        categories,
        language: {
          default: config.lang,
          translations: config.translations,
        },
        onConsent: handleConsent,
        onChange: () => {
          // Any change is the visitor's answer, including one made during a re-prompt.
          reconsentAnswered = true;
          handleConsent();
        },
        onModalHide: ({ modalName }) => {
          if (
            modalName === 'consentModal' &&
            CookieConsent.validConsent() &&
            newCategories().length > 0
          ) {
            reconsentAnswered = true;
            // The consent modal hides before acceptCategory() runs: wait for it, then cover the case where
            // the library persisted nothing (same choice as stored) and onChange did not fire.
            Promise.resolve().then(() => {
              if (newCategories().length > 0) {
                handleConsent();
              }
            });
          }
        },
      })
    )
    .then(() => {
      isReady = true;
      if (newCategories().length > 0) {
        CookieConsent.show(true);
      }
    })
    .catch((error) => {
      console.error('[@krysmalskipl/astro-consent-mode]', error);
    });

  // Delegate clicks in the capture phase so preventDefault() runs before Astro's ClientRouter click handler.
  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('[data-cc="show-preferencesModal"]')) {
        event.preventDefault();
        showPreferences();
      }
    },
    true
  );

  const capture = (): void => {
    capturedHtmlClasses = HTML_CLASSES.filter((cls) =>
      document.documentElement.classList.contains(cls)
    );
    capturedCcMain = document.getElementById('cc-main');
  };

  // Preserve stylesheet, modal state classes, banner container and badge across Astro ClientRouter swaps.
  document.addEventListener('astro:before-swap', (event) => {
    const swapEvent = event as AstroBeforeSwapEvent;
    const { newDocument } = swapEvent;
    if (!newDocument) return;

    if (styleLink && !newDocument.getElementById('acm-style')) {
      newDocument.head.prepend(styleLink.cloneNode(true));
    }

    capture();
    if (typeof swapEvent.swap === 'function') {
      const swap = swapEvent.swap;
      swapEvent.swap = () => {
        capture();
        swap();
      };
    }
  });

  document.addEventListener('astro:after-swap', () => {
    for (const cls of capturedHtmlClasses) {
      document.documentElement.classList.add(cls);
    }

    if (capturedCcMain && !capturedCcMain.isConnected) {
      document.body.append(capturedCcMain);
    }

    if (badgeButton && !badgeButton.isConnected) {
      document.body.append(badgeButton);
    }

    capturedHtmlClasses = [];
    capturedCcMain = null;
  });

  if (config.badge) {
    const badgeLabel = typeof config.badge === 'string' ? config.badge : '🍪';
    const pos = config.badgePosition || 'bottom-left';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-cc', 'show-preferencesModal');
    btn.innerHTML = badgeLabel;
    if (!/[\p{L}\p{N}]/u.test(btn.textContent ?? '')) {
      btn.setAttribute('aria-label', config.lang === 'pl' ? 'Ustawienia cookies' : 'Cookie settings');
    }

    const baseStyle =
      'position:fixed;z-index:9999;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;' +
      'background:var(--cc-btn-secondary-bg, #ffffff);color:var(--cc-btn-secondary-color, #132a5e);' +
      'border:1px solid var(--cc-btn-secondary-border-color, rgba(0,0,0,0.12));border-radius:9999px;' +
      'padding:8px 14px;font-size:14px;font-weight:600;font-family:inherit;' +
      'box-shadow:0 4px 14px rgba(0,0,0,0.1);transition:transform 0.15s ease,box-shadow 0.15s ease;';

    const posStyles: Record<string, string> = {
      'bottom-left': 'bottom:16px;left:16px;',
      'bottom-right': 'bottom:16px;right:16px;',
      'top-left': 'top:16px;left:16px;',
      'top-right': 'top:16px;right:16px;',
    };

    btn.style.cssText = baseStyle + (posStyles[pos] || posStyles['bottom-left']);
    btn.addEventListener('mouseenter', () => {
      btn.style.transform = 'scale(1.05)';
      btn.style.boxShadow = '0 6px 20px rgba(0,0,0,0.16)';
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.transform = 'scale(1)';
      btn.style.boxShadow = '0 4px 14px rgba(0,0,0,0.1)';
    });

    badgeButton = btn;
    document.body.appendChild(btn);
  }
}

