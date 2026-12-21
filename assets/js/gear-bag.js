(function () {
  var STORAGE_KEY = "gp_gear_bag";
  var AMAZON_TAG = "golfpickle-20";

  function track(eventName, extra) {
    if (window.GPAnalytics && typeof window.GPAnalytics.track === "function") {
      window.GPAnalytics.track(eventName, extra);
    }
  }

  function readBag() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(isValidItem) : [];
    } catch (err) {
      return [];
    }
  }

  function writeBag(items) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }

  function isAmazonSearchUrl(url) {
    try {
      var parsed = new URL(url, location.href);
      var host = parsed.hostname.toLowerCase();
      if (host !== "amazon.com" && host.slice(-11) !== ".amazon.com") return false;
      if (parsed.pathname.replace(/\/+$/, "") !== "/s") return false;
      return parsed.searchParams.get("tag") === AMAZON_TAG && !!parsed.searchParams.get("k");
    } catch (err) {
      return false;
    }
  }

  function isValidItem(item) {
    return !!(
      item &&
      item.name &&
      item.page &&
      item.amazon &&
      isAmazonSearchUrl(item.amazon)
    );
  }

  function itemKey(item) {
    return String(item.page || item.name).replace(/\/+$/, "").toLowerCase();
  }

  function normalizeItem(item) {
    return {
      name: String(item.name || "").trim(),
      category: String(item.category || "").trim(),
      sport: String(item.sport || "").trim(),
      page: canonicalPagePath(item.page || ""),
      amazon: String(item.amazon || "").trim()
    };
  }

  function findIndex(items, item) {
    var key = itemKey(item);
    for (var i = 0; i < items.length; i += 1) {
      if (itemKey(items[i]) === key) return i;
    }
    return -1;
  }

  function encodeBag(items) {
    var json = JSON.stringify(items);
    return btoa(unescape(encodeURIComponent(json)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }

  function decodeBag(value) {
    try {
      var padded = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
      while (padded.length % 4) padded += "=";
      var json = decodeURIComponent(escape(atob(padded)));
      var parsed = JSON.parse(json);
      return Array.isArray(parsed) ? parsed.map(normalizeItem).filter(isValidItem) : [];
    } catch (err) {
      return [];
    }
  }

  function siteRootPrefix() {
    var path = location.pathname;
    if (path.indexOf("/golf/clubs/") !== -1 || path.indexOf("/pickleball/paddles/") !== -1) {
      return "../../";
    }
    if (path.indexOf("/golf/") !== -1 || path.indexOf("/pickleball/") !== -1) {
      return "../";
    }
    return "";
  }

  function canonicalPagePath(href) {
    var raw = String(href || "").trim().split("#")[0].split("?")[0];
    if (/^(golf|pickleball)\//.test(raw)) return raw;
    if (raw === "index.html" || raw === "./index.html") return "index.html";
    try {
      var url = new URL(raw, location.href);
      var path = url.pathname.replace(/\\/g, "/");
      var golfAt = path.lastIndexOf("/golf/");
      var pickleAt = path.lastIndexOf("/pickleball/");
      if (golfAt !== -1) return path.slice(golfAt + 1);
      if (pickleAt !== -1) return path.slice(pickleAt + 1);
      if (/\/index\.html$/.test(path) || path.slice(-1) === "/") return "index.html";
      return path.replace(/^\//, "") || raw;
    } catch (err) {
      return raw;
    }
  }

  function listingHref(page) {
    if (/^https?:/i.test(page)) return page;
    return siteRootPrefix() + String(page || "").replace(/^\.\//, "");
  }

  function sportFromPath(path) {
    if (path.indexOf("/pickleball/") !== -1) return "pickleball";
    if (path.indexOf("/golf/") !== -1) return "golf";
    return "";
  }

  function categoryFromPage() {
    var rank = document.querySelector("main .rank");
    return rank ? rank.textContent.trim() : "";
  }

  function firstAmazonHref(root) {
    var scope = root || document;
    var link = scope.querySelector('a[href*="amazon.com"]');
    return link ? link.href : "";
  }

  function toast(message) {
    var node = document.querySelector(".gp-bag-toast");
    if (!node) return;
    node.textContent = message;
    node.classList.add("is-visible");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () {
      node.classList.remove("is-visible");
    }, 1800);
  }

  function setButtonState(button, saved) {
    button.setAttribute("aria-pressed", saved ? "true" : "false");
    button.textContent = saved ? "Saved ✓" : "Save to Bag";
  }

  function refreshButtons() {
    var items = readBag();
    Array.prototype.forEach.call(document.querySelectorAll("[data-gear-save]"), function (button) {
      var item = itemFromButton(button);
      setButtonState(button, findIndex(items, item) !== -1);
    });
    var fab = document.querySelector(".gp-bag-fab");
    if (fab) fab.textContent = "My Gear Bag (" + items.length + ")";
  }

  function itemFromButton(button) {
    return normalizeItem({
      name: button.getAttribute("data-name"),
      category: button.getAttribute("data-category"),
      sport: button.getAttribute("data-sport"),
      page: button.getAttribute("data-page"),
      amazon: button.getAttribute("data-amazon")
    });
  }

  function addItem(item, sourceButton) {
    item = normalizeItem(item);
    if (!isValidItem(item)) return;
    var items = readBag();
    if (findIndex(items, item) === -1) {
      items.push(item);
      writeBag(items);
      track("gear_bag_add", {
        item: item.name,
        category: item.category,
        href: item.amazon,
        page: location.pathname
      });
    }
    refreshButtons();
    renderDrawer();
    if (sourceButton) setButtonState(sourceButton, true);
  }

  function removeItem(item) {
    var items = readBag();
    var index = findIndex(items, item);
    if (index === -1) return;
    var removed = items.splice(index, 1)[0];
    writeBag(items);
    track("gear_bag_remove", {
      item: removed.name,
      category: removed.category,
      href: removed.amazon,
      page: location.pathname
    });
    refreshButtons();
    renderDrawer();
  }

  function clearBag() {
    writeBag([]);
    refreshButtons();
    renderDrawer();
  }

  function toggleItem(button) {
    var item = itemFromButton(button);
    if (findIndex(readBag(), item) === -1) addItem(item, button);
    else removeItem(item);
  }

  function shareUrl() {
    var encoded = encodeBag(readBag());
    var home = new URL(siteRootPrefix() + "index.html", location.href);
    home.hash = "bag=" + encoded;
    return home.href;
  }

  function copyShareLink() {
    var url = shareUrl();
    var items = readBag();
    track("gear_bag_share", {
      item: items.map(function (entry) { return entry.name; }).join(", "),
      category: "gear_bag",
      href: url,
      page: location.pathname
    });
    function done() {
      toast("Shareable bag link copied");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(function () {
        window.prompt("Copy this bag link", url);
      });
    } else {
      window.prompt("Copy this bag link", url);
    }
  }

  function openDrawer() {
    document.querySelector(".gp-bag-overlay").classList.add("is-open");
    document.querySelector(".gp-bag-drawer").classList.add("is-open");
    document.querySelector(".gp-bag-drawer").setAttribute("aria-hidden", "false");
  }

  function closeDrawer() {
    document.querySelector(".gp-bag-overlay").classList.remove("is-open");
    document.querySelector(".gp-bag-drawer").classList.remove("is-open");
    document.querySelector(".gp-bag-drawer").setAttribute("aria-hidden", "true");
  }

  function renderDrawer() {
    var list = document.querySelector(".gp-bag-list");
    if (!list) return;
    var items = readBag();
    if (!items.length) {
      list.innerHTML = '<p class="gp-bag-empty">Your gear bag is empty. Save a club, ball, or paddle to keep it here.</p>';
      return;
    }
    list.innerHTML = items
      .map(function (item, index) {
        return (
          '<article class="gp-bag-item" data-bag-index="' +
          index +
          '">' +
          "<h3>" +
          escapeHtml(item.name) +
          "</h3>" +
          "<p>" +
          escapeHtml([item.sport, item.category].filter(Boolean).join(" · ")) +
          "</p>" +
          '<p><a href="' +
          escapeHtml(listingHref(item.page)) +
          '">Open listing</a></p>' +
          '<p><a href="' +
          escapeHtml(item.amazon) +
          '" rel="nofollow sponsored noopener" target="_blank">Check price on Amazon</a></p>' +
          '<button type="button" class="gp-bag-remove" data-remove-index="' +
          index +
          '">Remove</button>' +
          "</article>"
        );
      })
      .join("");
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function injectChrome() {
    if (document.querySelector(".gp-bag-fab")) return;
    var fab = document.createElement("button");
    fab.type = "button";
    fab.className = "gp-bag-fab";
    fab.textContent = "My Gear Bag (0)";
    document.body.appendChild(fab);

    var overlay = document.createElement("div");
    overlay.className = "gp-bag-overlay";
    document.body.appendChild(overlay);

    var drawer = document.createElement("aside");
    drawer.className = "gp-bag-drawer";
    drawer.setAttribute("aria-hidden", "true");
    drawer.innerHTML =
      "<header><h2>My Gear Bag</h2><button type=\"button\" class=\"gp-bag-close\">Close</button></header>" +
      '<div class="gp-bag-list"></div>' +
      '<div class="gp-bag-actions">' +
      '<button type="button" class="gp-bag-share">Copy Shareable Bag Link</button>' +
      '<button type="button" class="gp-bag-clear">Clear</button>' +
      "</div>";
    document.body.appendChild(drawer);

    var toastNode = document.createElement("div");
    toastNode.className = "gp-bag-toast";
    toastNode.setAttribute("role", "status");
    document.body.appendChild(toastNode);

    fab.addEventListener("click", openDrawer);
    overlay.addEventListener("click", closeDrawer);
    drawer.querySelector(".gp-bag-close").addEventListener("click", closeDrawer);
    drawer.querySelector(".gp-bag-clear").addEventListener("click", clearBag);
    drawer.querySelector(".gp-bag-share").addEventListener("click", copyShareLink);
    drawer.querySelector(".gp-bag-list").addEventListener("click", function (event) {
      var button = event.target.closest("[data-remove-index]");
      if (!button) return;
      var items = readBag();
      var item = items[Number(button.getAttribute("data-remove-index"))];
      if (item) removeItem(item);
    });
  }

  function makeSaveButton(item) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "gp-save-btn";
    button.setAttribute("data-gear-save", "true");
    button.setAttribute("data-name", item.name);
    button.setAttribute("data-category", item.category);
    button.setAttribute("data-sport", item.sport);
    button.setAttribute("data-page", item.page);
    button.setAttribute("data-amazon", item.amazon);
    setButtonState(button, findIndex(readBag(), item) !== -1);
    button.addEventListener("click", function () {
      toggleItem(button);
    });
    return button;
  }

  function bindExistingButtons() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-gear-save]"), function (button) {
      if (button.getAttribute("data-gear-bound") === "true") return;
      button.setAttribute("data-gear-bound", "true");
      button.addEventListener("click", function () {
        toggleItem(button);
      });
    });
  }

  function injectProductButton() {
    var path = location.pathname;
    var isClub = /\/golf\/clubs\/(?!index\.html$)[^/]+\.html$/.test(path);
    var isPaddle = /\/pickleball\/paddles\/(?!index\.html$)[^/]+\.html$/.test(path);
    if (!isClub && !isPaddle) return;
    if (document.querySelector("[data-gear-save]")) return;
    var heading = document.querySelector("main h1");
    var amazon = firstAmazonHref(document);
    if (!heading || !amazon) return;
    var item = normalizeItem({
      name: heading.textContent.trim(),
      category: categoryFromPage() || (isPaddle ? "Paddle" : "Golf gear"),
      sport: sportFromPath(path),
      page: canonicalPagePath(location.href),
      amazon: amazon
    });
    var host =
      document.querySelector(".amazon-cta") ||
      document.querySelector(".featured-copy") ||
      heading.parentNode;
    host.appendChild(makeSaveButton(item));
  }

  function injectListingButtons() {
    var path = location.pathname;
    var listing =
      /\/golf\/clubs\/(?:index\.html)?$/.test(path) ||
      /\/pickleball\/paddles\/(?:index\.html)?$/.test(path);
    if (!listing) return;
    Array.prototype.forEach.call(document.querySelectorAll("li"), function (row) {
      if (row.querySelector("[data-gear-save]")) return;
      var listingLink = row.querySelector("a[href$='.html']:not(.amazon-link)");
      var amazonLink = row.querySelector("a.amazon-link, a[href*='amazon.com']");
      if (!listingLink || !amazonLink) return;
      var sport = sportFromPath(path);
      var category = sport === "pickleball" ? "Paddle" : previousHeading(row) || "Golf gear";
      row.appendChild(
        makeSaveButton(
          normalizeItem({
            name: listingLink.textContent.trim(),
            category: category,
            sport: sport,
            page: canonicalPagePath(listingLink.href),
            amazon: amazonLink.href
          })
        )
      );
    });
  }

  function previousHeading(node) {
    var current = node.parentNode;
    while (current) {
      var sibling = current.previousElementSibling;
      while (sibling) {
        if (/^H2$/i.test(sibling.tagName)) return sibling.textContent.trim();
        sibling = sibling.previousElementSibling;
      }
      current = current.parentNode;
    }
    return "";
  }

  function importSharedBag() {
    var hash = location.hash || "";
    var query = new URLSearchParams(location.search);
    var encoded = "";
    if (hash.indexOf("#bag=") === 0) encoded = hash.slice(5);
    else if (query.get("bag")) encoded = query.get("bag");
    if (!encoded) return;
    var shared = decodeBag(encoded);
    if (!shared.length) return;
    var items = readBag();
    shared.forEach(function (item) {
      item.page = canonicalPagePath(item.page);
      if (findIndex(items, item) === -1) items.push(item);
    });
    writeBag(items);
    refreshButtons();
    renderDrawer();
    openDrawer();
    toast("Shared gear bag loaded");
  }

  function init() {
    injectChrome();
    bindExistingButtons();
    injectProductButton();
    injectListingButtons();
    refreshButtons();
    renderDrawer();
    importSharedBag();
  }

  window.GPGearBag = {
    read: readBag,
    add: addItem,
    remove: removeItem,
    clear: clearBag,
    shareUrl: shareUrl
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
