(function () {
  var layouts = ["1", "2", "3", "4"];
  var buttons = Array.prototype.slice.call(document.querySelectorAll("[data-layout-btn]"));
  var panels = Array.prototype.slice.call(document.querySelectorAll("[data-layout]"));

  function pauseVideos() {
    Array.prototype.forEach.call(document.querySelectorAll("video"), function (video) {
      video.pause();
    });
  }

  function showLayout(id, updateHash) {
    if (layouts.indexOf(id) === -1) id = "1";
    panels.forEach(function (panel) {
      var active = panel.getAttribute("data-layout") === id;
      panel.hidden = !active;
    });
    buttons.forEach(function (button) {
      var active = button.getAttribute("data-layout-btn") === id;
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    document.body.setAttribute("data-active-layout", id);
    pauseVideos();
    if (updateHash) {
      history.replaceState(null, "", "#layout-" + id);
    }
    window.scrollTo(0, 0);
  }

  buttons.forEach(function (button) {
    button.addEventListener("click", function () {
      showLayout(button.getAttribute("data-layout-btn"), true);
    });
  });

  document.addEventListener("keydown", function (event) {
    if (event.target && /input|textarea|select/i.test(event.target.tagName)) return;
    if (layouts.indexOf(event.key) !== -1) {
      showLayout(event.key, true);
    }
  });

  var initial = (location.hash.match(/layout-([1-4])/) || [])[1] || "1";
  showLayout(initial, false);

  function bindFilters(root, chipSelector, rowSelector, emptySelector, queryInput) {
    if (!root) return;
    var chips = Array.prototype.slice.call(root.querySelectorAll(chipSelector));
    var rows = Array.prototype.slice.call(root.querySelectorAll(rowSelector));
    var empty = root.querySelector(emptySelector);
    var active = "all";

    function apply() {
      var query = queryInput ? queryInput.value.trim().toLowerCase() : "";
      var visible = 0;
      rows.forEach(function (row) {
        var sport = row.getAttribute("data-sport");
        var category = row.getAttribute("data-category");
        var haystack = (row.getAttribute("data-search") || row.textContent || "").toLowerCase();
        var matchChip = active === "all" || active === sport || active === category;
        var matchQuery = !query || haystack.indexOf(query) !== -1;
        var show = matchChip && matchQuery;
        row.hidden = !show;
        if (show) visible += 1;
      });
      if (empty) empty.classList.toggle("is-visible", visible === 0);
    }

    chips.forEach(function (chip) {
      chip.addEventListener("click", function () {
        active = chip.getAttribute("data-filter") || "all";
        chips.forEach(function (other) {
          other.setAttribute("aria-pressed", other === chip ? "true" : "false");
        });
        apply();
      });
    });

    if (queryInput) {
      queryInput.addEventListener("input", apply);
    }

    apply();
  }

  bindFilters(
    document.querySelector('[data-layout="2"]'),
    "[data-filter]",
    "[data-gear-row]",
    ".mx-empty"
  );

  bindFilters(
    document.querySelector('[data-layout="4"]'),
    "[data-filter]",
    "[data-gear-row]",
    ".sw-empty",
    document.getElementById("swiss-search")
  );
})();
