# @krysmalskipl/astro-consent-mode

[![npm version](https://img.shields.io/npm/v/@krysmalskipl/astro-consent-mode)](https://www.npmjs.com/package/@krysmalskipl/astro-consent-mode)
[![CI](https://github.com/krysmalskipl/astro-consent-mode/actions/workflows/ci.yml/badge.svg)](https://github.com/krysmalskipl/astro-consent-mode/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/@krysmalskipl/astro-consent-mode)](https://github.com/krysmalskipl/astro-consent-mode/blob/main/LICENSE)

Google Consent Mode v2 for Astro - cookie banner, GTM, GA4, Meta Pixel and Microsoft Clarity with zero config.

```bash
npx astro add @krysmalskipl/astro-consent-mode
```

[![Watch the 57-second video: cookie consent for Astro with Google Consent Mode v2](https://raw.githubusercontent.com/krysmalskipl/astro-consent-mode/main/docs/images/video.png)](https://youtu.be/vhMnpt4JMu8)

**[Installation](#installation)** · **[Options](#options)** · **[Banner layouts](#banner-layouts)** · **[Consent API](#consent-api)** · **[Google Tag Manager](#google-tag-manager)** · **[Limitations](#limitations)**

## Features

- **Google Consent Mode v2**: Full support for `ad_storage`, `ad_user_data`, `ad_personalization`, and `analytics_storage`.
- **Integrated Cookie Banner**: Powered by vanilla-cookieconsent v3 with an accessible and customizable UI.
- **Multi-Service Loaders**: First-class support for Google Tag Manager, Google Analytics 4, Meta Pixel (Facebook Pixel), and Microsoft Clarity.
- **Microsoft Clarity Consent API v2**: Implements `clarity('consentv2', ...)` for proper European Economic Area compliance.
- **Two Consent Modes**: Choose between `basic` (strict tag blocking until consent) and `advanced` (cookieless pings with default denied).
- **Synchronous Returning Visitor Handling**: Reads consent synchronously in `<head>` to prevent tagging delays on subsequent page visits.
- **Consent API and Event**: `onConsent()` and `hasConsent()` helpers plus an `acm:consent` window event, so your own scripts can react to consent.
- **Automatic Re-prompt on New Categories**: Adding a new tracking category (e.g. `metaPixelId`) shows the banner again to returning visitors, without bumping `revision`.
- **Auto Cookie Cleanup**: Removes tracking cookies (`_ga`, `_fbp`, `_clck`, etc.) on the current host and its parent domains when consent is withdrawn or declined.
- **Bilingual by Default**: Built-in Polish (`pl`) and English (`en`) translations with deep customization.
- **Fully Typed**: Includes comprehensive TypeScript definitions and JSDoc documentation.

## Installation

Add the integration to your Astro project:

```bash
npx astro add @krysmalskipl/astro-consent-mode
```

Or install manually via npm:

```bash
npm install @krysmalskipl/astro-consent-mode
```

Then register the integration in your `astro.config.mjs`:

```javascript
import { defineConfig } from 'astro/config';
import consent from '@krysmalskipl/astro-consent-mode';

export default defineConfig({
  integrations: [
    consent({
      gtmId: 'GTM-XXXXXX',
    }),
  ],
});
```

## Usage

```javascript
import { defineConfig } from 'astro/config';
import consent from '@krysmalskipl/astro-consent-mode';

export default defineConfig({
  integrations: [
    consent({
      // Tracking IDs
      gtmId: 'GTM-XXXXXX',        // Optional: Google Tag Manager ID
      ga4Id: 'G-XXXXXXXXXX',      // Optional: Used if gtmId is omitted
      metaPixelId: '1234567890',  // Optional: Meta Pixel ID
      clarityId: 'abcdef1234',    // Optional: Microsoft Clarity ID

      // Strategy and Language
      mode: 'basic',              // 'basic' | 'advanced' (default: 'basic')
      categories: ['analytics', 'marketing'], // Optional: override categories derived from IDs
      lang: 'pl',                 // Optional: 'pl' | 'en' | custom code (defaults via i18n or 'pl')
      autoDetect: 'document',     // Optional: 'document' | 'browser'
      privacyUrl: '/polityka-prywatnosci/', // String or { pl: '...', en: '...' }
      hideFromBots: false,        // Optional: hide banner from bots and automated tests

      // Revisions & Customizations
      revision: 0,                // Increment to force re-consent
      texts: {                    // Custom text overrides
        consentModal: {
          title: 'Dbamy o Twoją prywatność',
        },
      },
      gui: {
        consentModal: {
          layout: 'box',
          position: 'bottom left',
        },
      },
    }),
  ],
});
```

When using `gtmId`, hiding `'marketing'` via `categories: ['analytics']` is right only when the GTM container has no advertising tags.

## Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `gtmId` | `string` | `undefined` | Google Tag Manager ID (e.g. `'GTM-XXXXXX'`). Takes precedence over `ga4Id`. |
| `ga4Id` | `string` | `undefined` | Google Analytics 4 Measurement ID (e.g. `'G-XXXXXX'`). |
| `metaPixelId` | `string` | `undefined` | Meta Pixel ID (numeric string, e.g. `'1234567890'`). |
| `clarityId` | `string` | `undefined` | Microsoft Clarity Project ID (alphanumeric string). |
| `categories` | `('analytics' \| 'marketing')[]` | Derived from IDs | Explicit list of toggleable categories. Overrides categories derived from tracking IDs. Hiding `'marketing'` with GTM is right only when the container has no advertising tags. |
| `mode` | `'basic' \| 'advanced'` | `'basic'` | Tag loading strategy. In `basic`, tags are blocked until consent. In `advanced`, Google and Clarity load immediately with default `denied`. |
| `lang` | `'pl' \| 'en' \| string` | `'pl'` (or `i18n.defaultLocale`) | Language code for the banner (`'pl'`, `'en'`, or a custom code defined in `texts`). When omitted, uses Astro `i18n.defaultLocale` (including object locales via their `codes`), then `'en'` with `i18n`, else `'pl'`. |
| `autoDetect` | `'document' \| 'browser'` | `undefined` | Client-side language detection from `<html lang>` (`'document'`) or `navigator.language` (`'browser'`). When unset, only the resolved language is shipped. |
| `privacyUrl` | `string \| Record<string, string>` | `'/polityka-prywatnosci/'` (pl / pl-*) or `'/privacy-policy/'` (others) | Target URL for the privacy policy link, as a single string or per-language map (matches exact code first, then base language; unknown keys log a warning in the terminal). |
| `texts` | `object` | `undefined` | DeepPartial overrides for modal translations, as a language map or single-language object. |
| `banner` | `string` | `'box-left'` | Banner layout preset - see [Banner layouts](#banner-layouts). |
| `overlay` | `boolean` | `true` for `'modal'`, otherwise `false` | Dim the page and block interaction until the visitor decides. |
| `badge` | `boolean \| string` | `false` | Floating button to reopen cookie preferences (`true` for `'🍪'`, or a custom label) - see [Floating Badge (Cookie Icon)](#floating-badge-cookie-icon). |
| `badgePosition` | `'bottom-left' \| 'bottom-right' \| 'top-left' \| 'top-right'` | `'bottom-left'` | Position of the floating preferences badge. |
| `gui` | `object` | `{}` | Low-level vanilla-cookieconsent `guiOptions`, merged on top of the `banner` preset. |
| `revision` | `number` | `0` | Revision counter. Incrementing invalidates stored cookies and re-prompts everyone (e.g. after a policy change or upgrading default texts). Adding a new tracking category re-prompts automatically, see [New tracking categories](#new-tracking-categories). |
| `urlPassthrough` | `boolean` | `true` | Enables `url_passthrough` in Google tag to retain ad click info across pages without cookies. |
| `adsDataRedaction` | `boolean` | `true` | Enables `ads_data_redaction` in Google tag when ad consent is denied. |
| `waitForUpdate` | `number` | `500` | Milliseconds Google tag waits for consent update before firing. |
| `hideFromBots` | `boolean` | `false` | Hide the consent banner from bots and automated tests. Tags that require consent still wait for consent. |
| `enabled` | `boolean` | `true` (when any ID is provided) | Explicit toggle to enable or disable the integration completely. |

## How it works

### Lifecycle & Loading Flow

1. **Default Denied (`<head>`)**:
   Before any tags load, an inline script in `<head>` sets Google Consent Mode v2 default signals to `denied` for all storage categories (`ad_storage`, `ad_user_data`, `ad_personalization`, `analytics_storage`).
2. **Synchronous Cookie Check**:
   The script checks `document.cookie` for an existing `cc_cookie`. If valid consent is found (matching current `revision`), consent signals are updated immediately and granted tags begin loading without waiting for the client bundle.
3. **Cookie Banner Evaluation**:
   If no consent is recorded, or the site has gained a new tracking category since the visitor decided, the cookie banner displays on the client.
4. **Consent Update & Dynamic Tag Dispatch**:
   When the visitor grants or revokes consent via `onConsent`, `onChange`, or banner sync, `window.__acm.apply(categories, source)` loads allowed scripts idempotently and updates Meta Pixel and Microsoft Clarity consent states. Each page load sends at most one `gtag('consent', 'update', ...)` call (for returning visitors), plus one for each visitor decision.

Consent is stored per host, so declining on `shop.example.com` also removes `_ga` that the main site set on `.example.com`, even if the visitor accepted there.

### Service Loading Matrix

| Service | Category | `basic` Mode (Before Consent) | `basic` Mode (After Consent) | `advanced` Mode (Before Consent) | `advanced` Mode (After Consent) |
| --- | --- | --- | --- | --- | --- |
| Google Tag Manager | Analytics / Marketing | Blocked | Loaded upon `analytics` or `marketing` consent | Loaded immediately (denied signals) | Signals updated to granted |
| Google Analytics 4 | Analytics | Blocked | Loaded upon `analytics` consent | Loaded immediately (denied signals) | Signals updated to granted |
| Meta Pixel | Marketing | Blocked | Loaded upon `marketing` consent | Blocked (always requires marketing consent) | Loaded upon `marketing` consent |
| Microsoft Clarity | Analytics | Blocked | Loaded upon `analytics` consent | Loaded immediately (`consentv2` denied) | `consentv2` updated to granted |

### New tracking categories

When you add a new tracking category to a site that is already live, returning visitors are asked again, even if `revision` did not change. For example, adding `metaPixelId` to a site that had only `ga4Id` creates the `marketing` category.

- Until the visitor decides, their previous choices stay applied and the new category stays denied.
- Sites whose set of categories did not change are not re-prompted, and stored consents are not reset.
- Removing a category does not re-prompt.
- `revision` remains the manual switch to make everyone decide again, e.g. after a privacy policy change.

## Opening Preferences

Withdrawing consent must be as easy as giving it. Add a preferences button or link (for example in your footer) or enable `badge: true`.

Visitors can reopen the cookie preferences modal anytime by clicking any HTML element that includes `data-cc="show-preferencesModal"`:

```html
<button type="button" data-cc="show-preferencesModal">
  Cookie settings
</button>
```

Clicks are delegated on `document`, so buttons rendered later (for example inside `client:only` islands or after client-side navigation) work too.

In `astro dev`, if `badge` is disabled and no `[data-cc="show-preferencesModal"]` element is found on the page 3 seconds after load, the integration logs a `console.warn` reminder with an example button. Production builds do not run this check.

You can also open it programmatically in your client scripts:

```javascript
import { showPreferences } from '@krysmalskipl/astro-consent-mode/client';

showPreferences();
```

## Consent API

Run your own code only when the visitor has granted a category. The client module is fully typed.

```ts
import { hasConsent, onConsent } from '@krysmalskipl/astro-consent-mode/client';

hasConsent('marketing'); // boolean, true if marketing consent is currently granted

const unsubscribe = onConsent('analytics', () => {
  // runs now if analytics is already granted, otherwise once after consent is granted
});
unsubscribe(); // optional: cancel a callback that has not run yet
```

| Export | Description |
| --- | --- |
| `hasConsent(category)` | Returns `true` if `'analytics'` or `'marketing'` is currently granted. |
| `onConsent(category, callback)` | Runs `callback` immediately if consent is already granted, otherwise once after the first consent event that grants it. Returns an unsubscribe function. |
| `showPreferences()` | Opens the preferences modal. |
| `ConsentCategory`, `ConsentSource`, `ConsentEventDetail`, `ConsentDecisionAction`, `ConsentDecisionDetail` | Exported types. |

When the integration is disabled (`enabled: false` or no tracking IDs are configured), `@krysmalskipl/astro-consent-mode/client` can still be imported safely: `hasConsent()` returns `false`, `onConsent()` callbacks do not run (and return a no-op unsubscribe function), and `showPreferences()` is a no-op.

### The `acm:consent` event

After every `window.__acm.apply(categories, source)` (once the Google, Meta and Clarity loaders have run), a `CustomEvent` named `acm:consent` is dispatched on `window`:

```ts
detail: {
  categories: string[];
  analytics: boolean;
  marketing: boolean;
  source: 'restore' | 'sync' | 'decision';
}
```

It fires on every consent change and also on page load for returning visitors (`'restore'` in `<head>` and `'sync'` when the banner initializes), so it may fire more than once per page even though `gtag('consent', 'update', ...)` is sent once per page load, plus once for each visitor decision. Use `onConsent` for once-only logic.

### Recording consent decisions

When a visitor makes a choice, `window` dispatches a separate `acm:decision` `CustomEvent`. It never fires when restoring consent on page load. On consent withdrawal, the event is dispatched synchronously before the page reloads.

The integration does not send or store consent records by itself.

| Field | Type | Description |
| --- | --- | --- |
| `action` | `'first' \| 'change' \| 'reconfirm'` | `'first'` for a first decision, expired cookie, or decision after a `revision` change; `'change'` for an updated choice; `'reconfirm'` when a re-prompt for new categories ends with the same choice. |
| `timestamp` | `string` | ISO timestamp of this decision. |
| `consentId` | `string` | Unique consent ID from the cookie. |
| `consentTimestamp` | `string` | ISO timestamp of the visitor's first consent. |
| `revision` | `number` | Active `revision` number. |
| `language` | `string` | Language code shown to the visitor. |
| `textVersion` | `string` | 8-character SHA-256 hex hash of the resolved texts for that language. |
| `acceptedCategories` | `string[]` | Configured categories accepted by the visitor. |
| `rejectedCategories` | `string[]` | Configured categories rejected by the visitor. |

Use `navigator.sendBeacon` so requests are not dropped during a withdrawal page reload (the type-only import adds `acm:decision` to `WindowEventMap` for a typed `event.detail`):

```ts
import type {} from '@krysmalskipl/astro-consent-mode/client';

window.addEventListener('acm:decision', (event) => {
  const payload = JSON.stringify(event.detail);
  navigator.sendBeacon('/api/consent-log', new Blob([payload], { type: 'application/json' }));
});
```

- Google's [EU user consent policy help](https://www.google.com/about/company/user-consent-policy-help/) asks to keep a record of the text and choices shown to the user and the date and time of consent.
- Keep the banner texts for each `textVersion` hash (for example in your Git repository) so you can resolve every logged hash to the exact text shown.
- Consent records are personal data: define their purpose and retention period and document both in your privacy policy.
- Updating to 0.3.0 changes default banner texts; consider incrementing `revision` (`revision + 1`) if returning visitors should confirm the updated wording.

### Meta Pixel events after consent

`fbq` exists only after `marketing` consent, so declare it as optional and call it with `?.`. This example sends a late e-commerce event on a landing page:

```astro
<script>
  import { onConsent } from '@krysmalskipl/astro-consent-mode/client';

  declare global {
    interface Window {
      fbq?: (...args: unknown[]) => void;
    }
  }

  onConsent('marketing', () => {
    window.fbq?.('track', 'ViewContent', {
      content_ids: ['SKU-123'],
      content_type: 'product',
      value: 49.0,
      currency: 'PLN',
    });
  });
</script>
```

The same pattern works for a `Purchase` on a thank-you page: call `window.fbq?.('track', 'Purchase', { value: 49.0, currency: 'PLN' })` inside `onConsent('marketing', ...)`.

### Inline scripts

Scripts that are not bundled by Astro can use `window.__acm` (`categories: string[]` and `hasConsent(category)`) and the event directly. Check the already-granted case first, then listen for later grants:

```html
<script is:inline>
  function track() {
    window.fbq && window.fbq('track', 'ViewContent', { content_ids: ['SKU-123'], content_type: 'product' });
  }

  if (window.__acm && window.__acm.hasConsent('marketing')) {
    track();
  } else {
    window.addEventListener('acm:consent', function handler(e) {
      if (e.detail.marketing) {
        window.removeEventListener('acm:consent', handler);
        track();
      }
    });
  }
</script>
```

## Meta Pixel

Set `metaPixelId` to enable the Pixel. It belongs to the `marketing` category.

- **Why a fresh visit shows no Pixel**: `fbevents.js` is loaded only after `marketing` consent, in `basic` and `advanced` mode alike. Meta's automatic scanner, the Event Setup Tool and Pixel Helper open the site without consent, so they do not see the Pixel. This is intended.
- **No `<noscript>` fallback**: the usual `<noscript>` tracking image would send a request to Meta without any consent, which is not allowed under GDPR (RODO). The integration does not render it on purpose.

### Testing

1. Open the site and click accept all (or enable marketing in the preferences).
2. In Meta Events Manager open Test Events, enter your site URL and open it from there. Accept cookies on that page.
3. Check that `PageView` and your custom events appear. Meta Pixel Helper also works after you accept.
4. To test again, delete the `cc_cookie` cookie. The banner returns.

## Google Tag Manager

- **Non-Google tags need Additional Consent Checks**: Consent Mode natively controls only Google tags. Other vendors in your GTM container (such as Meta, TikTok, or LinkedIn) need **Additional Consent Checks** for `ad_storage` or `analytics_storage`. Without them, those tags fire as soon as GTM loads: after analytics consent alone in `basic` mode, or before any choice in `advanced` mode.
- **The `acm_consent_update` trigger**: GTM checks consent only when a trigger fires, and a blocked tag does not fire later by itself (see [Google's GTM consent documentation](https://support.google.com/tagmanager/answer/10718549)). In `basic` mode, GTM loads after the first consent, so normal page view triggers already see it. This event is needed for tags that were blocked on the current page: in `advanced` mode, or when a category is allowed later. When `gtmId` is set, each visitor decision pushes `{ event: 'acm_consent_update', acm_analytics, acm_marketing }` (both booleans) to `dataLayer` after the consent update. Add a Custom Event trigger for `acm_consent_update` limited to `acm_marketing` (or `acm_analytics`) equals `true` (via Data Layer Variables) as an extra trigger on the tag. Because it is pushed for every decision and never on page load of a returning visitor, do not use it as the only trigger. A tag with both triggers can fire twice on one page: set its firing option to "Once per page" and check the result in Tag Assistant.
- **Do not use a CMP template in the container**: Running a GTM CMP tag template at the same time overrides the visitor's choice when the template pushes its `denied` consent update.
- **Why on-page code is used**: Google's [consent setup guide](https://developers.google.com/tag-platform/security/guides/consent) recommends a GTM CMP template and lists on-page defaults as a fallback. This integration uses on-page `<head>` code so it also works without GTM and restores consent synchronously before tags load.

## Migrating from another CMP

1. Remove the previous CMP script from your site.
2. Remove the previous CMP template and its Consent Initialization tag from your GTM container.
3. Map your GTM tag consent settings and triggers to this integration's categories (`analytics` and `marketing`):

| Previous CMP | Previous category | This integration |
| --- | --- | --- |
| CookieYes | `analytics`, `performance` | `analytics` |
| CookieYes | `advertisement` | `marketing` |
| Cookiebot | `statistics` | `analytics` |
| Cookiebot | `marketing` | `marketing` |

There is no separate `functional` or `preferences` category (`necessary` is always enabled, and `functionality_storage` and `security_storage` are granted by default).

4. Verify `Consent Default` and `Consent Update` in Google Tag Assistant.
5. Returning visitors will see the banner again because this integration uses its own `cc_cookie` and does not read cookies from other CMPs.

## Content Security Policy

If your site sets a CSP, keep these requirements in mind:

- **Banner stylesheet**: The banner CSS is loaded as a separate stylesheet file from your own build, so `style-src 'self'` is enough (no `'unsafe-inline'` needed). If you serve assets from a CDN via Astro's `build.assetsPrefix`, allow that origin in `style-src` as well.
- **Inline `<head>` script**: The integration injects an inline script into `<head>` (Consent Mode defaults and tag loaders), so `script-src` must allow it using a hash or nonce.
- **Third-party tag domains**: Allow the domains of whichever services you enable, such as `https://www.googletagmanager.com`, `https://connect.facebook.net`, or `https://*.clarity.ms`. Tags also send data and images, so `connect-src` and `img-src` matter too - see [Domains per service](#domains-per-service) below.

### Astro 6+ (recommended)

Astro's built-in CSP support generates the hash for the inline `<head>` script automatically. Add only the tag origins for the services you use to `scriptDirective.resources` (verified on Astro 7 with the real Google and Meta scripts). Astro sets only `script-src` and `style-src`; if you add `connect-src` or `img-src` in `directives`, use the [Domains per service](#domains-per-service) table below:

```javascript
export default defineConfig({
  security: {
    csp: {
      scriptDirective: {
        resources: [
          "'self'",
          'https://www.googletagmanager.com',
          'https://connect.facebook.net',
          'https://*.clarity.ms',
        ],
      },
    },
  },
  integrations: [
    consent({
      // your options
    }),
  ],
});
```

Setting `security: { csp: true }` alone is not enough because it blocks the third-party tag scripts.

### Own header

If you configure your own `Content-Security-Policy` header, include the inline `<head>` script hash (`'sha256-...'`) in `script-src`. This example covers Meta Pixel only; other services need their rows from the [Domains per service](#domains-per-service) table below:

```text
Content-Security-Policy:
  style-src 'self';
  script-src 'self' 'sha256-...' https://connect.facebook.net;
  img-src 'self' https://connect.facebook.net https://www.facebook.com;
  connect-src 'self' https://connect.facebook.net https://www.facebook.com;
```

The browser console prints the needed hash in the CSP error; it changes when the integration options or the package version change.

### Missing head script symptom

If the inline `<head>` script is blocked (typically by a CSP missing its hash), the banner still renders, but `[@krysmalskipl/astro-consent-mode]` logs this error in the browser console:

```text
[@krysmalskipl/astro-consent-mode] The head script did not run - consent choices have no effect and tags will not load. Most likely a Content Security Policy blocked it without the script hash; see the README CSP section.
```

### Domains per service

| Service | `script-src` | `img-src` | `connect-src` |
| --- | --- | --- | --- |
| Google Analytics 4 (no ads features) | `https://www.googletagmanager.com` | `https://www.googletagmanager.com https://*.google-analytics.com` | `https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com` |
| Meta Pixel | `https://connect.facebook.net` | `https://connect.facebook.net https://www.facebook.com` | `https://connect.facebook.net https://www.facebook.com` |
| Microsoft Clarity | `https://*.clarity.ms` | `https://*.clarity.ms https://c.bing.com` | `https://*.clarity.ms https://c.bing.com` |

Google Ads, linked ads features and GTM containers need more domains, see [Google's CSP guide](https://developers.google.com/tag-platform/security/guides/csp); Clarity domains follow [Microsoft's Clarity CSP guide](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-csp).

## View transitions

Works with Astro `<ClientRouter />` with no extra setup. The consent banner, preferences modal, floating badge, and banner stylesheet survive client-side navigation, and preference buttons on the new page work automatically.

## Banner layouts

Choose a ready-made layout using the `banner` option:

| Preset | Description |
|---|---|
| `'box-left'` *(default)* | Compact card in the bottom-left corner |
| `'box-right'` | Compact card in the bottom-right corner |
| `'box-center'` | Compact card centered at the bottom |
| `'box-wide'` | Wider card in the bottom-left corner |
| `'cloud'` | Floating card centered at the bottom, buttons aligned beside the text |
| `'bar-bottom'` | Full-width bar anchored to the bottom edge |
| `'bar-top'` | Full-width bar anchored to the top edge |
| `'modal'` | Centered modal window with a dimmed page backdrop (sets `overlay: true` automatically) |

### Layout previews

| | |
|---|---|
| `box-left` (default)<br>![box-left](https://raw.githubusercontent.com/krysmalskipl/astro-consent-mode/main/docs/images/box-left.png) | `box-right` with `overlay: true`<br>![box-right](https://raw.githubusercontent.com/krysmalskipl/astro-consent-mode/main/docs/images/box-right.png) |
| `box-center`<br>![box-center](https://raw.githubusercontent.com/krysmalskipl/astro-consent-mode/main/docs/images/box-center.png) | `box-wide` with `overlay: true`<br>![box-wide](https://raw.githubusercontent.com/krysmalskipl/astro-consent-mode/main/docs/images/box-wide.png) |
| `cloud`<br>![cloud](https://raw.githubusercontent.com/krysmalskipl/astro-consent-mode/main/docs/images/cloud.png) | `bar-bottom`<br>![bar-bottom](https://raw.githubusercontent.com/krysmalskipl/astro-consent-mode/main/docs/images/bar-bottom.png) |
| `bar-top` with `overlay: true`<br>![bar-top](https://raw.githubusercontent.com/krysmalskipl/astro-consent-mode/main/docs/images/bar-top.png) | `modal` dims the page by default<br>![modal](https://raw.githubusercontent.com/krysmalskipl/astro-consent-mode/main/docs/images/modal.png) |

You can also dim the page background and prevent page interactions for any layout by setting `overlay: true`:

```ts
consent({
  gtmId: 'GTM-XXXXXX',
  banner: 'box-right',
  overlay: true,
})
```

## Floating Badge (Cookie Icon)

Allow visitors to reopen cookie preferences at any time with a floating button:

```ts
consent({
  gtmId: 'GTM-XXXXXX',
  badge: true, // Displays '🍪' in the bottom-left corner
  badgePosition: 'bottom-left', // 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right'
})
```

You can customize the badge content by passing a string (e.g. emoji, text, or both):

```ts
consent({
  gtmId: 'GTM-XXXXXX',
  badge: '🍪 Cookies',
  badgePosition: 'bottom-left',
})
```

#### Floating Badge Preview
![badge](https://raw.githubusercontent.com/krysmalskipl/astro-consent-mode/main/docs/images/badge.png)

## Styling

The banner is styled using vanilla-cookieconsent v3 CSS variables. You can override colors, fonts, and border radius in your global CSS stylesheet:

```css
:root {
  --cc-font-family: inherit;
  --cc-btn-primary-bg: #2563eb;
  --cc-btn-primary-hover-bg: #1d4ed8;
  --cc-btn-primary-color: #ffffff;
  --cc-btn-secondary-bg: #f1f5f9;
  --cc-btn-secondary-hover-bg: #e2e8f0;
  --cc-btn-secondary-color: #0f172a;
  --cc-modal-border-radius: 1rem;
  --cc-btn-border-radius: 0.5rem;
}
```

## Translations

Built-in languages are Polish (`pl`) and English (`en`). You can override labels or add custom languages via `texts`.

### Language resolution order

When `lang` is omitted, the integration picks the default language in this order:

1. `lang` option, if set (`'pl'`, `'en'`, or any code present in `texts`).
2. Astro `i18n.defaultLocale` (exact match first, then the base language before `-` or `_`, case-insensitive; when the matching entry in `i18n.locales` is an object `{ path, codes }`, its `codes` are checked in the same way) if it is built in or present in `texts`.
3. `'en'` when Astro `i18n` is configured and `defaultLocale` has no matching texts.
4. `'pl'` when Astro `i18n` is not configured.

### Custom language example

Custom languages with partial `texts` are completed from their built-in language for `pl-*` / `en-*` codes (including the built-in default privacy URL), and from English defaults for all other languages:

```javascript
consent({
  gtmId: 'GTM-XXXXXX',
  lang: 'de',
  privacyUrl: '/datenschutz/',
  texts: {
    de: {
      consentModal: {
        title: 'Wir respektieren Ihre Privatsphäre',
        acceptAllBtn: 'Alle akzeptieren',
        acceptNecessaryBtn: 'Nur notwendige',
        showPreferencesBtn: 'Einstellungen',
      },
    },
  },
})
```

### Multilingual Astro site

With `autoDetect: 'document'`, the integration ships all configured languages, reads `<html lang>`, and updates the banner and badge when Astro `<ClientRouter />` swaps pages. Pass a `privacyUrl` object to point each language to its own policy page. Keys match the exact code first, then the base language (e.g. `pl` matches `pl-PL`); missing keys fall back to `/polityka-prywatnosci/` for `pl` / `pl-*` and `/privacy-policy/` for other languages, and unknown keys are reported with a warning in the terminal:

```javascript
export default defineConfig({
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'pl', 'de'],
  },
  integrations: [
    consent({
      gtmId: 'GTM-XXXXXX',
      autoDetect: 'document',
      privacyUrl: {
        pl: '/pl/polityka-prywatnosci/',
        en: '/en/privacy-policy/',
        de: '/de/datenschutz/',
      },
      texts: {
        de: {
          consentModal: {
            title: 'Wir respektieren Ihre Privatsphäre',
          },
        },
      },
    }),
  ],
});
```

## Testing with Google Tag Assistant

To verify that Google Consent Mode v2 is functioning correctly:

1. Open [Google Tag Assistant](https://tagassistant.google.com/) and connect your site.
2. Check the **Consent** tab: you should see `Consent Default` with all storage types `denied` right after page load.
3. Accept cookies in the banner: Tag Assistant will record a `Consent Update` event with updated `granted` values.

## Limitations

- **Not a Google-certified CMP**: This integration provides Google Consent Mode v2 for standard tracking setups (GA4, Google Ads, Meta Pixel, Clarity). However, publishers serving ads via Google AdSense, Google Ad Manager, or AdMob in the EEA, UK, or Switzerland must use a Google-certified Consent Management Platform supporting TCF v2.3 (required by Google since the end of February 2026).
- **Legal Disclaimer**: This software is provided as a technical solution and does not constitute legal advice. Ensure your privacy policy and cookie categories comply with local regulations (such as GDPR and ePrivacy).

## Development

```bash
npm run build          # Build the package with tsup
npm run typecheck      # Run TypeScript type checking
npm test               # Build and run the Playwright Chromium suite
npm run test:browsers  # Run the Playwright suite in Firefox and WebKit (needs `npx playwright install firefox webkit`)
```

## Po polsku

Integracja Astro dla Google Consent Mode v2 z gotowym banerem cookies, obsługą GTM, GA4, Meta Pixel oraz Microsoft Clarity. Działa od razu po instalacji z językiem z konfiguracji Astro `i18n` (domyślnie polskim bez `i18n`) i automatycznym czyszczeniem ciasteczek po wycofaniu zgody. Więcej o nowoczesnych stronach na Astro: [krysmalski.pl](https://krysmalski.pl).

## License

MIT - Copyright (c) 2026 Krysmalski.

## Author

Built and maintained by [Krysmalski](https://krysmalski.pl) - websites and Astro development.
