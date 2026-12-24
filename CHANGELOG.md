# Changelog

All notable changes to this project will be documented in this file.

## 0.3.0 - 2026-12-24

### Added

- `categories` option (`('analytics' | 'marketing')[]`) to explicitly configure toggleable categories independently of tracking IDs.
- `acm:decision` `CustomEvent` on `window` (with `ConsentDecisionDetail` and `ConsentDecisionAction` types and `WindowEventMap` typing) fired once per visitor decision (`'first'`, `'change'`, or `'reconfirm'`), including an 8-character SHA-256 `textVersion` hash of the shown banner texts.
- `source` field (`'restore' | 'sync' | 'decision'`) in `acm:consent` event detail and `window.__acm.apply(categories, source?)`.
- Language resolution from Astro `i18n.defaultLocale` (including object locales via their `codes`, falling back to `'en'` when `i18n` is configured, or `'pl'` without `i18n`), custom languages in `texts` completed from their built-in base language (`pl-*`/`en-*`) or English defaults, `autoDetect` (`'document' | 'browser'`) with `<ClientRouter />` support, and per-language `privacyUrl` map (`string | Record<string, string>`).
- `hideFromBots` option (`boolean`, default `false`) forwarded to `vanilla-cookieconsent`.
- `acm_consent_update` `dataLayer` event (`{ event: 'acm_consent_update', acm_analytics, acm_marketing }`) pushed after visitor decisions when `gtmId` is configured.
- `astro dev` console warning when `badge` is disabled and no `[data-cc="show-preferencesModal"]` element is present on the page.
- Google privacy link (`https://business.safety.google/privacy/`) in the preferences modal when `gtmId` or `ga4Id` is set.
- Documentation for recording consent decisions (`acm:decision`), Google Tag Manager setup, and migrating from CookieYes or Cookiebot.

### Changed

- Updated default Polish and English banner and marketing preference texts to state ad personalization explicitly and use spelling-neutral English wording (consider incrementing `revision` by 1 after upgrading so returning visitors confirm the new wording).
- Sites with a non-Polish Astro `i18n.defaultLocale` and no explicit `lang` option now show the banner in their configured locale (or `'en'` when no texts exist for that locale) instead of Polish.
- Without `autoDetect`, only the resolved language is shipped in the client bundle (code that calls `vanilla-cookieconsent`'s `setLanguage()` needs `autoDetect`).
- Returning visitors now trigger a single `gtag('consent', 'update', ...)` call per page load instead of two, plus one for each visitor decision.
- Floating badge `aria-label` now uses `preferencesModal.title` from the active language's resolved translations.

### Fixed

- GA4 without GTM no longer loads in `basic` mode after marketing consent alone.

## 0.2.2 - 2026-12-24

### Fixed

- Withdrawing or declining consent on a subdomain (such as `shop.example.com`) now also clears tracking cookies set on parent domains (such as `.example.com`).
- Client initialization now logs a `console.error` diagnostic when the inline `<head>` script did not run (`window.__acm` is missing), instead of letting banner choices fail silently under a strict CSP.
- Restructured the README Content Security Policy section with an Astro 6+ `security.csp` example, `'sha256-...'` in the custom header example, the missing head script console error symptom, and a per-service domain table.

### Changed

- End-to-end test suite now also runs in Firefox and WebKit in CI.

## 0.2.1 - 2026-12-24

### Fixed

- Disabled integration (`enabled: false` or no tracking IDs) no longer breaks builds when importing `@krysmalskipl/astro-consent-mode/client`; `hasConsent()` returns `false`, `onConsent()` callbacks do not run, and `showPreferences()` is a no-op.
- Banner styles now load via a `<link rel="stylesheet">` instead of an inline `<style>` tag, fixing unstyled banners under strict CSP (`style-src 'self'`).
- Banner, preferences modal, floating badge, and banner stylesheet now survive Astro `<ClientRouter />` client-side navigation.
- Buttons with `data-cc="show-preferencesModal"` rendered after initial load (such as in `client:only` islands or after navigation) now open preferences via delegated click handling.
- Floating badge now uses valid `--cc-btn-secondary-color` and `--cc-btn-secondary-border-color` CSS variables and sets `aria-label` only when the label has no letters or digits.
- Default consent banner description now matches the configured categories (analytics only, marketing only, both, or necessary only) in both Polish and English.
- Updated Vite `optimizeDeps.include` to `'@krysmalskipl/astro-consent-mode > vanilla-cookieconsent'` to eliminate the pnpm dev dependency resolution warning.
- Corrected README documentation (built-in `pl`/`en` languages, `npm install` command, `badge` and `badgePosition` options, TCF v2.3 requirement, CSP stylesheet rules, View transitions, and Development commands).

### Changed

- Banner CSS is now emitted as a separate cacheable stylesheet file instead of being inlined into JavaScript.
- Client JavaScript bundle size reduced roughly in half (from ~61 KB to ~30 KB before gzip).
- Added end-to-end Playwright test suite and GitHub Actions CI matrix across Astro 5, 6, and 7 with vanilla-cookieconsent 3.1.0 and 3.x.

## 0.2.0 - 2026-12-11

### Added

- `hasConsent()` and `onConsent()` exports in `@krysmalskipl/astro-consent-mode/client` for running code (e.g. Meta Pixel `ViewContent` / `Purchase`) only after consent; `onConsent` fires immediately when consent already exists, otherwise once after it is granted, and returns an unsubscribe function.
- `acm:consent` CustomEvent dispatched on `window` after every consent apply, with `{ categories, analytics, marketing }` in `detail`.
- `window.__acm.categories` and `window.__acm.hasConsent()` for inline scripts.
- TypeScript declarations for the `./client` export (`dist/client.d.ts`).
- README sections on the consent API, Meta Pixel testing, the intentional lack of `<noscript>` and required CSP domains.

### Changed

- Returning visitors are asked again when a new consent category is configured (e.g. adding `metaPixelId` to a site that had only `ga4Id`), without bumping `revision`. Previous choices stay applied until they decide; sites whose categories did not change are not re-prompted.
- Stored consent is restored only for categories that are currently configured and were known when the visitor decided.

## 0.1.2 - 2026-10-12

### Added

- Added floating cookie preference badge (`badge` and `badgePosition` options) allowing visitors to reopen consent preferences at any time.
- Added `hideFromBots: false` option to ensure cookie banner functions properly in CI environments, headless browser automations, and testing suites.
- Added documentation screenshots showing all 8 banner layouts with overlay variations and floating badge.

## 0.1.1 - 2026-10-12

### Changed

- Updated npm scope to `@krysmalskipl/astro-consent-mode`.

## 0.1.0 - 2026-10-12

### Features

- Initial release of `@krysmalski/astro-consent-mode`.
- Astro integration supporting Google Consent Mode v2 with both `basic` and `advanced` loading strategies.
- Zero-config integration with vanilla-cookieconsent v3.
- Native tag loaders for Google Tag Manager (GTM), Google Analytics 4 (GA4), Meta Pixel, and Microsoft Clarity.
- Support for Microsoft Clarity Consent API v2 (`clarity('consentv2', ...)`).
- Synchronous cookie inspection in `<head>` for returning visitors to eliminate consent lag.
- Auto-cleaning of analytics and marketing cookies when consent is revoked.
- 8 ready-made banner layout presets (`box-left`, `box-right`, `box-center`, `box-wide`, `cloud`, `bar-bottom`, `bar-top`, `modal`) plus optional `overlay` backdrop dimming.
- Dynamic categorization based on configured service IDs.
- Full Polish (`pl`) and English (`en`) built-in translations with deep customization support.
- Fully typed configuration with TypeScript declarations and JSDoc annotations.
