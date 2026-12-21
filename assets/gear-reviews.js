(function () {
  "use strict";

  var SUPABASE_URL = "https://klduvvoelzaswqknbtww.supabase.co";
  var SUPABASE_KEY = "sb_publishable_hP95nR2CiFr7bZ8V2vnHlg_JrqLOVqN";
  var NAME_MIN = 2;
  var NAME_MAX = 60;
  var BODY_MIN = 20;
  var BODY_MAX = 2000;
  var PAGE_PATH_MAX = 255;
  var GEAR_ITEM_MAX = 200;

  function qs(root, selector) {
    return root.querySelector(selector);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function currentPagePath() {
    var path = window.location.pathname || "/";
    if (path.length > 1 && path.charAt(path.length - 1) === "/") {
      path = path.slice(0, -1);
    }
    if (path.slice(-5) !== ".html") {
      path += ".html";
    }
    return path;
  }

  function currentGearItem() {
    var heading = document.querySelector("main h1");
    var name = heading ? String(heading.textContent || "").trim() : "";
    if (!name) {
      name = String(document.title || "").split("·")[0].trim();
    }
    return name.slice(0, GEAR_ITEM_MAX);
  }

  function authHeaders() {
    return {
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + SUPABASE_KEY,
    };
  }

  function starText(rating) {
    var filled = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
    var out = "";
    var i;
    for (i = 1; i <= 5; i += 1) {
      out += i <= filled ? "★" : "☆";
    }
    return out;
  }

  function formatDate(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  function averageRating(reviews) {
    if (!reviews.length) return 0;
    var sum = 0;
    var i;
    for (i = 0; i < reviews.length; i += 1) {
      sum += Number(reviews[i].rating) || 0;
    }
    return sum / reviews.length;
  }

  function setStatus(node, message, kind) {
    node.textContent = message || "";
    node.classList.remove("is-ok", "is-error");
    if (kind) node.classList.add(kind);
  }

  function renderStars(container, rating, label) {
    container.textContent = "";
    var stars = el("span", "gear-review-stars", starText(rating));
    stars.setAttribute("aria-hidden", "true");
    var sr = el("span", "gear-reviews-sr", label);
    container.appendChild(stars);
    container.appendChild(sr);
  }

  function renderSummary(root, reviews) {
    var summary = qs(root, "[data-reviews-summary]");
    var list = qs(root, "[data-reviews-list]");
    summary.textContent = "";
    list.textContent = "";

    if (!reviews.length) {
      summary.appendChild(
        el("p", "gear-reviews-empty", "No approved reviews yet")
      );
      return;
    }

    var avg = averageRating(reviews);
    var avgLabel =
      (Math.round(avg * 10) / 10).toFixed(1) + " out of 5";
    var countLabel =
      reviews.length === 1 ? "1 review" : reviews.length + " reviews";

    var average = el("p", "gear-reviews-average", avgLabel);
    var stars = el("span", "gear-reviews-stars");
    renderStars(stars, avg, avgLabel);
    var count = el("p", "gear-reviews-count", countLabel);
    summary.appendChild(average);
    summary.appendChild(stars);
    summary.appendChild(count);

    reviews.forEach(function (review) {
      var item = el("li", "gear-review");
      var meta = el("div", "gear-review-meta");
      var name = el(
        "span",
        "gear-review-name",
        String(review.reviewer_name || "Anonymous")
      );
      var ratingWrap = el("span", "gear-review-rating");
      var ratingValue = Number(review.rating) || 0;
      renderStars(
        ratingWrap,
        ratingValue,
        ratingValue + " out of 5 stars"
      );
      var date = el(
        "time",
        "gear-review-date",
        formatDate(review.created_at)
      );
      if (review.created_at) date.setAttribute("datetime", String(review.created_at));
      var body = el("p", "gear-review-body", String(review.body || ""));
      meta.appendChild(name);
      meta.appendChild(ratingWrap);
      if (date.textContent) meta.appendChild(date);
      item.appendChild(meta);
      item.appendChild(body);
      list.appendChild(item);
    });
  }

  function loadReviews(root) {
    var pagePath = currentPagePath();
    var url =
      SUPABASE_URL +
      "/rest/v1/reviews?page_path=eq." +
      encodeURIComponent(pagePath) +
      "&status=eq.approved&order=created_at.desc&select=id,reviewer_name,rating,body,created_at";

    return fetch(url, { headers: authHeaders() })
      .then(function (response) {
        if (!response.ok) {
          throw new Error("reviews request failed");
        }
        return response.json();
      })
      .then(function (rows) {
        renderSummary(root, Array.isArray(rows) ? rows : []);
      })
      .catch(function () {
        var summary = qs(root, "[data-reviews-summary]");
        summary.textContent = "";
        summary.appendChild(
          el(
            "p",
            "gear-reviews-empty",
            "Approved reviews could not be loaded right now."
          )
        );
      });
  }

  function selectedRating(form) {
    var checked = form.querySelector('input[name="rating"]:checked');
    return checked ? Number(checked.value) : 0;
  }

  function updatePicker(form) {
    var rating = selectedRating(form);
    var stars = form.querySelectorAll(".gear-reviews-star");
    stars.forEach(function (star) {
      var value = Number(star.getAttribute("data-value"));
      star.classList.toggle("is-active", value <= rating);
    });
  }

  function updateCounter(form) {
    var body = form.querySelector("#gear-review-body");
    var counter = form.querySelector("[data-review-count]");
    var length = String(body.value || "").trim().length;
    counter.textContent = length + " / " + BODY_MAX + " characters";
    counter.classList.toggle(
      "is-invalid",
      length > 0 && (length < BODY_MIN || length > BODY_MAX)
    );
  }

  function validate(form, pagePath, gearItem) {
    var name = String(form.reviewer_name.value || "").trim();
    var body = String(form.body.value || "").trim();
    var rating = selectedRating(form);

    if (pagePath.length < 1 || pagePath.length > PAGE_PATH_MAX) {
      return "This page could not be identified for reviews.";
    }
    if (gearItem.length < 1 || gearItem.length > GEAR_ITEM_MAX) {
      return "This gear item could not be identified for reviews.";
    }
    if (rating < 1 || rating > 5 || rating !== Math.round(rating)) {
      return "Choose a star rating from 1 to 5.";
    }
    if (name.length < NAME_MIN || name.length > NAME_MAX) {
      return "Enter a name between 2 and 60 characters.";
    }
    if (body.length < BODY_MIN || body.length > BODY_MAX) {
      return "Write a review between 20 and 2000 characters.";
    }
    return "";
  }

  function buildStarPicker(formId) {
    var fieldset = el("fieldset", "gear-reviews-picker");
    var legend = document.createElement("legend");
    legend.textContent = "Your rating";
    fieldset.appendChild(legend);

    var row = el("div", "gear-reviews-picker-row");
    row.setAttribute("role", "radiogroup");
    row.setAttribute("aria-label", "Star rating from 1 to 5");

    var i;
    for (i = 1; i <= 5; i += 1) {
      var wrap = el("label", "gear-reviews-star");
      wrap.setAttribute("data-value", String(i));
      var input = document.createElement("input");
      input.type = "radio";
      input.name = "rating";
      input.value = String(i);
      input.required = true;
      input.id = formId + "-rating-" + i;
      var visual = document.createElement("span");
      visual.setAttribute("aria-hidden", "true");
      visual.textContent = "★";
      var sr = el("span", "gear-reviews-sr", i + (i === 1 ? " star" : " stars"));
      wrap.appendChild(input);
      wrap.appendChild(visual);
      wrap.appendChild(sr);
      row.appendChild(wrap);
    }

    fieldset.appendChild(row);
    return fieldset;
  }

  function buildForm(root) {
    var form = el("form", "gear-reviews-form");
    form.noValidate = true;
    form.setAttribute("aria-describedby", "gear-reviews-status");

    form.appendChild(el("h3", "", "Write a review"));
    form.appendChild(
      el(
        "p",
        "gear-reviews-help",
        "Reviews are checked before they appear. Only approved reviews are shown on this page."
      )
    );

    form.appendChild(buildStarPicker("gear-review"));

    var nameField = el("div", "gear-reviews-field");
    var nameLabel = document.createElement("label");
    nameLabel.setAttribute("for", "gear-reviewer-name");
    nameLabel.textContent = "Your name";
    var nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.id = "gear-reviewer-name";
    nameInput.name = "reviewer_name";
    nameInput.minLength = NAME_MIN;
    nameInput.maxLength = NAME_MAX;
    nameInput.autocomplete = "name";
    nameInput.required = true;
    nameField.appendChild(nameLabel);
    nameField.appendChild(nameInput);
    form.appendChild(nameField);

    var bodyField = el("div", "gear-reviews-field");
    var bodyLabel = document.createElement("label");
    bodyLabel.setAttribute("for", "gear-review-body");
    bodyLabel.textContent = "Your review";
    var bodyInput = document.createElement("textarea");
    bodyInput.id = "gear-review-body";
    bodyInput.name = "body";
    bodyInput.minLength = BODY_MIN;
    bodyInput.maxLength = BODY_MAX;
    bodyInput.required = true;
    var counter = el("p", "gear-reviews-count", "0 / " + BODY_MAX + " characters");
    counter.setAttribute("data-review-count", "");
    bodyField.appendChild(bodyLabel);
    bodyField.appendChild(bodyInput);
    bodyField.appendChild(counter);
    form.appendChild(bodyField);

    var honeypot = el("div", "gear-reviews-honeypot");
    honeypot.setAttribute("aria-hidden", "true");
    var honeypotLabel = document.createElement("label");
    honeypotLabel.setAttribute("for", "gear-review-website");
    honeypotLabel.textContent = "Website";
    var honeypotInput = document.createElement("input");
    honeypotInput.type = "text";
    honeypotInput.id = "gear-review-website";
    honeypotInput.name = "website";
    honeypotInput.tabIndex = -1;
    honeypotInput.autocomplete = "off";
    honeypot.appendChild(honeypotLabel);
    honeypot.appendChild(honeypotInput);
    form.appendChild(honeypot);

    var actions = el("div", "gear-reviews-actions");
    var button = document.createElement("button");
    button.type = "submit";
    button.textContent = "Submit review";
    var status = el("p", "gear-reviews-status");
    status.id = "gear-reviews-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    actions.appendChild(button);
    actions.appendChild(status);
    form.appendChild(actions);

    form.addEventListener("change", function () {
      updatePicker(form);
    });
    form.addEventListener("mouseover", function (event) {
      var star = event.target.closest(".gear-reviews-star");
      if (!star || !form.contains(star)) return;
      var hoverValue = Number(star.getAttribute("data-value"));
      form.querySelectorAll(".gear-reviews-star").forEach(function (node) {
        node.classList.toggle(
          "is-hover",
          Number(node.getAttribute("data-value")) <= hoverValue
        );
      });
    });
    form.addEventListener("mouseleave", function () {
      form.querySelectorAll(".gear-reviews-star").forEach(function (node) {
        node.classList.remove("is-hover");
      });
    });
    bodyInput.addEventListener("input", function () {
      updateCounter(form);
    });

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var pagePath = currentPagePath();
      var gearItem = currentGearItem();
      var submitButton = form.querySelector("button[type='submit']");

      if (String(form.website.value || "").trim()) {
        setStatus(
          status,
          "Thanks! Your review is pending moderation and will appear once approved.",
          "is-ok"
        );
        form.reset();
        updatePicker(form);
        updateCounter(form);
        return;
      }

      var error = validate(form, pagePath, gearItem);
      if (error) {
        setStatus(status, error, "is-error");
        return;
      }

      submitButton.disabled = true;
      setStatus(status, "Submitting your review…", "");

      fetch(SUPABASE_URL + "/rest/v1/reviews", {
        method: "POST",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: "Bearer " + SUPABASE_KEY,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          page_path: pagePath,
          gear_item: gearItem,
          reviewer_name: String(form.reviewer_name.value || "").trim(),
          rating: selectedRating(form),
          body: String(form.body.value || "").trim(),
        }),
      })
        .then(function (response) {
          if (response.status === 201) {
            setStatus(
              status,
              "Thanks! Your review is pending moderation and will appear once approved.",
              "is-ok"
            );
            form.reset();
            updatePicker(form);
            updateCounter(form);
            return;
          }
          if (response.status === 409) {
            setStatus(
              status,
              "This review was already submitted for this item.",
              "is-error"
            );
            return;
          }
          setStatus(
            status,
            "Your review could not be submitted. Please try again.",
            "is-error"
          );
        })
        .catch(function () {
          setStatus(
            status,
            "Your review could not be submitted. Please try again.",
            "is-error"
          );
        })
        .then(function () {
          submitButton.disabled = false;
        });
    });

    root.appendChild(form);
  }

  function mount() {
    var root = document.getElementById("gear-reviews");
    if (!root) return;

    root.textContent = "";
    var heading = el("h2", "", "User reviews");
    heading.id = "gear-reviews-heading";
    root.setAttribute("aria-labelledby", "gear-reviews-heading");
    root.appendChild(heading);
    root.appendChild(
      el(
        "p",
        "gear-reviews-help",
        "Star ratings below come from approved reviews on this directory."
      )
    );

    var summary = el("div", "gear-reviews-summary");
    summary.setAttribute("data-reviews-summary", "");
    var list = el("ul", "gear-reviews-list");
    list.setAttribute("data-reviews-list", "");
    root.appendChild(summary);
    root.appendChild(list);
    buildForm(root);
    loadReviews(root);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();
