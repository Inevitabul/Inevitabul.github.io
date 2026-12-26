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

The check fails if Amazon Associates links, GlobalGolf Impact.com links on golf product pages, the required disclosure, the MovesMethod disclosure, internal paths, viewport tags, key pages, or the Scottie mini-doc video are wrong. It also fails if a removed Amazon search query is still present, or if a kept related-model Amazon search query is missing. It also checks that analytics still loads, that `assets/js/analytics.js` still points at the shared Supabase events table, and that the six split-test event names are still emitted.

Run the analytics send-logic tests with:

```bash
node scripts/test_analytics_send.js
```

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

`assets/js/analytics.js` records homepage split-test events in two places:

1. Local counters in the visitor's browser, still visible at `/?ab-stats=1`.
2. Shared rows in the existing Supabase project, table `public.ab_events`.

Each shared row stores `event_name`, `variant` (`layout1` or `layout3`), `item`, `category`, `href`, and `page`. The six event names are `ab_exposure`, `amazon_click`, `internal_nav`, `gear_bag_add`, `gear_bag_remove`, and `gear_bag_share`. Shared `href` values drop URL fragments, so gear-bag share rows do not include the `#bag=` contents. No visitor ID or other personal data is added. A failed send does not affect the page or the local counters.

The browser uses the same publishable key already used for gear reviews. Anonymous clients can insert rows and cannot read, update, or delete them.

To read counts by variant, open the Supabase table editor or run SQL as the project owner:

```sql
select variant, event_name, count(*) as events
from public.ab_events
group by variant, event_name
order by variant, event_name;
```

Compare layouts with Amazon clicks per homepage view:

```sql
select
  variant,
  count(*) filter (where event_name = 'ab_exposure') as views,
  count(*) filter (where event_name = 'amazon_click') as amazon_clicks,
  round(
    count(*) filter (where event_name = 'amazon_click')::numeric
    / nullif(count(*) filter (where event_name = 'ab_exposure'), 0),
    4
  ) as amazon_clicks_per_view
from public.ab_events
group by variant
order by variant;
```

`?variant=1` and `?variant=3` overwrite a visitor's stored layout. Filter those test visits out of `page` before calling a winner.

Optional Google Analytics 4 and Cloudflare tokens can still go in the config object at the top of `assets/js/analytics.js`:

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

A Cloudflare Web Analytics token can go in `cloudflareToken` the same way.
