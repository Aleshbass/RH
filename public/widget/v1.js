/*!
 * Rehabify referral widget v1.0.0 — https://docs.physioaroundme.com/sdks-widgets/embed-widget
 * A patient asks for physiotherapy from your website; Rehabify's care team and Joy take it from there.
 * Uses a publishable key (pk_test_… / pk_live_…). Never put a secret sk_ key in a web page.
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || (window.RehabifyWidget && window.RehabifyWidget.version)) return;

  var VERSION = "1.0.0";
  var DEFAULT_API = "https://api.physioaroundme.com/v1";
  var PRIVACY_URL = "https://physioaroundme.com/privacy-policy";
  var PRIVACY_VERSION = "2026-09-01";
  var currentScript = document.currentScript;

  function apiBaseFor(options) {
    if (options.apiBase) return String(options.apiBase).replace(/\/$/, "");
    return DEFAULT_API;
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k) || attrs[k] === undefined || attrs[k] === null || attrs[k] === false) continue;
        if (k === "text") node.textContent = attrs[k];
        else if (k.indexOf("on") === 0) node.addEventListener(k.slice(2), attrs[k]);
        else node.setAttribute(k, attrs[k] === true ? "" : attrs[k]);
      }
    }
    (children || []).forEach(function (c) {
      if (c) node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  function css(accent, accentText) {
    return (
      ":host{all:initial;display:block;font-family:inherit;color:#0b1312}" +
      "*{box-sizing:border-box;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}" +
      ".card{background:#fff;border:1px solid rgba(11,19,18,.12);border-radius:16px;padding:20px;max-width:520px;color:#0b1312;line-height:1.45}" +
      ".head{display:flex;align-items:center;gap:10px;margin-bottom:14px}" +
      ".logo{max-height:32px;max-width:110px;object-fit:contain}" +
      "h2{font-size:18px;margin:0;font-weight:650}" +
      ".sub{font-size:13px;color:rgba(11,19,18,.7);margin:2px 0 0}" +
      ".test{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;background:#fde68a;color:#78350f;border-radius:999px;padding:2px 8px;margin-bottom:10px}" +
      ".grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}" +
      "@media (max-width:480px){.grid{grid-template-columns:1fr}}" +
      "label{display:block;font-size:13px;font-weight:600;margin-bottom:12px}" +
      "input[type=text],input[type=tel],input[type=email],select{display:block;width:100%;margin-top:5px;font-size:15px;padding:10px 12px;border:1px solid rgba(11,19,18,.2);border-radius:10px;background:#fff;color:#0b1312}" +
      "input:focus,select:focus,button:focus-visible,a:focus-visible{outline:2px solid " + accent + ";outline-offset:2px}" +
      ".opt{font-weight:400;color:rgba(11,19,18,.6)}" +
      ".consent{display:flex;gap:10px;align-items:flex-start;font-weight:400;font-size:13px}" +
      ".consent input{margin-top:3px;width:18px;height:18px;flex-shrink:0;accent-color:" + accent + "}" +
      "a{color:#0b1312}" +
      ".btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:46px;border:0;border-radius:12px;background:" + accent + ";color:" + accentText + ";font-size:15px;font-weight:650;cursor:pointer;text-decoration:none;padding:12px 16px}" +
      ".btn[disabled]{opacity:.6;cursor:wait}" +
      ".btn.secondary{background:#fff;color:#0b1312;border:1px solid rgba(11,19,18,.2);margin-top:10px}" +
      ".err{background:#fee2e2;color:#991b1b;border-radius:10px;padding:10px 12px;font-size:13px;margin-bottom:12px}" +
      ".ok{font-size:15px}.code{font-family:ui-monospace,Menlo,Consolas,monospace;font-weight:700;background:rgba(11,19,18,.06);padding:2px 6px;border-radius:6px}" +
      ".foot{font-size:11px;color:rgba(11,19,18,.55);margin-top:12px;text-align:center}" +
      ".hp{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}" +
      ".overlay{position:fixed;inset:0;background:rgba(11,19,18,.55);display:flex;align-items:flex-end;justify-content:center;z-index:2147483000;padding:0}" +
      "@media (min-width:560px){.overlay{align-items:center;padding:24px}}" +
      ".dialog{position:relative;width:100%;max-width:520px;max-height:92vh;overflow:auto;border-radius:16px 16px 0 0}" +
      "@media (min-width:560px){.dialog{border-radius:16px}}" +
      ".dialog .card{max-width:none;border:0}" +
      ".close{position:absolute;top:10px;right:10px;width:36px;height:36px;border-radius:999px;border:0;background:rgba(11,19,18,.06);font-size:20px;line-height:1;cursor:pointer;color:#0b1312}" +
      ".launch{display:inline-flex;align-items:center;justify-content:center;min-height:44px;border:0;border-radius:12px;background:" + accent + ";color:" + accentText + ";font-size:15px;font-weight:650;cursor:pointer;padding:12px 18px}"
    );
  }

  function readableText(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return "#0b1312";
    var n = parseInt(m[1], 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? "#0b1312" : "#ffffff";
  }

  function request(url, init) {
    return fetch(url, init).then(function (res) {
      return res
        .json()
        .catch(function () {
          return {};
        })
        .then(function (body) {
          if (!res.ok) {
            var e = (body && body.error) || {};
            var error = new Error(e.message || "Request failed (" + res.status + ")");
            error.status = res.status;
            error.code = e.code || "request_failed";
            error.requestId = e.request_id || res.headers.get("x-request-id");
            throw error;
          }
          return body;
        });
    });
  }

  var SETUP_CODES = { missing_publishable_key: 1, invalid_publishable_key: 1, secret_key_in_browser: 1, origin_not_allowed: 1, partner_inactive: 1, production_access_required: 1 };

  function build(options, shadow, onClose) {
    var api = apiBaseFor(options);
    var key = String(options.publishableKey || options.key || "").trim();
    var accent = /^#[0-9a-f]{6}$/i.test(options.accentColor || "") ? options.accentColor : "#00cd0f";
    var style = el("style", { text: css(accent, readableText(accent)) });
    var card = el("div", { class: "card", role: "region", "aria-label": "Request physiotherapy" });
    var live = el("div", { "aria-live": "polite" });
    shadow.appendChild(style);
    card.appendChild(live);
    var config = null;
    var prefill = options.prefill || {};
    var startedAt = Date.now();

    function fail(message, error) {
      live.innerHTML = "";
      live.appendChild(el("div", { class: "err", role: "alert", text: message }));
      if (error && options.onError) options.onError(error);
    }

    function setupProblem(error) {
      if (window.console) console.error("[Rehabify widget] " + error.code + ": " + error.message + (error.requestId ? " (request " + error.requestId + ")" : ""));
      card.innerHTML = "";
      card.appendChild(el("div", { class: "err", role: "alert", text: "This form isn't available right now. Please contact " + ((config && config.partner && config.partner.name) || "the website owner") + "." }));
      if (options.onError) options.onError(error);
    }

    function field(label, input, optional) {
      return el("label", {}, [label, optional ? el("span", { class: "opt", text: " (optional)" }) : null, input]);
    }

    function renderForm() {
      card.innerHTML = "";
      card.appendChild(live);
      var head = el("div", { class: "head" }, [
        config.partner.logo_url ? el("img", { class: "logo", src: config.partner.logo_url, alt: "" }) : null,
        el("div", {}, [el("h2", { text: options.title || "Get a physiotherapist" }), el("p", { class: "sub", text: "With " + config.partner.name + " and Rehabify Health" })]),
      ]);
      if (config.environment === "sandbox") card.appendChild(el("span", { class: "test", text: "Test mode — no one will be contacted" }));
      card.appendChild(head);

      var firstName = el("input", { type: "text", name: "first_name", autocomplete: "given-name", required: true, maxlength: "100", value: prefill.firstName });
      var lastName = el("input", { type: "text", name: "last_name", autocomplete: "family-name", maxlength: "100", value: prefill.lastName });
      var phone = el("input", { type: "tel", name: "phone", autocomplete: "tel", required: true, maxlength: "32", placeholder: "0801 234 5678", value: prefill.phone });
      var email = el("input", { type: "email", name: "email", autocomplete: "email", maxlength: "254", value: prefill.email });
      var city = el("input", { type: "text", name: "city", autocomplete: "address-level2", maxlength: "100", value: prefill.city });
      var reason = el("input", { type: "text", name: "reason", maxlength: "100", placeholder: "e.g. lower back pain, knee after surgery", value: prefill.reason });
      var modes = (config.partner.care_modes || []).map(function (m) {
        return m === "face_to_face" || m === "in_person" ? "in_person" : m;
      });
      var mode = el("select", { name: "preferred_care_mode" }, [
        el("option", { value: "patient_choice", text: "No preference" }),
        modes.indexOf("in_person") >= 0 ? el("option", { value: "in_person", text: "Home visit" }) : null,
        modes.indexOf("remote") >= 0 ? el("option", { value: "remote", text: "Video visit" }) : null,
      ]);
      var consent = el("input", { type: "checkbox", name: "consent", required: true });
      var honeypot = el("input", { type: "text", name: "website", tabindex: "-1", autocomplete: "off" });
      var submit = el("button", { type: "submit", class: "btn", text: options.submitText || "Request a call back" });

      var form = el(
        "form",
        { novalidate: true },
        [
          el("div", { class: "grid" }, [field("First name", firstName), field("Last name", lastName, true)]),
          el("div", { class: "grid" }, [field("Phone (WhatsApp)", phone), field("Email", email, true)]),
          el("div", { class: "grid" }, [field("City", city, true), field("Visit type", mode)]),
          field("What do you need help with?", reason, true),
          el("div", { class: "hp", "aria-hidden": "true" }, [el("label", {}, ["Website", honeypot])]),
          el("label", { class: "consent" }, [
            consent,
            el("span", {}, [
              "I agree that Rehabify Health may contact me about physiotherapy, and I've read the ",
              el("a", { href: PRIVACY_URL, target: "_blank", rel: "noopener", text: "privacy notice" }),
              ".",
            ]),
          ]),
          submit,
        ]
      );
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (!firstName.value.trim()) return fail("Please enter your first name."), firstName.focus();
        if (phone.value.replace(/\D/g, "").length < 10) return fail("Please enter a phone number we can reach you on, e.g. 0801 234 5678."), phone.focus();
        if (!consent.checked) return fail("Please tick the box so we can contact you."), consent.focus();
        submit.disabled = true;
        submit.textContent = "Sending…";
        live.innerHTML = "";
        var body = {
          publishable_key: key,
          patient: {
            first_name: firstName.value.trim(),
            last_name: lastName.value.trim() || undefined,
            phone: phone.value.trim(),
            email: email.value.trim() || undefined,
            city: city.value.trim() || undefined,
          },
          need: { reason: reason.value.trim() || undefined, preferred_care_mode: mode.value },
          consent: { granted: true, privacy_notice_version: config.privacy_notice_version || PRIVACY_VERSION },
          partner_reference: options.partnerReference || undefined,
          page_url: location.origin + location.pathname,
          website: honeypot.value,
          elapsed_ms: Date.now() - startedAt,
        };
        request(api + "/widget/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
          .then(function (lead) {
            renderDone(lead, firstName.value.trim());
            if (options.onSuccess) options.onSuccess(lead);
          })
          .catch(function (error) {
            submit.disabled = false;
            submit.textContent = options.submitText || "Request a call back";
            if (SETUP_CODES[error.code]) return setupProblem(error);
            fail(error.status === 429 ? "Too many tries. Please wait a few minutes and try again." : error.message, error);
          });
      });
      card.appendChild(form);
      card.appendChild(el("p", { class: "foot", text: "Powered by Rehabify Health" }));
      if (options.autoFocus !== false && options.mode === "button") firstName.focus();
    }

    function renderDone(lead, name) {
      card.innerHTML = "";
      card.appendChild(live);
      if (lead.duplicate) {
        card.appendChild(el("h2", { text: "We already have your request" }));
        card.appendChild(el("p", { class: "ok", text: "Thank you" + (name ? ", " + name : "") + ". Our care team will contact you soon." }));
      } else {
        card.appendChild(el("h2", { text: "Thank you" + (name ? ", " + name : "") }));
        card.appendChild(
          el("p", { class: "ok" }, ["Joy from Rehabify will message you on WhatsApp shortly. Your reference is ", el("span", { class: "code", text: lead.tracking_code }), "."])
        );
        if (lead.whatsapp_intake_url) card.appendChild(el("a", { class: "btn", href: lead.whatsapp_intake_url, target: "_blank", rel: "noopener", text: "Continue on WhatsApp now" }));
        if (lead.tracking_url) card.appendChild(el("a", { class: "btn secondary", href: lead.tracking_url, target: "_blank", rel: "noopener", text: "Track your request" }));
      }
      if (onClose) card.appendChild(el("button", { type: "button", class: "btn secondary", text: "Close", onclick: onClose }));
      live.setAttribute("tabindex", "-1");
    }

    card.appendChild(el("p", { class: "sub", text: "Loading…" }));
    if (!/^pk_(test|live)_[A-Za-z0-9]{24,64}$/.test(key)) {
      var e = new Error(key.indexOf("sk_") === 0 ? "That's a secret key. Never put sk_ keys in a web page: revoke it and use a pk_ key." : "Pass a publishable key (pk_test_… or pk_live_…).");
      e.code = key.indexOf("sk_") === 0 ? "secret_key_in_browser" : "invalid_publishable_key";
      setTimeout(function () {
        setupProblem(e);
      }, 0);
      return card;
    }
    request(api + "/widget/config?key=" + encodeURIComponent(key), { method: "GET" })
      .then(function (c) {
        config = c;
        renderForm();
        if (options.onReady) options.onReady({ environment: c.environment, partner: c.partner });
      })
      .catch(function (error) {
        if (SETUP_CODES[error.code]) return setupProblem(error);
        card.innerHTML = "";
        card.appendChild(el("div", { class: "err", role: "alert", text: "We couldn't load this form. Please check your connection and try again." }));
        if (options.onError) options.onError(error);
      });
    return card;
  }

  function resolveTarget(target) {
    if (!target) return null;
    return typeof target === "string" ? document.querySelector(target) : target;
  }

  function mountInline(target, options) {
    var host = resolveTarget(target);
    if (!host) throw new Error("[Rehabify widget] mount target not found");
    var holder = document.createElement("div");
    host.innerHTML = "";
    host.appendChild(holder);
    var shadow = holder.attachShadow ? holder.attachShadow({ mode: "open" }) : holder;
    shadow.appendChild(build(options, shadow, null));
    return {
      unmount: function () {
        if (holder.parentNode) holder.parentNode.removeChild(holder);
      },
    };
  }

  function open(options) {
    var previousFocus = document.activeElement;
    var holder = document.createElement("div");
    document.body.appendChild(holder);
    var shadow = holder.attachShadow ? holder.attachShadow({ mode: "open" }) : holder;
    var overflow = document.documentElement.style.overflow;
    function close() {
      document.removeEventListener("keydown", onKey, true);
      document.documentElement.style.overflow = overflow;
      if (holder.parentNode) holder.parentNode.removeChild(holder);
      if (previousFocus && previousFocus.focus) previousFocus.focus();
      if (options.onClose) options.onClose();
    }
    function onKey(e) {
      if (e.key === "Escape") close();
      if (e.key === "Tab") {
        var focusables = dialog.querySelectorAll("a[href],button:not([disabled]),input:not([tabindex='-1']),select");
        if (!focusables.length) return;
        var first = focusables[0], last = focusables[focusables.length - 1];
        var active = shadow.activeElement || document.activeElement;
        if (e.shiftKey && active === first) (e.preventDefault(), last.focus());
        else if (!e.shiftKey && active === last) (e.preventDefault(), first.focus());
      }
    }
    var dialog = el("div", { class: "dialog", role: "dialog", "aria-modal": "true", "aria-label": "Request physiotherapy" });
    var overlay = el("div", {
      class: "overlay",
      onclick: function (e) {
        if (e.target === overlay) close();
      },
    }, [dialog]);
    dialog.appendChild(el("button", { type: "button", class: "close", "aria-label": "Close", text: "×", onclick: close }));
    var opts = {};
    for (var k in options) opts[k] = options[k];
    opts.mode = "button";
    shadow.appendChild(overlay);
    dialog.appendChild(build(opts, shadow, close));
    document.documentElement.style.overflow = "hidden";
    document.addEventListener("keydown", onKey, true);
    return { close: close };
  }

  function mountButton(target, options) {
    var host = resolveTarget(target);
    if (!host) throw new Error("[Rehabify widget] mount target not found");
    var holder = document.createElement("div");
    host.innerHTML = "";
    host.appendChild(holder);
    var shadow = holder.attachShadow ? holder.attachShadow({ mode: "open" }) : holder;
    var accent = /^#[0-9a-f]{6}$/i.test(options.accentColor || "") ? options.accentColor : "#00cd0f";
    shadow.appendChild(el("style", { text: css(accent, readableText(accent)) }));
    shadow.appendChild(
      el("button", {
        type: "button",
        class: "launch",
        text: options.buttonText || "Book physiotherapy",
        onclick: function () {
          open(options);
        },
      })
    );
    return {
      open: function () {
        return open(options);
      },
      unmount: function () {
        if (holder.parentNode) holder.parentNode.removeChild(holder);
      },
    };
  }

  function mount(target, options) {
    options = options || {};
    return options.mode === "button" ? mountButton(target, options) : mountInline(target, options);
  }

  function optionsFromDataset(d) {
    return {
      publishableKey: d.rehabifyKey || d.key,
      mode: d.mode || d.rehabifyMode || "inline",
      buttonText: d.buttonText,
      submitText: d.submitText,
      title: d.title,
      partnerReference: d.reference,
      accentColor: d.color,
      apiBase: d.apiBase,
    };
  }

  function autoMount() {
    var nodes = document.querySelectorAll("[data-rehabify-widget]");
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].getAttribute("data-rehabify-mounted")) continue;
      nodes[i].setAttribute("data-rehabify-mounted", "1");
      try {
        mount(nodes[i], optionsFromDataset(nodes[i].dataset));
      } catch (err) {
        if (window.console) console.error(err);
      }
    }
    // <script src=".../v1.js" data-rehabify-key="pk_…" data-target="#el"> also works
    if (currentScript && currentScript.dataset && currentScript.dataset.rehabifyKey && currentScript.dataset.target) {
      var target = document.querySelector(currentScript.dataset.target);
      if (target && !target.getAttribute("data-rehabify-mounted")) {
        target.setAttribute("data-rehabify-mounted", "1");
        mount(target, optionsFromDataset(currentScript.dataset));
      }
    }
  }

  window.RehabifyWidget = { version: VERSION, mount: mount, open: open };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", autoMount);
  else autoMount();
})();
