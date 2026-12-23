window.GP_ANALYTICS_CONFIG = {
  ga4MeasurementId: "",
  cloudflareToken: ""
};

(function () {
  var VARIANT_KEY = "gp_ab_variant";
  var STATS_KEY = "gp_ab_stats";
  var SUPABASE_URL = "https://klduvvoelzaswqknbtww.supabase.co";
  var SUPABASE_KEY = "sb_publishable_hP95nR2CiFr7bZ8V2vnHlg_JrqLOVqN";
  var AB_EVENTS_PATH = "/rest/v1/ab_events";
  var ALLOWED_EVENTS = {
    ab_exposure: true,
    amazon_click: true,
    internal_nav: true,
    gear_bag_add: true,
    gear_bag_remove: true,
    gear_bag_share: true
  };
  var ALLOWED_VARIANTS = {
    layout1: true,
    layout3: true
  };
  var ITEM_MAX = 200;
  var CATEGORY_MAX = 100;
  var HREF_MAX = 500;
  var PAGE_MAX = 500;
  var config = window.GP_ANALYTICS_CONFIG || {};

  function safeStorageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (err) {
      return;
    }
  }

  function currentVariant() {
    var attr = document.documentElement.getAttribute("data-ab-variant");
    if (attr === "layout1" || attr === "layout3") return attr;
    var stored = safeStorageGet(VARIANT_KEY);
    if (stored === "layout1" || stored === "layout3") return stored;
    var assigned = Math.random() < 0.5 ? "layout1" : "layout3";
    safeStorageSet(VARIANT_KEY, assigned);
    document.documentElement.setAttribute("data-ab-variant", assigned);
    return assigned;
  }

  function emptyBucket() {
    return {
      views: 0,
      amazon_clicks: 0,
      internal_nav: 0,
      bag_adds: 0,
      bag_removes: 0,
      bag_shares: 0
    };
  }

  function readStats() {
    var raw = safeStorageGet(STATS_KEY);
    var parsed = { layout1: emptyBucket(), layout3: emptyBucket() };
    if (!raw) return parsed;
    try {
      var data = JSON.parse(raw);
      ["layout1", "layout3"].forEach(function (variant) {
        parsed[variant] = Object.assign(emptyBucket(), data[variant] || {});
      });
    } catch (err) {
      return parsed;
    }
    return parsed;
  }

  function writeStats(stats) {
    safeStorageSet(STATS_KEY, JSON.stringify(stats));
  }

  function bump(eventName, variant) {
    var stats = readStats();
    var bucket = stats[variant] || emptyBucket();
    if (eventName === "ab_exposure") bucket.views += 1;
    if (eventName === "amazon_click") bucket.amazon_clicks += 1;
    if (eventName === "internal_nav") bucket.internal_nav += 1;
    if (eventName === "gear_bag_add") bucket.bag_adds += 1;
    if (eventName === "gear_bag_remove") bucket.bag_removes += 1;
    if (eventName === "gear_bag_share") bucket.bag_shares += 1;
    stats[variant] = bucket;
    writeStats(stats);
    return stats;
  }

  function pagePath() {
    return location.pathname + location.search;
  }

  function payloadFrom(extra) {
    extra = extra || {};
    return {
      variant: extra.variant || currentVariant(),
      item: extra.item || "",
      category: extra.category || "",
      href: extra.href || "",
      page: extra.page || pagePath()
    };
  }

  function sendGa4(eventName, payload) {
    var id = String(config.ga4MeasurementId || "").trim();
    if (!id || typeof window.gtag !== "function") return;
    window.gtag("event", eventName, payload);
  }

  function truncate(value, max) {
    var text = value == null ? "" : String(value);
    return text.length > max ? text.slice(0, max) : text;
  }

  function stripFragment(href) {
    var raw = href == null ? "" : String(href);
    if (!raw) return "";
    try {
      var url = new URL(raw, location.href);
      url.hash = "";
      return url.toString();
    } catch (err) {
      return raw.split("#")[0];
    }
  }

  function sharedHref(eventName, href) {
    var stripped = stripFragment(href);
    if (eventName === "gear_bag_share") {
      return stripped ? truncate(stripped, HREF_MAX) : null;
    }
    return truncate(stripped, HREF_MAX);
  }

  function sendSupabase(eventName, payload) {
    try {
      if (!ALLOWED_EVENTS[eventName]) return;
      if (!payload || !ALLOWED_VARIANTS[payload.variant]) return;
      if (typeof fetch !== "function") return;
      var body = {
        event_name: eventName,
        variant: payload.variant,
        item: truncate(payload.item, ITEM_MAX),
        category: truncate(payload.category, CATEGORY_MAX),
        href: sharedHref(eventName, payload.href),
        page: truncate(payload.page, PAGE_MAX)
      };
      var request = fetch(SUPABASE_URL + AB_EVENTS_PATH, {
        method: "POST",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: "Bearer " + SUPABASE_KEY,
          "Content-Type": "application/json",
          Prefer: "return=minimal"
        },
        body: JSON.stringify(body),
        keepalive: true
      });
      if (request && typeof request.catch === "function") {
        request.catch(function () {});
      }
    } catch (err) {
      return;
    }
  }

  function track(eventName, extra) {
    var payload = payloadFrom(extra);
    bump(eventName, payload.variant);
    sendGa4(eventName, payload);
    sendSupabase(eventName, payload);
    window.dispatchEvent(
      new CustomEvent("gp:analytics", { detail: { event: eventName, payload: payload } })
    );
    return payload;
  }

  function loadGa4() {
    var id = String(config.ga4MeasurementId || "").trim();
    if (!id) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () {
      window.dataLayer.push(arguments);
    };
    window.gtag("js", new Date());
    window.gtag("config", id);
    var script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
    document.head.appendChild(script);
  }

  function loadCloudflare() {
    var token = String(config.cloudflareToken || "").trim();
    if (!token) return;
    var script = document.createElement("script");
    script.defer = true;
    script.src = "https://static.cloudflareinsights.com/beacon.min.js";
    script.setAttribute("data-cf-beacon", JSON.stringify({ token: token }));
    document.head.appendChild(script);
  }

  function isAmazonLink(anchor) {
    if (!anchor || !anchor.href) return false;
    try {
      var host = new URL(anchor.href, location.href).hostname.toLowerCase();
      return host === "amazon.com" || host.slice(-11) === ".amazon.com";
    } catch (err) {
      return false;
    }
  }

  function isInternalLink(anchor) {
    if (!anchor || !anchor.getAttribute("href")) return false;
    var href = anchor.getAttribute("href");
    if (!href || href.charAt(0) === "#") return false;
    try {
      var url = new URL(anchor.href, location.href);
      return url.origin === location.origin;
    } catch (err) {
      return false;
    }
  }

  function nearestItemName(anchor) {
    var named = anchor.getAttribute("data-item") || anchor.getAttribute("data-name");
    if (named) return named;
    var card = anchor.closest("[data-gear-name], article, li, .amazon-cta, .featured-copy, .mag-pick, .split-card");
    if (card) {
      var dataName = card.getAttribute("data-gear-name");
      if (dataName) return dataName;
      var heading = card.querySelector("h1, h2, h3");
      if (heading && heading.textContent) return heading.textContent.trim();
    }
    var pageHeading = document.querySelector("h1");
    return pageHeading ? pageHeading.textContent.trim() : (anchor.textContent || "").trim();
  }

  function nearestCategory(anchor) {
    var card = anchor.closest("[data-gear-category], article, .amazon-cta, .featured-copy, .mag-pick, .split-card");
    if (card && card.getAttribute("data-gear-category")) {
      return card.getAttribute("data-gear-category");
    }
    var rank = document.querySelector(".rank, .mag-kicker, .tag");
    return rank ? rank.textContent.trim() : "";
  }

  function onClick(event) {
    var anchor = event.target && event.target.closest ? event.target.closest("a") : null;
    if (!anchor) return;
    if (anchor.closest(".gp-bag-drawer, .gp-ab-stats")) return;
    if (isAmazonLink(anchor)) {
      track("amazon_click", {
        item: nearestItemName(anchor),
        category: nearestCategory(anchor),
        href: anchor.href
      });
      return;
    }
    if (isInternalLink(anchor)) {
      track("internal_nav", {
        item: (anchor.textContent || "").trim(),
        category: "navigation",
        href: anchor.href
      });
    }
  }

  function renderStatsModal() {
    var params = new URLSearchParams(location.search);
    if (params.get("ab-stats") !== "1") return;
    var stats = readStats();
    var overlay = document.createElement("div");
    overlay.className = "gp-ab-stats";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "A/B stats");
    overlay.innerHTML =
      '<div class="gp-ab-stats-card">' +
      "<h2>Local A/B summary</h2>" +
      "<p>Privacy-friendly counters stored in this browser only.</p>" +
      "<pre>" +
      JSON.stringify(stats, null, 2) +
      "</pre>" +
      '<p>Assigned variant: <strong>' +
      currentVariant() +
      "</strong></p>" +
      '<button type="button" class="gp-ab-stats-close">Close</button>' +
      "</div>";
    document.body.appendChild(overlay);
    overlay.querySelector(".gp-ab-stats-close").addEventListener("click", function () {
      overlay.remove();
    });
  }

  function injectStatsStyles() {
    if (document.getElementById("gp-ab-stats-style")) return;
    var style = document.createElement("style");
    style.id = "gp-ab-stats-style";
    style.textContent =
      ".gp-ab-stats{position:fixed;inset:0;z-index:120;display:flex;align-items:center;justify-content:center;background:rgba(16,18,14,.5);padding:1rem;}" +
      ".gp-ab-stats-card{width:min(28rem,100%);background:#fffdf8;color:#1c2416;border-radius:12px;padding:1rem 1.05rem;font-family:'Avenir Next','Segoe UI',sans-serif;}" +
      ".gp-ab-stats-card h2{margin:0 0 .4rem;font-size:1.15rem;}" +
      ".gp-ab-stats-card pre{background:#f6f3ea;padding:.7rem;overflow:auto;font-size:.8rem;}" +
      ".gp-ab-stats-close{appearance:none;border:0;background:#1f4d32;color:#fff;border-radius:8px;padding:.45rem .8rem;cursor:pointer;}";
    document.head.appendChild(style);
  }

  window.GPAnalytics = {
    track: track,
    currentVariant: currentVariant,
    readStats: readStats
  };

  loadGa4();
  loadCloudflare();
  currentVariant();
  document.addEventListener("click", onClick, true);

  if (document.body && document.body.classList.contains("ab-home")) {
    track("ab_exposure", { item: "homepage", category: "ab_test", href: location.href });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      injectStatsStyles();
      renderStatsModal();
    });
  } else {
    injectStatsStyles();
    renderStatsModal();
  }
})();
