# @krysmalskipl/astro-consent-mode

Google Consent Mode v2 for Astro - cookie banner, GTM, GA4, Meta Pixel and Microsoft Clarity with zero config.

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
      lang: 'pl',                 // 'pl' | 'en' (default: 'pl')
      privacyUrl: '/polityka-prywatnosci/', // Link to Privacy Policy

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

## Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `gtmId` | `string` | `undefined` | Google Tag Manager ID (e.g. `'GTM-XXXXXX'`). Takes precedence over `ga4Id`. |
| `ga4Id` | `string` | `undefined` | Google Analytics 4 Measurement ID (e.g. `'G-XXXXXX'`). |
| `metaPixelId` | `string` | `undefined` | Meta Pixel ID (numeric string, e.g. `'1234567890'`). |
| `clarityId` | `string` | `undefined` | Microsoft Clarity Project ID (alphanumeric string). |
| `mode` | `'basic' \| 'advanced'` | `'basic'` | Tag loading strategy. In `basic`, tags are blocked until consent. In `advanced`, Google and Clarity load immediately with default `denied`. |
| `lang` | `'pl' \| 'en'` | `'pl'` | Default language for cookie consent modal. |
| `privacyUrl` | `string` | `'/polityka-prywatnosci/'` (pl) or `'/privacy-policy/'` (en) | Target URL for privacy policy link. |
| `texts` | `object` | `undefined` | DeepPartial object overriding default modal translations. |
| `banner` | `string` | `'box-left'` | Banner layout preset - see [Banner layouts](#banner-layouts). |
| `overlay` | `boolean` | `true` for `'modal'`, otherwise `false` | Dim the page and block interaction until the visitor decides. |
| `badge` | `boolean \| string` | `false` | Floating button to reopen cookie preferences (`true` for `'🍪'`, or a custom label) - see [Floating Badge (Cookie Icon)](#floating-badge-cookie-icon). |
| `badgePosition` | `'bottom-left' \| 'bottom-right' \| 'top-left' \| 'top-right'` | `'bottom-left'` | Position of the floating preferences badge. |
| `gui` | `object` | `{}` | Low-level vanilla-cookieconsent `guiOptions`, merged on top of the `banner` preset. |
| `revision` | `number` | `0` | Revision counter. Incrementing invalidates stored cookies and re-prompts everyone (e.g. after a policy change). Adding a new tracking category re-prompts automatically, see [New tracking categories](#new-tracking-categories). |
| `urlPassthrough` | `boolean` | `true` | Enables `url_passthrough` in Google tag to retain ad click info across pages without cookies. |
| `adsDataRedaction` | `boolean` | `true` | Enables `ads_data_redaction` in Google tag when ad consent is denied. |
| `waitForUpdate` | `number` | `500` | Milliseconds Google tag waits for consent update before firing. |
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
   When the user grants or revokes consent via `onConsent` or `onChange`, `window.__acm.apply(categories)` updates Google signals, loads allowed scripts idempotently, and updates Meta Pixel and Microsoft Clarity consent states.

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

Visitors can reopen the cookie preferences modal anytime by clicking any HTML element that includes `data-cc="show-preferencesModal"`:

```html
<button type="button" data-cc="show-preferencesModal">
  Cookie settings
</button>
```

Clicks are delegated on `document`, so buttons rendered later (for example inside `client:only` islands or after client-side navigation) work too.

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
| `ConsentCategory`, `ConsentEventDetail` | Exported types. |

When the integration is disabled (`enabled: false` or no tracking IDs are configured), `@krysmalskipl/astro-consent-mode/client` can still be imported safely: `hasConsent()` returns `false`, `onConsent()` callbacks do not run (and return a no-op unsubscribe function), and `showPreferences()` is a no-op.

### The `acm:consent` event

After every `window.__acm.apply(categories)` (once the Google, Meta and Clarity loaders have run), a `CustomEvent` named `acm:consent` is dispatched on `window`:

```ts
detail: { categories: string[]; analytics: boolean; marketing: boolean }
```

It fires on every consent change and also on page load for returning visitors (consent is restored in `<head>` and synced again by the banner), so it may fire more than once per page. Use `onConsent` for once-only logic.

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

### Layout Previews

#### 1. `banner: 'box-left'` *(Default)*
![box-left](docs/images/box-left.png)

#### 2. `banner: 'box-right'` *(shown with `overlay: true`)*
![box-right](docs/images/box-right.png)

#### 3. `banner: 'box-center'`
![box-center](docs/images/box-center.png)

#### 4. `banner: 'box-wide'` *(shown with `overlay: true`)*
![box-wide](docs/images/box-wide.png)

#### 5. `banner: 'cloud'`
![cloud](docs/images/cloud.png)

#### 6. `banner: 'bar-bottom'`
![bar-bottom](docs/images/bar-bottom.png)

#### 7. `banner: 'bar-top'` *(shown with `overlay: true`)*
![bar-top](docs/images/bar-top.png)

#### 8. `banner: 'modal'` *(Centered dialog, `overlay: true` by default)*
![modal](docs/images/modal.png)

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
![badge](docs/images/badge.png)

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

Built-in languages are Polish (`pl`) and English (`en`), and `lang` accepts only `'pl'` or `'en'`. You can override any label via the `texts` option:

```javascript
consent({
  lang: 'pl',
  texts: {
    consentModal: {
      title: 'Dbamy o Twoją prywatność',
      acceptAllBtn: 'Zezwól na wszystkie',
    },
  },
})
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

Integracja Astro dla Google Consent Mode v2 z gotowym banerem cookies, obsługą GTM, GA4, Meta Pixel oraz Microsoft Clarity. Działa od razu po instalacji z domyślnym językiem polskim i automatycznym czyszczeniem ciasteczek po wycofaniu zgody. Więcej o nowoczesnych stronach na Astro: [krysmalski.pl](https://krysmalski.pl).

## License

MIT - Copyright (c) 2026 Krysmalski.

## Author

Built and maintained by [Krysmalski](https://krysmalski.pl) - websites and Astro development.
