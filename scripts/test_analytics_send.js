#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const ANALYTICS_PATH = path.join(ROOT, "assets/js/analytics.js");
const SUPABASE_URL = "https://klduvvoelzaswqknbtww.supabase.co";
const SUPABASE_KEY = "sb_publishable_hP95nR2CiFr7bZ8V2vnHlg_JrqLOVqN";
const EVENTS_URL = SUPABASE_URL + "/rest/v1/ab_events";

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function createStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(String(key), String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function loadAnalytics(options) {
  const opts = options || {};
  const requests = [];
  const storage = createStorage();
  if (opts.variant) {
    storage.setItem("gp_ab_variant", opts.variant);
  }

  const documentElement = {
    attrs: { "data-ab-variant": opts.variant || "layout1" },
    getAttribute(name) {
      return this.attrs[name] || null;
    },
    setAttribute(name, value) {
      this.attrs[name] = String(value);
    },
  };

  const document = {
    documentElement,
    body: {
      classList: {
        contains() {
          return false;
        },
      },
      appendChild() {},
    },
    head: {
      appendChild() {},
    },
    readyState: "complete",
    addEventListener() {},
    getElementById() {
      return null;
    },
    createElement() {
      return {
        style: {},
        setAttribute() {},
        appendChild() {},
      };
    },
    querySelector() {
      return null;
    },
  };

  const location = {
    href: "https://inevitabul.github.io/index.html?variant=1",
    pathname: "/index.html",
    search: "?variant=1",
    origin: "https://inevitabul.github.io",
  };

  function fetchMock(url, init) {
    requests.push({ url, init });
    if (opts.fetchImpl) {
      return opts.fetchImpl(url, init);
    }
    return Promise.resolve({ ok: true, status: 201 });
  }

  const window = {
    GP_ANALYTICS_CONFIG: { ga4MeasurementId: "", cloudflareToken: "" },
    dataLayer: [],
    dispatchEvent() {
      return true;
    },
  };

  const context = {
    window,
    document,
    localStorage: storage,
    location,
    fetch: opts.fetchImpl === null ? undefined : fetchMock,
    URL,
    URLSearchParams,
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init && init.detail;
      }
    },
    Math,
    JSON,
    Date,
    String,
    Object,
    Array,
    Promise,
    console,
  };
  context.global = context;
  context.globalThis = context;
  window.localStorage = storage;
  window.location = location;
  window.document = document;
  window.fetch = context.fetch;

  vm.runInNewContext(fs.readFileSync(ANALYTICS_PATH, "utf8"), context, {
    filename: "assets/js/analytics.js",
  });

  return {
    analytics: window.GPAnalytics,
    requests,
    storage,
  };
}

function lastBody(requests) {
  assert(requests.length > 0, "expected a Supabase request");
  return JSON.parse(requests[requests.length - 1].init.body);
}

function testKnownEventsSendCorrectBodyAndVariant() {
  const events = [
    ["ab_exposure", { item: "homepage", category: "ab_test", href: "https://inevitabul.github.io/" }],
    ["amazon_click", { item: "Qi4D", category: "Driver", href: "https://www.amazon.com/s?k=Qi4D" }],
    ["internal_nav", { item: "Golf bags", category: "navigation", href: "https://inevitabul.github.io/golf/index.html" }],
    ["gear_bag_add", { item: "Qi4D", category: "Driver", href: "https://www.amazon.com/s?k=Qi4D" }],
    ["gear_bag_remove", { item: "Qi4D", category: "Driver", href: "https://www.amazon.com/s?k=Qi4D" }],
    ["gear_bag_share", { item: "Qi4D", category: "gear_bag", href: "https://inevitabul.github.io/index.html#bag=abc" }],
  ];

  for (const variant of ["layout1", "layout3"]) {
    for (const [eventName, extra] of events) {
      const env = loadAnalytics({ variant });
      env.analytics.track(eventName, Object.assign({ variant, page: "/index.html?variant=1" }, extra));
      assert(env.requests.length === 1, eventName + " should send one request for " + variant);
      const request = env.requests[0];
      assert(request.url === EVENTS_URL, "unexpected events URL: " + request.url);
      assert(request.init.method === "POST", "expected POST");
      assert(request.init.keepalive === true, "expected keepalive fetch");
      assert(request.init.headers.apikey === SUPABASE_KEY, "missing apikey header");
      assert(
        request.init.headers.Authorization === "Bearer " + SUPABASE_KEY,
        "missing Authorization header"
      );
      assert(request.init.headers["Content-Type"] === "application/json", "missing content type");
      assert(request.init.headers.Prefer === "return=minimal", "missing Prefer header");
      const body = lastBody(env.requests);
      assert(body.event_name === eventName, "event_name mismatch for " + eventName);
      assert(body.variant === variant, "variant mismatch for " + eventName);
      assert(body.item === extra.item, "item mismatch for " + eventName);
      assert(body.category === extra.category, "category mismatch for " + eventName);
      assert(body.page === "/index.html?variant=1", "page mismatch for " + eventName);
      if (eventName === "gear_bag_share") {
        assert(
          body.href === "https://inevitabul.github.io/index.html",
          "share href should strip the fragment, got " + body.href
        );
        assert(!String(body.href).includes("#bag="), "share href still contains bag contents");
      } else {
        assert(body.href === extra.href, "href mismatch for " + eventName);
      }
    }
  }
}

function testShareHrefStripsBagFragment() {
  const env = loadAnalytics({ variant: "layout1" });
  env.analytics.track("gear_bag_share", {
    variant: "layout1",
    item: "Qi4D",
    category: "gear_bag",
    href: "#bag=secret-contents",
    page: "/index.html",
  });
  const body = lastBody(env.requests);
  assert(
    !String(body.href || "").includes("secret-contents") && !String(body.href || "").includes("#bag="),
    "fragment-only share href must not send bag contents"
  );

  const empty = loadAnalytics({ variant: "layout1" });
  empty.analytics.track("gear_bag_share", {
    variant: "layout1",
    item: "Qi4D",
    category: "gear_bag",
    href: "",
    page: "/index.html",
  });
  assert(lastBody(empty.requests).href === null, "empty share href should be sent as null");
}

function testUnknownEventsAndVariantsAreNotSent() {
  const env = loadAnalytics({ variant: "layout1" });
  env.analytics.track("page_view", { variant: "layout1", item: "homepage" });
  env.analytics.track("amazon_click", { variant: "layout2", item: "Qi4D" });
  env.analytics.track("amazon_click", { variant: "Layout1", item: "Qi4D" });
  assert(env.requests.length === 0, "unknown events or variants must not be sent");
}

function testFieldsAreTruncated() {
  const env = loadAnalytics({ variant: "layout3" });
  env.analytics.track("amazon_click", {
    variant: "layout3",
    item: "I".repeat(250),
    category: "C".repeat(140),
    href: "https://www.amazon.com/" + "h".repeat(600),
    page: "/golf/" + "p".repeat(600),
  });
  const body = lastBody(env.requests);
  assert(body.item.length === 200, "item should truncate to 200");
  assert(body.category.length === 100, "category should truncate to 100");
  assert(body.href.length === 500, "href should truncate to 500");
  assert(body.page.length === 500, "page should truncate to 500");
}

function testFailedRequestDoesNotThrowOrBlockLocalCounters() {
  const env = loadAnalytics({
    variant: "layout1",
    fetchImpl() {
      return Promise.reject(new Error("network down"));
    },
  });
  let thrown = null;
  try {
    env.analytics.track("amazon_click", {
      variant: "layout1",
      item: "Qi4D",
      category: "Driver",
      href: "https://www.amazon.com/s?k=Qi4D",
      page: "/index.html",
    });
  } catch (err) {
    thrown = err;
  }
  assert(thrown === null, "failed send must not throw");
  const stats = env.analytics.readStats();
  assert(stats.layout1.amazon_clicks === 1, "local counters should still increment after a failed send");
}

function testSynchronousFetchFailureDoesNotThrow() {
  const env = loadAnalytics({
    variant: "layout3",
    fetchImpl() {
      throw new Error("fetch exploded");
    },
  });
  let thrown = null;
  try {
    env.analytics.track("internal_nav", {
      variant: "layout3",
      item: "Golf",
      category: "navigation",
      href: "https://inevitabul.github.io/golf/index.html",
      page: "/index.html",
    });
  } catch (err) {
    thrown = err;
  }
  assert(thrown === null, "synchronous fetch failure must not throw");
  assert(env.analytics.readStats().layout3.internal_nav === 1, "local nav counter should still increment");
}

function testExposureHrefStripsBagFragment() {
  const env = loadAnalytics({ variant: "layout1" });
  env.analytics.track("ab_exposure", {
    variant: "layout1",
    item: "homepage",
    category: "ab_test",
    href: "https://inevitabul.github.io/index.html#bag=secret-contents",
    page: "/index.html",
  });
  const body = lastBody(env.requests);
  assert(
    body.href === "https://inevitabul.github.io/index.html",
    "exposure href should drop the bag fragment, got " + body.href
  );
}

function testLocalStatsStillWork() {
  const env = loadAnalytics({ variant: "layout1" });
  env.analytics.track("ab_exposure", { variant: "layout1", item: "homepage", category: "ab_test" });
  env.analytics.track("gear_bag_add", { variant: "layout1", item: "Qi4D", category: "Driver" });
  const stats = env.analytics.readStats();
  assert(stats.layout1.views === 1, "local views should increment");
  assert(stats.layout1.bag_adds === 1, "local bag adds should increment");
}

const tests = [
  ["known events send the correct body and variant", testKnownEventsSendCorrectBodyAndVariant],
  ["share href strips bag contents", testShareHrefStripsBagFragment],
  ["unknown events or variants are not sent", testUnknownEventsAndVariantsAreNotSent],
  ["fields are truncated to column limits", testFieldsAreTruncated],
  ["failed request does not throw", testFailedRequestDoesNotThrowOrBlockLocalCounters],
  ["synchronous fetch failure does not throw", testSynchronousFetchFailureDoesNotThrow],
  ["exposure href strips bag fragment", testExposureHrefStripsBagFragment],
  ["local counters still work", testLocalStatsStillWork],
];

let failed = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    console.log("OK  " + name);
  } catch (err) {
    failed += 1;
    console.error("FAIL  " + name + ": " + err.message);
  }
}

if (failed) {
  console.error("FAIL: " + failed + " analytics send test(s)");
  process.exit(1);
}

console.log("PASS: " + tests.length + " analytics send tests");
