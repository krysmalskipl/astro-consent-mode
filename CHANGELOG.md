# Changelog

All notable changes to this project will be documented in this file.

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
