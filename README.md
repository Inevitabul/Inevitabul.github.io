# Inevitabul.github.io

Static golf and pickleball directory published at https://inevitabul.github.io/.

## Verification

Run the same pre-merge check that GitHub Actions runs on every pull request and push to `main`:

```bash
python3 scripts/verify_site.py
```

Optional published-site smoke check:

```bash
python3 scripts/verify_site.py --live-url https://inevitabul.github.io/
```

The check fails if Amazon Associates links, the required disclosure, the MovesMethod disclosure, internal paths, viewport tags, key pages, or the Scottie mini-doc video are wrong. It also fails if a removed Amazon search query is still present, or if a kept related-model Amazon search query is missing.

## Homepage A/B test

`index.html` splits visitors 50/50 between Layout 1 (Editorial Pro-Shop Magazine) and Layout 3 (Dual-Sport Split Portal). The assigned variant is stored in `localStorage` as `gp_ab_variant`.

Inspect a layout anytime:

- `/?variant=1` — Layout 1
- `/?variant=3` — Layout 3
- `/?variant=reset` — clear the stored assignment and split again
- `/?ab-stats=1` — show the local click and bag counters

`preview-layouts.html` is unchanged and still shows all four design previews.

## Saved Gear Bag

Visitors can save clubs, balls, and paddles in the browser. The bag lives in `localStorage` and can be copied as a shareable `#bag=` link. No login or backend is required.

## Analytics

Open `assets/js/analytics.js` and fill in the config object at the top:

```js
window.GP_ANALYTICS_CONFIG = {
  ga4MeasurementId: "",
  cloudflareToken: ""
};
```

To use free Google Analytics 4:

1. Create a GA4 property and copy the Measurement ID (`G-XXXXXXXX`).
2. Paste that ID into `ga4MeasurementId`.
3. Publish the site. Amazon clicks, internal navigation, and Saved Gear Bag add/share events fire as `gtag('event', ...)` with `{ variant, item, category, href, page }`.

A Cloudflare Web Analytics token can go in `cloudflareToken` the same way. Until either value is set, the site keeps only the local `?ab-stats=1` counters.
