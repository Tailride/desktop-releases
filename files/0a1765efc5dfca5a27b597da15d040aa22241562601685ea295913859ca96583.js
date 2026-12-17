(() => {
  // src/shared/suppliers/recipeAccounts.js
  var STORAGE_PREFIX = "recipeAccountChoice:";
  var MAX_SAVED_IDS = 500;
  var RecipeAccountError = class extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  };
  function resolveAccountSelection(accounts, selection, { multiple = false, defaultAll = false, defaultId } = {}) {
    if (selection === "all" || selection == null && defaultAll) return multiple ? accounts : null;
    const ids = selection == null ? defaultId ? [defaultId] : accounts.length === 1 ? [accounts[0].id] : [] : selection;
    if (!Array.isArray(ids) || !ids.length || !multiple && ids.length !== 1) return null;
    const matches = accounts.filter((account) => ids.includes(account.id));
    return matches.length === ids.length ? matches : null;
  }
  function promptAccounts(label, accounts, previous, multiple) {
    return new Promise((resolve) => {
      const host = document.createElement("div");
      const shadow = host.attachShadow({ mode: "closed" });
      const dialog = document.createElement("dialog");
      dialog.style.cssText = "background:#fff;color:#111;border:1px solid #aaa;border-radius:12px;padding:24px;width:min(420px,85vw);font:15px system-ui";
      const title = document.createElement("h2");
      title.id = "title";
      title.textContent = label;
      dialog.setAttribute("aria-labelledby", title.id);
      const field = document.createElement("fieldset");
      const legend = document.createElement("legend");
      legend.textContent = multiple ? "Choose accounts to scan" : "Choose an account to scan";
      field.append(legend);
      field.style.cssText = "max-height:45vh;overflow:auto;margin:0 0 16px";
      const rows = multiple ? [{ id: null, label: "All available accounts" }, ...accounts] : accounts;
      const inputs = rows.map((account) => {
        const row = document.createElement("label");
        row.style.cssText = "display:block;padding:5px;overflow-wrap:anywhere";
        const input = document.createElement("input");
        input.name = "account";
        input.type = multiple && account.id !== null ? "checkbox" : "radio";
        input.checked = account.id === null ? previous === "all" : Array.isArray(previous) && previous.includes(account.id);
        row.append(input, " ", account.label);
        field.append(row);
        return input;
      });
      const cancel = document.createElement("button");
      const submit = document.createElement("button");
      cancel.textContent = "Cancel";
      submit.textContent = "Continue";
      submit.style.marginInlineStart = "8px";
      const selected = () => multiple && inputs[0].checked ? "all" : rows.flatMap((account, index) => account.id !== null && inputs[index].checked ? [account.id] : []);
      const update = () => {
        submit.disabled = selected().length === 0;
      };
      inputs.forEach((input, index) => input.addEventListener("change", () => {
        if (multiple && index === 0) inputs.slice(1).forEach((item) => {
          item.checked = false;
        });
        if (multiple && index > 0) inputs[0].checked = false;
        update();
      }));
      update();
      const finish = (value) => {
        clearTimeout(timeout);
        host.remove();
        resolve(value);
      };
      cancel.addEventListener("click", (event) => {
        if (event.isTrusted) finish(null);
      });
      submit.addEventListener("click", (event) => {
        if (event.isTrusted) finish(selected());
      });
      dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        if (event.isTrusted) finish(null);
      });
      dialog.append(title, field, cancel, submit);
      shadow.append(dialog);
      document.documentElement.append(host);
      const timeout = setTimeout(() => finish(null), 12e4);
      try {
        dialog.showModal();
      } catch {
        finish(null);
      }
    });
  }
  function readSavedChoice(saved, accounts) {
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      return {
        choice: saved.choice,
        seen: Array.isArray(saved.seen) ? saved.seen.filter((id) => typeof id === "string") : []
      };
    }
    return { choice: saved, seen: saved == null ? [] : accounts.map((account) => account.id) };
  }
  async function selectRecipeAccounts({ key, label, accounts, multiple = false, defaultAll = false, defaultId, interactive }) {
    const unique = [...new Map(accounts.filter((account) => typeof account.id === "string" && account.id.trim()).map((account) => [account.id, account])).values()];
    if (!unique.length) throw new RecipeAccountError("config_missing", "No billing accounts are available.");
    const storageKey = STORAGE_PREFIX + key;
    const saved = (await chrome.storage.local.get(storageKey))[storageKey];
    const { choice: savedChoice, seen } = readSavedChoice(saved, unique);
    const defaults = { multiple, defaultAll, defaultId };
    let selection = savedChoice;
    let selected = resolveAccountSelection(unique, selection, defaults);
    const appeared = savedChoice != null && unique.some((account) => !seen.includes(account.id));
    if (interactive && (unique.length > 1 || !selected)) {
      const needed = !selected || appeared || savedChoice == null && unique.length > 1;
      const answer = await chrome.runtime.sendMessage({ action: "showRecipeAccountPicker", needed });
      if (answer?.interactive && (needed || answer.reselect)) {
        const previous = selected ? multiple && (savedChoice === "all" || savedChoice == null && defaultAll) ? "all" : selected.map((account) => account.id) : [];
        selection = await promptAccounts(label, unique, previous, multiple);
        if (selection === null) throw new RecipeAccountError("cancelled", "Account selection cancelled.");
        selected = resolveAccountSelection(unique, selection, defaults);
      }
    }
    if (!selected) throw new RecipeAccountError("config_missing", "Start a manual scan to choose available billing accounts.");
    const offered = unique.map((account) => account.id).slice(0, MAX_SAVED_IDS);
    const legacy = saved != null && (typeof saved !== "object" || Array.isArray(saved));
    const changed = legacy || selection !== savedChoice || offered.some((id) => !seen.includes(id));
    if (changed && selection != null) {
      await chrome.storage.local.set({ [storageKey]: { choice: selection, seen: offered } });
    }
    return selected;
  }
  async function selectRecipeAccountInPage(recipe, step, interactive) {
    const control = document.querySelector(step.selector);
    if (!(control instanceof HTMLSelectElement) || control.multiple || control.disabled) {
      throw new RecipeAccountError("config_missing", "The portal account list could not be opened.");
    }
    const accounts = Array.from(control.options).filter((option) => option.value && !option.disabled && !option.closest("optgroup[disabled]")).map((option) => ({ id: option.value, label: option.label }));
    const [account] = await selectRecipeAccounts({
      key: `${recipe.id}:${step.key}`,
      label: recipe.label,
      accounts,
      interactive
    });
    if (account.id === control.value) return;
    control.value = account.id;
    control.dispatchEvent(new Event("input", { bubbles: true }));
    control.dispatchEvent(new Event("change", { bubbles: true }));
  }
  async function reportRecipeAccountFailure(recipeId, error) {
    const code = error instanceof RecipeAccountError ? error.code : "scan_failed";
    await chrome.runtime.sendMessage({ action: "recipeAccountRunFailed", recipeId, code, error: error.message });
  }

  // src/shared/suppliers/importedWorkflow.ts
  var LINEAR_LIST_SCRIPTS = [`(() => {
  const section = document.querySelector('#recent-invoices')
  const receipts = Array.from(section?.querySelectorAll('a[href*="invoice.stripe.com"]') || []).map((a) => ({ url: a.href }))
  if (receipts.length === 0) throw new Error('No invoices found')
  return receipts
})()`, `(() => {
const section=document.querySelector("#recent-invoices");const receipts=Array.from(section?.querySelectorAll('a[href*="invoice.stripe.com"]')||[]).map(a=>({url:a.href}));if(receipts.length===0)throw new Error("No invoices found");return receipts
})()`].map((script) => script.replace(/\s+/g, " "));

  // src/shared/suppliers/portalBlueprints.ts
  var STRIPE_INVOICE_LINK = 'a[href*="invoice.stripe.com"]';
  var STRIPE_VIEW_MORE_LABELS = [
    "view more",
    "ver m\xE1s",
    "ver mais",
    "voir plus",
    "mehr anzeigen",
    "visualizza altro",
    "mostra altro",
    "meer weergeven",
    "poka\u017C wi\u0119cej",
    "zobrazit v\xEDce",
    "\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C",
    "\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u0438 \u0431\u0456\u043B\u044C\u0448\u0435",
    "daha fazla",
    "vis mere",
    "visa mer",
    "n\xE4yt\xE4 lis\xE4\xE4",
    "\u3055\u3089\u306B\u8868\u793A",
    "\uB354 \uBCF4\uAE30"
  ].join("|");
  var STRIPE_CURRENCY = "(?:[\u20AC\xA3$\xA5\u20BA\u20B4\u20B9\u20BD\u20A9\u0E3F]|z\u0142|K\u010D|kr|[A-Z]{3})";
  var STRIPE_AMOUNT = "\\d+(?:[.,\\s\\u00A0]\\d{3})*(?:[.,]\\d{1,2})?";
  var STRIPE_PRICE_REGEX = `${STRIPE_CURRENCY}\\s*${STRIPE_AMOUNT}|${STRIPE_AMOUNT}\\s+${STRIPE_CURRENCY}`;
  var STRIPE_PORTAL_BLUEPRINT = {
    id: "stripe-portal",
    label: "Stripe billing portal",
    note: "This is a Stripe billing portal. Tailride already knows how to read these \u2014 no recording needed.",
    // Stripe portal links are per-product, not per-visit, so the page's own
    // address is the right entry point. The field stays editable because a
    // vendor CAN hand out a per-session link, in which case the durable entry
    // point is their own "Manage billing" page.
    editableEntryUrl: true,
    entryUrlHint: 'Tailride opens this address on every run. If your vendor gives out a one-time link, use their "Manage billing" page instead.',
    extraMatches: ["https://billing.stripe.com/*", "https://*.stripe.com/*"],
    // The older portal shows invoice links on its first page; the current one
    // (December 2026) shows none there, but every portal page is served with
    // its session data in #preloaded_json, which the engine reads its invoice
    // list with (stripePortalApi.js).
    domProbe: `${STRIPE_INVOICE_LINK}, script#preloaded_json`,
    recipe: {
      rowSelector: STRIPE_INVOICE_LINK,
      downloadMode: "href",
      // Stripe's portal commits this control through the button's native
      // activation behavior; a hand-built pointer event sequence only
      // preloads anchors without updating the visible history.
      clickMode: "native",
      steps: [
        // The session page renders its history after an XHR, so the rows
        // are not in the document when the engine first looks.
        { action: "waitFor", selector: STRIPE_INVOICE_LINK, timeoutMs: 2e4 },
        // Only the most recent invoices are shown up front. The control has
        // no stable attribute, so it is matched by its label.
        {
          action: "clickWhileExists",
          selector: '[data-testid="view-more-button"]',
          text: STRIPE_VIEW_MORE_LABELS,
          maxClicks: 20,
          waitMs: 1500
        }
      ],
      fields: {
        // Each row IS the anchor: the date is its first span, and the
        // amount is picked out of the row text by currency.
        date: { selector: "span" },
        price: { regex: STRIPE_PRICE_REGEX },
        // The row itself is the anchor; without an explicit attr read the
        // generic engine only searches for a nested link and drops the row.
        link: { attr: "href" }
      }
    }
  };
  function stripePortalUrlMatch(url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return "no";
    }
    if (parsed.protocol !== "https:") return "no";
    const idInPath = /^\/p\/session\/[^/]+/.test(parsed.pathname);
    const idInQuery = parsed.pathname.replace(/\/+$/, "") === "/p/session" && !!parsed.searchParams.get("secret");
    if (!idInPath && !idInQuery) return "no";
    const host = parsed.hostname.toLowerCase();
    return host === "stripe.com" || host.endsWith(".stripe.com") ? "certain" : "likely";
  }

  // src/shared/suppliers/scanCursor.ts
  var DAY_MS = 24 * 60 * 60 * 1e3;

  // src/shared/suppliers/remoteRecipeAuth.ts
  function matchesRecipeEmptyState(documentRoot, rule) {
    try {
      const normalize = (text) => text.replace(/\s+/g, " ").trim().toLowerCase();
      const wanted = rule.text === void 0 ? void 0 : normalize(rule.text);
      return Array.from(documentRoot.querySelectorAll(rule.selector)).some((element) => wanted === void 0 || normalize(element.textContent || "").includes(wanted));
    } catch {
      return false;
    }
  }

  // src/shared/suppliers/customRecipes.ts
  var ROW_ACTION_LIMITS = {
    maxActions: 12,
    maxSelectorLength: 500,
    /**
     * Cap on the visible label a step matches on. Menu entries are rebuilt on
     * every open with fresh generated ids, so their LABEL is the only stable
     * handle — "Download invoice" survives what `#ember48` cannot. Roomy enough
     * to hold a pipe-separated set of translations for one control.
     */
    maxTextLength: 300,
    maxTimeoutMs: 3e4,
    maxWaitMs: 15e3,
    maxSleepMs: 15e3,
    /** Per-row budget for the whole sequence, so one stuck row can't hang the run. */
    maxSequenceMs: 9e4
  };
  var API_LIMITS = {
    maxUrlLength: 1e3,
    maxPathLength: 200,
    maxPathDepth: 12,
    maxRewriteLength: 300,
    maxItems: 500,
    maxPages: 20,
    maxPaginatedItems: 5e3,
    maxPageBytes: 2 * 1024 * 1024
  };
  var SHADOW_COMBINATOR = ">>>";
  function deepQueryAll(root, selector) {
    if (!selector.includes(SHADOW_COMBINATOR)) return Array.from(root.querySelectorAll(selector));
    const parts = selector.split(SHADOW_COMBINATOR).map((part) => part.trim());
    if (parts.some((part) => !part)) throw new SyntaxError(`Invalid selector: ${selector}`);
    let scopes = [root];
    let found = [];
    parts.forEach((part, index) => {
      found = [];
      for (const scope of scopes) found.push(...Array.from(scope.querySelectorAll(part)));
      if (index < parts.length - 1) scopes = found.map((el) => el.shadowRoot).filter((shadow) => Boolean(shadow));
    });
    return [...new Set(found)];
  }
  function deepQuery(root, selector) {
    return deepQueryAll(root, selector)[0] ?? null;
  }
  function vendorCodeFromLabel(label) {
    const code = (label || "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 32);
    return code || "customportal";
  }
  function normalizeActionText(value) {
    return String(value ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  }
  function actionTextMatches(elementText2, wanted) {
    if (!wanted) return true;
    const actual = normalizeActionText(elementText2);
    return wanted.split("|").map(normalizeActionText).filter(Boolean).some((candidate) => actual.includes(candidate));
  }
  function fieldSelectorList(spec, fallbackSelector) {
    const list = [];
    if (spec?.selector) list.push(spec.selector);
    if (Array.isArray(spec?.selectors)) list.push(...spec.selectors);
    if (list.length === 0 && fallbackSelector) list.push(fallbackSelector);
    return list;
  }
  function applyRewritePrefix(value, rewrite) {
    if (!rewrite || typeof value !== "string") return value;
    return value.startsWith(rewrite.from) ? rewrite.to + value.slice(rewrite.from.length) : value;
  }
  function rowPassesFilter(text, price, filter) {
    if (!filter) return true;
    const value = String(text ?? "");
    if (filter.skipIfMatches && new RegExp(filter.skipIfMatches, "i").test(value)) return false;
    if (filter.requireMatch && !new RegExp(filter.requireMatch, "i").test(value)) return false;
    if (filter.skipZeroPrice && typeof price === "number" && Number.isFinite(price) && price <= 0) return false;
    return true;
  }
  function linkResolveSelectorList(spec) {
    if (!spec) return [];
    return [spec.extractSelector, ...spec.extractSelectors || []].filter(Boolean);
  }
  function getJsonPath(obj, path) {
    if (!path) return obj;
    let current = obj;
    for (const segment of path.split(".")) {
      if (current === null || current === void 0 || typeof current !== "object") return void 0;
      current = current[segment];
    }
    return current;
  }
  function applyApiTransform(value, transform) {
    switch (transform) {
      case "epochSeconds": {
        const n = Number(value);
        if (!Number.isFinite(n) || n <= 0) return void 0;
        return new Date(n * 1e3).toISOString().slice(0, 10);
      }
      case "epochMillis": {
        const n = Number(value);
        if (!Number.isFinite(n) || n <= 0) return void 0;
        return new Date(n).toISOString().slice(0, 10);
      }
      case "isoDate": {
        const match = String(value ?? "").match(/\d{4}-\d{2}-\d{2}/);
        return match ? match[0] : void 0;
      }
      case "cents": {
        const n = Number(value);
        return Number.isFinite(n) ? n / 100 : void 0;
      }
      case "number": {
        const n = Number(value);
        return Number.isFinite(n) ? n : void 0;
      }
      default:
        return value;
    }
  }
  function readApiField(item, spec) {
    if (!spec) return void 0;
    const value = applyApiTransform(getJsonPath(item, spec.path), spec.transform);
    return typeof value === "string" ? applyRewritePrefix(value, spec.rewritePrefix) : value;
  }
  function applyFieldTransforms(text, spec) {
    let value = String(text ?? "").trim();
    if (!spec) return value;
    if (spec.stripPrefix && value.startsWith(spec.stripPrefix)) {
      value = value.slice(spec.stripPrefix.length).trim();
    }
    if (spec.regex) {
      try {
        const match = value.match(new RegExp(spec.regex));
        if (match) value = (match[1] ?? match[0]).trim();
      } catch {
      }
    }
    return value;
  }

  // src/shared/suppliers/recipeApiPages.ts
  function sameOriginPage(value, base, origin) {
    try {
      if (value.length > API_LIMITS.maxUrlLength || /[\x00-\x20\x7f\\]/.test(value)) return null;
      const url = new URL(value, base);
      if (url.protocol !== "https:" || url.origin !== origin || url.username || url.password || url.hash) return null;
      return url.href;
    } catch {
      return null;
    }
  }
  async function boundedJson(response) {
    const body = response.body?.getReader();
    if (!body) throw new Error("API response has no body");
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = "";
    try {
      while (true) {
        const { value, done } = await body.read();
        if (done) return JSON.parse(text + decoder.decode());
        bytes += value.byteLength;
        if (bytes > API_LIMITS.maxPageBytes) throw new Error("API response is too large");
        text += decoder.decode(value, { stream: true });
      }
    } finally {
      void body.cancel().catch(() => void 0);
    }
  }
  async function fetchRecipeApiPages(spec, origin, fetchPage = fetch) {
    const items = [];
    const visited = /* @__PURE__ */ new Set();
    const signal = AbortSignal.timeout(6e4);
    const maxPages = spec.pagination.maxPages ?? API_LIMITS.maxPages;
    const firstPage = sameOriginPage(spec.url, origin, origin);
    if (!firstPage) return { error: "API endpoint must be same-origin HTTPS" };
    let page = firstPage;
    const { nextUrlPath, nextCursorPath, cursorParam } = spec.pagination;
    while (visited.size < maxPages) {
      if (visited.has(page)) return { error: "API pagination cycle" };
      visited.add(page);
      let data;
      try {
        const response = await fetchPage(page, {
          credentials: "include",
          redirect: "error",
          headers: { Accept: "application/json" },
          signal
        });
        if (!response.ok) return { error: `HTTP ${response.status}`, status: response.status };
        data = await boundedJson(response);
      } catch {
        return { error: "Could not read API page as JSON" };
      }
      const pageItems = getJsonPath(data, spec.itemsPath);
      if (!Array.isArray(pageItems)) return { error: "itemsPath did not resolve to an array" };
      if (pageItems.length > API_LIMITS.maxItems || items.length + pageItems.length > API_LIMITS.maxPaginatedItems) {
        return { error: "API pagination item limit exceeded" };
      }
      items.push(...pageItems);
      const next = getJsonPath(data, nextUrlPath ?? nextCursorPath);
      if (next === null || next === "") return { items };
      if (cursorParam) {
        if (typeof next !== "string" && !(typeof next === "number" && Number.isFinite(next))) {
          return { error: "nextCursorPath must resolve to a cursor or null" };
        }
        const url = new URL(firstPage);
        url.searchParams.set(cursorParam, String(next));
        if (url.href.length > API_LIMITS.maxUrlLength) return { error: "API pagination cursor is too long" };
        page = url.href;
      } else {
        if (typeof next !== "string") return { error: "nextUrlPath must resolve to a URL or null" };
        const nextPage = sameOriginPage(next, page, origin);
        if (!nextPage) return { error: "API next page must be same-origin HTTPS" };
        page = nextPage;
      }
    }
    return { error: "API pagination page limit exceeded" };
  }

  // src/shared/suppliers/stripePortalNavigation.ts
  function isStripePortalUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.hostname === "billing.stripe.com" && !url.username && !url.password && (!url.port || url.port === "443");
    } catch {
      return false;
    }
  }

  // src/shared/suppliers/stripePortalDownload.ts
  function stripePortalFileUrl(value) {
    if (typeof value !== "string") return null;
    try {
      const url = new URL(value.replace(/\\u0026/g, "&"));
      if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
      const stripeHost = url.hostname.endsWith(".stripe.com");
      const stripeStorage = /^stripe-upload-api\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname);
      return stripeHost || stripeStorage || url.hostname === "pay.openai.com" ? url.href : null;
    } catch {
      return null;
    }
  }
  var MAX_PDF_BYTES = 25 * 1024 * 1024;

  // src/shared/suppliers/stripePortalApi.js
  var HTML_ENTITIES = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", nbsp: "\xA0" };
  function decodeHtmlEntities(text) {
    return String(text).replace(/&(#[xX][0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, (match, entity) => {
      if (entity[0] !== "#") return HTML_ENTITIES[entity.toLowerCase()] ?? match;
      const hex = entity[1] === "x" || entity[1] === "X";
      const code = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return code > 0 && code <= 1114111 ? String.fromCodePoint(code) : match;
    });
  }
  function readPortalBootstrap(root = document) {
    const el = root.getElementById?.("preloaded_json") || root.querySelector?.("#preloaded_json");
    if (!el) return null;
    let data;
    try {
      const text = (el.textContent || "").trim();
      data = JSON.parse(text.includes("&quot;") ? decodeHtmlEntities(text) : text);
    } catch {
      return null;
    }
    const sessionId = data?.portal_session_id;
    const apiKey = data?.session_api_key;
    const account = data?.merchant?.id;
    const version = data?.current_version;
    if (![sessionId, apiKey].every((value) => typeof value === "string" && value)) return null;
    if (!/^bps_[A-Za-z0-9_]+$/.test(sessionId)) return null;
    return {
      sessionId,
      apiKey,
      account: typeof account === "string" && /^acct_[A-Za-z0-9]+$/.test(account) ? account : "",
      version: typeof version === "string" && /^\d{4}-\d{2}-\d{2}(\.\w+)?$/.test(version) ? version : "",
      livemode: data.livemode !== false,
      csrf: typeof data.csrf_token === "string" ? data.csrf_token : ""
    };
  }
  var ZERO_DECIMAL = /* @__PURE__ */ new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);
  function stripeAmount(minor, currency) {
    if (typeof minor !== "number" || !Number.isFinite(minor)) return null;
    return ZERO_DECIMAL.has(String(currency || "").toUpperCase()) ? minor : minor / 100;
  }
  function isoDay(seconds) {
    return typeof seconds === "number" && seconds > 0 ? new Date(seconds * 1e3).toISOString().slice(0, 10) : null;
  }
  function hostedInvoiceUrl(value) {
    if (typeof value !== "string") return null;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.hostname === "invoice.stripe.com" && url.pathname.startsWith("/i/") ? url.href : null;
    } catch {
      return null;
    }
  }
  async function fetchPortalInvoices(boot, { fetchFn = fetch, limit = 100, maxPages = 100 } = {}) {
    const invoices = [];
    const seen = /* @__PURE__ */ new Set();
    const cursors = /* @__PURE__ */ new Set();
    let after = "";
    for (let page = 0; page < maxPages; page++) {
      const query = new URLSearchParams({ limit: String(limit) });
      if (after) query.set("starting_after", after);
      const headers = {
        Accept: "application/json",
        Authorization: `Bearer ${boot.apiKey}`,
        "Stripe-Livemode": String(boot.livemode),
        "X-Requested-With": "XMLHttpRequest"
      };
      if (boot.account) headers["Stripe-Account"] = boot.account;
      headers["Stripe-Version"] = boot.version || "2023-08-16";
      if (boot.csrf) headers["x-stripe-csrf-token"] = boot.csrf;
      const response = await fetchFn(`/v1/billing_portal/sessions/${boot.sessionId}/invoices?${query}`, {
        credentials: "include",
        headers
      });
      if (!response.ok) throw new Error(`the portal's invoice list answered ${response.status}`);
      const body = await response.json();
      const data = Array.isArray(body?.data) ? body.data : null;
      if (!data) throw new Error("the portal's invoice list is not a list");
      let added = 0;
      for (const item of data) {
        if (typeof item?.id !== "string" || seen.has(item.id)) continue;
        seen.add(item.id);
        added++;
        if (item.status === "draft" || item.status === "void") continue;
        invoices.push({
          id: item.id,
          number: typeof item.number === "string" ? item.number : null,
          date: isoDay(item.effective_at) || isoDay(item.created),
          total: typeof item.total === "number" ? item.total : null,
          currency: typeof item.currency === "string" ? item.currency : null,
          status: typeof item.status === "string" ? item.status : null,
          hostedUrl: hostedInvoiceUrl(item.hosted_invoice_url),
          pdfUrl: stripePortalFileUrl(item.invoice_pdf)
        });
      }
      if (!body.has_more) return invoices;
      const cursor = data.at(-1)?.id;
      if (!added || typeof cursor !== "string" || !cursor || cursors.has(cursor)) {
        throw new Error("Stripe invoice pagination did not advance.");
      }
      cursors.add(cursor);
      after = cursor;
    }
    console.warn(`[stripePortalApi] stopped after ${maxPages} pages (${invoices.length} invoices); older ones are not listed`);
    return invoices;
  }

  // src/shared/suppliers/autoScan.ts
  var DAY_MS2 = 24 * 60 * 60 * 1e3;

  // src/shared/suppliers/elevenlabsRecipe.ts
  var ELEVENLABS_RECIPE = {
    ...STRIPE_PORTAL_BLUEPRINT.recipe,
    slug: "elevenlabs",
    label: "ElevenLabs",
    invoices: "https://elevenlabs.io/app/subscription/invoices",
    matches: ["https://elevenlabs.io/*", "https://billing.stripe.com/*", "https://invoice.stripe.com/*"],
    faviconUrl: "https://www.google.com/s2/favicons?domain=elevenlabs.io&sz=64",
    steps: [
      { action: "openStripePortal", selector: 'button, a[role="button"]', text: "Stripe", timeoutMs: 3e4 },
      ...STRIPE_PORTAL_BLUEPRINT.recipe.steps || []
    ]
  };

  // src/shared/browser-compat.ts
  var IS_SAFARI_BUILD = false;

  // src/shared/utils_auth.ts
  var SESSION_MAX_AGE_MS = 30 * 60 * 1e3;

  // src/shared/suppliers/remoteRecipes.ts
  var REMOTE_RECIPES_MAX_AGE_MS = 12 * 60 * 60 * 1e3;

  // src/shared/utils_commons.ts
  var SCAN_START_DATE_ACTION = "getScanStartDate";
  var SCAN_START_DATE_REPLY_MS = 3e3;
  function isPortalPageContext() {
    if (typeof document === "undefined" || typeof location === "undefined") return false;
    return location.protocol === "http:" || location.protocol === "https:";
  }
  async function askRunnerForStartDate() {
    if (!isPortalPageContext()) return null;
    const sendMessage = globalThis.chrome?.runtime?.sendMessage;
    if (typeof sendMessage !== "function") return null;
    try {
      const reply = await Promise.race([
        Promise.resolve(chrome.runtime.sendMessage({ action: SCAN_START_DATE_ACTION })),
        new Promise((resolve) => setTimeout(() => resolve(void 0), SCAN_START_DATE_REPLY_MS))
      ]);
      const startDate = reply?.startDate;
      return typeof startDate === "string" ? startDate : null;
    } catch {
      return null;
    }
  }
  async function getStartDate() {
    const { startDate } = await chrome.storage.sync.get({ startDate: "" });
    const scoped = await askRunnerForStartDate();
    return scoped !== null ? scoped : startDate;
  }

  // src/shared/i18n/messages/runtime/de.json
  var de_default = {
    "banner.scanning": "\u{1F504} Tailride: {portal} wird durchsucht\u2026",
    "banner.preparing": "\u{1F504} Tailride: {portal} wird vorbereitet\u2026",
    "banner.fetching": "\u{1F504} Tailride: {portal}-Rechnungen werden abgerufen\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: Rechnungsliste von {portal} wird abgerufen\u2026",
    "banner.processing": "\u{1F504} Tailride verarbeitet Ihre {portal}-Rechnungen\u2026 Bitte schlie\xDFen Sie dieses Fenster nicht",
    "banner.processingInvoices": "Rechnungen werden verarbeitet\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: Seite {page} wird durchsucht\u2026 ({count} Rechnung gefunden)",
    "banner.scanningPage_other": "\u{1F504} Tailride: Seite {page} wird durchsucht\u2026 ({count} Rechnungen gefunden)",
    "banner.readingPage": "\u{1F504} Tailride: {portal}-Seite {page}/{total} wird gelesen\u2026",
    "banner.entries_one": "\u{1F504} Tailride: {count} {portal}-Eintrag gefunden. Wird verarbeitet\u2026",
    "banner.entries_other": "\u{1F504} Tailride: {count} {portal}-Eintr\xE4ge gefunden. Werden verarbeitet\u2026",
    "banner.processingItem": "\u{1F504} Tailride: {current}/{total} wird verarbeitet\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: Rechnung {current}/{total} wird heruntergeladen\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: Beleg {current}/{total} wird heruntergeladen\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: {current}/{total} {portal}-Rechnungen heruntergeladen\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: {count} {portal}-Rechnung wird heruntergeladen\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: {count} {portal}-Rechnungen werden heruntergeladen\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: Rechnung {current}/{total} wird ge\xF6ffnet\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: {portal}-Rechnung {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: {count} {portal}-Rechnungsseite wird ge\xF6ffnet\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: {count} {portal}-Rechnungsseiten werden ge\xF6ffnet\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: {portal}-Rechnung {current}/{total} wird abgerufen\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: Rechnungs-PDF {count} erfasst\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: {count} {portal}-Rechnungsseite wird erfasst\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: {count} {portal}-Rechnungsseiten werden erfasst\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnung wird auf der Seite erfasst\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnungen werden auf der Seite erfasst\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: {portal}-Rechnungen werden erfasst (bis zu {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: {count} Rechnung erfasst\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: {count} Rechnungen erfasst\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnung wird hochgeladen\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnungen werden hochgeladen\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnung wird zum Upload gesendet\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnungen werden zum Upload gesendet\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: Warten auf die Daten des erzeugten PDFs\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: Browser-Downloads werden f\xFCr den Upload beobachtet\u2026",
    "banner.foundSending_one": "\u2705 Tailride: {count} {portal}-Rechnung gefunden. Wird zum Download gesendet.",
    "banner.foundSending_other": "\u2705 Tailride: {count} {portal}-Rechnungen gefunden. Werden zum Download gesendet.",
    "banner.sendingForDownload_one": "\u2705 Tailride: {count} {portal}-Rechnung zum Download gesendet.",
    "banner.sendingForDownload_other": "\u2705 Tailride: {count} {portal}-Rechnungen zum Download gesendet.",
    "banner.startedDownloads_one": "\u2705 Tailride: {count} Download einer {portal}-Rechnung gestartet.",
    "banner.startedDownloads_other": "\u2705 Tailride: {count} Downloads von {portal}-Rechnungen gestartet.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: {current}/{total} Downloads von {portal}-Rechnungen gestartet.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: {count} neue {portal}-Rechnung heruntergeladen.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: {count} neue {portal}-Rechnungen heruntergeladen.",
    "banner.processedInvoices_one": "\u2705 Tailride: {count} {portal}-Rechnung verarbeitet.",
    "banner.processedInvoices_other": "\u2705 Tailride: {count} {portal}-Rechnungen verarbeitet.",
    "banner.processedItems_one": "\u2705 Tailride: {count} {portal}-Eintrag verarbeitet. Rechnungen zum Download gesendet.",
    "banner.processedItems_other": "\u2705 Tailride: {count} {portal}-Eintr\xE4ge verarbeitet. Rechnungen zum Download gesendet.",
    "banner.allProcessed": "\u2705 Tailride: Alle Rechnungen wurden erfolgreich verarbeitet!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 letzte Seite erreicht.",
    "banner.none": "\u2705 Tailride: Keine neuen {portal}-Rechnungen gefunden.",
    "banner.noneFound": "\u2705 Tailride: Keine Rechnungen auf {portal} gefunden.",
    "banner.nonePeriod": "\u2705 Tailride: Keine neuen Rechnungen im gew\xE4hlten Zeitraum.",
    "banner.noneStartDate": "\u2705 Tailride: Keine Rechnung entspricht Ihrem Startdatum.",
    "banner.noPeriods": "\u274C Tailride: Auf dieser Seite wurden keine Abrechnungszeitr\xE4ume gefunden.",
    "banner.tableNotFound": "\u274C Tailride: Die {portal}-Transaktionstabelle wurde nicht gefunden.",
    "banner.loginRequired": "\u{1F510} Tailride: Bitte melden Sie sich bei {portal} an und starten Sie erneut.",
    "banner.couldNotFetch": "\u274C Tailride: {portal}-Rechnungen konnten nicht abgerufen werden.",
    "banner.error": "\u274C Tailride: Fehler beim Verarbeiten der {portal}-Rechnungen.",
    "banner.errorPortal": "\u274C Tailride: Fehler beim Verarbeiten dieses Portals.",
    "banner.captureFailed": "\u274C {portal}: Tailride konnte die heruntergeladenen PDFs nicht f\xFCr den Upload erfassen. Der Tab bleibt zur Fehlersuche ge\xF6ffnet.",
    "banner.captureEmpty": "\u274C {portal}: Tailride hat keine PDF-Daten zum Hochladen erfasst. Der Tab bleibt zur Fehlersuche ge\xF6ffnet.",
    "banner.errorConsole": "\u274C Tailride: {portal}-Rechnungen konnten nicht verarbeitet werden (siehe Konsole).",
    "banner.failedRetry": "\u274C Tailride: Verarbeitung der {portal}-Rechnungen fehlgeschlagen. Bitte erneut versuchen.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: {count} {portal}-Rechnung konnte in Safari nicht erfasst werden.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: {count} {portal}-Rechnungen konnten in Safari nicht erfasst werden.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: {count} {portal}-Rechnung konnte nicht heruntergeladen werden.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: {count} {portal}-Rechnungen konnten nicht heruntergeladen werden.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: Die {portal}-Zeilen enthalten keinen Detaillink zum \xD6ffnen.",
    "banner.foundOnPage_one": "\u2705 Tailride: {count} {portal}-Rechnung auf Seite {page} gefunden.",
    "banner.foundOnPage_other": "\u2705 Tailride: {count} {portal}-Rechnungen auf Seite {page} gefunden.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 Startdatum erreicht.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} antwortet nicht mehr. Der Rest wird beim n\xE4chsten Durchsuchen abgerufen.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 Suche nach weiteren Rechnungen\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 Seite {page} wird geladen\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: {portal}-Transaktionsverlauf wird geladen\u2026",
    "banner.processingShort": "\u{1F504} Tailride: {portal}-Rechnungen werden verarbeitet\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: Zeitraum {current}/{total} wird verarbeitet\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: {count} verkn\xFCpfte {portal}-Rechnung wird zum Upload gesendet\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: {count} verkn\xFCpfte {portal}-Rechnungen werden zum Upload gesendet\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: {count} verkn\xFCpfte {portal}-Rechnung wird auf der Seite erfasst\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: {count} verkn\xFCpfte {portal}-Rechnungen werden auf der Seite erfasst\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F {count} Rechnung wird hochgeladen\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F {count} Rechnungen werden hochgeladen\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F {current}/{total} werden hochgeladen\u2026",
    "banner.rateLimited": "\u23F3 Ratenbegrenzung, 60 s Wartezeit\u2026",
    "banner.uploadedCount": "\u2705 {current}/{total} hochgeladen",
    "banner.uploadFailedFor": "\u274C Upload von {key} fehlgeschlagen",
    "banner.failedFor": "\u274C Fehlgeschlagen f\xFCr {key}",
    "banner.finishedUploading": "\u2705 Upload abgeschlossen: {current}/{total}",
    "progress.label.processedOnPage": "Auf der Seite verarbeitet",
    "progress.label.remaining": "Verbleibend",
    "progress.stage.processingPage": "Seite wird verarbeitet",
    "progress.stage.preparingPage": "Rechnungen der Seite werden vorbereitet",
    "progress.stage.checkingInvoice": "Rechnung wird gepr\xFCft",
    "progress.stage.skippedMissingUrl": "\xDCbersprungen (URL fehlt)",
    "progress.stage.skippedBeforeStartDate": "\xDCbersprungen (vor dem Startdatum)",
    "progress.stage.alreadyProcessed": "Bereits verarbeitet (im Cache)",
    "progress.stage.downloadingDocument": "Dokument wird heruntergeladen",
    "progress.stage.rateLimited": "Ratenbegrenzung, 60 s Wartezeit",
    "progress.stage.uploading": "Upload zu Tailride",
    "progress.stage.uploaded": "Hochgeladen",
    "progress.stage.uploadFailed": "Upload fehlgeschlagen ({key})",
    "progress.stage.failed": "Fehlgeschlagen ({key})",
    "progress.stage.pageDone": "Seite fertig ({recent}/{eligible} hochgeladen)",
    "progress.stage.loadingNextPage": "N\xE4chste Seite wird geladen",
    "progress.stage.switchingYear_one": "Wechsel zu Jahr {year} (noch {count} Jahr)",
    "progress.stage.switchingYear_other": "Wechsel zu Jahr {year} (noch {count} Jahre)",
    "notify.autoScan.title": "Tailride-Autosuche",
    "notify.autoScan.fetched_one": "{count} neue Rechnung abgerufen.",
    "notify.autoScan.fetched_other": "{count} neue Rechnungen abgerufen.",
    "notify.autoScan.none": "Keine neuen Rechnungen gefunden.",
    "notify.autoScan.attention": "Erfordert Aufmerksamkeit: {portals}.",
    "notify.meta.configMissing": "Bitte hinterlegen Sie Meta-Business-ID und Werbekonto-ID oder f\xFCgen Sie Konten in den Einstellungen hinzu.",
    "teach.title": "Tailride \xB7 Portal beibringen",
    "teach.cancel": "Abbrechen",
    "teach.drag": "Zum Verschieben ziehen",
    "teach.intro": "Klicken Sie auf eine Schaltfl\xE4che und danach auf das passende Element auf der Seite.",
    "teach.defaultName": "Eigenes Portal",
    "teach.namePrompt": "Portalname",
    "teach.namePlaceholder": "Portalname (z. B. Mein Versorger)",
    "teach.foreground": "Ben\xF6tigt einen sichtbaren Tab (geplante Suchen bringen ihn in den Vordergrund)",
    "teach.foregroundTitle": "Der Browser rendert unsichtbare Tabs nicht. Ein Portal, das seine Rechnungsliste nur auf dem Bildschirm aufbaut, liefert bei einer Suche im Hintergrund daher nichts.",
    "teach.repairTitle": "Tailride \xB7 Rezept reparieren",
    "teach.repairIntro": "Pr\xFCfen Sie die Rechnungszeilen, das Datum und den Downloadlink vor dem Speichern.",
    "teach.findWithAi": "\u2728 Mit KI finden",
    "teach.save": "Speichern",
    "teach.saveAndRun": "Speichern und ausf\xFChren",
    "teach.clear": "L\xF6schen",
    "teach.clearStep": "{step} l\xF6schen",
    "teach.matched_one": "{count} Zeile gefunden",
    "teach.matched_other": "{count} Zeilen gefunden",
    "teach.step.row": "1. Rechnungszeilen",
    "teach.step.date": "2. Datum (in einer Zeile)",
    "teach.step.price": "3. Betrag (optional)",
    "teach.step.link": "4. Download-Link",
    "teach.step.id": "Rechnungs- / Bestellnummer",
    "teach.step.idHint": "W\xE4hlen Sie die Rechnungs- oder Bestellnummer, damit sp\xE4tere L\xE4ufe bereits heruntergeladene Rechnungen wiedererkennen.",
    "teach.step.filter": "Zu pr\xFCfende Statuszelle",
    "teach.step.skipPlaceholder": "Zeilen \xFCberspringen, die \u2026 enthalten (z. B. uneinbringlich, storniert)",
    "teach.step.skipHint": "W\xF6rter durch Komma getrennt. Lassen Sie die Zelle leer, um die ganze Zeile zu durchsuchen.",
    "teach.step.skipZero": "Zeilen mit Betrag null \xFCberspringen",
    "teach.step.pointerClicks": "Diese Website ignoriert normale Klicks",
    "teach.step.pointerClicksTitle": "Manche Websites (React-/Radix-Men\xFCs) ignorieren gew\xF6hnliche Klicks und reagieren nur auf eine vollst\xE4ndige Maustastenfolge.",
    "teach.step.more": "Weitere Optionen",
    "teach.pagination.title": "5. Seitennavigation",
    "teach.pagination.type.next": "Weiter-Schaltfl\xE4che",
    "teach.pagination.type.select": "Monats-Dropdown",
    "teach.pagination.type.items": "Monatsliste (Links)",
    "teach.pagination.type.menu": "Monats-Pop-up-Men\xFC",
    "teach.pagination.pick.next": "5. N\xE4chste Seite (optional)",
    "teach.pagination.pick.select": "5. Dropdown ausw\xE4hlen",
    "teach.pagination.pick.items": "5. Monatslink ausw\xE4hlen",
    "teach.pagination.pick.menu": "5b. Monat im Men\xFC ausw\xE4hlen",
    "teach.pagination.pick.menuOpen": "5a. Men\xFCschaltfl\xE4che ausw\xE4hlen",
    "teach.pagination.hint.next": "Klicken Sie auf die Schaltfl\xE4che \u201EWeiter\u201C / \u201EMehr laden\u201C (optional).",
    "teach.pagination.hint.select": "Klicken Sie auf das Monats-/Zeitraum-Dropdown \u2014 Tailride geht jede Option durch.",
    "teach.pagination.hint.items": "Klicken Sie auf einen Monats-/Zeitraumlink \u2014 Tailride klickt sie alle durch.",
    "teach.pagination.hint.menu": "W\xE4hlen Sie die Men\xFCschaltfl\xE4che, dr\xFCcken Sie dann 5b, \xF6ffnen Sie das Men\xFC auf der Seite \u2014 Klicks darauf funktionieren weiterhin \u2014 und klicken Sie auf einen Monat darin.",
    "teach.sequence.title": "Download in mehreren Schritten",
    "teach.sequence.record": "\u25CF Aufzeichnen",
    "teach.sequence.reRecord": "Neu aufzeichnen",
    "teach.sequence.stop": "\u25A0 Stopp",
    "teach.sequence.removeStep": "Diesen Schritt entfernen",
    "teach.sequence.recordingHint": "Laden Sie EINE Rechnung so herunter, wie Sie es sonst tun \u2014 Men\xFC \xF6ffnen, auf Herunterladen klicken. Jeder Klick wird mitgeschrieben. Dr\xFCcken Sie Stopp, sobald die Datei da ist.",
    "teach.sequence.hint": "Nur n\xF6tig, wenn eine Rechnung mehrere Klicks braucht (ein Men\xFC oder eine Detailseite). Andernfalls k\xF6nnen Sie das hier \xFCberspringen.",
    "teach.sequence.detailTab": "Diese Rechnung \xF6ffnet eine eigene Seite. Tailride \xF6ffnet jede Rechnung in einem Hintergrund-Tab, sodass Ihre Liste nie verlassen wird.",
    "teach.sequence.sameRowWarning": "\u26A0 Kein Schritt findet innerhalb einer Rechnungszeile statt, also w\xFCrde jede Zeile dieselbe Rechnung herunterladen. Zeichnen Sie erneut auf und beginnen Sie mit einem Klick innerhalb einer der Zeilen.",
    "teach.action.click": "Klick ({where}) {what}",
    "teach.action.waitFor": "Warten auf ({where}) {what}",
    "teach.action.sleep": "{ms} ms warten",
    "teach.action.back": "Zur\xFCck zur Liste",
    "teach.scope.page": "Seite",
    "teach.scope.row": "Zeile",
    "teach.blueprint.detected": "\u2728 {portal} erkannt",
    "teach.blueprint.apply": "Integrierte Einrichtung verwenden",
    "teach.blueprint.applied": "\u2705 Integrierte {portal}-Einrichtung wird verwendet",
    "teach.blueprint.entryUrlLabel": "Portaladresse, die bei jedem Lauf ge\xF6ffnet wird",
    "teach.blueprint.entryUrlPlaceholder": "https://anbieter.beispiel/abrechnung",
    "teach.blueprint.manual": "Stattdessen manuell einrichten",
    "teach.blueprint.note.stripe": "Dies ist ein Stripe-Abrechnungsportal. Tailride kann diese bereits auslesen \u2014 eine Aufzeichnung ist nicht n\xF6tig.",
    "teach.blueprint.entryUrlHint.stripe": "Tailride \xF6ffnet diese Adresse bei jedem Lauf. Falls Ihr Anbieter einen Einmal-Link ausgibt, verwenden Sie stattdessen dessen Seite \u201EAbrechnung verwalten\u201C.",
    "teach.blueprint.label.stripe": "Stripe-Abrechnungsportal",
    "teach.status.blueprintApplied": "Integrierte {portal}-Einrichtung wird verwendet. Vergeben Sie einen Namen und speichern Sie.",
    "teach.status.pickRowsFirst": "W\xE4hlen Sie zuerst die Rechnungszeilen aus.",
    "teach.status.pickInsideRow": "Das liegt au\xDFerhalb der Rechnungszeilen. Klicken Sie in eine der markierten Zeilen.",
    "teach.status.clickElement": "Klicken Sie nun auf das Element auf der Seite\u2026",
    "teach.status.openMenu": "\xD6ffnen Sie nun das Men\xFC auf der Seite (dieser Klick funktioniert weiterhin) und klicken Sie darin auf einen Monat\u2026",
    "teach.status.selectionCleared": "Auswahl gel\xF6scht.",
    "teach.status.paginationChanged": "Art der Seitennavigation ge\xE4ndert.",
    "teach.status.manualSetup": "Richten Sie dieses Portal von Hand ein.",
    "teach.status.matchedControls_one": "{count} Monats-/Zeitraumelement gefunden.",
    "teach.status.matchedControls_other": "{count} Monats-/Zeitraumelemente gefunden.",
    "teach.status.recording": "Aufzeichnung l\xE4uft \u2014 laden Sie jetzt EINE Rechnung so herunter, wie Sie es sonst tun.",
    "teach.status.recorded_one": "{count} Schritt aufgezeichnet{anchor}. Klicken Sie auf Stopp, sobald die Rechnung heruntergeladen ist.",
    "teach.status.recorded_other": "{count} Schritte aufgezeichnet{anchor}. Klicken Sie auf Stopp, sobald die Rechnung heruntergeladen ist.",
    "teach.status.recordedAnchor": " (Zeile {row})",
    "teach.status.recordedStopped_one": "{count} Schritt aufgezeichnet.",
    "teach.status.recordedStopped_other": "{count} Schritte aufgezeichnet.",
    "teach.status.stepLimit": "Schrittgrenze erreicht ({limit}). Aufzeichnung gestoppt.",
    "teach.status.backOnList": "Zur\xFCck auf der Rechnungsliste \u2014 dr\xFCcken Sie Stopp, um die Aufzeichnung zu beenden.",
    "teach.status.stillOnInvoicePage": "Aufzeichnung l\xE4uft weiter auf der Rechnungsseite \u2014 laden Sie die Rechnung herunter und gehen Sie dann zur\xFCck.",
    "teach.status.stillRecordingHistory": "Verlaufsnavigation erkannt \u2014 die Aufzeichnung l\xE4uft weiter.",
    "teach.status.stillOnInvoicePageResume": "Aufzeichnung l\xE4uft weiter auf der Rechnungsseite \u2014 klicken Sie auf Herunterladen und dann auf Stopp.",
    "teach.status.stillRecordingResume": "Aufzeichnung l\xE4uft weiter \u2014 dr\xFCcken Sie Stopp, sobald die Rechnung heruntergeladen ist.",
    "teach.status.aiAsking": "\u2728 Die KI sucht nach Rechnungen\u2026",
    "teach.status.aiAskingRaw": "\u2728 KI-Anfrage mit dem unbearbeiteten Seiten-HTML\u2026",
    "teach.status.aiError": "KI-Fehler: {error}",
    "teach.status.aiNoResponse": "keine Antwort",
    "teach.status.aiProposed_one": "Die KI hat Selektoren vorgeschlagen. {count} Zeile gefunden \u2014 bitte pr\xFCfen.{filterNote}",
    "teach.status.aiProposed_other": "Die KI hat Selektoren vorgeschlagen. {count} Zeilen gefunden \u2014 bitte pr\xFCfen.{filterNote}",
    "teach.status.aiFilterNote": " Die KI hat au\xDFerdem eine Ausschlussregel vorgeschlagen \u2014 pr\xFCfen Sie \u201EWeitere Optionen\u201C.",
    "teach.status.aiNothing": "Die KI konnte auf dieser Seite keine Rechnungen erkennen.",
    "teach.status.nameRequired": "Bitte geben Sie einen Namen f\xFCr dieses Portal ein.",
    "teach.status.rowsRequired": "Bitte w\xE4hlen Sie zuerst die Rechnungszeilen aus.",
    "teach.status.saved": "\u2705 Gespeichert!",
    "teach.status.saveFailed": "Speichern fehlgeschlagen: {error}",
    "teach.validate.stopRecording": "Beenden Sie zuerst die Aufzeichnung der Download-Schritte.",
    "teach.validate.entryUrl": "Geben Sie die Webadresse ein, die Tailride \xF6ffnen soll, um Ihre Rechnungen zu erreichen.",
    "teach.validate.detailLink": "W\xE4hlen Sie vor dem Speichern den Link aus, der die Rechnungsseite \xF6ffnet (Schritt 4).",
    "teach.validate.sameRow": "Keiner der aufgezeichneten Schritte findet innerhalb einer Rechnungszeile statt, also w\xFCrde jede Zeile dieselbe Rechnung herunterladen. Zeichnen Sie erneut auf und beginnen Sie mit einem Klick innerhalb einer der Zeilen.",
    "teach.validate.rowSelectorInvalid": "Der Selektor f\xFCr Rechnungszeilen ist ung\xFCltig.",
    "teach.validate.rowSelectorNoMatch": "Der Selektor f\xFCr Rechnungszeilen trifft auf dieser Seite auf nichts zu.",
    "teach.validate.selectorNoMatch": "Der Selektor \u201E{field}\u201C trifft in keiner Rechnungszeile zu.",
    "teach.validate.selectorInvalid": "Der Selektor \u201E{field}\u201C ist ung\xFCltig.",
    "teach.field.date": "Datum",
    "teach.field.amount": "Betrag",
    "teach.field.link": "Download-Link",
    "progress.stage.federatedBlocked": "Google meldet sich in Apps nicht an \u2013 nutzen Sie stattdessen die Anmeldung per E-Mail oder Passwort."
  };

  // src/shared/i18n/messages/runtime/en.json
  var en_default = {
    "banner.scanning": "\u{1F504} Tailride: Scanning {portal}\u2026",
    "banner.preparing": "\u{1F504} Tailride: Preparing {portal}\u2026",
    "banner.fetching": "\u{1F504} Tailride: Fetching {portal} invoices\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: Fetching the invoice list from {portal}\u2026",
    "banner.processing": "\u{1F504} Tailride is processing your {portal} invoices\u2026 Please do not close this window",
    "banner.processingInvoices": "Processing invoices\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: Scanning page {page}\u2026 ({count} invoice found)",
    "banner.scanningPage_other": "\u{1F504} Tailride: Scanning page {page}\u2026 ({count} invoices found)",
    "banner.readingPage": "\u{1F504} Tailride: Reading {portal} page {page}/{total}\u2026",
    "banner.entries_one": "\u{1F504} Tailride: Found {count} {portal} entry. Processing\u2026",
    "banner.entries_other": "\u{1F504} Tailride: Found {count} {portal} entries. Processing\u2026",
    "banner.processingItem": "\u{1F504} Tailride: Processing {current}/{total}\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: Downloading invoice {current}/{total}\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: Downloading receipt {current}/{total}\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: Downloaded {current}/{total} {portal} invoices\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: Downloading {count} {portal} invoice\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: Downloading {count} {portal} invoices\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: Opening invoice {current}/{total}\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: {portal} invoice {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: Opening {count} {portal} invoice page\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: Opening {count} {portal} invoice pages\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: Fetching {portal} invoice {current}/{total}\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: Captured invoice PDF {count}\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: Capturing {count} {portal} invoice page\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: Capturing {count} {portal} invoice pages\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: Capturing {count} {portal} invoice in the page\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: Capturing {count} {portal} invoices in the page\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: Capturing {portal} invoices (up to {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: Captured {count} invoice\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: Captured {count} invoices\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: Uploading {count} {portal} invoice\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: Uploading {count} {portal} invoices\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: Sending {count} {portal} invoice for upload\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: Sending {count} {portal} invoices for upload\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: Waiting for the generated PDF data\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: Watching browser downloads for upload\u2026",
    "banner.foundSending_one": "\u2705 Tailride: Found {count} {portal} invoice. Sending for download.",
    "banner.foundSending_other": "\u2705 Tailride: Found {count} {portal} invoices. Sending for download.",
    "banner.sendingForDownload_one": "\u2705 Tailride: Sending {count} {portal} invoice for download.",
    "banner.sendingForDownload_other": "\u2705 Tailride: Sending {count} {portal} invoices for download.",
    "banner.startedDownloads_one": "\u2705 Tailride: Started {count} {portal} invoice download.",
    "banner.startedDownloads_other": "\u2705 Tailride: Started {count} {portal} invoice downloads.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: Started {current}/{total} {portal} invoice downloads.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: Downloaded {count} new {portal} invoice.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: Downloaded {count} new {portal} invoices.",
    "banner.processedInvoices_one": "\u2705 Tailride: Processed {count} {portal} invoice.",
    "banner.processedInvoices_other": "\u2705 Tailride: Processed {count} {portal} invoices.",
    "banner.processedItems_one": "\u2705 Tailride: Processed {count} {portal} item. Invoices sent for download.",
    "banner.processedItems_other": "\u2705 Tailride: Processed {count} {portal} items. Invoices sent for download.",
    "banner.allProcessed": "\u2705 Tailride: All invoices processed successfully!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 reached the last page.",
    "banner.none": "\u2705 Tailride: No new {portal} invoices found.",
    "banner.noneFound": "\u2705 Tailride: No invoices found on {portal}.",
    "banner.nonePeriod": "\u2705 Tailride: No new invoices found for the selected period.",
    "banner.noneStartDate": "\u2705 Tailride: No invoices matched your start date.",
    "banner.noPeriods": "\u274C Tailride: No billing periods found on this page.",
    "banner.tableNotFound": "\u274C Tailride: The {portal} transactions table was not found.",
    "banner.loginRequired": "\u{1F510} Tailride: Please log in to {portal}, then run again.",
    "banner.couldNotFetch": "\u274C Tailride: Could not fetch {portal} invoices.",
    "banner.error": "\u274C Tailride: Error processing {portal} invoices.",
    "banner.errorPortal": "\u274C Tailride: Error processing this portal.",
    "banner.captureFailed": "\u274C {portal}: Tailride could not capture the downloaded PDFs for upload. The tab is left open for debugging.",
    "banner.captureEmpty": "\u274C {portal}: Tailride captured no PDF data to upload. The tab is left open for debugging.",
    "banner.errorConsole": "\u274C Tailride: Failed to process {portal} invoices (see console).",
    "banner.failedRetry": "\u274C Tailride: Failed to process {portal} invoices. Please retry.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: {count} {portal} invoice could not be captured in Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: {count} {portal} invoices could not be captured in Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: {count} {portal} invoice could not be downloaded.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: {count} {portal} invoices could not be downloaded.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: {portal} rows have no detail link to open.",
    "banner.foundOnPage_one": "\u2705 Tailride: Found {count} {portal} invoice on page {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride: Found {count} {portal} invoices on page {page}.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 reached the start date.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} stopped responding. The rest will be collected on the next scan.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 checking for more invoices\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 loading page {page}\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: Loading the {portal} transaction history\u2026",
    "banner.processingShort": "\u{1F504} Tailride: Processing {portal} invoices\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: Processing period {current}/{total}\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: Sending {count} linked {portal} invoice for upload\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: Sending {count} linked {portal} invoices for upload\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: Capturing {count} linked {portal} invoice in the page\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: Capturing {count} linked {portal} invoices in the page\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F Uploading {count} invoice\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F Uploading {count} invoices\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F Uploading {current}/{total}\u2026",
    "banner.rateLimited": "\u23F3 Rate limited, waiting 60 s\u2026",
    "banner.uploadedCount": "\u2705 Uploaded {current}/{total}",
    "banner.uploadFailedFor": "\u274C Upload failed for {key}",
    "banner.failedFor": "\u274C Failed for {key}",
    "banner.finishedUploading": "\u2705 Finished uploading {current}/{total}",
    "progress.label.processedOnPage": "Processed on page",
    "progress.label.remaining": "Remaining",
    "progress.stage.processingPage": "Processing page",
    "progress.stage.preparingPage": "Preparing page invoices",
    "progress.stage.checkingInvoice": "Checking invoice",
    "progress.stage.skippedMissingUrl": "Skipped (missing URL)",
    "progress.stage.skippedBeforeStartDate": "Skipped (before start date)",
    "progress.stage.alreadyProcessed": "Already processed (cached)",
    "progress.stage.downloadingDocument": "Downloading document",
    "progress.stage.rateLimited": "Rate limited, waiting 60s",
    "progress.stage.uploading": "Uploading to Tailride",
    "progress.stage.uploaded": "Uploaded",
    "progress.stage.uploadFailed": "Upload failed ({key})",
    "progress.stage.failed": "Failed ({key})",
    "progress.stage.pageDone": "Page done (uploaded {recent}/{eligible})",
    "progress.stage.loadingNextPage": "Loading next page",
    "progress.stage.switchingYear_one": "Switching to year {year} ({count} year remaining)",
    "progress.stage.switchingYear_other": "Switching to year {year} ({count} years remaining)",
    "notify.autoScan.title": "Tailride auto-scan",
    "notify.autoScan.fetched_one": "Fetched {count} new invoice.",
    "notify.autoScan.fetched_other": "Fetched {count} new invoices.",
    "notify.autoScan.none": "No new invoices found.",
    "notify.autoScan.attention": "Needs attention: {portals}.",
    "notify.meta.configMissing": "Please configure Meta Business ID and Ad Account ID, or add accounts in Settings.",
    "teach.title": "Tailride \xB7 Teach a portal",
    "teach.cancel": "Cancel",
    "teach.drag": "Drag to move",
    "teach.intro": "Click each button, then click the matching element on the page.",
    "teach.defaultName": "Custom portal",
    "teach.namePrompt": "Portal name",
    "teach.namePlaceholder": "Portal name (e.g. My Utility)",
    "teach.foreground": "Needs a visible tab (scheduled scans will focus it)",
    "teach.foregroundTitle": "The browser does not render tabs that are not visible, so a portal that only builds its invoice list on screen finds nothing when scanned in the background.",
    "teach.repairTitle": "Tailride \xB7 Repair a recipe",
    "teach.repairIntro": "Review the invoice rows, date and download link before saving the repair.",
    "teach.findWithAi": "\u2728 Find with AI",
    "teach.save": "Save",
    "teach.saveAndRun": "Save & Run",
    "teach.clear": "Clear",
    "teach.clearStep": "Clear {step}",
    "teach.matched_one": "Matched {count} row",
    "teach.matched_other": "Matched {count} rows",
    "teach.step.row": "1. Invoice rows",
    "teach.step.date": "2. Date (in a row)",
    "teach.step.price": "3. Amount (optional)",
    "teach.step.link": "4. Download link",
    "teach.step.id": "Invoice / order number",
    "teach.step.idHint": "Pick the invoice or order number so re-runs recognise invoices they already downloaded.",
    "teach.step.filter": "Status cell to check",
    "teach.step.skipPlaceholder": "Skip rows containing\u2026 (e.g. uncollectible, void)",
    "teach.step.skipHint": "Comma-separated words. Leave the cell unset to search the whole row.",
    "teach.step.skipZero": "Skip rows with a zero amount",
    "teach.step.pointerClicks": "This site ignores normal clicks",
    "teach.step.pointerClicksTitle": "Some sites (React/Radix menus) ignore ordinary clicks and only respond to a full mouse-press sequence.",
    "teach.step.more": "More options",
    "teach.pagination.title": "5. Pagination",
    "teach.pagination.type.next": "Next button",
    "teach.pagination.type.select": "Month dropdown",
    "teach.pagination.type.items": "Month list (links)",
    "teach.pagination.type.menu": "Month pop-up menu",
    "teach.pagination.pick.next": "5. Next page (optional)",
    "teach.pagination.pick.select": "5. Pick the dropdown",
    "teach.pagination.pick.items": "5. Pick a month link",
    "teach.pagination.pick.menu": "5b. Pick a month in the menu",
    "teach.pagination.pick.menuOpen": "5a. Pick the menu button",
    "teach.pagination.hint.next": "Click the Next / Load more button (optional).",
    "teach.pagination.hint.select": "Click the month/period dropdown \u2014 Tailride steps through every option.",
    "teach.pagination.hint.items": "Click one month/period link \u2014 Tailride clicks through them all.",
    "teach.pagination.hint.menu": "Pick the menu button, then press 5b and open the menu on the page \u2014 clicks on it still work \u2014 and click one month inside it.",
    "teach.sequence.title": "Multi-step download",
    "teach.sequence.record": "\u25CF Record",
    "teach.sequence.reRecord": "Re-record",
    "teach.sequence.stop": "\u25A0 Stop",
    "teach.sequence.removeStep": "Remove this step",
    "teach.sequence.recordingHint": "Download ONE invoice the way you normally would \u2014 open the menu, click Download. Every click is being written down. Press Stop when the file arrives.",
    "teach.sequence.hint": "Only needed when the invoice takes several clicks (a menu, or a detail page). Otherwise leave this alone.",
    "teach.sequence.detailTab": "This invoice opens its own page. Tailride will open each invoice in a background tab, so your list never navigates away.",
    "teach.sequence.sameRowWarning": "\u26A0 No step happens inside an invoice row, so every row would download the same invoice. Re-record, starting with a click inside one of the rows.",
    "teach.action.click": "Click ({where}) {what}",
    "teach.action.waitFor": "Wait for ({where}) {what}",
    "teach.action.sleep": "Wait {ms}ms",
    "teach.action.back": "Go back to the list",
    "teach.scope.page": "page",
    "teach.scope.row": "row",
    "teach.blueprint.detected": "\u2728 {portal} detected",
    "teach.blueprint.apply": "Use built-in setup",
    "teach.blueprint.applied": "\u2705 Using the built-in {portal} setup",
    "teach.blueprint.entryUrlLabel": "Portal address to open on each run",
    "teach.blueprint.entryUrlPlaceholder": "https://vendor.example/billing",
    "teach.blueprint.manual": "Set up manually instead",
    "teach.blueprint.note.stripe": "This is a Stripe billing portal. Tailride already knows how to read these \u2014 no recording needed.",
    "teach.blueprint.entryUrlHint.stripe": 'Tailride opens this address on every run. If your vendor gives out a one-time link, use their "Manage billing" page instead.',
    "teach.blueprint.label.stripe": "Stripe billing portal",
    "teach.status.blueprintApplied": "Using the built-in {portal} setup. Name it and save.",
    "teach.status.pickRowsFirst": "Pick the invoice rows first.",
    "teach.status.pickInsideRow": "That is outside the invoice rows. Click inside one of the highlighted rows.",
    "teach.status.clickElement": "Now click the element on the page\u2026",
    "teach.status.openMenu": "Now open the menu on the page (that click still works), then click one month inside it\u2026",
    "teach.status.selectionCleared": "Selection cleared.",
    "teach.status.paginationChanged": "Pagination type changed.",
    "teach.status.manualSetup": "Set up this portal by hand.",
    "teach.status.matchedControls_one": "Matched {count} month/period control.",
    "teach.status.matchedControls_other": "Matched {count} month/period controls.",
    "teach.status.recording": "Recording \u2014 now download ONE invoice on the page as you normally would.",
    "teach.status.recorded_one": "Recorded {count} step{anchor}. Click Stop when the invoice downloads.",
    "teach.status.recorded_other": "Recorded {count} steps{anchor}. Click Stop when the invoice downloads.",
    "teach.status.recordedAnchor": " (row {row})",
    "teach.status.recordedStopped_one": "Recorded {count} step.",
    "teach.status.recordedStopped_other": "Recorded {count} steps.",
    "teach.status.stepLimit": "Step limit reached ({limit}). Recording stopped.",
    "teach.status.backOnList": "Back on the invoice list \u2014 press Stop to finish recording.",
    "teach.status.stillOnInvoicePage": "Still recording on the invoice page \u2014 download the invoice, then go Back.",
    "teach.status.stillRecordingHistory": "History navigation detected \u2014 recording is still active.",
    "teach.status.stillOnInvoicePageResume": "Still recording on the invoice page \u2014 click Download, then press Stop.",
    "teach.status.stillRecordingResume": "Still recording \u2014 press Stop when the invoice downloads.",
    "teach.status.aiAsking": "\u2728 Asking AI to find invoices\u2026",
    "teach.status.aiAskingRaw": "\u2728 Asking AI with raw page HTML\u2026",
    "teach.status.aiError": "AI error: {error}",
    "teach.status.aiNoResponse": "no response",
    "teach.status.aiProposed_one": "AI proposed selectors. Matched {count} row \u2014 please verify.{filterNote}",
    "teach.status.aiProposed_other": "AI proposed selectors. Matched {count} rows \u2014 please verify.{filterNote}",
    "teach.status.aiFilterNote": ' AI also proposed a skip rule \u2014 check "More options".',
    "teach.status.aiNothing": "AI could not detect invoices on this page.",
    "teach.status.nameRequired": "Please enter a name for this portal.",
    "teach.status.rowsRequired": "Please pick the invoice rows first.",
    "teach.status.saved": "\u2705 Saved!",
    "teach.status.saveFailed": "Save failed: {error}",
    "teach.validate.stopRecording": "Stop recording the download steps first.",
    "teach.validate.entryUrl": "Enter the web address Tailride should open to reach your invoices.",
    "teach.validate.detailLink": "Pick the link that opens the invoice page (step 4) before saving.",
    "teach.validate.sameRow": "None of the recorded steps happen inside an invoice row, so every row would download the same invoice. Re-record, starting with a click inside one of the rows.",
    "teach.validate.rowSelectorInvalid": "Invoice row selector is invalid.",
    "teach.validate.rowSelectorNoMatch": "Invoice row selector does not match anything on this page.",
    "teach.validate.selectorNoMatch": "The {field} selector does not match inside any invoice row.",
    "teach.validate.selectorInvalid": "The {field} selector is invalid.",
    "teach.field.date": "date",
    "teach.field.amount": "amount",
    "teach.field.link": "download link",
    "progress.stage.federatedBlocked": "Google won't sign in inside apps \u2014 use email or password sign-in instead."
  };

  // src/shared/i18n/messages/runtime/es.json
  var es_default = {
    "banner.scanning": "\u{1F504} Tailride: analizando {portal}\u2026",
    "banner.preparing": "\u{1F504} Tailride: preparando {portal}\u2026",
    "banner.fetching": "\u{1F504} Tailride: obteniendo las facturas de {portal}\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: obteniendo la lista de facturas de {portal}\u2026",
    "banner.processing": "\u{1F504} Tailride est\xE1 procesando tus facturas de {portal}\u2026 No cierres esta ventana",
    "banner.processingInvoices": "Procesando las facturas\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: analizando la p\xE1gina {page}\u2026 ({count} factura encontrada)",
    "banner.scanningPage_other": "\u{1F504} Tailride: analizando la p\xE1gina {page}\u2026 ({count} facturas encontradas)",
    "banner.readingPage": "\u{1F504} Tailride: leyendo la p\xE1gina {page}/{total} de {portal}\u2026",
    "banner.entries_one": "\u{1F504} Tailride: {count} entrada de {portal} encontrada. Procesando\u2026",
    "banner.entries_other": "\u{1F504} Tailride: {count} entradas de {portal} encontradas. Procesando\u2026",
    "banner.processingItem": "\u{1F504} Tailride: procesando {current}/{total}\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: descargando la factura {current}/{total}\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: descargando el recibo {current}/{total}\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: {current}/{total} facturas de {portal} descargadas\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: descargando {count} factura de {portal}\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: descargando {count} facturas de {portal}\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: abriendo la factura {current}/{total}\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: factura de {portal} {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: abriendo {count} p\xE1gina de factura de {portal}\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: abriendo {count} p\xE1ginas de facturas de {portal}\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: obteniendo la factura {current}/{total} de {portal}\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: PDF de factura capturado {count}\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: capturando {count} p\xE1gina de factura de {portal}\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: capturando {count} p\xE1ginas de facturas de {portal}\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: capturando {count} factura de {portal} en la p\xE1gina\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: capturando {count} facturas de {portal} en la p\xE1gina\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: capturando facturas de {portal} (hasta {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: {count} factura capturada\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: {count} facturas capturadas\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: subiendo {count} factura de {portal}\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: subiendo {count} facturas de {portal}\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: enviando {count} factura de {portal} para su subida\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: enviando {count} facturas de {portal} para su subida\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: esperando los datos del PDF generado\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: vigilando las descargas del navegador para subirlas\u2026",
    "banner.foundSending_one": "\u2705 Tailride: {count} factura de {portal} encontrada. Enviando a descarga.",
    "banner.foundSending_other": "\u2705 Tailride: {count} facturas de {portal} encontradas. Enviando a descarga.",
    "banner.sendingForDownload_one": "\u2705 Tailride: {count} factura de {portal} enviada a descarga.",
    "banner.sendingForDownload_other": "\u2705 Tailride: {count} facturas de {portal} enviadas a descarga.",
    "banner.startedDownloads_one": "\u2705 Tailride: {count} descarga de factura de {portal} iniciada.",
    "banner.startedDownloads_other": "\u2705 Tailride: {count} descargas de facturas de {portal} iniciadas.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: {current}/{total} descargas de facturas de {portal} iniciadas.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: {count} factura nueva de {portal} descargada.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: {count} facturas nuevas de {portal} descargadas.",
    "banner.processedInvoices_one": "\u2705 Tailride: {count} factura de {portal} procesada.",
    "banner.processedInvoices_other": "\u2705 Tailride: {count} facturas de {portal} procesadas.",
    "banner.processedItems_one": "\u2705 Tailride: {count} elemento de {portal} procesado. Facturas enviadas a descarga.",
    "banner.processedItems_other": "\u2705 Tailride: {count} elementos de {portal} procesados. Facturas enviadas a descarga.",
    "banner.allProcessed": "\u2705 Tailride: \xA1todas las facturas se han procesado correctamente!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 se ha llegado a la \xFAltima p\xE1gina.",
    "banner.none": "\u2705 Tailride: no hay facturas nuevas de {portal}.",
    "banner.noneFound": "\u2705 Tailride: no se han encontrado facturas en {portal}.",
    "banner.nonePeriod": "\u2705 Tailride: no hay facturas nuevas en el periodo seleccionado.",
    "banner.noneStartDate": "\u2705 Tailride: ninguna factura coincide con tu fecha de inicio.",
    "banner.noPeriods": "\u274C Tailride: no se han encontrado periodos de facturaci\xF3n en esta p\xE1gina.",
    "banner.tableNotFound": "\u274C Tailride: no se ha encontrado la tabla de transacciones de {portal}.",
    "banner.loginRequired": "\u{1F510} Tailride: inicia sesi\xF3n en {portal} y vuelve a ejecutarlo.",
    "banner.couldNotFetch": "\u274C Tailride: no se han podido obtener las facturas de {portal}.",
    "banner.error": "\u274C Tailride: error al procesar las facturas de {portal}.",
    "banner.errorPortal": "\u274C Tailride: error al procesar este portal.",
    "banner.captureFailed": "\u274C {portal}: Tailride no ha podido capturar los PDF descargados para subirlos. La pesta\xF1a se deja abierta para diagn\xF3stico.",
    "banner.captureEmpty": "\u274C {portal}: Tailride no ha capturado ning\xFAn dato PDF que subir. La pesta\xF1a se deja abierta para diagn\xF3stico.",
    "banner.errorConsole": "\u274C Tailride: no se han podido procesar las facturas de {portal} (consulta la consola).",
    "banner.failedRetry": "\u274C Tailride: no se han podido procesar las facturas de {portal}. Int\xE9ntalo de nuevo.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: no se ha podido capturar {count} factura de {portal} en Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: no se han podido capturar {count} facturas de {portal} en Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: no se ha podido descargar {count} factura de {portal}.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: no se han podido descargar {count} facturas de {portal}.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: las filas de {portal} no tienen ning\xFAn enlace de detalle que abrir.",
    "banner.foundOnPage_one": "\u2705 Tailride: {count} factura de {portal} encontrada en la p\xE1gina {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride: {count} facturas de {portal} encontradas en la p\xE1gina {page}.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 se ha llegado a la fecha de inicio.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} ha dejado de responder. El resto se recopilar\xE1 en el pr\xF3ximo an\xE1lisis.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 buscando m\xE1s facturas\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 cargando la p\xE1gina {page}\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: cargando el historial de transacciones de {portal}\u2026",
    "banner.processingShort": "\u{1F504} Tailride: procesando las facturas de {portal}\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: procesando el periodo {current}/{total}\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: enviando {count} factura enlazada de {portal} para su subida\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: enviando {count} facturas enlazadas de {portal} para su subida\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: capturando {count} factura enlazada de {portal} en la p\xE1gina\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: capturando {count} facturas enlazadas de {portal} en la p\xE1gina\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F Subiendo {count} factura\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F Subiendo {count} facturas\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F Subiendo {current}/{total}\u2026",
    "banner.rateLimited": "\u23F3 L\xEDmite alcanzado, esperando 60 s\u2026",
    "banner.uploadedCount": "\u2705 {current}/{total} subidas",
    "banner.uploadFailedFor": "\u274C Error al subir {key}",
    "banner.failedFor": "\u274C Error con {key}",
    "banner.finishedUploading": "\u2705 Subida completada: {current}/{total}",
    "progress.label.processedOnPage": "Procesadas en la p\xE1gina",
    "progress.label.remaining": "Restantes",
    "progress.stage.processingPage": "Procesando la p\xE1gina",
    "progress.stage.preparingPage": "Preparando las facturas de la p\xE1gina",
    "progress.stage.checkingInvoice": "Comprobando la factura",
    "progress.stage.skippedMissingUrl": "Omitida (falta la URL)",
    "progress.stage.skippedBeforeStartDate": "Omitida (anterior a la fecha de inicio)",
    "progress.stage.alreadyProcessed": "Ya procesada (en cach\xE9)",
    "progress.stage.downloadingDocument": "Descargando el documento",
    "progress.stage.rateLimited": "L\xEDmite alcanzado, esperando 60 s",
    "progress.stage.uploading": "Subiendo a Tailride",
    "progress.stage.uploaded": "Subida",
    "progress.stage.uploadFailed": "Error al subir ({key})",
    "progress.stage.failed": "Error ({key})",
    "progress.stage.pageDone": "P\xE1gina completada ({recent}/{eligible} subidas)",
    "progress.stage.loadingNextPage": "Cargando la p\xE1gina siguiente",
    "progress.stage.switchingYear_one": "Cambiando al a\xF1o {year} (queda {count} a\xF1o)",
    "progress.stage.switchingYear_other": "Cambiando al a\xF1o {year} (quedan {count} a\xF1os)",
    "notify.autoScan.title": "An\xE1lisis autom\xE1tico de Tailride",
    "notify.autoScan.fetched_one": "Se ha obtenido {count} factura nueva.",
    "notify.autoScan.fetched_other": "Se han obtenido {count} facturas nuevas.",
    "notify.autoScan.none": "No se han encontrado facturas nuevas.",
    "notify.autoScan.attention": "Requiere atenci\xF3n: {portals}.",
    "notify.meta.configMissing": "Configura el ID de negocio y el ID de cuenta publicitaria de Meta, o a\xF1ade cuentas en los ajustes.",
    "teach.title": "Tailride \xB7 Ense\xF1ar un portal",
    "teach.cancel": "Cancelar",
    "teach.drag": "Arrastra para mover",
    "teach.intro": "Haz clic en cada bot\xF3n y despu\xE9s en el elemento correspondiente de la p\xE1gina.",
    "teach.defaultName": "Portal personalizado",
    "teach.namePrompt": "Nombre del portal",
    "teach.namePlaceholder": "Nombre del portal (p. ej.: Mi proveedor)",
    "teach.foreground": "Necesita una pesta\xF1a visible (los an\xE1lisis planificados la mostrar\xE1n)",
    "teach.foregroundTitle": "El navegador no dibuja las pesta\xF1as que no est\xE1n visibles, as\xED que un portal que solo construye su lista de facturas en pantalla no encuentra nada al analizarse en segundo plano.",
    "teach.repairTitle": "Tailride \xB7 Reparar una receta",
    "teach.repairIntro": "Revisa las filas de facturas, la fecha y el enlace de descarga antes de guardar.",
    "teach.findWithAi": "\u2728 Buscar con IA",
    "teach.save": "Guardar",
    "teach.saveAndRun": "Guardar y ejecutar",
    "teach.clear": "Borrar",
    "teach.clearStep": "Borrar {step}",
    "teach.matched_one": "{count} fila coincidente",
    "teach.matched_other": "{count} filas coincidentes",
    "teach.step.row": "1. Filas de facturas",
    "teach.step.date": "2. Fecha (en una fila)",
    "teach.step.price": "3. Importe (opcional)",
    "teach.step.link": "4. Enlace de descarga",
    "teach.step.id": "N\xFAmero de factura / de pedido",
    "teach.step.idHint": "Selecciona el n\xFAmero de factura o de pedido para que las siguientes ejecuciones reconozcan las facturas ya descargadas.",
    "teach.step.filter": "Celda de estado que comprobar",
    "teach.step.skipPlaceholder": "Omitir filas que contengan\u2026 (p. ej.: incobrable, anulada)",
    "teach.step.skipHint": "Palabras separadas por comas. Deja la celda sin definir para buscar en toda la fila.",
    "teach.step.skipZero": "Omitir las filas con importe cero",
    "teach.step.pointerClicks": "Este sitio ignora los clics normales",
    "teach.step.pointerClicksTitle": "Algunos sitios (men\xFAs de React/Radix) ignoran los clics normales y solo responden a una secuencia completa de pulsaci\xF3n del rat\xF3n.",
    "teach.step.more": "M\xE1s opciones",
    "teach.pagination.title": "5. Paginaci\xF3n",
    "teach.pagination.type.next": "Bot\xF3n Siguiente",
    "teach.pagination.type.select": "Desplegable de meses",
    "teach.pagination.type.items": "Lista de meses (enlaces)",
    "teach.pagination.type.menu": "Men\xFA emergente de meses",
    "teach.pagination.pick.next": "5. P\xE1gina siguiente (opcional)",
    "teach.pagination.pick.select": "5. Seleccionar el desplegable",
    "teach.pagination.pick.items": "5. Seleccionar un enlace de mes",
    "teach.pagination.pick.menu": "5b. Seleccionar un mes en el men\xFA",
    "teach.pagination.pick.menuOpen": "5a. Seleccionar el bot\xF3n del men\xFA",
    "teach.pagination.hint.next": "Haz clic en el bot\xF3n Siguiente / Cargar m\xE1s (opcional).",
    "teach.pagination.hint.select": "Haz clic en el desplegable de meses o periodos: Tailride recorre todas las opciones.",
    "teach.pagination.hint.items": "Haz clic en un enlace de mes o periodo: Tailride los recorre todos.",
    "teach.pagination.hint.menu": "Selecciona el bot\xF3n del men\xFA, pulsa 5b, abre el men\xFA en la p\xE1gina (los clics siguen funcionando) y haz clic en un mes dentro de \xE9l.",
    "teach.sequence.title": "Descarga en varios pasos",
    "teach.sequence.record": "\u25CF Grabar",
    "teach.sequence.reRecord": "Volver a grabar",
    "teach.sequence.stop": "\u25A0 Detener",
    "teach.sequence.removeStep": "Eliminar este paso",
    "teach.sequence.recordingHint": "Descarga UNA factura como lo har\xEDas normalmente: abre el men\xFA y haz clic en Descargar. Cada clic queda anotado. Pulsa Detener cuando llegue el archivo.",
    "teach.sequence.hint": "Solo hace falta cuando la factura requiere varios clics (un men\xFA o una p\xE1gina de detalle). Si no, deja esta secci\xF3n como est\xE1.",
    "teach.sequence.detailTab": "Esta factura abre su propia p\xE1gina. Tailride abrir\xE1 cada factura en una pesta\xF1a en segundo plano, as\xED tu lista nunca se mover\xE1.",
    "teach.sequence.sameRowWarning": "\u26A0 Ning\xFAn paso ocurre dentro de una fila de factura, as\xED que todas las filas descargar\xEDan la misma factura. Vuelve a grabar empezando con un clic dentro de una de las filas.",
    "teach.action.click": "Clic ({where}) {what}",
    "teach.action.waitFor": "Esperar a ({where}) {what}",
    "teach.action.sleep": "Esperar {ms} ms",
    "teach.action.back": "Volver a la lista",
    "teach.scope.page": "p\xE1gina",
    "teach.scope.row": "fila",
    "teach.blueprint.detected": "\u2728 {portal} detectado",
    "teach.blueprint.apply": "Usar la configuraci\xF3n integrada",
    "teach.blueprint.applied": "\u2705 Usando la configuraci\xF3n integrada de {portal}",
    "teach.blueprint.entryUrlLabel": "Direcci\xF3n del portal que se abrir\xE1 en cada ejecuci\xF3n",
    "teach.blueprint.entryUrlPlaceholder": "https://proveedor.ejemplo/facturacion",
    "teach.blueprint.manual": "Configurar manualmente",
    "teach.blueprint.note.stripe": "Es un portal de facturaci\xF3n de Stripe. Tailride ya sabe leerlos: no hace falta grabar nada.",
    "teach.blueprint.entryUrlHint.stripe": "Tailride abre esta direcci\xF3n en cada ejecuci\xF3n. Si tu proveedor emite un enlace de un solo uso, indica mejor su p\xE1gina \xABGestionar facturaci\xF3n\xBB.",
    "teach.blueprint.label.stripe": "Portal de facturaci\xF3n de Stripe",
    "teach.status.blueprintApplied": "Usando la configuraci\xF3n integrada de {portal}. Ponle un nombre y gu\xE1rdalo.",
    "teach.status.pickRowsFirst": "Selecciona primero las filas de facturas.",
    "teach.status.pickInsideRow": "Eso est\xE1 fuera de las filas de facturas. Haz clic dentro de una de las filas resaltadas.",
    "teach.status.clickElement": "Ahora haz clic en el elemento de la p\xE1gina\u2026",
    "teach.status.openMenu": "Ahora abre el men\xFA en la p\xE1gina (ese clic sigue funcionando) y haz clic en un mes dentro de \xE9l\u2026",
    "teach.status.selectionCleared": "Selecci\xF3n borrada.",
    "teach.status.paginationChanged": "Tipo de paginaci\xF3n cambiado.",
    "teach.status.manualSetup": "Configura este portal a mano.",
    "teach.status.matchedControls_one": "{count} control de mes o periodo coincidente.",
    "teach.status.matchedControls_other": "{count} controles de mes o periodo coincidentes.",
    "teach.status.recording": "Grabando: descarga ahora UNA factura como lo har\xEDas normalmente.",
    "teach.status.recorded_one": "{count} paso grabado{anchor}. Haz clic en Detener cuando se descargue la factura.",
    "teach.status.recorded_other": "{count} pasos grabados{anchor}. Haz clic en Detener cuando se descargue la factura.",
    "teach.status.recordedAnchor": " (fila {row})",
    "teach.status.recordedStopped_one": "{count} paso grabado.",
    "teach.status.recordedStopped_other": "{count} pasos grabados.",
    "teach.status.stepLimit": "Se ha alcanzado el l\xEDmite de pasos ({limit}). Grabaci\xF3n detenida.",
    "teach.status.backOnList": "De vuelta en la lista de facturas: pulsa Detener para terminar la grabaci\xF3n.",
    "teach.status.stillOnInvoicePage": "Se sigue grabando en la p\xE1gina de la factura: descarga la factura y luego vuelve atr\xE1s.",
    "teach.status.stillRecordingHistory": "Se ha detectado navegaci\xF3n por el historial: la grabaci\xF3n sigue activa.",
    "teach.status.stillOnInvoicePageResume": "Se sigue grabando en la p\xE1gina de la factura: haz clic en Descargar y luego en Detener.",
    "teach.status.stillRecordingResume": "Se sigue grabando: pulsa Detener cuando se descargue la factura.",
    "teach.status.aiAsking": "\u2728 La IA est\xE1 buscando facturas\u2026",
    "teach.status.aiAskingRaw": "\u2728 Consultando a la IA con el HTML sin depurar de la p\xE1gina\u2026",
    "teach.status.aiError": "Error de la IA: {error}",
    "teach.status.aiNoResponse": "sin respuesta",
    "teach.status.aiProposed_one": "La IA ha propuesto selectores. {count} fila coincidente; compru\xE9balo.{filterNote}",
    "teach.status.aiProposed_other": "La IA ha propuesto selectores. {count} filas coincidentes; compru\xE9balo.{filterNote}",
    "teach.status.aiFilterNote": " La IA tambi\xE9n ha propuesto una regla de exclusi\xF3n: revisa \xABM\xE1s opciones\xBB.",
    "teach.status.aiNothing": "La IA no ha detectado facturas en esta p\xE1gina.",
    "teach.status.nameRequired": "Introduce un nombre para este portal.",
    "teach.status.rowsRequired": "Selecciona primero las filas de facturas.",
    "teach.status.saved": "\u2705 \xA1Guardado!",
    "teach.status.saveFailed": "Error al guardar: {error}",
    "teach.validate.stopRecording": "Det\xE9n primero la grabaci\xF3n de los pasos de descarga.",
    "teach.validate.entryUrl": "Introduce la direcci\xF3n web que Tailride debe abrir para llegar a tus facturas.",
    "teach.validate.detailLink": "Selecciona el enlace que abre la p\xE1gina de la factura (paso 4) antes de guardar.",
    "teach.validate.sameRow": "Ninguno de los pasos grabados ocurre dentro de una fila de factura, as\xED que todas las filas descargar\xEDan la misma factura. Vuelve a grabar empezando con un clic dentro de una de las filas.",
    "teach.validate.rowSelectorInvalid": "El selector de filas de facturas no es v\xE1lido.",
    "teach.validate.rowSelectorNoMatch": "El selector de filas de facturas no coincide con nada en esta p\xE1gina.",
    "teach.validate.selectorNoMatch": "El selector \xAB{field}\xBB no coincide con nada dentro de las filas de facturas.",
    "teach.validate.selectorInvalid": "El selector \xAB{field}\xBB no es v\xE1lido.",
    "teach.field.date": "fecha",
    "teach.field.amount": "importe",
    "teach.field.link": "enlace de descarga",
    "progress.stage.federatedBlocked": "Google no inicia sesi\xF3n dentro de apps: usa el inicio de sesi\xF3n con correo o contrase\xF1a."
  };

  // src/shared/i18n/messages/runtime/fr.json
  var fr_default = {
    "banner.scanning": "\u{1F504} Tailride : analyse de {portal}\u2026",
    "banner.preparing": "\u{1F504} Tailride : pr\xE9paration de {portal}\u2026",
    "banner.fetching": "\u{1F504} Tailride : r\xE9cup\xE9ration des factures {portal}\u2026",
    "banner.fetchingList": "\u{1F504} Tailride : r\xE9cup\xE9ration de la liste des factures depuis {portal}\u2026",
    "banner.processing": "\u{1F504} Tailride traite vos factures {portal}\u2026 Ne fermez pas cette fen\xEAtre",
    "banner.processingInvoices": "Traitement des factures\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride : analyse de la page {page}\u2026 ({count} facture trouv\xE9e)",
    "banner.scanningPage_other": "\u{1F504} Tailride : analyse de la page {page}\u2026 ({count} factures trouv\xE9es)",
    "banner.readingPage": "\u{1F504} Tailride : lecture de la page {page}/{total} de {portal}\u2026",
    "banner.entries_one": "\u{1F504} Tailride : {count} entr\xE9e {portal} trouv\xE9e. Traitement\u2026",
    "banner.entries_other": "\u{1F504} Tailride : {count} entr\xE9es {portal} trouv\xE9es. Traitement\u2026",
    "banner.processingItem": "\u{1F504} Tailride : traitement de {current}/{total}\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride : t\xE9l\xE9chargement de la facture {current}/{total}\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride : t\xE9l\xE9chargement du re\xE7u {current}/{total}\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride : {current}/{total} factures {portal} t\xE9l\xE9charg\xE9es\u2026",
    "banner.downloading_one": "\u{1F504} Tailride : t\xE9l\xE9chargement de {count} facture {portal}\u2026",
    "banner.downloading_other": "\u{1F504} Tailride : t\xE9l\xE9chargement de {count} factures {portal}\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride : ouverture de la facture {current}/{total}\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride : facture {portal} {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride : ouverture de {count} page de facture {portal}\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride : ouverture de {count} pages de factures {portal}\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride : r\xE9cup\xE9ration de la facture {portal} {current}/{total}\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride : PDF de facture captur\xE9 {count}\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride : capture de {count} page de facture {portal}\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride : capture de {count} pages de factures {portal}\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride : capture de {count} facture {portal} dans la page\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride : capture de {count} factures {portal} dans la page\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride : capture des factures {portal} (jusqu'\xE0 {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride : {count} facture captur\xE9e\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride : {count} factures captur\xE9es\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride : envoi de {count} facture {portal}\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride : envoi de {count} factures {portal}\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride : transmission de {count} facture {portal}\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride : transmission de {count} factures {portal}\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride : en attente des donn\xE9es du PDF g\xE9n\xE9r\xE9\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride : surveillance des t\xE9l\xE9chargements du navigateur\u2026",
    "banner.foundSending_one": "\u2705 Tailride : {count} facture {portal} trouv\xE9e. Envoi au t\xE9l\xE9chargement.",
    "banner.foundSending_other": "\u2705 Tailride : {count} factures {portal} trouv\xE9es. Envoi au t\xE9l\xE9chargement.",
    "banner.sendingForDownload_one": "\u2705 Tailride : {count} facture {portal} envoy\xE9e au t\xE9l\xE9chargement.",
    "banner.sendingForDownload_other": "\u2705 Tailride : {count} factures {portal} envoy\xE9es au t\xE9l\xE9chargement.",
    "banner.startedDownloads_one": "\u2705 Tailride : {count} t\xE9l\xE9chargement de facture {portal} lanc\xE9.",
    "banner.startedDownloads_other": "\u2705 Tailride : {count} t\xE9l\xE9chargements de factures {portal} lanc\xE9s.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride : {current}/{total} t\xE9l\xE9chargements de factures {portal} lanc\xE9s.",
    "banner.downloadedInvoices_one": "\u2705 Tailride : {count} nouvelle facture {portal} t\xE9l\xE9charg\xE9e.",
    "banner.downloadedInvoices_other": "\u2705 Tailride : {count} nouvelles factures {portal} t\xE9l\xE9charg\xE9es.",
    "banner.processedInvoices_one": "\u2705 Tailride : {count} facture {portal} trait\xE9e.",
    "banner.processedInvoices_other": "\u2705 Tailride : {count} factures {portal} trait\xE9es.",
    "banner.processedItems_one": "\u2705 Tailride : {count} \xE9l\xE9ment {portal} trait\xE9. Factures envoy\xE9es au t\xE9l\xE9chargement.",
    "banner.processedItems_other": "\u2705 Tailride : {count} \xE9l\xE9ments {portal} trait\xE9s. Factures envoy\xE9es au t\xE9l\xE9chargement.",
    "banner.allProcessed": "\u2705 Tailride : toutes les factures ont \xE9t\xE9 trait\xE9es !",
    "banner.lastPage": "\u2705 Tailride : {portal} \u2014 derni\xE8re page atteinte.",
    "banner.none": "\u2705 Tailride : aucune nouvelle facture {portal}.",
    "banner.noneFound": "\u2705 Tailride : aucune facture trouv\xE9e sur {portal}.",
    "banner.nonePeriod": "\u2705 Tailride : aucune nouvelle facture pour la p\xE9riode s\xE9lectionn\xE9e.",
    "banner.noneStartDate": "\u2705 Tailride : aucune facture ne correspond \xE0 votre date de d\xE9but.",
    "banner.noPeriods": "\u274C Tailride : aucune p\xE9riode de facturation trouv\xE9e sur cette page.",
    "banner.tableNotFound": "\u274C Tailride : tableau des transactions {portal} introuvable.",
    "banner.loginRequired": "\u{1F510} Tailride : connectez-vous \xE0 {portal}, puis relancez.",
    "banner.couldNotFetch": "\u274C Tailride : impossible de r\xE9cup\xE9rer les factures {portal}.",
    "banner.error": "\u274C Tailride : erreur lors du traitement des factures {portal}.",
    "banner.errorPortal": "\u274C Tailride : erreur lors du traitement de ce portail.",
    "banner.captureFailed": "\u274C {portal} : Tailride n'a pas pu r\xE9cup\xE9rer les PDF t\xE9l\xE9charg\xE9s pour l'envoi. L'onglet reste ouvert pour le diagnostic.",
    "banner.captureEmpty": "\u274C {portal} : Tailride n'a r\xE9cup\xE9r\xE9 aucune donn\xE9e PDF \xE0 envoyer. L'onglet reste ouvert pour le diagnostic.",
    "banner.errorConsole": "\u274C Tailride : \xE9chec du traitement des factures {portal} (voir la console).",
    "banner.failedRetry": "\u274C Tailride : \xE9chec du traitement des factures {portal}. Veuillez r\xE9essayer.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride : {count} facture {portal} n'a pas pu \xEAtre captur\xE9e dans Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride : {count} factures {portal} n'ont pas pu \xEAtre captur\xE9es dans Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride : {count} facture {portal} n'a pas pu \xEAtre t\xE9l\xE9charg\xE9e.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride : {count} factures {portal} n'ont pas pu \xEAtre t\xE9l\xE9charg\xE9es.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride : les lignes {portal} n'ont aucun lien de d\xE9tail \xE0 ouvrir.",
    "banner.foundOnPage_one": "\u2705 Tailride : {count} facture {portal} trouv\xE9e sur la page {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride : {count} factures {portal} trouv\xE9es sur la page {page}.",
    "banner.reachedStartDate": "\u2705 Tailride : {portal} \u2014 date de d\xE9but atteinte.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride : {portal} ne r\xE9pond plus. Le reste sera r\xE9cup\xE9r\xE9 lors de la prochaine analyse.",
    "banner.checkingMore": "\u{1F504} Tailride : {portal} \u2014 recherche d'autres factures\u2026",
    "banner.loadingPage": "\u{1F504} Tailride : {portal} \u2014 chargement de la page {page}\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride : chargement de l'historique des transactions {portal}\u2026",
    "banner.processingShort": "\u{1F504} Tailride : traitement des factures {portal}\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride : traitement de la p\xE9riode {current}/{total}\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride : transmission de {count} facture li\xE9e {portal}\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride : transmission de {count} factures li\xE9es {portal}\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride : capture de {count} facture li\xE9e {portal} dans la page\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride : capture de {count} factures li\xE9es {portal} dans la page\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F Envoi de {count} facture\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F Envoi de {count} factures\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F Envoi de {current}/{total}\u2026",
    "banner.rateLimited": "\u23F3 Limite atteinte, attente de 60 s\u2026",
    "banner.uploadedCount": "\u2705 {current}/{total} envoy\xE9es",
    "banner.uploadFailedFor": "\u274C \xC9chec de l'envoi de {key}",
    "banner.failedFor": "\u274C \xC9chec pour {key}",
    "banner.finishedUploading": "\u2705 Envoi termin\xE9 : {current}/{total}",
    "progress.label.processedOnPage": "Trait\xE9es sur la page",
    "progress.label.remaining": "Restantes",
    "progress.stage.processingPage": "Traitement de la page",
    "progress.stage.preparingPage": "Pr\xE9paration des factures de la page",
    "progress.stage.checkingInvoice": "V\xE9rification de la facture",
    "progress.stage.skippedMissingUrl": "Ignor\xE9e (URL manquante)",
    "progress.stage.skippedBeforeStartDate": "Ignor\xE9e (ant\xE9rieure \xE0 la date de d\xE9but)",
    "progress.stage.alreadyProcessed": "D\xE9j\xE0 trait\xE9e (en cache)",
    "progress.stage.downloadingDocument": "T\xE9l\xE9chargement du document",
    "progress.stage.rateLimited": "Limite atteinte, attente de 60 s",
    "progress.stage.uploading": "Envoi vers Tailride",
    "progress.stage.uploaded": "Envoy\xE9e",
    "progress.stage.uploadFailed": "\xC9chec de l'envoi ({key})",
    "progress.stage.failed": "\xC9chec ({key})",
    "progress.stage.pageDone": "Page termin\xE9e ({recent}/{eligible} envoy\xE9es)",
    "progress.stage.loadingNextPage": "Chargement de la page suivante",
    "progress.stage.switchingYear_one": "Passage \xE0 l'ann\xE9e {year} ({count} ann\xE9e restante)",
    "progress.stage.switchingYear_other": "Passage \xE0 l'ann\xE9e {year} ({count} ann\xE9es restantes)",
    "notify.autoScan.title": "Analyse automatique Tailride",
    "notify.autoScan.fetched_one": "{count} nouvelle facture r\xE9cup\xE9r\xE9e.",
    "notify.autoScan.fetched_other": "{count} nouvelles factures r\xE9cup\xE9r\xE9es.",
    "notify.autoScan.none": "Aucune nouvelle facture trouv\xE9e.",
    "notify.autoScan.attention": "N\xE9cessite votre attention : {portals}.",
    "notify.meta.configMissing": "Configurez l'ID Meta Business et l'ID de compte publicitaire, ou ajoutez des comptes dans les param\xE8tres.",
    "teach.title": "Tailride \xB7 Apprendre un portail",
    "teach.cancel": "Annuler",
    "teach.drag": "Faire glisser pour d\xE9placer",
    "teach.intro": "Cliquez sur chaque bouton, puis sur l'\xE9l\xE9ment correspondant dans la page.",
    "teach.defaultName": "Portail personnalis\xE9",
    "teach.namePrompt": "Nom du portail",
    "teach.namePlaceholder": "Nom du portail (ex. : Mon fournisseur)",
    "teach.foreground": "N\xE9cessite un onglet visible (les analyses planifi\xE9es l'afficheront)",
    "teach.foregroundTitle": "Le navigateur n'affiche pas les onglets invisibles : un portail qui ne construit sa liste de factures qu'\xE0 l'\xE9cran ne renvoie rien lors d'une analyse en arri\xE8re-plan.",
    "teach.repairTitle": "Tailride \xB7 R\xE9parer une recette",
    "teach.repairIntro": "V\xE9rifiez les lignes de facture, la date et le lien de t\xE9l\xE9chargement avant d\u2019enregistrer.",
    "teach.findWithAi": "\u2728 Trouver avec l'IA",
    "teach.save": "Enregistrer",
    "teach.saveAndRun": "Enregistrer et lancer",
    "teach.clear": "Effacer",
    "teach.clearStep": "Effacer {step}",
    "teach.matched_one": "{count} ligne correspondante",
    "teach.matched_other": "{count} lignes correspondantes",
    "teach.step.row": "1. Lignes de factures",
    "teach.step.date": "2. Date (dans une ligne)",
    "teach.step.price": "3. Montant (facultatif)",
    "teach.step.link": "4. Lien de t\xE9l\xE9chargement",
    "teach.step.id": "Num\xE9ro de facture / de commande",
    "teach.step.idHint": "S\xE9lectionnez le num\xE9ro de facture ou de commande pour que les ex\xE9cutions suivantes reconnaissent les factures d\xE9j\xE0 t\xE9l\xE9charg\xE9es.",
    "teach.step.filter": "Cellule de statut \xE0 v\xE9rifier",
    "teach.step.skipPlaceholder": "Ignorer les lignes contenant\u2026 (ex. : irr\xE9couvrable, annul\xE9e)",
    "teach.step.skipHint": "Mots s\xE9par\xE9s par des virgules. Laissez la cellule vide pour chercher dans toute la ligne.",
    "teach.step.skipZero": "Ignorer les lignes dont le montant est nul",
    "teach.step.pointerClicks": "Ce site ignore les clics normaux",
    "teach.step.pointerClicksTitle": "Certains sites (menus React/Radix) ignorent les clics ordinaires et ne r\xE9agissent qu'\xE0 une s\xE9quence compl\xE8te d'appui de souris.",
    "teach.step.more": "Plus d'options",
    "teach.pagination.title": "5. Pagination",
    "teach.pagination.type.next": "Bouton Suivant",
    "teach.pagination.type.select": "Liste d\xE9roulante des mois",
    "teach.pagination.type.items": "Liste de mois (liens)",
    "teach.pagination.type.menu": "Menu contextuel des mois",
    "teach.pagination.pick.next": "5. Page suivante (facultatif)",
    "teach.pagination.pick.select": "5. S\xE9lectionner la liste d\xE9roulante",
    "teach.pagination.pick.items": "5. S\xE9lectionner un lien de mois",
    "teach.pagination.pick.menu": "5b. S\xE9lectionner un mois dans le menu",
    "teach.pagination.pick.menuOpen": "5a. S\xE9lectionner le bouton du menu",
    "teach.pagination.hint.next": "Cliquez sur le bouton Suivant / Charger plus (facultatif).",
    "teach.pagination.hint.select": "Cliquez sur la liste d\xE9roulante des mois/p\xE9riodes \u2014 Tailride parcourt toutes les options.",
    "teach.pagination.hint.items": "Cliquez sur un lien de mois/p\xE9riode \u2014 Tailride les parcourt tous.",
    "teach.pagination.hint.menu": "S\xE9lectionnez le bouton du menu, puis appuyez sur 5b, ouvrez le menu dans la page \u2014 les clics fonctionnent toujours \u2014 et cliquez sur un mois \xE0 l'int\xE9rieur.",
    "teach.sequence.title": "T\xE9l\xE9chargement en plusieurs \xE9tapes",
    "teach.sequence.record": "\u25CF Enregistrer",
    "teach.sequence.reRecord": "R\xE9enregistrer",
    "teach.sequence.stop": "\u25A0 Arr\xEAter",
    "teach.sequence.removeStep": "Supprimer cette \xE9tape",
    "teach.sequence.recordingHint": "T\xE9l\xE9chargez UNE facture comme vous le feriez normalement : ouvrez le menu, cliquez sur T\xE9l\xE9charger. Chaque clic est enregistr\xE9. Appuyez sur Arr\xEAter d\xE8s que le fichier arrive.",
    "teach.sequence.hint": "Utile uniquement lorsque la facture demande plusieurs clics (un menu, ou une page de d\xE9tail). Sinon, laissez cette section de c\xF4t\xE9.",
    "teach.sequence.detailTab": "Cette facture s'ouvre sur sa propre page. Tailride ouvrira chaque facture dans un onglet en arri\xE8re-plan : votre liste ne quittera jamais l'\xE9cran.",
    "teach.sequence.sameRowWarning": "\u26A0 Aucune \xE9tape ne se d\xE9roule \xE0 l'int\xE9rieur d'une ligne de facture : toutes les lignes t\xE9l\xE9chargeraient la m\xEAme facture. R\xE9enregistrez en commen\xE7ant par un clic dans l'une des lignes.",
    "teach.action.click": "Clic ({where}) {what}",
    "teach.action.waitFor": "Attendre ({where}) {what}",
    "teach.action.sleep": "Attendre {ms} ms",
    "teach.action.back": "Revenir \xE0 la liste",
    "teach.scope.page": "page",
    "teach.scope.row": "ligne",
    "teach.blueprint.detected": "\u2728 {portal} d\xE9tect\xE9",
    "teach.blueprint.apply": "Utiliser la configuration int\xE9gr\xE9e",
    "teach.blueprint.applied": "\u2705 Configuration int\xE9gr\xE9e {portal} utilis\xE9e",
    "teach.blueprint.entryUrlLabel": "Adresse du portail \xE0 ouvrir \xE0 chaque ex\xE9cution",
    "teach.blueprint.entryUrlPlaceholder": "https://fournisseur.exemple/facturation",
    "teach.blueprint.manual": "Configurer manuellement",
    "teach.blueprint.note.stripe": "Il s'agit d'un portail de facturation Stripe. Tailride sait d\xE9j\xE0 les lire \u2014 aucun enregistrement n'est n\xE9cessaire.",
    "teach.blueprint.entryUrlHint.stripe": "Tailride ouvre cette adresse \xE0 chaque ex\xE9cution. Si votre fournisseur d\xE9livre un lien \xE0 usage unique, indiquez plut\xF4t sa page \xAB G\xE9rer la facturation \xBB.",
    "teach.blueprint.label.stripe": "Portail de facturation Stripe",
    "teach.status.blueprintApplied": "Configuration int\xE9gr\xE9e {portal} utilis\xE9e. Donnez-lui un nom et enregistrez.",
    "teach.status.pickRowsFirst": "S\xE9lectionnez d'abord les lignes de factures.",
    "teach.status.pickInsideRow": "C\u2019est en dehors des lignes de factures. Cliquez dans l\u2019une des lignes surlign\xE9es.",
    "teach.status.clickElement": "Cliquez maintenant sur l'\xE9l\xE9ment dans la page\u2026",
    "teach.status.openMenu": "Ouvrez maintenant le menu dans la page (ce clic fonctionne toujours), puis cliquez sur un mois \xE0 l'int\xE9rieur\u2026",
    "teach.status.selectionCleared": "S\xE9lection effac\xE9e.",
    "teach.status.paginationChanged": "Type de pagination modifi\xE9.",
    "teach.status.manualSetup": "Configurez ce portail manuellement.",
    "teach.status.matchedControls_one": "{count} contr\xF4le de mois/p\xE9riode correspondant.",
    "teach.status.matchedControls_other": "{count} contr\xF4les de mois/p\xE9riode correspondants.",
    "teach.status.recording": "Enregistrement \u2014 t\xE9l\xE9chargez maintenant UNE facture comme vous le feriez normalement.",
    "teach.status.recorded_one": "{count} \xE9tape enregistr\xE9e{anchor}. Cliquez sur Arr\xEAter d\xE8s que la facture est t\xE9l\xE9charg\xE9e.",
    "teach.status.recorded_other": "{count} \xE9tapes enregistr\xE9es{anchor}. Cliquez sur Arr\xEAter d\xE8s que la facture est t\xE9l\xE9charg\xE9e.",
    "teach.status.recordedAnchor": " (ligne {row})",
    "teach.status.recordedStopped_one": "{count} \xE9tape enregistr\xE9e.",
    "teach.status.recordedStopped_other": "{count} \xE9tapes enregistr\xE9es.",
    "teach.status.stepLimit": "Limite d'\xE9tapes atteinte ({limit}). Enregistrement arr\xEAt\xE9.",
    "teach.status.backOnList": "De retour sur la liste des factures \u2014 appuyez sur Arr\xEAter pour terminer l'enregistrement.",
    "teach.status.stillOnInvoicePage": "Enregistrement toujours actif sur la page de la facture \u2014 t\xE9l\xE9chargez la facture, puis revenez en arri\xE8re.",
    "teach.status.stillRecordingHistory": "Navigation dans l'historique d\xE9tect\xE9e \u2014 l'enregistrement est toujours actif.",
    "teach.status.stillOnInvoicePageResume": "Enregistrement toujours actif sur la page de la facture \u2014 cliquez sur T\xE9l\xE9charger, puis sur Arr\xEAter.",
    "teach.status.stillRecordingResume": "Enregistrement toujours actif \u2014 appuyez sur Arr\xEAter d\xE8s que la facture est t\xE9l\xE9charg\xE9e.",
    "teach.status.aiAsking": "\u2728 L'IA recherche les factures\u2026",
    "teach.status.aiAskingRaw": "\u2728 Requ\xEAte \xE0 l'IA avec le HTML brut de la page\u2026",
    "teach.status.aiError": "Erreur IA : {error}",
    "teach.status.aiNoResponse": "aucune r\xE9ponse",
    "teach.status.aiProposed_one": "S\xE9lecteurs propos\xE9s par l'IA. {count} ligne correspondante \u2014 veuillez v\xE9rifier.{filterNote}",
    "teach.status.aiProposed_other": "S\xE9lecteurs propos\xE9s par l'IA. {count} lignes correspondantes \u2014 veuillez v\xE9rifier.{filterNote}",
    "teach.status.aiFilterNote": " L'IA a \xE9galement propos\xE9 une r\xE8gle d'exclusion \u2014 v\xE9rifiez \xAB Plus d'options \xBB.",
    "teach.status.aiNothing": "L'IA n'a d\xE9tect\xE9 aucune facture sur cette page.",
    "teach.status.nameRequired": "Saisissez un nom pour ce portail.",
    "teach.status.rowsRequired": "S\xE9lectionnez d'abord les lignes de factures.",
    "teach.status.saved": "\u2705 Enregistr\xE9 !",
    "teach.status.saveFailed": "\xC9chec de l'enregistrement : {error}",
    "teach.validate.stopRecording": "Arr\xEAtez d'abord l'enregistrement des \xE9tapes de t\xE9l\xE9chargement.",
    "teach.validate.entryUrl": "Saisissez l'adresse web que Tailride doit ouvrir pour acc\xE9der \xE0 vos factures.",
    "teach.validate.detailLink": "S\xE9lectionnez le lien qui ouvre la page de la facture (\xE9tape 4) avant d'enregistrer.",
    "teach.validate.sameRow": "Aucune des \xE9tapes enregistr\xE9es ne se d\xE9roule dans une ligne de facture : toutes les lignes t\xE9l\xE9chargeraient la m\xEAme facture. R\xE9enregistrez en commen\xE7ant par un clic dans l'une des lignes.",
    "teach.validate.rowSelectorInvalid": "Le s\xE9lecteur des lignes de factures est invalide.",
    "teach.validate.rowSelectorNoMatch": "Le s\xE9lecteur des lignes de factures ne correspond \xE0 rien sur cette page.",
    "teach.validate.selectorNoMatch": "Le s\xE9lecteur \xAB {field} \xBB ne correspond \xE0 rien dans les lignes de factures.",
    "teach.validate.selectorInvalid": "Le s\xE9lecteur \xAB {field} \xBB est invalide.",
    "teach.field.date": "date",
    "teach.field.amount": "montant",
    "teach.field.link": "lien de t\xE9l\xE9chargement",
    "progress.stage.federatedBlocked": "Google refuse la connexion dans les applications : utilisez plut\xF4t l'e-mail ou le mot de passe."
  };

  // src/shared/i18n/messages/runtime/it.json
  var it_default = {
    "banner.scanning": "\u{1F504} Tailride: scansione di {portal}\u2026",
    "banner.preparing": "\u{1F504} Tailride: preparazione di {portal}\u2026",
    "banner.fetching": "\u{1F504} Tailride: recupero delle fatture di {portal}\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: recupero dell'elenco fatture da {portal}\u2026",
    "banner.processing": "\u{1F504} Tailride sta elaborando le tue fatture di {portal}\u2026 Non chiudere questa finestra",
    "banner.processingInvoices": "Elaborazione delle fatture\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: scansione della pagina {page}\u2026 ({count} fattura trovata)",
    "banner.scanningPage_other": "\u{1F504} Tailride: scansione della pagina {page}\u2026 ({count} fatture trovate)",
    "banner.readingPage": "\u{1F504} Tailride: lettura della pagina {page}/{total} di {portal}\u2026",
    "banner.entries_one": "\u{1F504} Tailride: trovata {count} voce su {portal}. Elaborazione\u2026",
    "banner.entries_other": "\u{1F504} Tailride: trovate {count} voci su {portal}. Elaborazione\u2026",
    "banner.processingItem": "\u{1F504} Tailride: elaborazione di {current}/{total}\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: download della fattura {current}/{total}\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: download della ricevuta {current}/{total}\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: scaricate {current}/{total} fatture di {portal}\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: download di {count} fattura di {portal}\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: download di {count} fatture di {portal}\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: apertura della fattura {current}/{total}\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: fattura {current}/{total} di {portal}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: apertura di {count} pagina di fattura di {portal}\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: apertura di {count} pagine di fatture di {portal}\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: recupero della fattura {current}/{total} di {portal}\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: acquisito il PDF della fattura {count}\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: acquisizione di {count} pagina di fattura di {portal}\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: acquisizione di {count} pagine di fatture di {portal}\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: acquisizione di {count} fattura di {portal} nella pagina\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: acquisizione di {count} fatture di {portal} nella pagina\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: acquisizione delle fatture di {portal} (fino a {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: acquisita {count} fattura\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: acquisite {count} fatture\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: caricamento di {count} fattura di {portal}\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: caricamento di {count} fatture di {portal}\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: invio di {count} fattura di {portal} per il caricamento\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: invio di {count} fatture di {portal} per il caricamento\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: in attesa dei dati del PDF generato\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: monitoraggio dei download del browser per il caricamento\u2026",
    "banner.foundSending_one": "\u2705 Tailride: trovata {count} fattura di {portal}. Invio per il download.",
    "banner.foundSending_other": "\u2705 Tailride: trovate {count} fatture di {portal}. Invio per il download.",
    "banner.sendingForDownload_one": "\u2705 Tailride: invio di {count} fattura di {portal} per il download.",
    "banner.sendingForDownload_other": "\u2705 Tailride: invio di {count} fatture di {portal} per il download.",
    "banner.startedDownloads_one": "\u2705 Tailride: avviato il download di {count} fattura di {portal}.",
    "banner.startedDownloads_other": "\u2705 Tailride: avviati i download di {count} fatture di {portal}.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: avviati {current}/{total} download di fatture di {portal}.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: scaricata {count} nuova fattura di {portal}.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: scaricate {count} nuove fatture di {portal}.",
    "banner.processedInvoices_one": "\u2705 Tailride: elaborata {count} fattura di {portal}.",
    "banner.processedInvoices_other": "\u2705 Tailride: elaborate {count} fatture di {portal}.",
    "banner.processedItems_one": "\u2705 Tailride: elaborata {count} voce di {portal}. Fatture inviate per il download.",
    "banner.processedItems_other": "\u2705 Tailride: elaborate {count} voci di {portal}. Fatture inviate per il download.",
    "banner.allProcessed": "\u2705 Tailride: tutte le fatture sono state elaborate!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 raggiunta l'ultima pagina.",
    "banner.none": "\u2705 Tailride: nessuna nuova fattura di {portal} trovata.",
    "banner.noneFound": "\u2705 Tailride: nessuna fattura trovata su {portal}.",
    "banner.nonePeriod": "\u2705 Tailride: nessuna nuova fattura trovata per il periodo selezionato.",
    "banner.noneStartDate": "\u2705 Tailride: nessuna fattura corrisponde alla tua data di inizio.",
    "banner.noPeriods": "\u274C Tailride: nessun periodo di fatturazione trovato in questa pagina.",
    "banner.tableNotFound": "\u274C Tailride: la tabella delle transazioni di {portal} non \xE8 stata trovata.",
    "banner.loginRequired": "\u{1F510} Tailride: accedi a {portal}, poi esegui di nuovo.",
    "banner.couldNotFetch": "\u274C Tailride: impossibile recuperare le fatture di {portal}.",
    "banner.error": "\u274C Tailride: errore durante l'elaborazione delle fatture di {portal}.",
    "banner.errorPortal": "\u274C Tailride: errore durante l'elaborazione di questo portale.",
    "banner.captureFailed": "\u274C {portal}: Tailride non \xE8 riuscito ad acquisire i PDF scaricati per il caricamento. La scheda resta aperta per il debug.",
    "banner.captureEmpty": "\u274C {portal}: Tailride non ha acquisito alcun dato PDF da caricare. La scheda resta aperta per il debug.",
    "banner.errorConsole": "\u274C Tailride: elaborazione delle fatture di {portal} non riuscita (vedi la console).",
    "banner.failedRetry": "\u274C Tailride: elaborazione delle fatture di {portal} non riuscita. Riprova.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: {count} fattura di {portal} non \xE8 stata acquisita in Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: {count} fatture di {portal} non sono state acquisite in Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: {count} fattura di {portal} non \xE8 stata scaricata.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: {count} fatture di {portal} non sono state scaricate.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: le righe di {portal} non hanno un link di dettaglio da aprire.",
    "banner.foundOnPage_one": "\u2705 Tailride: trovata {count} fattura di {portal} a pagina {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride: trovate {count} fatture di {portal} a pagina {page}.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 raggiunta la data di inizio.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} non risponde pi\xF9. Il resto verr\xE0 raccolto alla prossima scansione.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 verifica della presenza di altre fatture\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 caricamento della pagina {page}\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: caricamento dello storico delle transazioni di {portal}\u2026",
    "banner.processingShort": "\u{1F504} Tailride: elaborazione delle fatture di {portal}\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: elaborazione del periodo {current}/{total}\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: invio di {count} fattura collegata di {portal} per il caricamento\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: invio di {count} fatture collegate di {portal} per il caricamento\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: acquisizione di {count} fattura collegata di {portal} nella pagina\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: acquisizione di {count} fatture collegate di {portal} nella pagina\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F Caricamento di {count} fattura\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F Caricamento di {count} fatture\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F Caricamento di {current}/{total}\u2026",
    "banner.rateLimited": "\u23F3 Limite di richieste raggiunto, attesa di 60 s\u2026",
    "banner.uploadedCount": "\u2705 Caricate {current}/{total}",
    "banner.uploadFailedFor": "\u274C Caricamento non riuscito per {key}",
    "banner.failedFor": "\u274C Non riuscito per {key}",
    "banner.finishedUploading": "\u2705 Caricamento completato: {current}/{total}",
    "progress.label.processedOnPage": "Elaborate nella pagina",
    "progress.label.remaining": "Rimanenti",
    "progress.stage.processingPage": "Elaborazione della pagina",
    "progress.stage.preparingPage": "Preparazione delle fatture della pagina",
    "progress.stage.checkingInvoice": "Verifica della fattura",
    "progress.stage.skippedMissingUrl": "Saltata (URL mancante)",
    "progress.stage.skippedBeforeStartDate": "Saltata (precedente alla data di inizio)",
    "progress.stage.alreadyProcessed": "Gi\xE0 elaborata (in cache)",
    "progress.stage.downloadingDocument": "Download del documento",
    "progress.stage.rateLimited": "Limite di richieste raggiunto, attesa di 60 s",
    "progress.stage.uploading": "Caricamento su Tailride",
    "progress.stage.uploaded": "Caricata",
    "progress.stage.uploadFailed": "Caricamento non riuscito ({key})",
    "progress.stage.failed": "Non riuscita ({key})",
    "progress.stage.pageDone": "Pagina completata (caricate {recent}/{eligible})",
    "progress.stage.loadingNextPage": "Caricamento della pagina successiva",
    "progress.stage.switchingYear_one": "Passaggio all'anno {year} ({count} anno rimanente)",
    "progress.stage.switchingYear_other": "Passaggio all'anno {year} ({count} anni rimanenti)",
    "notify.autoScan.title": "Scansione automatica di Tailride",
    "notify.autoScan.fetched_one": "Recuperata {count} nuova fattura.",
    "notify.autoScan.fetched_other": "Recuperate {count} nuove fatture.",
    "notify.autoScan.none": "Nessuna nuova fattura trovata.",
    "notify.autoScan.attention": "Richiedono attenzione: {portals}.",
    "notify.meta.configMissing": "Configura il Business ID e l'ID account pubblicitario di Meta, oppure aggiungi account nelle Impostazioni.",
    "teach.title": "Tailride \xB7 Insegna un portale",
    "teach.cancel": "Annulla",
    "teach.drag": "Trascina per spostare",
    "teach.intro": "Fai clic su ciascun pulsante, poi sull'elemento corrispondente nella pagina.",
    "teach.defaultName": "Portale personalizzato",
    "teach.namePrompt": "Nome del portale",
    "teach.namePlaceholder": "Nome del portale (es. La mia utenza)",
    "teach.foreground": "Richiede una scheda visibile (le scansioni pianificate la porteranno in primo piano)",
    "teach.foregroundTitle": "Il browser non renderizza le schede non visibili, quindi un portale che costruisce l'elenco delle fatture solo a schermo non trova nulla se scansionato in background.",
    "teach.repairTitle": "Tailride \xB7 Ripara una ricetta",
    "teach.repairIntro": "Verifica le righe delle fatture, la data e il link per il download prima di salvare.",
    "teach.findWithAi": "\u2728 Trova con l'AI",
    "teach.save": "Salva",
    "teach.saveAndRun": "Salva ed esegui",
    "teach.clear": "Cancella",
    "teach.clearStep": "Cancella {step}",
    "teach.matched_one": "{count} riga corrispondente",
    "teach.matched_other": "{count} righe corrispondenti",
    "teach.step.row": "1. Righe delle fatture",
    "teach.step.date": "2. Data (in una riga)",
    "teach.step.price": "3. Importo (facoltativo)",
    "teach.step.link": "4. Link di download",
    "teach.step.id": "Numero di fattura / ordine",
    "teach.step.idHint": "Scegli il numero di fattura o di ordine, cos\xEC le esecuzioni successive riconoscono le fatture gi\xE0 scaricate.",
    "teach.step.filter": "Cella di stato da controllare",
    "teach.step.skipPlaceholder": "Salta le righe che contengono\u2026 (es. inesigibile, annullata)",
    "teach.step.skipHint": "Parole separate da virgole. Lascia la cella vuota per cercare nell'intera riga.",
    "teach.step.skipZero": "Salta le righe con importo pari a zero",
    "teach.step.pointerClicks": "Questo sito ignora i clic normali",
    "teach.step.pointerClicksTitle": "Alcuni siti (menu React/Radix) ignorano i clic ordinari e rispondono solo a una sequenza completa di pressione del mouse.",
    "teach.step.more": "Altre opzioni",
    "teach.pagination.title": "5. Impaginazione",
    "teach.pagination.type.next": "Pulsante Avanti",
    "teach.pagination.type.select": "Menu a discesa dei mesi",
    "teach.pagination.type.items": "Elenco dei mesi (link)",
    "teach.pagination.type.menu": "Menu a comparsa dei mesi",
    "teach.pagination.pick.next": "5. Pagina successiva (facoltativo)",
    "teach.pagination.pick.select": "5. Scegli il menu a discesa",
    "teach.pagination.pick.items": "5. Scegli un link di un mese",
    "teach.pagination.pick.menu": "5b. Scegli un mese nel menu",
    "teach.pagination.pick.menuOpen": "5a. Scegli il pulsante del menu",
    "teach.pagination.hint.next": "Fai clic sul pulsante Avanti / Carica altro (facoltativo).",
    "teach.pagination.hint.select": "Fai clic sul menu a discesa dei mesi/periodi \u2014 Tailride percorre tutte le opzioni.",
    "teach.pagination.hint.items": "Fai clic su un link di mese/periodo \u2014 Tailride li apre tutti.",
    "teach.pagination.hint.menu": "Scegli il pulsante del menu, poi premi 5b e apri il menu nella pagina \u2014 i clic su di esso continuano a funzionare \u2014 e fai clic su un mese al suo interno.",
    "teach.sequence.title": "Download in pi\xF9 passaggi",
    "teach.sequence.record": "\u25CF Registra",
    "teach.sequence.reRecord": "Registra di nuovo",
    "teach.sequence.stop": "\u25A0 Interrompi",
    "teach.sequence.removeStep": "Rimuovi questo passaggio",
    "teach.sequence.recordingHint": "Scarica UNA fattura come faresti normalmente \u2014 apri il menu, fai clic su Scarica. Ogni clic viene registrato. Premi Interrompi quando il file arriva.",
    "teach.sequence.hint": "Serve solo quando la fattura richiede pi\xF9 clic (un menu o una pagina di dettaglio). Altrimenti lascia stare.",
    "teach.sequence.detailTab": "Questa fattura apre una pagina propria. Tailride aprir\xE0 ogni fattura in una scheda in background, cos\xEC il tuo elenco non cambia mai pagina.",
    "teach.sequence.sameRowWarning": "\u26A0 Nessun passaggio avviene all'interno di una riga di fattura, quindi ogni riga scaricherebbe la stessa fattura. Registra di nuovo, iniziando con un clic dentro una delle righe.",
    "teach.action.click": "Fai clic ({where}) {what}",
    "teach.action.waitFor": "Attendi ({where}) {what}",
    "teach.action.sleep": "Attendi {ms} ms",
    "teach.action.back": "Torna all'elenco",
    "teach.scope.page": "pagina",
    "teach.scope.row": "riga",
    "teach.blueprint.detected": "\u2728 Rilevato {portal}",
    "teach.blueprint.apply": "Usa la configurazione integrata",
    "teach.blueprint.applied": "\u2705 Configurazione integrata di {portal} in uso",
    "teach.blueprint.entryUrlLabel": "Indirizzo del portale da aprire a ogni esecuzione",
    "teach.blueprint.entryUrlPlaceholder": "https://fornitore.esempio/fatturazione",
    "teach.blueprint.manual": "Configura manualmente",
    "teach.blueprint.note.stripe": "Questo \xE8 un portale di fatturazione Stripe. Tailride sa gi\xE0 come leggerli \u2014 non serve alcuna registrazione.",
    "teach.blueprint.entryUrlHint.stripe": 'Tailride apre questo indirizzo a ogni esecuzione. Se il tuo fornitore rilascia un link monouso, usa invece la sua pagina "Gestisci la fatturazione".',
    "teach.blueprint.label.stripe": "Portale di fatturazione Stripe",
    "teach.status.blueprintApplied": "Configurazione integrata di {portal} in uso. Assegna un nome e salva.",
    "teach.status.pickRowsFirst": "Scegli prima le righe delle fatture.",
    "teach.status.pickInsideRow": "\xC8 fuori dalle righe delle fatture. Fai clic all\u2019interno di una delle righe evidenziate.",
    "teach.status.clickElement": "Ora fai clic sull'elemento nella pagina\u2026",
    "teach.status.openMenu": "Ora apri il menu nella pagina (quel clic funziona ancora), poi fai clic su un mese al suo interno\u2026",
    "teach.status.selectionCleared": "Selezione cancellata.",
    "teach.status.paginationChanged": "Tipo di impaginazione modificato.",
    "teach.status.manualSetup": "Configura questo portale manualmente.",
    "teach.status.matchedControls_one": "{count} controllo di mese/periodo corrispondente.",
    "teach.status.matchedControls_other": "{count} controlli di mese/periodo corrispondenti.",
    "teach.status.recording": "Registrazione in corso \u2014 ora scarica UNA fattura dalla pagina come faresti normalmente.",
    "teach.status.recorded_one": "Registrato {count} passaggio{anchor}. Fai clic su Interrompi quando la fattura viene scaricata.",
    "teach.status.recorded_other": "Registrati {count} passaggi{anchor}. Fai clic su Interrompi quando la fattura viene scaricata.",
    "teach.status.recordedAnchor": " (riga {row})",
    "teach.status.recordedStopped_one": "Registrato {count} passaggio.",
    "teach.status.recordedStopped_other": "Registrati {count} passaggi.",
    "teach.status.stepLimit": "Limite di passaggi raggiunto ({limit}). Registrazione interrotta.",
    "teach.status.backOnList": "Di nuovo sull'elenco delle fatture \u2014 premi Interrompi per concludere la registrazione.",
    "teach.status.stillOnInvoicePage": "Registrazione ancora in corso sulla pagina della fattura \u2014 scarica la fattura, poi torna indietro.",
    "teach.status.stillRecordingHistory": "Rilevata navigazione nella cronologia \u2014 la registrazione \xE8 ancora attiva.",
    "teach.status.stillOnInvoicePageResume": "Registrazione ancora in corso sulla pagina della fattura \u2014 fai clic su Scarica, poi premi Interrompi.",
    "teach.status.stillRecordingResume": "Registrazione ancora in corso \u2014 premi Interrompi quando la fattura viene scaricata.",
    "teach.status.aiAsking": "\u2728 Sto chiedendo all'AI di trovare le fatture\u2026",
    "teach.status.aiAskingRaw": "\u2728 Sto interrogando l'AI con l'HTML grezzo della pagina\u2026",
    "teach.status.aiError": "Errore dell'AI: {error}",
    "teach.status.aiNoResponse": "nessuna risposta",
    "teach.status.aiProposed_one": "L'AI ha proposto dei selettori. {count} riga corrispondente \u2014 verifica.{filterNote}",
    "teach.status.aiProposed_other": "L'AI ha proposto dei selettori. {count} righe corrispondenti \u2014 verifica.{filterNote}",
    "teach.status.aiFilterNote": ` L'AI ha proposto anche una regola di esclusione \u2014 controlla "Altre opzioni".`,
    "teach.status.aiNothing": "L'AI non \xE8 riuscita a rilevare fatture in questa pagina.",
    "teach.status.nameRequired": "Inserisci un nome per questo portale.",
    "teach.status.rowsRequired": "Scegli prima le righe delle fatture.",
    "teach.status.saved": "\u2705 Salvato!",
    "teach.status.saveFailed": "Salvataggio non riuscito: {error}",
    "teach.validate.stopRecording": "Interrompi prima la registrazione dei passaggi di download.",
    "teach.validate.entryUrl": "Inserisci l'indirizzo web che Tailride deve aprire per raggiungere le tue fatture.",
    "teach.validate.detailLink": "Scegli il link che apre la pagina della fattura (passaggio 4) prima di salvare.",
    "teach.validate.sameRow": "Nessuno dei passaggi registrati avviene all'interno di una riga di fattura, quindi ogni riga scaricherebbe la stessa fattura. Registra di nuovo, iniziando con un clic dentro una delle righe.",
    "teach.validate.rowSelectorInvalid": "Il selettore delle righe delle fatture non \xE8 valido.",
    "teach.validate.rowSelectorNoMatch": "Il selettore delle righe delle fatture non corrisponde a nulla in questa pagina.",
    "teach.validate.selectorNoMatch": "Il selettore di {field} non corrisponde a nulla all'interno delle righe delle fatture.",
    "teach.validate.selectorInvalid": "Il selettore di {field} non \xE8 valido.",
    "teach.field.date": "data",
    "teach.field.amount": "importo",
    "teach.field.link": "link di download",
    "progress.stage.federatedBlocked": "Google non consente l'accesso nelle app: usa invece l'accesso con e-mail o password."
  };

  // src/shared/i18n/messages/runtime/nl.json
  var nl_default = {
    "banner.scanning": "\u{1F504} Tailride: {portal} wordt gescand\u2026",
    "banner.preparing": "\u{1F504} Tailride: {portal} wordt voorbereid\u2026",
    "banner.fetching": "\u{1F504} Tailride: {portal}-facturen worden opgehaald\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: de facturenlijst van {portal} wordt opgehaald\u2026",
    "banner.processing": "\u{1F504} Tailride verwerkt je {portal}-facturen\u2026 Sluit dit venster niet",
    "banner.processingInvoices": "Facturen verwerken\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: pagina {page} wordt gescand\u2026 ({count} factuur gevonden)",
    "banner.scanningPage_other": "\u{1F504} Tailride: pagina {page} wordt gescand\u2026 ({count} facturen gevonden)",
    "banner.readingPage": "\u{1F504} Tailride: {portal}-pagina {page}/{total} wordt gelezen\u2026",
    "banner.entries_one": "\u{1F504} Tailride: {count} {portal}-item gevonden. Bezig met verwerken\u2026",
    "banner.entries_other": "\u{1F504} Tailride: {count} {portal}-items gevonden. Bezig met verwerken\u2026",
    "banner.processingItem": "\u{1F504} Tailride: {current}/{total} wordt verwerkt\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: factuur {current}/{total} wordt gedownload\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: bon {current}/{total} wordt gedownload\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: {current}/{total} {portal}-facturen gedownload\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: {count} {portal}-factuur wordt gedownload\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: {count} {portal}-facturen worden gedownload\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: factuur {current}/{total} wordt geopend\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: {portal}-factuur {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: {count} {portal}-factuurpagina wordt geopend\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: {count} {portal}-factuurpagina's worden geopend\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: {portal}-factuur {current}/{total} wordt opgehaald\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: factuur-pdf {count} vastgelegd\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: {count} {portal}-factuurpagina wordt vastgelegd\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: {count} {portal}-factuurpagina's worden vastgelegd\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: {count} {portal}-factuur wordt in de pagina vastgelegd\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: {count} {portal}-facturen worden in de pagina vastgelegd\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: {portal}-facturen worden vastgelegd (maximaal {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: {count} factuur vastgelegd\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: {count} facturen vastgelegd\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: {count} {portal}-factuur wordt ge\xFCpload\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: {count} {portal}-facturen worden ge\xFCpload\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: {count} {portal}-factuur wordt verstuurd om te uploaden\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: {count} {portal}-facturen worden verstuurd om te uploaden\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: wachten op de gegenereerde pdf-gegevens\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: browserdownloads worden in de gaten gehouden om te uploaden\u2026",
    "banner.foundSending_one": "\u2705 Tailride: {count} {portal}-factuur gevonden. Wordt verstuurd om te downloaden.",
    "banner.foundSending_other": "\u2705 Tailride: {count} {portal}-facturen gevonden. Worden verstuurd om te downloaden.",
    "banner.sendingForDownload_one": "\u2705 Tailride: {count} {portal}-factuur wordt verstuurd om te downloaden.",
    "banner.sendingForDownload_other": "\u2705 Tailride: {count} {portal}-facturen worden verstuurd om te downloaden.",
    "banner.startedDownloads_one": "\u2705 Tailride: download van {count} {portal}-factuur gestart.",
    "banner.startedDownloads_other": "\u2705 Tailride: downloads van {count} {portal}-facturen gestart.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: {current}/{total} downloads van {portal}-facturen gestart.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: {count} nieuwe {portal}-factuur gedownload.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: {count} nieuwe {portal}-facturen gedownload.",
    "banner.processedInvoices_one": "\u2705 Tailride: {count} {portal}-factuur verwerkt.",
    "banner.processedInvoices_other": "\u2705 Tailride: {count} {portal}-facturen verwerkt.",
    "banner.processedItems_one": "\u2705 Tailride: {count} {portal}-item verwerkt. Facturen verstuurd om te downloaden.",
    "banner.processedItems_other": "\u2705 Tailride: {count} {portal}-items verwerkt. Facturen verstuurd om te downloaden.",
    "banner.allProcessed": "\u2705 Tailride: alle facturen zijn verwerkt!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 de laatste pagina is bereikt.",
    "banner.none": "\u2705 Tailride: geen nieuwe {portal}-facturen gevonden.",
    "banner.noneFound": "\u2705 Tailride: geen facturen gevonden op {portal}.",
    "banner.nonePeriod": "\u2705 Tailride: geen nieuwe facturen gevonden voor de gekozen periode.",
    "banner.noneStartDate": "\u2705 Tailride: geen facturen die aan je startdatum voldoen.",
    "banner.noPeriods": "\u274C Tailride: geen factureringsperiodes gevonden op deze pagina.",
    "banner.tableNotFound": "\u274C Tailride: de transactietabel van {portal} is niet gevonden.",
    "banner.loginRequired": "\u{1F510} Tailride: log in op {portal} en voer daarna opnieuw uit.",
    "banner.couldNotFetch": "\u274C Tailride: kon de {portal}-facturen niet ophalen.",
    "banner.error": "\u274C Tailride: fout bij het verwerken van de {portal}-facturen.",
    "banner.errorPortal": "\u274C Tailride: fout bij het verwerken van dit portaal.",
    "banner.captureFailed": "\u274C {portal}: Tailride kon de gedownloade pdf's niet vastleggen om te uploaden. Het tabblad blijft open om fouten op te sporen.",
    "banner.captureEmpty": "\u274C {portal}: Tailride heeft geen pdf-gegevens vastgelegd om te uploaden. Het tabblad blijft open om fouten op te sporen.",
    "banner.errorConsole": "\u274C Tailride: verwerken van de {portal}-facturen mislukt (zie console).",
    "banner.failedRetry": "\u274C Tailride: verwerken van de {portal}-facturen mislukt. Probeer het opnieuw.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: {count} {portal}-factuur kon niet worden vastgelegd in Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: {count} {portal}-facturen konden niet worden vastgelegd in Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: {count} {portal}-factuur kon niet worden gedownload.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: {count} {portal}-facturen konden niet worden gedownload.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: {portal}-rijen hebben geen detaillink om te openen.",
    "banner.foundOnPage_one": "\u2705 Tailride: {count} {portal}-factuur gevonden op pagina {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride: {count} {portal}-facturen gevonden op pagina {page}.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 de startdatum is bereikt.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} reageert niet meer. De rest wordt bij de volgende scan opgehaald.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 er wordt gekeken of er meer facturen zijn\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 pagina {page} wordt geladen\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: de transactiegeschiedenis van {portal} wordt geladen\u2026",
    "banner.processingShort": "\u{1F504} Tailride: {portal}-facturen worden verwerkt\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: periode {current}/{total} wordt verwerkt\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: {count} gekoppelde {portal}-factuur wordt verstuurd om te uploaden\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: {count} gekoppelde {portal}-facturen worden verstuurd om te uploaden\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: {count} gekoppelde {portal}-factuur wordt in de pagina vastgelegd\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: {count} gekoppelde {portal}-facturen worden in de pagina vastgelegd\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F {count} factuur wordt ge\xFCpload\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F {count} facturen worden ge\xFCpload\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F {current}/{total} wordt ge\xFCpload\u2026",
    "banner.rateLimited": "\u23F3 Verzoeklimiet bereikt, 60 s wachten\u2026",
    "banner.uploadedCount": "\u2705 {current}/{total} ge\xFCpload",
    "banner.uploadFailedFor": "\u274C Uploaden mislukt voor {key}",
    "banner.failedFor": "\u274C Mislukt voor {key}",
    "banner.finishedUploading": "\u2705 Uploaden voltooid: {current}/{total}",
    "progress.label.processedOnPage": "Verwerkt op pagina",
    "progress.label.remaining": "Resterend",
    "progress.stage.processingPage": "Pagina verwerken",
    "progress.stage.preparingPage": "Facturen op de pagina voorbereiden",
    "progress.stage.checkingInvoice": "Factuur controleren",
    "progress.stage.skippedMissingUrl": "Overgeslagen (URL ontbreekt)",
    "progress.stage.skippedBeforeStartDate": "Overgeslagen (v\xF3\xF3r de startdatum)",
    "progress.stage.alreadyProcessed": "Al verwerkt (uit cache)",
    "progress.stage.downloadingDocument": "Document downloaden",
    "progress.stage.rateLimited": "Verzoeklimiet bereikt, 60 s wachten",
    "progress.stage.uploading": "Uploaden naar Tailride",
    "progress.stage.uploaded": "Ge\xFCpload",
    "progress.stage.uploadFailed": "Uploaden mislukt ({key})",
    "progress.stage.failed": "Mislukt ({key})",
    "progress.stage.pageDone": "Pagina klaar ({recent}/{eligible} ge\xFCpload)",
    "progress.stage.loadingNextPage": "Volgende pagina laden",
    "progress.stage.switchingYear_one": "Overschakelen naar {year} (nog {count} jaar te gaan)",
    "progress.stage.switchingYear_other": "Overschakelen naar {year} (nog {count} jaren te gaan)",
    "notify.autoScan.title": "Automatische Tailride-scan",
    "notify.autoScan.fetched_one": "{count} nieuwe factuur opgehaald.",
    "notify.autoScan.fetched_other": "{count} nieuwe facturen opgehaald.",
    "notify.autoScan.none": "Geen nieuwe facturen gevonden.",
    "notify.autoScan.attention": "Vraagt om aandacht: {portals}.",
    "notify.meta.configMissing": "Stel het Meta Business ID en advertentieaccount-ID in, of voeg accounts toe bij Instellingen.",
    "teach.title": "Tailride \xB7 Een portaal aanleren",
    "teach.cancel": "Annuleren",
    "teach.drag": "Sleep om te verplaatsen",
    "teach.intro": "Klik op elke knop en klik daarna op het bijbehorende element op de pagina.",
    "teach.defaultName": "Eigen portaal",
    "teach.namePrompt": "Naam van het portaal",
    "teach.namePlaceholder": "Naam van het portaal (bijv. Mijn energieleverancier)",
    "teach.foreground": "Heeft een zichtbaar tabblad nodig (geplande scans zetten het op de voorgrond)",
    "teach.foregroundTitle": "De browser rendert tabbladen die niet zichtbaar zijn niet, dus een portaal dat zijn facturenlijst alleen op het scherm opbouwt, vindt niets bij een scan op de achtergrond.",
    "teach.repairTitle": "Tailride \xB7 Een recept herstellen",
    "teach.repairIntro": "Controleer de factuurregels, de datum en de downloadlink voordat je opslaat.",
    "teach.findWithAi": "\u2728 Zoeken met AI",
    "teach.save": "Opslaan",
    "teach.saveAndRun": "Opslaan en uitvoeren",
    "teach.clear": "Wissen",
    "teach.clearStep": "{step} wissen",
    "teach.matched_one": "{count} rij gevonden",
    "teach.matched_other": "{count} rijen gevonden",
    "teach.step.row": "1. Factuurrijen",
    "teach.step.date": "2. Datum (in een rij)",
    "teach.step.price": "3. Bedrag (optioneel)",
    "teach.step.link": "4. Downloadlink",
    "teach.step.id": "Factuur- / ordernummer",
    "teach.step.idHint": "Kies het factuur- of ordernummer, zodat volgende runs facturen herkennen die al zijn gedownload.",
    "teach.step.filter": "Statuscel om te controleren",
    "teach.step.skipPlaceholder": "Rijen overslaan met\u2026 (bijv. oninbaar, vervallen)",
    "teach.step.skipHint": "Woorden gescheiden door komma's. Laat de cel leeg om de hele rij te doorzoeken.",
    "teach.step.skipZero": "Rijen met bedrag nul overslaan",
    "teach.step.pointerClicks": "Deze site negeert gewone klikken",
    "teach.step.pointerClicksTitle": "Sommige sites (React-/Radix-menu's) negeren gewone klikken en reageren alleen op een volledige muisklikreeks.",
    "teach.step.more": "Meer opties",
    "teach.pagination.title": "5. Paginering",
    "teach.pagination.type.next": "Volgende-knop",
    "teach.pagination.type.select": "Maandkeuzelijst",
    "teach.pagination.type.items": "Maandlijst (links)",
    "teach.pagination.type.menu": "Maandpop-upmenu",
    "teach.pagination.pick.next": "5. Volgende pagina (optioneel)",
    "teach.pagination.pick.select": "5. Kies de keuzelijst",
    "teach.pagination.pick.items": "5. Kies een maandlink",
    "teach.pagination.pick.menu": "5b. Kies een maand in het menu",
    "teach.pagination.pick.menuOpen": "5a. Kies de menuknop",
    "teach.pagination.hint.next": "Klik op de knop Volgende / Meer laden (optioneel).",
    "teach.pagination.hint.select": "Klik op de maand-/periodekeuzelijst \u2014 Tailride loopt elke optie langs.",
    "teach.pagination.hint.items": "Klik op \xE9\xE9n maand-/periodelink \u2014 Tailride klikt ze allemaal aan.",
    "teach.pagination.hint.menu": "Kies de menuknop, druk daarna op 5b en open het menu op de pagina \u2014 klikken erop werkt gewoon \u2014 en klik op \xE9\xE9n maand erin.",
    "teach.sequence.title": "Download in meerdere stappen",
    "teach.sequence.record": "\u25CF Opnemen",
    "teach.sequence.reRecord": "Opnieuw opnemen",
    "teach.sequence.stop": "\u25A0 Stoppen",
    "teach.sequence.removeStep": "Deze stap verwijderen",
    "teach.sequence.recordingHint": "Download \xC9\xC9N factuur zoals je dat normaal zou doen \u2014 open het menu, klik op Downloaden. Elke klik wordt vastgelegd. Druk op Stoppen zodra het bestand binnen is.",
    "teach.sequence.hint": "Alleen nodig als een factuur meerdere klikken kost (een menu of een detailpagina). Laat dit anders met rust.",
    "teach.sequence.detailTab": "Deze factuur opent een eigen pagina. Tailride opent elke factuur in een achtergrondtabblad, zodat je lijst nooit wegnavigeert.",
    "teach.sequence.sameRowWarning": "\u26A0 Geen enkele stap vindt plaats binnen een factuurrij, dus elke rij zou dezelfde factuur downloaden. Neem opnieuw op en begin met een klik binnen een van de rijen.",
    "teach.action.click": "Klikken ({where}) {what}",
    "teach.action.waitFor": "Wachten op ({where}) {what}",
    "teach.action.sleep": "{ms} ms wachten",
    "teach.action.back": "Terug naar de lijst",
    "teach.scope.page": "pagina",
    "teach.scope.row": "rij",
    "teach.blueprint.detected": "\u2728 {portal} herkend",
    "teach.blueprint.apply": "Ingebouwde configuratie gebruiken",
    "teach.blueprint.applied": "\u2705 De ingebouwde configuratie voor {portal} wordt gebruikt",
    "teach.blueprint.entryUrlLabel": "Portaaladres dat bij elke run wordt geopend",
    "teach.blueprint.entryUrlPlaceholder": "https://leverancier.voorbeeld/facturen",
    "teach.blueprint.manual": "Toch handmatig instellen",
    "teach.blueprint.note.stripe": "Dit is een Stripe-factureringsportaal. Tailride kan deze al lezen \u2014 opnemen is niet nodig.",
    "teach.blueprint.entryUrlHint.stripe": 'Tailride opent dit adres bij elke run. Geeft je leverancier een eenmalige link, gebruik dan hun pagina "Facturering beheren".',
    "teach.blueprint.label.stripe": "Stripe-factureringsportaal",
    "teach.status.blueprintApplied": "De ingebouwde configuratie voor {portal} wordt gebruikt. Geef het een naam en sla het op.",
    "teach.status.pickRowsFirst": "Kies eerst de factuurrijen.",
    "teach.status.pickInsideRow": "Dat valt buiten de factuurregels. Klik in een van de gemarkeerde regels.",
    "teach.status.clickElement": "Klik nu op het element op de pagina\u2026",
    "teach.status.openMenu": "Open nu het menu op de pagina (die klik werkt gewoon) en klik daarna op \xE9\xE9n maand erin\u2026",
    "teach.status.selectionCleared": "Selectie gewist.",
    "teach.status.paginationChanged": "Type paginering gewijzigd.",
    "teach.status.manualSetup": "Stel dit portaal handmatig in.",
    "teach.status.matchedControls_one": "{count} maand-/periodeknop gevonden.",
    "teach.status.matchedControls_other": "{count} maand-/periodeknoppen gevonden.",
    "teach.status.recording": "Opnemen \u2014 download nu \xC9\xC9N factuur op de pagina zoals je dat normaal zou doen.",
    "teach.status.recorded_one": "{count} stap opgenomen{anchor}. Klik op Stoppen zodra de factuur wordt gedownload.",
    "teach.status.recorded_other": "{count} stappen opgenomen{anchor}. Klik op Stoppen zodra de factuur wordt gedownload.",
    "teach.status.recordedAnchor": " (rij {row})",
    "teach.status.recordedStopped_one": "{count} stap opgenomen.",
    "teach.status.recordedStopped_other": "{count} stappen opgenomen.",
    "teach.status.stepLimit": "Stappenlimiet bereikt ({limit}). Opname gestopt.",
    "teach.status.backOnList": "Terug op de facturenlijst \u2014 druk op Stoppen om de opname af te ronden.",
    "teach.status.stillOnInvoicePage": "Nog aan het opnemen op de factuurpagina \u2014 download de factuur en ga daarna terug.",
    "teach.status.stillRecordingHistory": "Navigatie in de geschiedenis gedetecteerd \u2014 de opname loopt nog.",
    "teach.status.stillOnInvoicePageResume": "Nog aan het opnemen op de factuurpagina \u2014 klik op Downloaden en druk daarna op Stoppen.",
    "teach.status.stillRecordingResume": "Nog aan het opnemen \u2014 druk op Stoppen zodra de factuur wordt gedownload.",
    "teach.status.aiAsking": "\u2728 AI wordt gevraagd facturen te vinden\u2026",
    "teach.status.aiAskingRaw": "\u2728 AI wordt gevraagd met de ruwe pagina-HTML\u2026",
    "teach.status.aiError": "AI-fout: {error}",
    "teach.status.aiNoResponse": "geen antwoord",
    "teach.status.aiProposed_one": "AI heeft selectors voorgesteld. {count} rij gevonden \u2014 controleer dit even.{filterNote}",
    "teach.status.aiProposed_other": "AI heeft selectors voorgesteld. {count} rijen gevonden \u2014 controleer dit even.{filterNote}",
    "teach.status.aiFilterNote": ' AI stelde ook een overslaanregel voor \u2014 bekijk "Meer opties".',
    "teach.status.aiNothing": "AI kon op deze pagina geen facturen herkennen.",
    "teach.status.nameRequired": "Voer een naam in voor dit portaal.",
    "teach.status.rowsRequired": "Kies eerst de factuurrijen.",
    "teach.status.saved": "\u2705 Opgeslagen!",
    "teach.status.saveFailed": "Opslaan mislukt: {error}",
    "teach.validate.stopRecording": "Stop eerst met het opnemen van de downloadstappen.",
    "teach.validate.entryUrl": "Voer het webadres in dat Tailride moet openen om bij je facturen te komen.",
    "teach.validate.detailLink": "Kies v\xF3\xF3r het opslaan de link die de factuurpagina opent (stap 4).",
    "teach.validate.sameRow": "Geen van de opgenomen stappen vindt plaats binnen een factuurrij, dus elke rij zou dezelfde factuur downloaden. Neem opnieuw op en begin met een klik binnen een van de rijen.",
    "teach.validate.rowSelectorInvalid": "De selector voor factuurrijen is ongeldig.",
    "teach.validate.rowSelectorNoMatch": "De selector voor factuurrijen komt met niets op deze pagina overeen.",
    "teach.validate.selectorNoMatch": "De selector voor {field} komt binnen geen enkele factuurrij overeen.",
    "teach.validate.selectorInvalid": "De selector voor {field} is ongeldig.",
    "teach.field.date": "datum",
    "teach.field.amount": "bedrag",
    "teach.field.link": "downloadlink",
    "progress.stage.federatedBlocked": "Google logt niet in binnen apps \u2013 gebruik in plaats daarvan e-mail of wachtwoord."
  };

  // src/shared/i18n/messages/runtime/pt_PT.json
  var pt_PT_default = {
    "banner.scanning": "\u{1F504} Tailride: a analisar {portal}\u2026",
    "banner.preparing": "\u{1F504} Tailride: a preparar {portal}\u2026",
    "banner.fetching": "\u{1F504} Tailride: a obter as faturas de {portal}\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: a obter a lista de faturas de {portal}\u2026",
    "banner.processing": "\u{1F504} O Tailride est\xE1 a processar as suas faturas de {portal}\u2026 N\xE3o feche esta janela",
    "banner.processingInvoices": "A processar as faturas\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: a analisar a p\xE1gina {page}\u2026 ({count} fatura encontrada)",
    "banner.scanningPage_other": "\u{1F504} Tailride: a analisar a p\xE1gina {page}\u2026 ({count} faturas encontradas)",
    "banner.readingPage": "\u{1F504} Tailride: a ler a p\xE1gina {page}/{total} de {portal}\u2026",
    "banner.entries_one": "\u{1F504} Tailride: {count} entrada de {portal} encontrada. A processar\u2026",
    "banner.entries_other": "\u{1F504} Tailride: {count} entradas de {portal} encontradas. A processar\u2026",
    "banner.processingItem": "\u{1F504} Tailride: a processar {current}/{total}\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: a transferir a fatura {current}/{total}\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: a transferir o recibo {current}/{total}\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: {current}/{total} faturas de {portal} transferidas\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: a transferir {count} fatura de {portal}\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: a transferir {count} faturas de {portal}\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: a abrir a fatura {current}/{total}\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: fatura de {portal} {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: a abrir {count} p\xE1gina de fatura de {portal}\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: a abrir {count} p\xE1ginas de faturas de {portal}\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: a obter a fatura {current}/{total} de {portal}\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: PDF de fatura capturado {count}\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: a capturar {count} p\xE1gina de fatura de {portal}\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: a capturar {count} p\xE1ginas de faturas de {portal}\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: a capturar {count} fatura de {portal} na p\xE1gina\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: a capturar {count} faturas de {portal} na p\xE1gina\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: a capturar faturas de {portal} (at\xE9 {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: {count} fatura capturada\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: {count} faturas capturadas\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: a enviar {count} fatura de {portal}\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: a enviar {count} faturas de {portal}\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: a enviar {count} fatura de {portal} para carregamento\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: a enviar {count} faturas de {portal} para carregamento\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: a aguardar os dados do PDF gerado\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: a vigiar as transfer\xEAncias do navegador para carregamento\u2026",
    "banner.foundSending_one": "\u2705 Tailride: {count} fatura de {portal} encontrada. A enviar para transfer\xEAncia.",
    "banner.foundSending_other": "\u2705 Tailride: {count} faturas de {portal} encontradas. A enviar para transfer\xEAncia.",
    "banner.sendingForDownload_one": "\u2705 Tailride: {count} fatura de {portal} enviada para transfer\xEAncia.",
    "banner.sendingForDownload_other": "\u2705 Tailride: {count} faturas de {portal} enviadas para transfer\xEAncia.",
    "banner.startedDownloads_one": "\u2705 Tailride: {count} transfer\xEAncia de fatura de {portal} iniciada.",
    "banner.startedDownloads_other": "\u2705 Tailride: {count} transfer\xEAncias de faturas de {portal} iniciadas.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: {current}/{total} transfer\xEAncias de faturas de {portal} iniciadas.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: {count} nova fatura de {portal} transferida.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: {count} novas faturas de {portal} transferidas.",
    "banner.processedInvoices_one": "\u2705 Tailride: {count} fatura de {portal} processada.",
    "banner.processedInvoices_other": "\u2705 Tailride: {count} faturas de {portal} processadas.",
    "banner.processedItems_one": "\u2705 Tailride: {count} registo de {portal} processado. Faturas enviadas para transfer\xEAncia.",
    "banner.processedItems_other": "\u2705 Tailride: {count} registos de {portal} processados. Faturas enviadas para transfer\xEAncia.",
    "banner.allProcessed": "\u2705 Tailride: todas as faturas foram processadas com sucesso!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 \xFAltima p\xE1gina alcan\xE7ada.",
    "banner.none": "\u2705 Tailride: n\xE3o h\xE1 novas faturas de {portal}.",
    "banner.noneFound": "\u2705 Tailride: n\xE3o foram encontradas faturas em {portal}.",
    "banner.nonePeriod": "\u2705 Tailride: n\xE3o h\xE1 novas faturas no per\xEDodo selecionado.",
    "banner.noneStartDate": "\u2705 Tailride: nenhuma fatura corresponde \xE0 sua data de in\xEDcio.",
    "banner.noPeriods": "\u274C Tailride: n\xE3o foram encontrados per\xEDodos de fatura\xE7\xE3o nesta p\xE1gina.",
    "banner.tableNotFound": "\u274C Tailride: a tabela de transa\xE7\xF5es de {portal} n\xE3o foi encontrada.",
    "banner.loginRequired": "\u{1F510} Tailride: inicie sess\xE3o em {portal} e execute novamente.",
    "banner.couldNotFetch": "\u274C Tailride: n\xE3o foi poss\xEDvel obter as faturas de {portal}.",
    "banner.error": "\u274C Tailride: erro ao processar as faturas de {portal}.",
    "banner.errorPortal": "\u274C Tailride: erro ao processar este portal.",
    "banner.captureFailed": "\u274C {portal}: o Tailride n\xE3o conseguiu capturar os PDF transferidos para envio. O separador fica aberto para diagn\xF3stico.",
    "banner.captureEmpty": "\u274C {portal}: o Tailride n\xE3o capturou dados PDF para enviar. O separador fica aberto para diagn\xF3stico.",
    "banner.errorConsole": "\u274C Tailride: falha ao processar as faturas de {portal} (ver consola).",
    "banner.failedRetry": "\u274C Tailride: falha ao processar as faturas de {portal}. Tente novamente.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: n\xE3o foi poss\xEDvel capturar {count} fatura de {portal} no Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: n\xE3o foi poss\xEDvel capturar {count} faturas de {portal} no Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: n\xE3o foi poss\xEDvel transferir {count} fatura de {portal}.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: n\xE3o foi poss\xEDvel transferir {count} faturas de {portal}.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: as linhas de {portal} n\xE3o t\xEAm liga\xE7\xE3o de detalhe para abrir.",
    "banner.foundOnPage_one": "\u2705 Tailride: {count} fatura de {portal} encontrada na p\xE1gina {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride: {count} faturas de {portal} encontradas na p\xE1gina {page}.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 data de in\xEDcio alcan\xE7ada.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} deixou de responder. O resto ser\xE1 recolhido na pr\xF3xima an\xE1lise.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 a procurar mais faturas\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 a carregar a p\xE1gina {page}\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: a carregar o hist\xF3rico de transa\xE7\xF5es de {portal}\u2026",
    "banner.processingShort": "\u{1F504} Tailride: a processar as faturas de {portal}\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: a processar o per\xEDodo {current}/{total}\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: a enviar {count} fatura ligada de {portal} para carregamento\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: a enviar {count} faturas ligadas de {portal} para carregamento\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: a capturar {count} fatura ligada de {portal} na p\xE1gina\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: a capturar {count} faturas ligadas de {portal} na p\xE1gina\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F A enviar {count} fatura\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F A enviar {count} faturas\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F A enviar {current}/{total}\u2026",
    "banner.rateLimited": "\u23F3 Limite atingido, a aguardar 60 s\u2026",
    "banner.uploadedCount": "\u2705 {current}/{total} enviadas",
    "banner.uploadFailedFor": "\u274C Falha no envio de {key}",
    "banner.failedFor": "\u274C Falhou para {key}",
    "banner.finishedUploading": "\u2705 Envio conclu\xEDdo: {current}/{total}",
    "progress.label.processedOnPage": "Processadas na p\xE1gina",
    "progress.label.remaining": "Restantes",
    "progress.stage.processingPage": "A processar a p\xE1gina",
    "progress.stage.preparingPage": "A preparar as faturas da p\xE1gina",
    "progress.stage.checkingInvoice": "A verificar a fatura",
    "progress.stage.skippedMissingUrl": "Ignorada (URL em falta)",
    "progress.stage.skippedBeforeStartDate": "Ignorada (anterior \xE0 data de in\xEDcio)",
    "progress.stage.alreadyProcessed": "J\xE1 processada (em cache)",
    "progress.stage.downloadingDocument": "A transferir o documento",
    "progress.stage.rateLimited": "Limite atingido, a aguardar 60 s",
    "progress.stage.uploading": "A enviar para o Tailride",
    "progress.stage.uploaded": "Enviada",
    "progress.stage.uploadFailed": "Falha no envio ({key})",
    "progress.stage.failed": "Falhou ({key})",
    "progress.stage.pageDone": "P\xE1gina conclu\xEDda ({recent}/{eligible} enviadas)",
    "progress.stage.loadingNextPage": "A carregar a p\xE1gina seguinte",
    "progress.stage.switchingYear_one": "A mudar para o ano {year} (falta {count} ano)",
    "progress.stage.switchingYear_other": "A mudar para o ano {year} (faltam {count} anos)",
    "notify.autoScan.title": "An\xE1lise autom\xE1tica do Tailride",
    "notify.autoScan.fetched_one": "{count} nova fatura obtida.",
    "notify.autoScan.fetched_other": "{count} novas faturas obtidas.",
    "notify.autoScan.none": "N\xE3o foram encontradas novas faturas.",
    "notify.autoScan.attention": "Requer aten\xE7\xE3o: {portals}.",
    "notify.meta.configMissing": "Configure o ID de neg\xF3cio e o ID da conta publicit\xE1ria da Meta, ou adicione contas nas defini\xE7\xF5es.",
    "teach.title": "Tailride \xB7 Ensinar um portal",
    "teach.cancel": "Cancelar",
    "teach.drag": "Arraste para mover",
    "teach.intro": "Clique em cada bot\xE3o e depois no elemento correspondente na p\xE1gina.",
    "teach.defaultName": "Portal personalizado",
    "teach.namePrompt": "Nome do portal",
    "teach.namePlaceholder": "Nome do portal (ex.: O meu fornecedor)",
    "teach.foreground": "Precisa de um separador vis\xEDvel (as an\xE1lises agendadas colocam-no em primeiro plano)",
    "teach.foregroundTitle": "O navegador n\xE3o desenha separadores que n\xE3o est\xE3o vis\xEDveis, por isso um portal que s\xF3 constr\xF3i a lista de faturas no ecr\xE3 n\xE3o encontra nada quando \xE9 analisado em segundo plano.",
    "teach.repairTitle": "Tailride \xB7 Corrigir uma receita",
    "teach.repairIntro": "Reveja as linhas das faturas, a data e a liga\xE7\xE3o de transfer\xEAncia antes de guardar.",
    "teach.findWithAi": "\u2728 Encontrar com IA",
    "teach.save": "Guardar",
    "teach.saveAndRun": "Guardar e executar",
    "teach.clear": "Limpar",
    "teach.clearStep": "Limpar {step}",
    "teach.matched_one": "{count} linha correspondente",
    "teach.matched_other": "{count} linhas correspondentes",
    "teach.step.row": "1. Linhas de faturas",
    "teach.step.date": "2. Data (numa linha)",
    "teach.step.price": "3. Montante (opcional)",
    "teach.step.link": "4. Liga\xE7\xE3o de transfer\xEAncia",
    "teach.step.id": "N\xFAmero da fatura / da encomenda",
    "teach.step.idHint": "Selecione o n\xFAmero da fatura ou da encomenda para que as execu\xE7\xF5es seguintes reconhe\xE7am as faturas j\xE1 transferidas.",
    "teach.step.filter": "C\xE9lula de estado a verificar",
    "teach.step.skipPlaceholder": "Ignorar linhas que contenham\u2026 (ex.: incobr\xE1vel, anulada)",
    "teach.step.skipHint": "Palavras separadas por v\xEDrgulas. Deixe a c\xE9lula por definir para procurar em toda a linha.",
    "teach.step.skipZero": "Ignorar linhas com montante zero",
    "teach.step.pointerClicks": "Este site ignora cliques normais",
    "teach.step.pointerClicksTitle": "Alguns sites (menus React/Radix) ignoram cliques comuns e s\xF3 respondem a uma sequ\xEAncia completa de press\xE3o do rato.",
    "teach.step.more": "Mais op\xE7\xF5es",
    "teach.pagination.title": "5. Pagina\xE7\xE3o",
    "teach.pagination.type.next": "Bot\xE3o Seguinte",
    "teach.pagination.type.select": "Lista pendente de meses",
    "teach.pagination.type.items": "Lista de meses (liga\xE7\xF5es)",
    "teach.pagination.type.menu": "Menu suspenso de meses",
    "teach.pagination.pick.next": "5. P\xE1gina seguinte (opcional)",
    "teach.pagination.pick.select": "5. Selecionar a lista pendente",
    "teach.pagination.pick.items": "5. Selecionar uma liga\xE7\xE3o de m\xEAs",
    "teach.pagination.pick.menu": "5b. Selecionar um m\xEAs no menu",
    "teach.pagination.pick.menuOpen": "5a. Selecionar o bot\xE3o do menu",
    "teach.pagination.hint.next": "Clique no bot\xE3o Seguinte / Carregar mais (opcional).",
    "teach.pagination.hint.select": "Clique na lista pendente de meses/per\xEDodos \u2014 o Tailride percorre todas as op\xE7\xF5es.",
    "teach.pagination.hint.items": "Clique numa liga\xE7\xE3o de m\xEAs/per\xEDodo \u2014 o Tailride percorre-as todas.",
    "teach.pagination.hint.menu": "Selecione o bot\xE3o do menu, prima 5b, abra o menu na p\xE1gina \u2014 os cliques continuam a funcionar \u2014 e clique num m\xEAs l\xE1 dentro.",
    "teach.sequence.title": "Transfer\xEAncia em v\xE1rios passos",
    "teach.sequence.record": "\u25CF Gravar",
    "teach.sequence.reRecord": "Gravar de novo",
    "teach.sequence.stop": "\u25A0 Parar",
    "teach.sequence.removeStep": "Remover este passo",
    "teach.sequence.recordingHint": "Transfira UMA fatura como faria normalmente \u2014 abra o menu, clique em Transferir. Cada clique est\xE1 a ser registado. Prima Parar quando o ficheiro chegar.",
    "teach.sequence.hint": "S\xF3 \xE9 necess\xE1rio quando a fatura exige v\xE1rios cliques (um menu ou uma p\xE1gina de detalhe). Caso contr\xE1rio, deixe esta sec\xE7\xE3o como est\xE1.",
    "teach.sequence.detailTab": "Esta fatura abre a sua pr\xF3pria p\xE1gina. O Tailride abrir\xE1 cada fatura num separador em segundo plano, para que a sua lista nunca saia do ecr\xE3.",
    "teach.sequence.sameRowWarning": "\u26A0 Nenhum passo acontece dentro de uma linha de fatura, por isso todas as linhas transfeririam a mesma fatura. Grave de novo, come\xE7ando por um clique dentro de uma das linhas.",
    "teach.action.click": "Clique ({where}) {what}",
    "teach.action.waitFor": "Aguardar por ({where}) {what}",
    "teach.action.sleep": "Aguardar {ms} ms",
    "teach.action.back": "Voltar \xE0 lista",
    "teach.scope.page": "p\xE1gina",
    "teach.scope.row": "linha",
    "teach.blueprint.detected": "\u2728 {portal} detetado",
    "teach.blueprint.apply": "Usar a configura\xE7\xE3o integrada",
    "teach.blueprint.applied": "\u2705 A usar a configura\xE7\xE3o integrada de {portal}",
    "teach.blueprint.entryUrlLabel": "Endere\xE7o do portal a abrir em cada execu\xE7\xE3o",
    "teach.blueprint.entryUrlPlaceholder": "https://fornecedor.exemplo/faturacao",
    "teach.blueprint.manual": "Configurar manualmente",
    "teach.blueprint.note.stripe": "Este \xE9 um portal de fatura\xE7\xE3o Stripe. O Tailride j\xE1 sabe l\xEA-los \u2014 n\xE3o \xE9 preciso gravar.",
    "teach.blueprint.entryUrlHint.stripe": "O Tailride abre este endere\xE7o em cada execu\xE7\xE3o. Se o seu fornecedor emitir uma liga\xE7\xE3o de utiliza\xE7\xE3o \xFAnica, indique antes a p\xE1gina \xABGerir fatura\xE7\xE3o\xBB.",
    "teach.blueprint.label.stripe": "Portal de fatura\xE7\xE3o Stripe",
    "teach.status.blueprintApplied": "A usar a configura\xE7\xE3o integrada de {portal}. D\xEA-lhe um nome e guarde.",
    "teach.status.pickRowsFirst": "Selecione primeiro as linhas de faturas.",
    "teach.status.pickInsideRow": "Isso est\xE1 fora das linhas de faturas. Clique dentro de uma das linhas destacadas.",
    "teach.status.clickElement": "Clique agora no elemento na p\xE1gina\u2026",
    "teach.status.openMenu": "Abra agora o menu na p\xE1gina (esse clique continua a funcionar) e clique num m\xEAs l\xE1 dentro\u2026",
    "teach.status.selectionCleared": "Sele\xE7\xE3o limpa.",
    "teach.status.paginationChanged": "Tipo de pagina\xE7\xE3o alterado.",
    "teach.status.manualSetup": "Configure este portal manualmente.",
    "teach.status.matchedControls_one": "{count} controlo de m\xEAs/per\xEDodo correspondente.",
    "teach.status.matchedControls_other": "{count} controlos de m\xEAs/per\xEDodo correspondentes.",
    "teach.status.recording": "A gravar \u2014 transfira agora UMA fatura como faria normalmente.",
    "teach.status.recorded_one": "{count} passo gravado{anchor}. Clique em Parar quando a fatura for transferida.",
    "teach.status.recorded_other": "{count} passos gravados{anchor}. Clique em Parar quando a fatura for transferida.",
    "teach.status.recordedAnchor": " (linha {row})",
    "teach.status.recordedStopped_one": "{count} passo gravado.",
    "teach.status.recordedStopped_other": "{count} passos gravados.",
    "teach.status.stepLimit": "Limite de passos atingido ({limit}). Grava\xE7\xE3o parada.",
    "teach.status.backOnList": "De volta \xE0 lista de faturas \u2014 prima Parar para terminar a grava\xE7\xE3o.",
    "teach.status.stillOnInvoicePage": "Ainda a gravar na p\xE1gina da fatura \u2014 transfira a fatura e depois volte atr\xE1s.",
    "teach.status.stillRecordingHistory": "Navega\xE7\xE3o no hist\xF3rico detetada \u2014 a grava\xE7\xE3o continua ativa.",
    "teach.status.stillOnInvoicePageResume": "Ainda a gravar na p\xE1gina da fatura \u2014 clique em Transferir e depois em Parar.",
    "teach.status.stillRecordingResume": "Ainda a gravar \u2014 prima Parar quando a fatura for transferida.",
    "teach.status.aiAsking": "\u2728 A IA est\xE1 a procurar faturas\u2026",
    "teach.status.aiAskingRaw": "\u2728 A consultar a IA com o HTML bruto da p\xE1gina\u2026",
    "teach.status.aiError": "Erro da IA: {error}",
    "teach.status.aiNoResponse": "sem resposta",
    "teach.status.aiProposed_one": "A IA prop\xF4s seletores. {count} linha correspondente \u2014 verifique, por favor.{filterNote}",
    "teach.status.aiProposed_other": "A IA prop\xF4s seletores. {count} linhas correspondentes \u2014 verifique, por favor.{filterNote}",
    "teach.status.aiFilterNote": " A IA tamb\xE9m prop\xF4s uma regra de exclus\xE3o \u2014 consulte \xABMais op\xE7\xF5es\xBB.",
    "teach.status.aiNothing": "A IA n\xE3o conseguiu detetar faturas nesta p\xE1gina.",
    "teach.status.nameRequired": "Introduza um nome para este portal.",
    "teach.status.rowsRequired": "Selecione primeiro as linhas de faturas.",
    "teach.status.saved": "\u2705 Guardado!",
    "teach.status.saveFailed": "Falha ao guardar: {error}",
    "teach.validate.stopRecording": "Pare primeiro a grava\xE7\xE3o dos passos de transfer\xEAncia.",
    "teach.validate.entryUrl": "Introduza o endere\xE7o web que o Tailride deve abrir para chegar \xE0s suas faturas.",
    "teach.validate.detailLink": "Selecione a liga\xE7\xE3o que abre a p\xE1gina da fatura (passo 4) antes de guardar.",
    "teach.validate.sameRow": "Nenhum dos passos gravados acontece dentro de uma linha de fatura, por isso todas as linhas transfeririam a mesma fatura. Grave de novo, come\xE7ando por um clique dentro de uma das linhas.",
    "teach.validate.rowSelectorInvalid": "O seletor das linhas de faturas \xE9 inv\xE1lido.",
    "teach.validate.rowSelectorNoMatch": "O seletor das linhas de faturas n\xE3o corresponde a nada nesta p\xE1gina.",
    "teach.validate.selectorNoMatch": "O seletor \xAB{field}\xBB n\xE3o corresponde a nada dentro das linhas de faturas.",
    "teach.validate.selectorInvalid": "O seletor \xAB{field}\xBB \xE9 inv\xE1lido.",
    "teach.field.date": "data",
    "teach.field.amount": "montante",
    "teach.field.link": "liga\xE7\xE3o de transfer\xEAncia",
    "progress.stage.federatedBlocked": "O Google n\xE3o inicia sess\xE3o dentro de apps \u2014 use o in\xEDcio de sess\xE3o por e-mail ou palavra-passe."
  };

  // src/shared/i18n/locales.ts
  var SUPPORTED_LOCALES = ["en", "fr", "de", "pt_PT", "es", "nl", "it"];
  var DEFAULT_LOCALE = "en";
  var LANGUAGE_STORAGE_KEY = "uiLanguage";
  function isLocale(value) {
    return typeof value === "string" && SUPPORTED_LOCALES.includes(value);
  }
  function isLanguagePreference(value) {
    return value === "auto" || isLocale(value);
  }
  function normalizeLanguageTag(tag) {
    const primary = String(tag || "").toLowerCase().replace(/_/g, "-").split("-")[0];
    switch (primary) {
      case "en":
        return "en";
      case "fr":
        return "fr";
      case "de":
        return "de";
      case "pt":
        return "pt_PT";
      case "es":
        return "es";
      case "nl":
        return "nl";
      case "it":
        return "it";
      default:
        return null;
    }
  }
  function resolveLocale(preference, browserLanguage2) {
    if (isLocale(preference)) return preference;
    return normalizeLanguageTag(browserLanguage2) || DEFAULT_LOCALE;
  }

  // src/shared/i18n/translator.ts
  function browserLanguage() {
    try {
      if (typeof chrome !== "undefined" && chrome.i18n?.getUILanguage) {
        return chrome.i18n.getUILanguage();
      }
    } catch {
    }
    return typeof navigator !== "undefined" ? navigator.language : "";
  }
  async function readPreference() {
    try {
      const stored = await chrome.storage.sync.get({ [LANGUAGE_STORAGE_KEY]: "auto" });
      const preference = stored[LANGUAGE_STORAGE_KEY];
      return isLanguagePreference(preference) ? preference : "auto";
    } catch {
      return "auto";
    }
  }
  function interpolate(template, subs) {
    if (!subs) return template;
    return template.replace(/\{(\w+)\}/g, (match, name) => name in subs ? String(subs[name]) : match);
  }
  function createI18n(catalogs) {
    let locale = DEFAULT_LOCALE;
    let preference = "auto";
    let ready = null;
    const listeners = /* @__PURE__ */ new Set();
    function lookup(key) {
      return catalogs[locale]?.[key] ?? catalogs[DEFAULT_LOCALE][key] ?? key;
    }
    function t2(key, subs) {
      return interpolate(lookup(key), subs);
    }
    function tn2(key, count, subs) {
      const form = count === 1 ? `${key}_one` : `${key}_other`;
      return interpolate(lookup(form), { count, ...subs });
    }
    function tParts(key, values) {
      const parts = [];
      const template = lookup(key);
      let index = 0;
      for (const match of template.matchAll(/\{(\w+)\}/g)) {
        const name = match[1];
        const start = match.index ?? 0;
        if (!(name in values)) continue;
        if (start > index) parts.push(template.slice(index, start));
        parts.push(values[name]);
        index = start + match[0].length;
      }
      if (index < template.length) parts.push(template.slice(index));
      return parts;
    }
    function init() {
      if (!ready) {
        ready = readPreference().then((stored) => {
          preference = stored;
          locale = resolveLocale(stored, browserLanguage());
          return locale;
        });
      }
      return ready;
    }
    function getLocale2() {
      return locale;
    }
    function getPreference() {
      return preference;
    }
    async function setPreference(next) {
      preference = next;
      locale = resolveLocale(next, browserLanguage());
      ready = Promise.resolve(locale);
      await chrome.storage.sync.set({ [LANGUAGE_STORAGE_KEY]: next });
      return locale;
    }
    function onLocaleChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
    try {
      chrome.storage?.onChanged?.addListener((changes, area) => {
        if (area !== "sync" || !changes[LANGUAGE_STORAGE_KEY]) return;
        const next = changes[LANGUAGE_STORAGE_KEY].newValue;
        preference = isLanguagePreference(next) ? next : "auto";
        const resolved = resolveLocale(preference, browserLanguage());
        if (resolved === locale) return;
        locale = resolved;
        ready = Promise.resolve(locale);
        listeners.forEach((listener) => listener());
      });
    } catch {
    }
    return { t: t2, tn: tn2, tParts, init, getLocale: getLocale2, getPreference, setPreference, onLocaleChanged };
  }

  // src/shared/i18n/runtime.ts
  var i18n = createI18n({ en: en_default, fr: fr_default, de: de_default, pt_PT: pt_PT_default, es: es_default, nl: nl_default, it: it_default });
  var t = i18n.t;
  var tn = i18n.tn;
  var initI18n = i18n.init;
  var getLocale = i18n.getLocale;

  // src/shared/suppliers/utils_content.js
  void initI18n();
  function parseLocalizedDate(dateStr, locale = navigator.language) {
    const parseNumericDate = (input) => {
      const parts = (input.match(/\d+/g) || []).map(Number);
      if (parts.length < 3) return null;
      const [a, b, c] = parts;
      let year2;
      let month2;
      let day2;
      if (a > 999) {
        year2 = a;
        month2 = b;
        day2 = c;
      } else if (c > 999) {
        year2 = c;
        if (a > 12 && b <= 12) {
          day2 = a;
          month2 = b;
        } else if (b > 12 && a <= 12) {
          month2 = a;
          day2 = b;
        } else {
          const usStyle = /^en(-|_)?us$/i.test(locale || "");
          if (usStyle) {
            month2 = a;
            day2 = b;
          } else {
            day2 = a;
            month2 = b;
          }
        }
      } else {
        return null;
      }
      if (!year2 || !month2 || !day2) return null;
      if (month2 < 1 || month2 > 12 || day2 < 1 || day2 > 31) return null;
      const parsed = new Date(year2, month2 - 1, day2);
      if (Number.isNaN(parsed.getTime())) return null;
      return parsed;
    };
    const normalize = (s) => s.replace(/[.,]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
    const fallbackLocales = [
      "en-US",
      "en-GB",
      "ru-RU",
      "uk-UA",
      "bg-BG",
      "cs-CZ",
      "sk-SK",
      "pl-PL",
      "fr-FR",
      "de-DE",
      "es-ES",
      "pt-PT",
      "it-IT",
      "nl-NL",
      "sv-SE",
      "da-DK",
      "fi-FI",
      "hu-HU",
      "ro-RO",
      "tr-TR",
      "id-ID",
      "vi-VN",
      "ja-JP"
    ];
    const localesToTry = Array.from(new Set([locale, ...fallbackLocales].filter(Boolean)));
    const monthMap = /* @__PURE__ */ new Map();
    for (const loc of localesToTry) {
      for (let m = 0; m < 12; m++) {
        const d = new Date(2e3, m, 1);
        const short = normalize(d.toLocaleString(loc, { month: "short" })).replace(/\.$/, "");
        const long = normalize(d.toLocaleString(loc, { month: "long" })).replace(/\.$/, "");
        if (short.length >= 3 || /月/.test(short)) monthMap.set(short, m);
        if (long.length >= 3 || /月/.test(long)) monthMap.set(long, m);
      }
    }
    const monthAliases = {
      0: ["\u044F\u043D\u0432", "\u044F\u043D\u0432\u0430\u0440\u044F", "\u0441\u0456\u0447\u043D\u044F", "\u044F\u043D\u0443\u0430\u0440\u0438", "ledna", "janu\xE1ra", "stycznia"],
      1: ["\u0444\u0435\u0432", "\u0444\u0435\u0432\u0440", "\u0444\u0435\u0432\u0440\u0430\u043B\u044F", "\u043B\u044E\u0442\u043E\u0433\u043E", "\u0444\u0435\u0432\u0440\u0443\u0430\u0440\u0438", "\xFAnora", "febru\xE1ra", "lutego"],
      2: ["\u043C\u0430\u0440", "\u043C\u0430\u0440\u0442\u0430", "\u0431\u0435\u0440\u0435\u0437\u043D\u044F", "b\u0159ezna", "marca"],
      3: ["\u0430\u043F\u0440", "\u0430\u043F\u0440\u0435\u043B\u044F", "\u043A\u0432\u0456\u0442\u043D\u044F", "\u0430\u043F\u0440\u0438\u043B", "dubna", "apr\xEDla", "kwietnia"],
      4: ["\u043C\u0430\u044F", "\u0442\u0440\u0430\u0432\u043D\u044F", "\u043C\u0430\u0439", "kv\u011Btna", "m\xE1ja", "maja"],
      5: ["\u0438\u044E\u043D", "\u0438\u044E\u043D\u044F", "\u0447\u0435\u0440\u0432\u043D\u044F", "\u044E\u043D\u0438", "\u010Dervna", "j\xFAna", "czerwca"],
      6: ["\u0438\u044E\u043B", "\u0438\u044E\u043B\u044F", "\u043B\u0438\u043F\u043D\u044F", "\u044E\u043B\u0438", "\u010Dervence", "j\xFAla", "lipca"],
      7: ["\u0430\u0432\u0433", "\u0430\u0432\u0433\u0443\u0441\u0442\u0430", "\u0441\u0435\u0440\u043F\u043D\u044F", "\u0430\u0432\u0433\u0443\u0441\u0442", "srpna", "augusta", "sierpnia"],
      8: ["\u0441\u0435\u043D", "\u0441\u0435\u043D\u0442", "\u0441\u0435\u043D\u0442\u044F\u0431\u0440\u044F", "\u0432\u0435\u0440\u0435\u0441\u043D\u044F", "\u0441\u0435\u043F\u0442\u0435\u043C\u0432\u0440\u0438", "z\xE1\u0159\xED", "septembra", "wrze\u015Bnia"],
      9: ["\u043E\u043A\u0442", "\u043E\u043A\u0442\u044F\u0431\u0440\u044F", "\u0436\u043E\u0432\u0442\u043D\u044F", "\u043E\u043A\u0442\u043E\u043C\u0432\u0440\u0438", "\u0159\xEDjna", "okt\xF3bra", "pa\u017Adziernika"],
      10: ["\u043D\u043E\u044F", "\u043D\u043E\u044F\u0431", "\u043D\u043E\u044F\u0431\u0440\u044F", "\u043B\u0438\u0441\u0442\u043E\u043F\u0430\u0434\u0430", "\u043D\u043E\u0435\u043C\u0432\u0440\u0438", "listopadu", "novembra", "listopada"],
      11: ["\u0434\u0435\u043A", "\u0434\u0435\u043A\u0430\u0431\u0440\u044F", "\u0433\u0440\u0443\u0434\u043D\u044F", "\u0434\u0435\u043A\u0435\u043C\u0432\u0440\u0438", "prosince", "decembra", "grudnia"]
    };
    for (const [idx, aliases] of Object.entries(monthAliases)) {
      for (const alias of aliases) {
        monthMap.set(normalize(alias), Number(idx));
      }
    }
    const containsMonthName = (text, name) => {
      if (!/^\d/.test(name)) return text.includes(name);
      for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
        if (at === 0 || !/\d/.test(text[at - 1])) return true;
      }
      return false;
    };
    const normalizedStr = normalize(dateStr);
    let month = -1;
    for (const [name, idx] of monthMap) {
      if (containsMonthName(normalizedStr, name)) {
        month = idx;
        break;
      }
    }
    if (month === -1) {
      const numericParsed = parseNumericDate(dateStr);
      if (numericParsed) return numericParsed;
      const i18nDate = parseDateI18n(dateStr);
      if (/^\d{4}-\d{2}-\d{2}$/.test(i18nDate) && !i18nDate.includes("NaN")) {
        return /* @__PURE__ */ new Date(`${i18nDate}T00:00:00`);
      }
      const fallbackParsed = new Date(dateStr);
      if (!Number.isNaN(fallbackParsed.getTime())) return fallbackParsed;
      throw new Error("Could not parse month from: " + dateStr);
    }
    const numbers = (dateStr.match(/\d+/g) || []).map(Number);
    const monthNumber = month + 1;
    const year = numbers.find((n) => n > 31);
    const dayCandidates = numbers.filter((n) => n >= 1 && n <= 31 && n !== year && n !== monthNumber);
    const day = dayCandidates[0] ?? numbers.find((n) => n >= 1 && n <= 31 && n !== year);
    const remaining = numbers.filter((n) => n !== year && n !== day && n !== monthNumber);
    const [hour = 0, minute = 0] = remaining;
    return new Date(year, month, day, hour, minute);
  }
  var msg_downloadInvoices = function(invoices, supplier, headers = [], options = {}) {
    chrome.runtime.sendMessage({
      action: 0 /* downloadInvoices */,
      invoices,
      supplier,
      headers,
      // Mid-run page flush: more pages follow in this tab, the background
      // must not close it after the batch.
      keepTabOpen: options.keepTabOpen === true,
      // When the content script already fetched all invoices via an API
      // (e.g. ABA), the background should skip page/year pagination.
      skipPagination: options.skipPagination === true,
      // A parser handing its run over in several lists tells where this one
      // sits in the whole run — { done, total } — so the progress shown is
      // the run's, not the list's.
      ...options.progress && typeof options.progress === "object" ? { progress: options.progress } : {},
      // How the parser walked the page, for the run report (the desktop
      // runner's noteScanReport keeps only the fields it knows).
      ...options.scan && typeof options.scan === "object" ? { scan: options.scan } : {}
    });
  };
  function parseDateI18n(dateStr) {
    const months_i18n = {
      // Supports Google Ads locales: en, es, pt, it, fr, de, nl, sv, da, no, fi, pl, cs, sk, hu, ro, tr, ru, uk, bg, id, vi, jp
      "Jan": ["de enero de", "januari", "janeiro", "janvier", "januar", "j\xE4nner", "januar", "janar", "stycznia", "ledna", "janu\xE1ra", "janu\xE1r", "ianuarie", "ocak", "\u044F\u043D\u0432\u0430\u0440\u044F", "\u0441\u0456\u0447\u043D\u044F", "\u044F\u043D\u0443\u0430\u0440\u0438", "januari", "th\xE1ng 1", "jan", "ene", "gen", "1\u6708"],
      "Feb": ["de febrero de", "februari", "fevereiro", "f\xE9vrier", "februar", "februar", "februar", "februara", "lutego", "\xFAnora", "febru\xE1ra", "febru\xE1r", "februarie", "\u015Fubat", "\u0444\u0435\u0432\u0440\u0430\u043B\u044F", "\u043B\u044E\u0442\u043E\u0433\u043E", "\u0444\u0435\u0432\u0440\u0443\u0430\u0440\u0438", "februari", "th\xE1ng 2", "f\xE9vr.", "fev", "feb", "2\u6708"],
      "Mar": ["de marzo de", "marzo", "mars", "m\xE4rz", "maart", "marca", "b\u0159ezna", "marca", "m\xE1rcius", "martie", "mart", "\u043C\u0430\u0440\u0442\u0430", "\u0431\u0435\u0440\u0435\u0437\u043D\u044F", "\u043C\u0430\u0440\u0442", "maret", "th\xE1ng 3", "mar", "3\u6708"],
      "Apr": ["de abril de", "abril", "avril", "april", "kwietnia", "dubna", "apr\xEDla", "\xE1prilis", "aprilie", "nisan", "\u0430\u043F\u0440\u0435\u043B\u044F", "\u043A\u0432\u0456\u0442\u043D\u044F", "\u0430\u043F\u0440\u0438\u043B", "april", "th\xE1ng 4", "avr.", "abr", "apr", "4\u6708"],
      "May": ["de mayo de", "mayo", "maio", "mai", "maggio", "maj", "mei", "maja", "kv\u011Btna", "m\xE1ja", "m\xE1jus", "mai", "may\u0131s", "\u043C\u0430\u044F", "\u0442\u0440\u0430\u0432\u043D\u044F", "\u043C\u0430\u0439", "mei", "th\xE1ng 5", "may", "mag", "5\u6708"],
      "Jun": ["de junio de", "junio", "junho", "juin", "juni", "giugno", "czerwca", "\u010Dervna", "j\xFAna", "j\xFAnius", "iunie", "haziran", "\u0438\u044E\u043D\u044F", "\u0447\u0435\u0440\u0432\u043D\u044F", "\u044E\u043D\u0438", "juni", "th\xE1ng 6", "giu", "jun", "6\u6708"],
      "Jul": ["de julio de", "julio", "julho", "juillet", "juli", "luglio", "lipca", "\u010Dervence", "j\xFAla", "j\xFAlius", "iulie", "temmuz", "\u0438\u044E\u043B\u044F", "\u043B\u0438\u043F\u043D\u044F", "\u044E\u043B\u0438", "juli", "th\xE1ng 7", "juil.", "lug", "jul", "7\u6708"],
      "Aug": ["de agosto de", "agosto", "ao\xFBt", "august", "augustus", "augusti", "sierpnia", "srpna", "augusta", "augusztus", "august", "a\u011Fustos", "\u0430\u0432\u0433\u0443\u0441\u0442\u0430", "\u0441\u0435\u0440\u043F\u043D\u044F", "\u0430\u0432\u0433\u0443\u0441\u0442", "agustus", "th\xE1ng 8", "ago", "aug", "8\u6708"],
      "Sep": ["de septiembre de", "septiembre", "setembro", "septembre", "september", "settembre", "wrze\u015Bnia", "z\xE1\u0159\xED", "septembra", "szeptember", "septembrie", "eyl\xFCl", "\u0441\u0435\u043D\u0442\u044F\u0431\u0440\u044F", "\u0432\u0435\u0440\u0435\u0441\u043D\u044F", "\u0441\u0435\u043F\u0442\u0435\u043C\u0432\u0440\u0438", "september", "th\xE1ng 9", "sept.", "sept", "sep", "set", "9\u6708"],
      "Oct": ["de octubre de", "outubro", "octobre", "oktober", "ottobre", "pa\u017Adziernika", "\u0159\xEDjna", "okt\xF3bra", "okt\xF3ber", "octombrie", "ekim", "\u043E\u043A\u0442\u044F\u0431\u0440\u044F", "\u0436\u043E\u0432\u0442\u043D\u044F", "\u043E\u043A\u0442\u043E\u043C\u0432\u0440\u0438", "oktober", "th\xE1ng 10", "okt", "oct.", "oct", "ott", "out", "10\u6708"],
      "Nov": ["de noviembre de", "noviembre", "novembro", "novembre", "november", "listopada", "listopadu", "novembra", "november", "noiembrie", "kas\u0131m", "\u043D\u043E\u044F\u0431\u0440\u044F", "\u043B\u0438\u0441\u0442\u043E\u043F\u0430\u0434\u0430", "\u043D\u043E\u0435\u043C\u0432\u0440\u0438", "november", "th\xE1ng 11", "nov.", "nov", "11\u6708"],
      "Dec": ["de diciembre de", "diciembre", "dezembro", "d\xE9cembre", "dezember", "december", "dicembre", "grudnia", "prosince", "decembra", "december", "decembrie", "aral\u0131k", "\u0434\u0435\u043A\u0430\u0431\u0440\u044F", "\u0433\u0440\u0443\u0434\u043D\u044F", "\u0434\u0435\u043A\u0435\u043C\u0432\u0440\u0438", "desember", "th\xE1ng 12", "d\xE9c.", "dec", "dez", "dic", "12\u6708"]
    };
    replaceLoop: for (const [engMonth, i18nMonths] of Object.entries(months_i18n)) {
      for (const i18nMonth of i18nMonths.sort((a, b) => b.length - a.length)) {
        const lowerDate = dateStr.toLowerCase();
        const lowerMonth = i18nMonth.toLowerCase();
        if (lowerDate.includes(lowerMonth)) {
          const startIdx = lowerDate.indexOf(lowerMonth);
          dateStr = `${dateStr.slice(0, startIdx)}${engMonth}${dateStr.slice(startIdx + i18nMonth.length)}`;
          break replaceLoop;
        }
      }
    }
    const date = new Date(dateStr);
    const formattedYear = date.getFullYear();
    const formattedMonth = String(date.getMonth() + 1).padStart(2, "0");
    const formattedDay = String(date.getDate()).padStart(2, "0");
    return `${formattedYear}-${formattedMonth}-${formattedDay}`;
  }
  function parsePrice(priceText) {
    const match = String(priceText ?? "").match(/\d+(?:[\s .,'’]\d{3})*(?:[.,]\d{1,2})?/);
    if (!match) return NaN;
    const s = match[0].replace(/[\s '’]/g, "");
    const sep = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
    if (sep === -1) return parseFloat(s);
    const intPart = s.slice(0, sep).replace(/[.,]/g, "");
    const decPart = s.slice(sep + 1);
    if (decPart.length === 3 && !(s.includes(",") && s.includes("."))) {
      return parseFloat(intPart + decPart);
    }
    return parseFloat(`${intPart}.${decPart}`);
  }
  var _progressBannerHost = null;
  var _progressBannerContent = null;
  function showProgressBanner(message, isComplete = false) {
    if (!_progressBannerHost) {
      _progressBannerHost = document.createElement("div");
      _progressBannerHost.id = "tailride-progress-banner-host";
      _progressBannerHost.setAttribute("style", "all: initial; position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; z-index: 2147483647 !important; pointer-events: none !important;");
      const shadowRoot = _progressBannerHost.attachShadow({ mode: "closed" });
      _progressBannerContent = document.createElement("div");
      _progressBannerContent.style.cssText = `
            all: initial;
            display: block;
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 16px 24px;
            text-align: center;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
            font-size: 14px;
            font-weight: 500;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
            transition: all 0.3s ease;
            pointer-events: auto;
        `;
      shadowRoot.appendChild(_progressBannerContent);
      try {
        document.body.appendChild(_progressBannerHost);
      } catch (error) {
        console.warn("Failed to append progress banner:", error);
        return;
      }
    }
    if (!_progressBannerContent) return;
    if (isComplete) {
      _progressBannerContent.style.background = "linear-gradient(135deg, #11998e 0%, #38ef7d 100%)";
      renderBannerBody(_progressBannerContent, message, true);
      setTimeout(() => {
        if (_progressBannerContent) {
          _progressBannerContent.style.opacity = "0";
          setTimeout(() => {
            if (_progressBannerHost && _progressBannerHost.parentNode) {
              _progressBannerHost.parentNode.removeChild(_progressBannerHost);
              _progressBannerHost = null;
              _progressBannerContent = null;
            }
          }, 300);
        }
      }, 3e3);
    } else {
      _progressBannerContent.style.background = "linear-gradient(135deg, #667eea 0%, #764ba2 100%)";
      renderBannerBody(_progressBannerContent, message, false);
    }
  }
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
      if (message?.action !== "updateProgress" || message.generic !== true) return false;
      if (typeof message.text === "string" && message.text) showProgressBanner(message.text, message.done === true);
      return false;
    });
  }
  var BANNER_STYLE = `
    @keyframes spin { to { transform: rotate(360deg); } }
    .banner-content { display: flex; align-items: center; justify-content: center; gap: 12px; }
    .spinner { width: 20px; height: 20px; border: 3px solid rgba(255,255,255,0.3); border-top-color: white; border-radius: 50%; animation: spin 1s linear infinite; }
    .banner-text { font-size: 15px; font-weight: 600; color: white; }
`;
  function renderBannerBody(container, message, isComplete) {
    const SVG_NS = "http://www.w3.org/2000/svg";
    const style = document.createElement("style");
    style.textContent = BANNER_STYLE;
    const body = document.createElement("div");
    body.className = "banner-content";
    if (isComplete) {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("width", "20");
      svg.setAttribute("height", "20");
      svg.setAttribute("viewBox", "0 0 20 20");
      svg.setAttribute("fill", "none");
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", "10");
      circle.setAttribute("cy", "10");
      circle.setAttribute("r", "10");
      circle.setAttribute("fill", "white");
      const check = document.createElementNS(SVG_NS, "path");
      check.setAttribute("d", "M6 10L9 13L14 7");
      check.setAttribute("stroke", "#38ef7d");
      check.setAttribute("stroke-width", "2");
      check.setAttribute("stroke-linecap", "round");
      check.setAttribute("stroke-linejoin", "round");
      svg.append(circle, check);
      body.appendChild(svg);
    } else {
      const spinner = document.createElement("div");
      spinner.className = "spinner";
      body.appendChild(spinner);
    }
    const text = document.createElement("span");
    text.className = "banner-text";
    text.textContent = message;
    body.appendChild(text);
    container.replaceChildren(style, body);
  }

  // src/shared/suppliers/generic_detail_tabs.js
  async function requestDetailTabBatch(recipe, invoices, sendMessage) {
    const started = await sendMessage({
      action: "customPortalDownloadsStart",
      supplier: recipe.id,
      label: recipe.label,
      invoices,
      startUrl: recipe.invoices
    });
    if (!started?.ok) {
      return {
        ok: false,
        processed: 0,
        error: started?.error || "capture could not be armed"
      };
    }
    const cancelCapture = async () => {
      try {
        await sendMessage({
          action: "customPortalDownloadsCancel",
          supplier: recipe.id,
          label: recipe.label
        });
      } catch {
      }
    };
    try {
      const response = await sendMessage({
        action: "customPortalRunDetailTabs",
        supplier: recipe.id,
        label: recipe.label,
        invoices,
        rowActions: recipe.rowActions,
        clickMode: recipe.clickMode
      });
      if (!response?.ok) await cancelCapture();
      return response;
    } catch (error) {
      await cancelCapture();
      throw error;
    }
  }

  // src/shared/suppliers/generic_pagination.js
  function nextPeriodIndex(state, selector, items, isActive) {
    if (state.selector !== selector) {
      state.selector = selector;
      const activeIdx = items.findIndex(isActive);
      state.index = activeIdx >= 0 ? activeIdx : 0;
    }
    const nextIdx = state.index + 1;
    if (nextIdx >= items.length) return -1;
    state.index = nextIdx;
    return nextIdx;
  }
  function advanceSelectToNextOption(selectEl) {
    if (!selectEl || selectEl.tagName !== "SELECT") return false;
    const options = Array.from(selectEl.options || []);
    for (let i = selectEl.selectedIndex + 1; i < options.length; i++) {
      const option = options[i];
      if (option.disabled) continue;
      selectEl.selectedIndex = i;
      selectEl.dispatchEvent(new Event("input", { bubbles: true }));
      selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    return false;
  }

  // src/shared/suppliers/generic_step_click.js
  function alternateClickMode(usedMode, {
    targetStillPresent,
    rowsBefore,
    rowsAfter
  }) {
    if (!targetStillPresent || rowsAfter > rowsBefore) return null;
    if (usedMode === "pointer") return "native";
    if (usedMode === "native") return "pointer";
    return null;
  }
  function actionTargetText(el) {
    if (!el) return "";
    return [
      el.textContent,
      el.getAttribute?.("aria-label"),
      el.getAttribute?.("title")
    ].filter(Boolean).join(" ");
  }

  // src/shared/suppliers/yearlessDates.js
  function searchable(text) {
    return String(text || "").replace(/[.,]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  }
  function yearlessDayMonth(text, monthNames) {
    const raw = searchable(text);
    if (!raw || /\b(19|20)\d{2}\b/.test(raw)) return null;
    if ((raw.match(/\d+/g) || []).length !== 1) return null;
    const words = raw.replace(/'/g, " ").split(" ").filter(Boolean);
    const dayAt = (index) => {
      const match = /^(0?[1-9]|[12]\d|3[01])(st|nd|rd|th|er|e|º)?$/.exec(words[index] || "");
      return match ? Number(match[1]) : 0;
    };
    const months = new Map(monthNames.map(({ label, month }) => [label, month]));
    for (let index = 0; index < words.length; index++) {
      const month = months.get(words[index]);
      if (!month) continue;
      const day = dayAt(index + 1) || dayAt(index - 1);
      if (day) return { month, day };
    }
    return null;
  }
  function yearLabelAbove(row) {
    let node = row;
    let steps = 0;
    const top = node?.ownerDocument;
    while (node && node !== top?.body && node !== top?.documentElement && steps < 400) {
      for (let sibling = node.previousElementSibling; sibling && steps < 400; sibling = sibling.previousElementSibling) {
        steps++;
        const text = (sibling.textContent || "").replace(/\s+/g, " ").trim();
        if (/^(19|20)\d{2}$/.test(text)) return Number(text);
      }
      node = node.parentElement || node.getRootNode?.()?.host || null;
    }
    return 0;
  }
  function dateForDayMonth({ month, day }, labelledYear = 0, now = /* @__PURE__ */ new Date()) {
    let year = labelledYear;
    if (!year) {
      year = now.getFullYear();
      if (new Date(year, month - 1, day) > new Date(now.getTime() + 864e5)) year -= 1;
    }
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  // src/shared/suppliers/rowFileKeys.js
  function textHash(text) {
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      hash = (hash << 5) - hash + text.charCodeAt(i) | 0;
    }
    return Math.abs(hash).toString(36).slice(0, 8);
  }
  function distinctFileKey(invoice, fingerprint, vendorCode, owners) {
    const source = invoice.__source || invoice.url || "";
    const identity = source || (invoice.price !== "" && invoice.price != null ? `price:${invoice.price}` : "");
    const owner = owners.get(invoice.fn);
    if (owner !== void 0 && identity && owner && owner !== identity) {
      const datePrefix = invoice.date || "undated";
      let id = `${invoice.id}-${fingerprint}`;
      if (owners.has(`${datePrefix}_${vendorCode}_${id}.pdf`)) id = `${invoice.id}-${textHash(identity)}`;
      invoice.id = id;
      invoice.fn = `${datePrefix}_${vendorCode}_${id}.pdf`;
    }
    if (!owners.has(invoice.fn)) owners.set(invoice.fn, identity);
  }

  // src/shared/suppliers/generic_content.js
  var sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitForDeepSelector(selector, timeout = 5e3, interval = 100) {
    const deadline = Date.now() + timeout;
    for (; ; ) {
      try {
        const element = deepQuery(document, selector);
        if (element) return element;
      } catch {
      }
      if (Date.now() >= deadline) throw new Error(`Timeout waiting for selector: ${selector}`);
      await sleep2(interval);
    }
  }
  var capturedBlobDownloads = [];
  var bridgeControlEventName = "__tailrideCustomPortalDownloadBridgeControl";
  var bridgeFetchEventName = "__tailrideCustomPortalDownloadBridgeFetchUrl";
  var bridgeFetchResultEventName = "__tailrideCustomPortalDownloadBridgeFetchResult";
  var bridgePingEventName = "__tailrideCustomPortalDownloadBridgePing";
  var bridgeReadyEventName = "__tailrideCustomPortalDownloadBridgeReady";
  var bridgeMessageType = "__tailrideCustomPortalDownloadBridgeMessage";
  var bridgeScriptInjected = false;
  var capturedBlobKeys = /* @__PURE__ */ new Set();
  var MAX_CAPTURED_PDF_BYTES = 25 * 1024 * 1024;
  function looksLikePdfBytes(bytes) {
    return Array.isArray(bytes) && bytes.length > 4 && bytes.length <= MAX_CAPTURED_PDF_BYTES && bytes[0] === 37 && // %
    bytes[1] === 80 && // P
    bytes[2] === 68 && // D
    bytes[3] === 70;
  }
  function isBridgeMessage(event, kind) {
    return event.source === window && event.data?.type === bridgeMessageType && (!kind || event.data.kind === kind);
  }
  function postBridgeMessage(kind, detail = {}) {
    window.postMessage({
      type: bridgeMessageType,
      kind,
      detail
    }, "*");
  }
  function acceptCapturedBlob(detail) {
    if (detail?.fileData?.length && looksLikePdfBytes(detail.fileData)) {
      const key = `${detail.url || ""}:${detail.size || detail.fileData.length}:${detail.source || ""}`;
      if (capturedBlobKeys.has(key)) return;
      capturedBlobKeys.add(key);
      capturedBlobDownloads.push(detail);
      showProgressBanner(t("banner.capturedPdf", { count: capturedBlobDownloads.length }));
    }
  }
  document.addEventListener("__tailrideCustomPortalBlobDownload", (event) => {
    acceptCapturedBlob(event?.detail);
  });
  window.addEventListener("message", (event) => {
    if (!isBridgeMessage(event, "blobDownload")) return;
    acceptCapturedBlob(event.data?.detail);
  });
  function waitForBridgeReady(timeoutMs = 600) {
    return new Promise((resolve) => {
      const timeoutId = setTimeout(() => {
        cleanup();
        resolve(false);
      }, timeoutMs);
      function cleanup() {
        clearTimeout(timeoutId);
        document.removeEventListener(bridgeReadyEventName, onReady);
        window.removeEventListener("message", onMessage);
      }
      function onReady() {
        cleanup();
        resolve(true);
      }
      function onMessage(event) {
        if (!isBridgeMessage(event, "ready")) return;
        cleanup();
        resolve(true);
      }
      document.addEventListener(bridgeReadyEventName, onReady);
      window.addEventListener("message", onMessage);
      document.dispatchEvent(new CustomEvent(bridgePingEventName, {
        detail: { ts: Date.now() }
      }));
      postBridgeMessage("ping", { ts: Date.now() });
    });
  }
  async function injectDownloadBridgeScriptTag() {
    if (bridgeScriptInjected) return;
    bridgeScriptInjected = true;
    const src = chrome.runtime.getURL("src/suppliers/generic_download_bridge.js");
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = false;
      script.onload = () => {
        script.remove();
        resolve();
      };
      script.onerror = () => {
        script.remove();
        reject(new Error("Failed to inject generic_download_bridge.js into page"));
      };
      (document.documentElement || document.head || document.body).appendChild(script);
    });
  }
  async function ensureDownloadBridge() {
    if (await waitForBridgeReady()) return true;
    try {
      await injectDownloadBridgeScriptTag();
    } catch (error) {
      console.warn("[generic_content.js] Page bridge script injection failed:", error?.message || error);
    }
    return waitForBridgeReady(1200);
  }
  async function setDownloadBridgeCapture(active, timeoutMs = 45e3) {
    if (active) {
      const ready = await ensureDownloadBridge();
      if (!ready) {
        console.warn("[generic_content.js] Download bridge did not become ready");
      }
    }
    document.dispatchEvent(new CustomEvent(bridgeControlEventName, {
      detail: { active, timeoutMs }
    }));
    postBridgeMessage("control", { active, timeoutMs });
  }
  async function fetchDownloadUrlInPage(url, timeoutMs = 15e3) {
    const ready = await ensureDownloadBridge();
    if (!ready) {
      return { ok: false, error: "Download bridge is not ready" };
    }
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise((resolve) => {
      const timeoutId = setTimeout(() => {
        cleanup();
        resolve({ ok: false, error: "Timed out waiting for page fetch" });
      }, timeoutMs);
      function cleanup() {
        clearTimeout(timeoutId);
        document.removeEventListener(bridgeFetchResultEventName, onResult);
        window.removeEventListener("message", onMessage);
      }
      function onResult(event) {
        const detail = event?.detail || {};
        if (detail.requestId !== requestId) return;
        cleanup();
        resolve(detail);
      }
      function onMessage(event) {
        if (!isBridgeMessage(event, "fetchResult")) return;
        const detail = event.data?.detail || {};
        if (detail.requestId !== requestId) return;
        cleanup();
        resolve(detail);
      }
      document.addEventListener(bridgeFetchResultEventName, onResult);
      window.addEventListener("message", onMessage);
      document.dispatchEvent(new CustomEvent(bridgeFetchEventName, {
        detail: { requestId, url, timeoutMs }
      }));
      postBridgeMessage("fetch", { requestId, url, timeoutMs });
    });
  }
  function toAbsoluteUrl(href) {
    if (!href) return null;
    try {
      return new URL(href, window.location.href).href;
    } catch {
      return null;
    }
  }
  function pointerClick(el) {
    const opts = { bubbles: true, cancelable: true, view: window };
    try {
      el.dispatchEvent(new PointerEvent("pointerdown", opts));
      el.dispatchEvent(new MouseEvent("mousedown", opts));
      el.dispatchEvent(new PointerEvent("pointerup", opts));
      el.dispatchEvent(new MouseEvent("mouseup", opts));
      el.dispatchEvent(new MouseEvent("click", opts));
    } catch {
      if (typeof el.click === "function") el.click();
    }
  }
  async function waitForStableRowGrowth(selector, rowsBefore, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    let candidateCount = 0;
    let candidateSince = 0;
    while (Date.now() < deadline) {
      const count = deepQueryAll(document, selector).length;
      if (count > rowsBefore) {
        if (count !== candidateCount) {
          candidateCount = count;
          candidateSince = Date.now();
        } else if (Date.now() - candidateSince >= 750) {
          return true;
        }
      } else {
        candidateCount = 0;
        candidateSince = 0;
      }
      await sleep2(250);
    }
    return false;
  }
  function clickElement(el, recipe) {
    if (recipe?.clickMode === "pointer" || typeof el.click !== "function") {
      pointerClick(el);
      return "pointer";
    }
    el.click();
    return "native";
  }
  function canRetryWithPointer(recipe, usedMode) {
    return usedMode === "native" && recipe?.clickMode !== "native";
  }
  function dispatchEscape() {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  }
  function elementText(el) {
    if (!el) return "";
    const parts = [
      el.textContent,
      el.getAttribute?.("datetime"),
      el.getAttribute?.("title"),
      el.getAttribute?.("aria-label"),
      el.getAttribute?.("data-date"),
      el.getAttribute?.("data-value")
    ].filter(Boolean);
    return parts.join(" ").trim();
  }
  function normalizeForDateSearch(text) {
    return String(text || "").replace(/[.,]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  }
  function monthNamesByLocale() {
    const locales = Array.from(new Set([
      navigator.language,
      "en-US",
      "en-GB",
      "fr-FR",
      "de-DE",
      "es-ES",
      "pt-PT",
      "it-IT"
    ].filter(Boolean)));
    const names = [];
    for (const locale of locales) {
      for (let month = 0; month < 12; month++) {
        const date = new Date(2e3, month, 1);
        for (const width of ["long", "short"]) {
          const label = normalizeForDateSearch(date.toLocaleString(locale, { month: width })).replace(/\.$/, "");
          if (label && label.length >= 3) names.push({ label, month: month + 1 });
        }
      }
    }
    return names.sort((a, b) => b.label.length - a.label.length);
  }
  var MONTH_NAMES = monthNamesByLocale();
  function parseMonthYear(text) {
    const raw = normalizeForDateSearch(text);
    if (!raw) return "";
    const yearMatch = raw.match(/\b(20\d{2}|19\d{2})\b/);
    if (!yearMatch) return "";
    const year = yearMatch[1];
    for (const { label, month } of MONTH_NAMES) {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(^|\\s)${escaped}(\\s|$)`, "i").test(raw)) {
        return `${year}-${String(month).padStart(2, "0")}-01`;
      }
    }
    const numeric = raw.match(/\b(0?[1-9]|1[0-2])[\/\-. ]+(20\d{2}|19\d{2})\b/);
    if (numeric) return `${numeric[2]}-${String(Number(numeric[1])).padStart(2, "0")}-01`;
    return "";
  }
  function normalizeDate(text, contextText = "", row = null) {
    const raw = (text || "").trim();
    if (!raw) return "";
    const iso = raw.match(/\d{4}-\d{2}-\d{2}/);
    if (iso) return iso[0];
    if (/^\d{4}$/.test(raw)) {
      return parseMonthYear(contextText) || "";
    }
    const dayMonth = yearlessDayMonth(raw, MONTH_NAMES);
    if (dayMonth) return dateForDayMonth(dayMonth, row ? yearLabelAbove(row) : 0);
    try {
      const parsed = parseLocalizedDate(raw);
      if (parsed && !Number.isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, "0");
        const d = String(parsed.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
      }
    } catch {
    }
    const monthYear = parseMonthYear(raw) || parseMonthYear(contextText);
    if (monthYear) return monthYear;
    try {
      const i18n2 = parseDateI18n(raw);
      if (/^\d{4}-\d{2}-\d{2}$/.test(i18n2) && !i18n2.includes("NaN")) {
        return i18n2;
      }
    } catch {
    }
    return "";
  }
  function urlFromElement(el) {
    if (!el) return null;
    const anchor = el.tagName === "A" ? el : el.closest?.("a");
    const href = anchor ? anchor.getAttribute("href") : el.getAttribute?.("href") || el.getAttribute?.("formaction") || el.dataset?.href || el.dataset?.url || el.dataset?.downloadUrl || el.dataset?.pdfUrl;
    const direct = toAbsoluteUrl(href);
    if (direct) return direct;
    const form = el.closest?.("form");
    const action = form?.getAttribute("action");
    const formUrl = toAbsoluteUrl(action);
    if (formUrl) return formUrl;
    const onclick = el.getAttribute?.("onclick") || "";
    const quotedUrl = onclick.match(/["']([^"']+(?:pdf|download|facture|invoice)[^"']*)["']/i);
    return quotedUrl ? toAbsoluteUrl(quotedUrl[1]) : null;
  }
  function queryFirst(root, selectors) {
    for (const selector of selectors) {
      try {
        const el = deepQuery(root, selector);
        if (el) return el;
      } catch {
      }
    }
    return null;
  }
  function getActionElement(row, recipe) {
    const selectors = fieldSelectorList(recipe.fields?.link, recipe.linkSelector);
    const selected = queryFirst(row, selectors);
    if (selected) return selected;
    return row.querySelector(
      'a[href], button, [role="button"], input[type="button"], input[type="submit"], [data-href], [data-url], [data-download-url], [data-pdf-url]'
    );
  }
  async function runRecipeSteps(steps, recipe, startDate = null, interactive = false) {
    for (const [stepIndex, step] of steps.entries()) {
      try {
        switch (step.action) {
          case "selectAccount": {
            await selectRecipeAccountInPage(recipe, step, interactive);
            break;
          }
          case "fill": {
            const el = queryActionTarget(document, step);
            if (!(el instanceof HTMLInputElement) || !isVisible(el)) {
              throw new Error(`Step fill input not found: ${step.selector}`);
            }
            el.focus();
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, step.value);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
            el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Tab" }));
            el.blur();
            break;
          }
          case "openStripePortal": {
            if (isStripePortalUrl(location.href)) break;
            const response = await chrome.runtime.sendMessage({ action: "customPortalOpenStripePortal", entry: step });
            if (!response?.ok) throw new Error(response?.error || "Could not open Stripe billing portal");
            return { navigating: true };
          }
          case "waitFor": {
            const deadline = Date.now() + (step.timeoutMs || 1e4);
            const empty = () => recipe.emptyState && step.selector === recipe.rowSelector && matchesRecipeEmptyState(document, recipe.emptyState);
            while (Date.now() < deadline && !queryActionTarget(document, step) && !empty()) {
              await sleep2(200);
            }
            if (!queryActionTarget(document, step) && !empty() && !step.optional) {
              console.warn("[generic_content.js] Step waitFor timed out:", step.selector, step.text || "");
            }
            break;
          }
          case "click": {
            if (step.waitForNavigation) {
              const response = await chrome.runtime.sendMessage({ action: "customPortalNavigateStep", stepIndex });
              if (!response?.ok) throw new Error(response?.error || "Could not continue recipe navigation");
              return { navigating: true };
            }
            const el = queryActionTarget(document, step) || await waitForLabelledTarget(step);
            if (el && isVisible(el)) {
              el.scrollIntoView({ block: "center", inline: "nearest" });
              await sleep2(150);
              const mode = clickElement(el, recipe);
              await sleep2(step.waitMs ?? 800);
              if (canRetryWithPointer(recipe, mode) && el.isConnected && isVisible(el)) {
                pointerClick(el);
                await sleep2(step.waitMs ?? 800);
              }
            } else if (!step.optional) {
              console.warn("[generic_content.js] Step click target not found:", step.selector);
            }
            break;
          }
          case "clickWhileExists": {
            const maxClicks = step.maxClicks ?? 20;
            for (let i = 0; i < maxClicks; i++) {
              if (step.stopAtStartDate && startDate) {
                const oldest = oldestLoadedRowDate(recipe);
                if (oldest && oldest < startDate) break;
              }
              const el = queryActionTarget(document, step);
              if (!el || !isVisible(el) || isDisabledControl(el)) break;
              const rowsBefore = deepQueryAll(document, recipe.rowSelector).length;
              el.scrollIntoView({ block: "center", inline: "nearest" });
              await sleep2(150);
              const mode = clickElement(el, recipe);
              await sleep2(step.waitMs ?? 1e3);
              if (await waitForStableRowGrowth(recipe.rowSelector, rowsBefore, 1e3)) continue;
              let retryTarget = queryActionTarget(document, step);
              let targetStillPresent = !!(retryTarget && isVisible(retryTarget) && !isDisabledControl(retryTarget));
              if (!targetStillPresent) {
                if (await waitForStableRowGrowth(recipe.rowSelector, rowsBefore, 1e4)) continue;
                retryTarget = queryActionTarget(document, step);
                targetStillPresent = !!(retryTarget && isVisible(retryTarget) && !isDisabledControl(retryTarget));
              }
              const rowsAfter = deepQueryAll(document, recipe.rowSelector).length;
              const alternate = alternateClickMode(mode, {
                targetStillPresent,
                rowsBefore,
                rowsAfter
              });
              if (alternate === "native") {
                retryTarget.click();
              } else if (alternate === "pointer") {
                pointerClick(retryTarget);
              }
              if (alternate) {
                const grew = await waitForStableRowGrowth(
                  recipe.rowSelector,
                  rowsBefore,
                  Math.max(step.waitMs ?? 1e3, 1e4)
                );
                if (!grew) break;
              } else if (!targetStillPresent) {
                break;
              }
            }
            break;
          }
          case "scrollToBottom": {
            const times = step.times ?? 1;
            for (let i = 0; i < times; i++) {
              const height = document.scrollingElement?.scrollHeight || document.body.scrollHeight;
              window.scrollTo({ top: height, behavior: "auto" });
              await sleep2(step.waitMs ?? 800);
            }
            break;
          }
          case "sleep": {
            await sleep2(Math.min(step.ms || 0, 1e4));
            break;
          }
          default:
            break;
        }
      } catch (error) {
        if (step.action === "openStripePortal" || step.action === "fill" || step.action === "selectAccount" || step.waitForNavigation) throw error;
        console.warn("[generic_content.js] Recipe step failed:", step.action, error?.message || error);
      }
    }
  }
  function readRowField(row, spec, fallbackSelector) {
    const selectors = fieldSelectorList(spec, fallbackSelector);
    const el = selectors.length ? queryFirst(row, selectors) : row;
    if (!el) return "";
    const raw = spec?.attr ? el.getAttribute(spec.attr) || "" : elementText(el);
    return applyFieldTransforms(raw, spec);
  }
  function htmlUnescapeAttr(value) {
    return String(value || "").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  }
  async function resolveRowLinksViaFetch(row, recipe) {
    const spec = recipe.linkResolve;
    if (!spec) return null;
    let holder = null;
    const explicitSelectors = fieldSelectorList(recipe.fields?.link, recipe.linkSelector);
    if (explicitSelectors.length > 0) {
      const selected = queryFirst(row, explicitSelectors);
      if (selected?.getAttribute?.(spec.attr)) holder = selected;
    }
    if (!holder) {
      try {
        holder = row.querySelector(`[${spec.attr}]`);
      } catch {
        holder = null;
      }
    }
    if (!holder) holder = getActionElement(row, recipe);
    const rawAttr = holder?.getAttribute?.(spec.attr);
    if (!rawAttr) return [];
    let target = htmlUnescapeAttr(rawAttr);
    if (spec.jsonKey) {
      try {
        const parsed = JSON.parse(target);
        target = parsed?.[spec.jsonKey];
      } catch {
        return [];
      }
    }
    const endpointUrl = toAbsoluteUrl(target);
    if (!endpointUrl) return [];
    try {
      if (new URL(endpointUrl).origin !== window.location.origin) {
        console.warn("[generic_content.js] linkResolve blocked cross-origin fetch:", endpointUrl);
        return [];
      }
    } catch {
      return [];
    }
    try {
      const response = await fetch(endpointUrl, { credentials: "include" });
      const html = await response.text();
      const doc = new DOMParser().parseFromString(html, "text/html");
      const attr = spec.extractAttr || "href";
      const exclude = spec.excludeRegex ? new RegExp(spec.excludeRegex, "i") : null;
      for (const selector of linkResolveSelectorList(spec)) {
        let elements;
        try {
          elements = Array.from(deepQueryAll(doc, selector));
        } catch {
          continue;
        }
        const urls = elements.map((el) => toAbsoluteUrl(el.getAttribute(attr))).filter(Boolean).filter((url) => !url.startsWith("javascript:")).filter((url) => !exclude || !exclude.test(url));
        if (urls.length) return urls;
      }
      return [];
    } catch (error) {
      console.warn("[generic_content.js] linkResolve fetch failed:", error?.message || error);
      return [];
    }
  }
  function getDownloadHref(row, recipe) {
    return urlFromElement(getActionElement(row, recipe));
  }
  function stripeMetadataUrl(url) {
    if (!url || !url.startsWith("https://invoice.stripe.com/i/")) return null;
    return url.replace(
      "https://invoice.stripe.com/i/",
      "https://invoicedata.stripe.com/invoice_pdf_file_url/"
    );
  }
  async function resolveDownloadUrl(url) {
    const metadataUrl = stripeMetadataUrl(url);
    if (!metadataUrl) return url;
    try {
      const response = await chrome.runtime.sendMessage({
        action: "fetchStripeMetadata",
        url: metadataUrl
      });
      const fileUrl = response?.file_url || response?.url;
      if (fileUrl) return String(fileUrl).replace(/\\u0026/g, "&");
    } catch (error) {
      console.warn("[generic_content.js] Failed to resolve Stripe invoice metadata:", error);
    }
    return null;
  }
  function rowFingerprint(row) {
    const text = elementText(row);
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      hash = (hash << 5) - hash + text.charCodeAt(i) | 0;
    }
    return Math.abs(hash).toString(36).slice(0, 8);
  }
  function normalizeRowId(value) {
    return String(value ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  }
  function extractRowMeta(row, recipe) {
    const rowText = elementText(row);
    const dateText = readRowField(row, recipe.fields?.date, recipe.dateSelector) || rowText;
    const date = normalizeDate(dateText, rowText, row);
    let price = "";
    const priceSpec = recipe.fields?.price;
    if (priceSpec || recipe.priceSelector) {
      const priceText = readRowField(row, priceSpec, recipe.priceSelector);
      const parsed = parsePrice(priceText);
      price = Number.isFinite(parsed) ? parsed : "";
    }
    const id = recipe.fields?.id ? normalizeRowId(readRowField(row, recipe.fields.id, void 0)) : "";
    const filter = recipe.rowFilter;
    const filterText = filter?.selector ? elementText(queryFirst(row, [filter.selector])) : rowText;
    const keep = rowPassesFilter(filterText, price, filter) && (!filter?.skipIfSelector || !queryFirst(row, [filter.skipIfSelector])) && (!filter?.requireSelector || !!queryFirst(row, [filter.requireSelector]));
    return { date, price, id, keep };
  }
  function oldestLoadedRowDate(recipe) {
    let oldest = "";
    for (const row of deepQueryAll(document, recipe.rowSelector)) {
      const dateText = readRowField(row, recipe.fields?.date, recipe.dateSelector);
      const date = dateText ? normalizeDate(dateText, "", row) : "";
      if (date && (!oldest || date < oldest)) oldest = date;
    }
    return oldest;
  }
  function idStubFromUrl(urlString) {
    try {
      const u = new URL(urlString);
      return (u.pathname.split("/").filter(Boolean).pop() || "").replace(/[^a-z0-9]/gi, "").slice(0, 24);
    } catch {
      return "";
    }
  }
  async function extractInvoiceFromRow(row, recipe, vendorCode, index, pageIndex = 0) {
    const { date, price, id, keep } = extractRowMeta(row, recipe);
    if (!keep) return null;
    const linkSpec = recipe.fields?.link;
    let originalHref = null;
    if (linkSpec?.attr) {
      const raw = readRowField(row, linkSpec, recipe.linkSelector);
      originalHref = toAbsoluteUrl(raw);
    }
    if (!originalHref) originalHref = getDownloadHref(row, recipe);
    originalHref = applyRewritePrefix(originalHref || "", linkSpec?.rewritePrefix) || null;
    const url = await resolveDownloadUrl(originalHref);
    const needsUrl = recipe.downloadMode !== "newtab" && recipe.downloadMode !== "actions";
    if (!url && needsUrl) return null;
    if (!url && recipe.downloadMode !== "actions" && !getActionElement(row, recipe)) return null;
    let idStub = id || idStubFromUrl(originalHref || url);
    if (!idStub) idStub = `${pageIndex}-${index}-${rowFingerprint(row)}`;
    const datePrefix = date || "undated";
    return {
      url: url || "",
      fn: `${datePrefix}_${vendorCode}_${idStub}.pdf`,
      id: idStub,
      date,
      price,
      vendor: recipe.label,
      rowIndex: index,
      // The stable link this document comes from; read by collectRows, never sent on.
      __source: originalHref || url || ""
    };
  }
  async function extractInvoicesFromRow(row, recipe, vendorCode, index, pageIndex = 0) {
    if (recipe.linkResolve) {
      const { date, price, id: rowId, keep } = extractRowMeta(row, recipe);
      if (!keep) return [];
      const urls = await resolveRowLinksViaFetch(row, recipe);
      if (!urls || urls.length === 0) return [];
      const datePrefix = date || "undated";
      const rowStub = rowId || idStubFromUrl(urls[0]) || `${pageIndex}-${index}-${rowFingerprint(row)}`;
      const splitPrice = urls.length > 1 && recipe.multiInvoicePrice === "zero" ? 0 : price;
      return urls.map((url, i) => {
        const id = urls.length === 1 ? rowStub : `${rowStub}-I${i}`;
        return {
          url,
          fn: `${datePrefix}_${vendorCode}_${id}.pdf`,
          id,
          date,
          price: splitPrice,
          vendor: recipe.label,
          rowIndex: index,
          __source: url
        };
      });
    }
    const invoice = await extractInvoiceFromRow(row, recipe, vendorCode, index, pageIndex);
    return invoice ? [invoice] : [];
  }
  var fileKeyOwners = /* @__PURE__ */ new WeakMap();
  async function collectRows(recipe, vendorCode, dedup, pageIndex = 0) {
    const rows = Array.from(deepQueryAll(document, recipe.rowSelector));
    const invoices = [];
    let owners = fileKeyOwners.get(dedup);
    if (!owners) {
      owners = /* @__PURE__ */ new Map();
      fileKeyOwners.set(dedup, owners);
    }
    for (const [index, row] of rows.entries()) {
      const rowInvoices = await extractInvoicesFromRow(row, recipe, vendorCode, index, pageIndex);
      for (const invoice of rowInvoices) {
        const dedupKey = `${invoice.date || "undated"}:${invoice.id}:${invoice.price}:${rowFingerprint(row)}`;
        if (dedup.has(dedupKey)) continue;
        dedup.add(dedupKey);
        distinctFileKey(invoice, rowFingerprint(row), vendorCode, owners);
        delete invoice.__source;
        invoices.push(invoice);
      }
    }
    return invoices;
  }
  function rowsSignature(recipe) {
    try {
      return Array.from(deepQueryAll(document, recipe.rowSelector)).slice(0, 8).map((row) => rowFingerprint(row)).join("|");
    } catch {
      return "";
    }
  }
  function isVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  }
  function isDisabledControl(el) {
    const className = String(el.className || "");
    const text = normalizeForDateSearch([
      el.textContent,
      el.getAttribute?.("aria-label"),
      el.getAttribute?.("title"),
      el.getAttribute?.("class")
    ].filter(Boolean).join(" "));
    return !!(el.disabled || el.getAttribute?.("disabled") !== null || el.getAttribute?.("aria-disabled") === "true" || el.getAttribute?.("aria-current") === "page" || el.getAttribute?.("tabindex") === "-1" || /\b(disabled|inactive|current|selected)\b/i.test(className) || /\b(disabled|inactive|current|selected)\b/i.test(text));
  }
  function findAutoNextControl() {
    const explicit = deepQuery(document, 'a[rel="next"], link[rel="next"]');
    if (explicit && isVisible(explicit) && !isDisabledControl(explicit)) return explicit;
    const candidates = Array.from(deepQueryAll(document, 'button, a, [role="button"]'));
    return candidates.find((el) => {
      if (!isVisible(el) || isDisabledControl(el)) return false;
      const text = normalizeForDateSearch([
        el.textContent,
        el.getAttribute("aria-label"),
        el.getAttribute("title"),
        el.getAttribute("data-testid"),
        el.getAttribute("class")
      ].filter(Boolean).join(" "));
      return /(^|\s)(next|suivant|weiter|volgende|siguiente|proximo|próximo|avanti|след|далее)(\s|$)/i.test(text) || /[›»→]/.test(text);
    });
  }
  async function tryScrollForMoreRows(recipe) {
    const beforeCount = deepQueryAll(document, recipe.rowSelector).length;
    const beforeHeight = document.scrollingElement?.scrollHeight || document.body.scrollHeight;
    const rows = Array.from(deepQueryAll(document, recipe.rowSelector));
    rows[rows.length - 1]?.scrollIntoView({ block: "end", inline: "nearest" });
    window.scrollTo({ top: beforeHeight, behavior: "auto" });
    await sleep2(1200);
    const afterCount = deepQueryAll(document, recipe.rowSelector).length;
    return afterCount > beforeCount;
  }
  async function tryClickNextPage(recipe) {
    const nextSelector = recipe.pagination?.nextSelector;
    let next = null;
    if (nextSelector) {
      try {
        next = deepQuery(document, nextSelector);
      } catch {
        next = null;
      }
    }
    if (!next) next = findAutoNextControl();
    if (!next || !isVisible(next) || isDisabledControl(next)) return false;
    const before = rowsSignature(recipe);
    const beforeUrl = window.location.href;
    next.scrollIntoView({ block: "center", inline: "nearest" });
    await sleep2(250);
    let clickMode = null;
    if (next.tagName === "SELECT") {
      if (!advanceSelectToNextOption(next)) return false;
    } else {
      clickMode = clickElement(next, recipe);
    }
    let changed = await waitForRowsOrUrlChange(recipe, before, beforeUrl, 6e3);
    if (!changed && canRetryWithPointer(recipe, clickMode) && next.isConnected) {
      pointerClick(next);
      changed = await waitForRowsOrUrlChange(recipe, before, beforeUrl, 6e3);
    }
    if (!changed) {
      return false;
    }
    try {
      await waitForDeepSelector(recipe.rowSelector, 2e3);
    } catch {
      return false;
    }
    const after = rowsSignature(recipe);
    return !!after && after !== before || window.location.href !== beforeUrl;
  }
  function nextNavigationUrl(recipe) {
    const nextSelector = recipe.pagination?.nextSelector;
    if (!nextSelector) return null;
    let el = null;
    try {
      el = deepQuery(document, nextSelector);
    } catch {
      return null;
    }
    if (!el || !isVisible(el) || isDisabledControl(el)) return null;
    const anchor = el.tagName === "A" ? el : el.closest?.("a");
    const href = anchor?.getAttribute?.("href");
    if (!href) return null;
    try {
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return null;
      if (url.href === window.location.href) return null;
      return url.href;
    } catch {
      return null;
    }
  }
  var periodPagerState = { selector: null, index: -1 };
  function resetPeriodPager() {
    periodPagerState.selector = null;
    periodPagerState.index = -1;
  }
  function isActivePeriodItem(el) {
    if (!el) return false;
    if (el.getAttribute?.("aria-current")) return true;
    if (el.getAttribute?.("aria-selected") === "true") return true;
    if (el.getAttribute?.("aria-checked") === "true") return true;
    if (el.getAttribute?.("data-state") === "checked") return true;
    const cls = typeof el.className === "string" ? el.className : "";
    return /\b(active|selected|current|is-active|is-selected|is-current)\b/i.test(cls);
  }
  async function openPeriodMenu(recipe) {
    const openSelector = recipe.pagination?.openSelector;
    const itemsSelector = recipe.pagination?.itemsSelector;
    if (!openSelector || !itemsSelector) return [];
    const opener = queryFirst(document, [openSelector]);
    if (!opener || !isVisible(opener)) {
      console.warn("[generic_content.js] Period menu opener not found:", openSelector);
      return [];
    }
    const waitMs = recipe.pagination?.openWaitMs ?? 500;
    if (recipe.clickMode === "native") {
      clickElement(opener, recipe);
    } else {
      pointerClick(opener);
    }
    await sleep2(waitMs);
    let items = queryAllVisible(itemsSelector);
    if (items.length === 0) {
      await sleep2(waitMs);
      items = queryAllVisible(itemsSelector);
    }
    return items;
  }
  function queryAllVisible(selector) {
    try {
      return Array.from(deepQueryAll(document, selector)).filter(isVisible);
    } catch {
      return [];
    }
  }
  async function clickNextPeriodItem(recipe) {
    const sel = recipe.pagination?.itemsSelector;
    if (!sel) return false;
    const isMenu = !!recipe.pagination?.openSelector;
    const items = isMenu ? await openPeriodMenu(recipe) : queryAllVisible(sel);
    if (items.length === 0) return false;
    const nextIdx = nextPeriodIndex(periodPagerState, sel, items, isActivePeriodItem);
    const item = nextIdx >= 0 ? items[nextIdx] : null;
    if (!item) {
      if (isMenu) dispatchEscape();
      return false;
    }
    const before = rowsSignature(recipe);
    const beforeUrl = window.location.href;
    item.scrollIntoView({ block: "center", inline: "nearest" });
    await sleep2(250);
    let clickMode;
    if (isMenu && recipe.clickMode !== "native") {
      pointerClick(item);
      clickMode = "pointer";
    } else {
      clickMode = clickElement(item, recipe);
    }
    let changed = await waitForRowsOrUrlChange(recipe, before, beforeUrl, 6e3);
    if (!changed && canRetryWithPointer(recipe, clickMode) && item.isConnected) {
      pointerClick(item);
      changed = await waitForRowsOrUrlChange(recipe, before, beforeUrl, 6e3);
    }
    if (!changed) {
      if (isMenu) dispatchEscape();
      return false;
    }
    try {
      await waitForDeepSelector(recipe.rowSelector, 2e3);
    } catch {
      return false;
    }
    const after = rowsSignature(recipe);
    return !!after && after !== before || window.location.href !== beforeUrl;
  }
  async function advanceListPage(recipe) {
    if (recipe.pagination?.itemsSelector) {
      if (await withTimeout(clickNextPeriodItem(recipe), 2e4, false)) return true;
    }
    if (recipe.pagination?.nextSelector) {
      if (await withTimeout(tryClickNextPage(recipe), 8e3, false)) return true;
    }
    if (await withTimeout(tryScrollForMoreRows(recipe), 4e3, false)) return true;
    return withTimeout(tryClickNextPage(recipe), 8e3, false);
  }
  function withTimeout(promise, timeoutMs, fallback) {
    return Promise.race([
      promise,
      sleep2(timeoutMs).then(() => fallback)
    ]);
  }
  async function waitForRowsOrUrlChange(recipe, beforeSignature, beforeUrl, timeoutMs = 6e3) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      await sleep2(250);
      if (window.location.href !== beforeUrl) return true;
      const nextSignature = rowsSignature(recipe);
      if (nextSignature && nextSignature !== beforeSignature) return true;
    }
    return false;
  }
  async function clickInvoiceActions(recipe, invoices) {
    const rows = Array.from(deepQueryAll(document, recipe.rowSelector));
    let clicked = 0;
    for (const invoice of invoices) {
      const row = rows[invoice.rowIndex];
      const el = row ? getActionElement(row, recipe) : null;
      if (!el) continue;
      showProgressBanner(t("banner.openingInvoice", { current: clicked + 1, total: invoices.length }));
      el.scrollIntoView({ block: "center", inline: "nearest" });
      await sleep2(250);
      clickElement(el, recipe);
      clicked++;
      await sleep2(1200);
    }
    return clicked;
  }
  var CLICK_ROW_FILE_MS = 15e3;
  async function processClickInvoicesByRow(recipe, clickInvoices) {
    await chrome.runtime.sendMessage({
      action: "customPortalDownloadsStart",
      supplier: recipe.id,
      label: recipe.label,
      invoices: clickInvoices,
      startUrl: recipe.invoices || window.location.href
    });
    const nativeInvoices = [];
    const blobs = rowBlobs(recipe);
    try {
      for (let i = 0; i < clickInvoices.length; i++) {
        const invoice = clickInvoices[i];
        await setDownloadBridgeCapture(true, 12e4);
        await blobs.handOverLate();
        const nativeBefore = await nativeDownloadState(invoice.rowIndex);
        const blobsBefore = blobs.sentUpTo;
        const viewersBefore = nativeBefore ? viewerSnapshot() : null;
        if (!await clickInvoiceAction(recipe, invoice, i + 1, clickInvoices.length)) {
          nativeInvoices.push({ ...rowDownloads(invoice, nativeBefore, nativeBefore), nativeFiles: 0 });
          continue;
        }
        await waitForRowFile(blobsBefore, nativeBefore, CLICK_ROW_FILE_MS);
        if (capturedBlobDownloads.length > blobsBefore && nativeBefore) await waitForDownloadsToEnd(5e3);
        await settleViewerRow(viewersBefore, blobsBefore, nativeBefore, recipe, true);
        const sent = await blobs.handOver(invoice);
        const downloads = rowDownloads(invoice, nativeBefore, nativeBefore ? await nativeDownloadState() : null);
        if (sent) {
          if (downloads.nativeFiles) nativeInvoices.push({ ...downloads, capturedInPage: true });
        } else {
          nativeInvoices.push({ ...downloads, nativeFiles: downloads.nativeFiles || 0 });
        }
      }
      await blobs.handOverLate();
    } finally {
      await setDownloadBridgeCapture(false);
    }
    if (nativeInvoices.length) {
      showProgressBanner(t("banner.watchingDownloads"));
      await chrome.runtime.sendMessage({
        action: "customPortalDownloadsFinish",
        supplier: recipe.id,
        label: recipe.label,
        invoices: nativeInvoices,
        closeTab: false
      });
    } else {
      await chrome.runtime.sendMessage({
        action: "customPortalDownloadsCancel",
        supplier: recipe.id,
        label: recipe.label
      });
    }
    return clickInvoices.length;
  }
  function rowBlobs(recipe) {
    let sentUpTo = capturedBlobDownloads.length;
    let last = null;
    let lastCount = 0;
    const send = async (invoice, already) => {
      let count = 0;
      while (capturedBlobDownloads.length > sentUpTo) {
        const from = sentUpTo;
        sentUpTo = capturedBlobDownloads.length;
        count += await sendRowBlobs(recipe, invoice, from, sentUpTo, already + count);
      }
      return count;
    };
    return {
      async handOver(invoice) {
        const count = await send(invoice, 0);
        last = invoice;
        lastCount = count;
        return count;
      },
      async handOverLate() {
        if (capturedBlobDownloads.length <= sentUpTo) return 0;
        if (!last) {
          this.drop();
          return 0;
        }
        console.warn("A file arrived after its row was done: kept as that row's");
        const count = await send(last, lastCount);
        lastCount += count;
        return count;
      },
      /**
       * What came since the last hand-over is no row's (a row whose steps
       * failed part-way): let go, and never given to the row after it.
       * The rows that follow give theirs to the last row that was done.
       */
      drop() {
        for (let index = sentUpTo; index < capturedBlobDownloads.length; index++) capturedBlobDownloads[index] = { sent: true };
        sentUpTo = capturedBlobDownloads.length;
        last = null;
        lastCount = 0;
      },
      /** Blobs the rows built, all of them sent. */
      get sentUpTo() {
        return sentUpTo;
      }
    };
  }
  async function sendRowBlobs(recipe, invoice, from, to, already = 0) {
    const blobs = capturedBlobDownloads.slice(from, to).filter((blob) => blob && !blob.sent);
    if (!blobs.length) return 0;
    const single = already === 0 && blobs.length === 1;
    const invoices = blobs.map((_, index) => ({
      ...invoice,
      id: single ? invoice.id : `${invoice.id}-I${already + index}`,
      fn: invoice.fn.replace(/\.pdf$/i, `${single ? "" : `-I${already + index}`}.pdf`)
    }));
    await chrome.runtime.sendMessage({
      action: "customPortalCapturedDownloads",
      supplier: recipe.id,
      label: recipe.label,
      invoices,
      downloads: blobs,
      closeTab: false
    });
    for (let index = from; index < to; index++) capturedBlobDownloads[index] = { sent: true };
    return blobs.length;
  }
  function rowDownloads(invoice, before, after) {
    if (!before || !after) return { ...invoice };
    if (Number.isInteger(before.started) && Number.isInteger(after.started)) {
      return { ...invoice, nativeFrom: before.started, nativeFiles: Math.max(0, after.started - before.started) };
    }
    return Number.isInteger(before.saved) && Number.isInteger(after.saved) ? { ...invoice, nativeFiles: Math.max(0, after.saved - before.saved) } : { ...invoice };
  }
  async function waitForDownloadsToEnd(timeoutMs) {
    const startedAt = Date.now();
    await sleep2(ROW_FILE_QUIET_MS);
    while (Date.now() - startedAt < timeoutMs) {
      const now = await nativeDownloadState();
      if (!now || now.active === 0) return;
      await sleep2(300);
    }
  }
  var LABELLED_TARGET_GRACE_MS = 8e3;
  async function waitForLabelledTarget(step, timeoutMs = LABELLED_TARGET_GRACE_MS) {
    if (!step.text) return null;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        if (!deepQuery(document, step.selector)) return null;
      } catch {
        return null;
      }
      await sleep2(200);
      const el = queryActionTarget(document, step);
      if (el) return el;
    }
    return null;
  }
  function queryActionTarget(root, action) {
    if (!action.text) return queryFirst(root, [action.selector]);
    let candidates;
    try {
      candidates = Array.from(deepQueryAll(root, action.selector));
    } catch {
      return null;
    }
    return candidates.find(
      (el) => isVisible(el) && actionTextMatches(actionTargetText(el), action.text)
    ) || null;
  }
  var rowFailures = [];
  function visibleMatch(step) {
    try {
      return Array.from(deepQueryAll(document, step.selector)).some((el) => isVisible(el) && (!step.text || actionTextMatches(actionTargetText(el), step.text)));
    } catch {
      return false;
    }
  }
  async function runRowAction(action, row, recipe) {
    const scopeRoot = action.scope === "page" ? document : row;
    switch (action.action) {
      case "waitFor": {
        const deadline = Date.now() + (action.timeoutMs || 1e4);
        while (Date.now() < deadline) {
          if (queryActionTarget(scopeRoot, action)) return true;
          await sleep2(200);
        }
        if (!action.optional) {
          console.warn("[generic_content.js] Row action waitFor timed out:", action.selector);
          return false;
        }
        return true;
      }
      case "click": {
        const el = queryActionTarget(scopeRoot, action);
        if (!el || !isVisible(el)) {
          if (!action.optional) {
            console.warn("[generic_content.js] Row action click target not found:", action.selector, action.text || "");
            return false;
          }
          return true;
        }
        el.scrollIntoView({ block: "center", inline: "nearest" });
        await sleep2(150);
        clickElement(el, recipe);
        if (action.untilHidden) {
          const deadline = Date.now() + (action.timeoutMs || 15e3);
          await sleep2(300);
          while (visibleMatch({ selector: action.untilHidden }) && Date.now() < deadline) await sleep2(250);
          if (visibleMatch({ selector: action.untilHidden })) {
            const failure = action.failure || "the dialog stayed open after the click";
            console.warn("[generic_content.js] Row action click did not close its dialog:", failure);
            rowFailures.push(failure);
            return true;
          }
          if (action.waitMs) await sleep2(action.waitMs);
          return true;
        }
        await sleep2(action.waitMs ?? 800);
        return true;
      }
      case "failIf": {
        if (visibleMatch(action)) {
          console.warn("[generic_content.js] Row action failIf matched:", action.failure);
          rowFailures.push(action.failure);
        }
        return true;
      }
      case "sleep": {
        await sleep2(action.ms);
        return true;
      }
      case "back": {
        history.back();
        await sleep2(action.waitMs ?? 1200);
        try {
          await waitForDeepSelector(recipe.rowSelector, 8e3);
        } catch {
          console.warn("[generic_content.js] Row action back did not restore the invoice list");
          return false;
        }
        return true;
      }
      default:
        return true;
    }
  }
  async function runRowActionSequence(recipe, rowIndex) {
    const rows = Array.from(deepQueryAll(document, recipe.rowSelector));
    const row = rows[rowIndex];
    if (!row) {
      console.warn("[generic_content.js] Row disappeared before its action sequence:", rowIndex);
      return false;
    }
    const deadline = Date.now() + ROW_ACTION_LIMITS.maxSequenceMs;
    rowFailures = [];
    for (const action of recipe.rowActions) {
      if (Date.now() > deadline) {
        console.warn("[generic_content.js] Row action sequence exceeded its time budget:", rowIndex);
        return false;
      }
      const current = Array.from(deepQueryAll(document, recipe.rowSelector))[rowIndex] || row;
      if (!await runRowAction(action, current, recipe)) return false;
    }
    return rowFailures.length === 0;
  }
  async function clickInvoiceAction(recipe, invoice, position, total) {
    const rows = Array.from(deepQueryAll(document, recipe.rowSelector));
    const row = rows[invoice.rowIndex];
    const el = row ? getActionElement(row, recipe) : null;
    if (!el) return false;
    showProgressBanner(t("banner.openingInvoice", { current: position, total }));
    el.scrollIntoView({ block: "center", inline: "nearest" });
    await sleep2(250);
    clickElement(el, recipe);
    await sleep2(1200);
    return true;
  }
  function looksLikeLoginPage() {
    return !!deepQuery(document, 'input[type="password"]');
  }
  async function waitForLoginPage(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (!looksLikeLoginPage() && Date.now() < deadline) await sleep2(500);
    return looksLikeLoginPage();
  }
  async function processClickInvoiceBatch(recipe, clickInvoices) {
    if (!clickInvoices.length) return 0;
    if (IS_SAFARI_BUILD) {
      const capturedInvoices = [];
      const downloads = [];
      const failed = [];
      await chrome.runtime.sendMessage({
        action: "customPortalDownloadsStart",
        supplier: recipe.id,
        label: recipe.label,
        invoices: clickInvoices,
        startUrl: recipe.invoices || window.location.href
      });
      await setDownloadBridgeCapture(true);
      try {
        for (let i = 0; i < clickInvoices.length; i++) {
          const invoice = clickInvoices[i];
          const before = capturedBlobDownloads.length;
          const clicked = await clickInvoiceAction(recipe, invoice, i + 1, clickInvoices.length);
          if (!clicked) {
            failed.push(invoice);
            continue;
          }
          const startedAt = Date.now();
          while (capturedBlobDownloads.length <= before && Date.now() - startedAt < 12e3) {
            await sleep2(400);
          }
          const captured2 = capturedBlobDownloads[before];
          if (captured2) {
            capturedInvoices.push(invoice);
            downloads.push(captured2);
          } else {
            failed.push(invoice);
            console.warn("[generic_content.js] No captured PDF for clicked invoice:", invoice.fn);
          }
        }
      } finally {
        await setDownloadBridgeCapture(false);
      }
      if (downloads.length > 0) {
        await chrome.runtime.sendMessage({
          action: "customPortalCapturedDownloads",
          supplier: recipe.id,
          label: recipe.label,
          invoices: capturedInvoices,
          downloads,
          closeTab: false
        });
      } else {
        await chrome.runtime.sendMessage({
          action: "customPortalDownloadsCancel",
          supplier: recipe.id,
          label: recipe.label
        });
      }
      if (failed.length) {
        showProgressBanner(
          tn("banner.captureFailedSafari", failed.length, { portal: recipe.label }),
          true
        );
      }
      return capturedInvoices.length;
    }
    if (await nativeDownloadState()) return processClickInvoicesByRow(recipe, clickInvoices);
    const capturedStart = capturedBlobDownloads.length;
    await chrome.runtime.sendMessage({
      action: "customPortalDownloadsStart",
      supplier: recipe.id,
      label: recipe.label,
      invoices: clickInvoices,
      startUrl: recipe.invoices || window.location.href
    });
    await setDownloadBridgeCapture(true);
    try {
      await clickInvoiceActions(recipe, clickInvoices);
      showProgressBanner(t("banner.waitingPdf"));
      const startedAt = Date.now();
      while (capturedBlobDownloads.length - capturedStart < clickInvoices.length && Date.now() - startedAt < 1e4) {
        await sleep2(500);
      }
    } finally {
      await setDownloadBridgeCapture(false);
    }
    const captured = capturedBlobDownloads.slice(capturedStart);
    if (captured.length > 0) {
      await chrome.runtime.sendMessage({
        action: "customPortalCapturedDownloads",
        supplier: recipe.id,
        label: recipe.label,
        invoices: clickInvoices,
        downloads: captured,
        closeTab: false
      });
      await chrome.runtime.sendMessage({
        action: "customPortalDownloadsCancel",
        supplier: recipe.id,
        label: recipe.label
      });
    } else {
      showProgressBanner(t("banner.watchingDownloads"));
      await chrome.runtime.sendMessage({
        action: "customPortalDownloadsFinish",
        supplier: recipe.id,
        label: recipe.label,
        invoices: clickInvoices,
        closeTab: false
      });
    }
    return clickInvoices.length;
  }
  async function nativeDownloadState(row) {
    try {
      const state = await chrome.runtime.sendMessage({ action: "customPortalNativeDownloadState", ...Number.isInteger(row) ? { row } : {} });
      return state && Number.isInteger(state.done) && Number.isInteger(state.active) ? state : null;
    } catch {
      return null;
    }
  }
  var ROW_FILE_QUIET_MS = 1e3;
  async function waitForRowFile(blobsBefore, nativeBefore, timeoutMs) {
    const startedAt = Date.now();
    let quietSince = 0;
    while (capturedBlobDownloads.length <= blobsBefore && Date.now() - startedAt < timeoutMs) {
      await sleep2(400);
      if (!nativeBefore) continue;
      const now = await nativeDownloadState();
      const ownEnded = now && (Number.isInteger(nativeBefore.started) && Number.isInteger(now.started) ? now.started > nativeBefore.started && now.done > nativeBefore.done : now.done > nativeBefore.done);
      if (!ownEnded || now.active > 0) {
        quietSince = 0;
        continue;
      }
      if (!quietSince) quietSince = Date.now();
      else if (Date.now() - quietSince >= ROW_FILE_QUIET_MS) return;
    }
  }
  var VIEWER_SELECTOR = "iframe, embed, object";
  var VIEWER_MIN_SIZE = 120;
  var VIEWER_DIALOG_SELECTOR = [
    "dialog",
    '[role="dialog"]',
    '[role="alertdialog"]',
    '[aria-modal="true"]',
    ".modal",
    ".ui-dialog",
    ".MuiDialog-root",
    ".ReactModal__Content",
    ".fancybox-container",
    ".swal2-container"
  ].join(", ");
  var CLOSE_LABEL = /^(?:[×✕✖✗xX]|close|close dialog|close window|cerrar|fermer|schlie(?:ß|ss)en|chiudi|fechar|sluiten|tancar|zamknij|st[äa]ng|luk|lukk|sulje|kapat|закрыть|关闭|閉じる)$/i;
  var CLOSE_CLASS = /(?:^|[\s_-])(?:close|btn-close|closer|dismiss)(?:$|[\s_-])/i;
  function viewerSource(el) {
    return el.getAttribute("src") || el.getAttribute("data") || el.getAttribute("name") || "";
  }
  function isViewerSized(el) {
    if (!isVisible(el)) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= VIEWER_MIN_SIZE && rect.height >= VIEWER_MIN_SIZE;
  }
  function viewerElements(root = document) {
    return allInShadows(root, VIEWER_SELECTOR);
  }
  function allInShadows(root, selector, found = []) {
    found.push(...root.querySelectorAll(selector));
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) allInShadows(el.shadowRoot, selector, found);
    }
    return found;
  }
  function viewerSnapshot() {
    const seen = /* @__PURE__ */ new Map();
    for (const el of viewerElements()) {
      if (isViewerSized(el)) seen.set(el, viewerSource(el));
    }
    return seen;
  }
  function viewersOpenedSince(before) {
    return viewerElements().filter((el) => isViewerSized(el) && (!before.has(el) || before.get(el) !== viewerSource(el)));
  }
  function parentAcrossShadow(node) {
    return node.parentElement || (node.parentNode instanceof ShadowRoot ? node.parentNode.host : null);
  }
  function viewerDialog(el, recipe) {
    for (let node = parentAcrossShadow(el); node && node !== document.body && node !== document.documentElement; node = parentAcrossShadow(node)) {
      if (!node.matches(VIEWER_DIALOG_SELECTOR) && window.getComputedStyle(node).position !== "fixed") continue;
      try {
        if (recipe?.rowSelector && node.querySelector(recipe.rowSelector)) return null;
      } catch {
      }
      return node;
    }
    return null;
  }
  function closeControlIn(root) {
    const candidates = allInShadows(root, 'button, a, [role="button"], [aria-label], [title], [data-dismiss], [data-bs-dismiss], [class*="close" i]');
    for (const el of candidates) {
      if (!isVisible(el)) continue;
      if (el.matches('[data-dismiss="modal"], [data-bs-dismiss="modal"]')) return el;
      const clickable = el.matches('button, a[href], a[role="button"], [role="button"], input[type="button"], [tabindex]:not([tabindex="-1"])') || window.getComputedStyle(el).cursor === "pointer";
      if (!clickable) continue;
      const label = (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "").replace(/\s+/g, " ").trim();
      if (CLOSE_LABEL.test(label)) return el;
      if (CLOSE_CLASS.test(String(el.getAttribute("class") || "")) && label.length <= 2) return el;
    }
    return null;
  }
  async function pressEscape(target) {
    if (await ensureDownloadBridge()) {
      target.setAttribute("data-tailride-escape", "");
      postBridgeMessage("escape", {});
      return;
    }
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true, composed: true }));
  }
  async function closeViewers(viewers, recipe) {
    const dialogs = [...new Set(viewers.map((viewer) => viewerDialog(viewer, recipe)).filter(Boolean))];
    for (const dialog of dialogs) {
      if (!dialog.isConnected || !isVisible(dialog)) continue;
      const control = closeControlIn(dialog) || (dialog.parentElement?.matches(".ui-dialog") ? closeControlIn(dialog.parentElement) : null);
      if (control) clickElement(control, recipe);
      else await pressEscape(dialog);
      for (let waited = 0; waited < 1500 && dialog.isConnected && isVisible(dialog); waited += 150) await sleep2(150);
      if (!dialog.isConnected || !isVisible(dialog)) continue;
      if (control) await pressEscape(dialog);
      if (dialog instanceof HTMLDialogElement && dialog.open) dialog.close();
      await sleep2(300);
    }
    if (dialogs.some((dialog) => dialog.isConnected && isVisible(dialog))) {
      console.warn("[generic_content.js] An in-page document viewer stayed open after its file arrived.");
    }
  }
  async function settleViewerRow(viewersBefore, blobsBefore, nativeBefore, recipe, alreadyWaited = false) {
    if (!viewersBefore || !nativeBefore) return false;
    const opened = viewersOpenedSince(viewersBefore);
    if (!opened.length) return false;
    if (!alreadyWaited) await waitForRowFile(blobsBefore, nativeBefore, 15e3);
    await closeViewers(opened, recipe);
    return true;
  }
  async function processRowActionBatch(recipe, invoices) {
    if (!invoices.length) return 0;
    await chrome.runtime.sendMessage({
      action: "customPortalDownloadsStart",
      supplier: recipe.id,
      label: recipe.label,
      invoices,
      startUrl: recipe.invoices || window.location.href
    });
    let captured = 0;
    const nativeInvoices = [];
    const failed = [];
    const failureReasons = /* @__PURE__ */ new Map();
    const blobs = rowBlobs(recipe);
    try {
      for (let i = 0; i < invoices.length; i++) {
        const invoice = invoices[i];
        await setDownloadBridgeCapture(true, 12e4);
        showProgressBanner(t("banner.openingPortalInvoice", { portal: recipe.label, current: i + 1, total: invoices.length }));
        captured += await blobs.handOverLate();
        const nativeBefore = await nativeDownloadState(invoice.rowIndex);
        const before = blobs.sentUpTo;
        const viewersBefore = nativeBefore ? viewerSnapshot() : null;
        const ok = await runRowActionSequence(recipe, invoice.rowIndex);
        if (!ok) {
          failed.push(invoice);
          for (const failure of rowFailures) failureReasons.set(failure, (failureReasons.get(failure) || 0) + 1);
          blobs.drop();
          continue;
        }
        await waitForRowFile(before, nativeBefore, 15e3);
        if (capturedBlobDownloads.length > before && nativeBefore) await waitForDownloadsToEnd(5e3);
        await settleViewerRow(viewersBefore, before, nativeBefore, recipe, true);
        const sent = await blobs.handOver(invoice);
        captured += sent;
        const downloads = nativeBefore ? rowDownloads(invoice, nativeBefore, await nativeDownloadState()) : { ...invoice };
        if (sent) {
          if (downloads.nativeFiles) nativeInvoices.push({ ...downloads, capturedInPage: true });
        } else {
          nativeInvoices.push(downloads);
        }
      }
      captured += await blobs.handOverLate();
    } finally {
      await setDownloadBridgeCapture(false);
    }
    if (nativeInvoices.length) {
      showProgressBanner(t("banner.watchingDownloads"));
      await chrome.runtime.sendMessage({
        action: "customPortalDownloadsFinish",
        supplier: recipe.id,
        label: recipe.label,
        invoices: nativeInvoices,
        closeTab: false
      });
    } else {
      await chrome.runtime.sendMessage({
        action: "customPortalDownloadsCancel",
        supplier: recipe.id,
        label: recipe.label
      });
    }
    if (failed.length) {
      showProgressBanner(
        tn("banner.downloadFailed", failed.length, { portal: recipe.label }),
        true
      );
    }
    if (failureReasons.size) {
      await chrome.runtime.sendMessage({
        action: "recipeRowsFailed",
        supplier: recipe.id,
        reasons: Array.from(failureReasons, ([reason, rows]) => ({ reason, rows }))
      }).catch(() => {
      });
    }
    return captured + nativeInvoices.filter((invoice) => !invoice.capturedInPage).length;
  }
  async function processDetailTabBatch(recipe, invoices) {
    if (!invoices.length) return 0;
    const withUrls = invoices.filter((invoice) => invoice.url);
    if (!withUrls.length) {
      showProgressBanner(
        t("banner.noDetailLink", { portal: recipe.label }),
        true
      );
      return 0;
    }
    showProgressBanner(tn("banner.openingPages", withUrls.length, { portal: recipe.label }));
    const response = await requestDetailTabBatch(
      recipe,
      withUrls,
      (message) => chrome.runtime.sendMessage(message)
    );
    const processed = Number(response?.processed) || 0;
    const failedCount = withUrls.length - processed;
    if (failedCount > 0) {
      showProgressBanner(
        tn("banner.downloadFailed", failedCount, { portal: recipe.label }),
        true
      );
    }
    return processed;
  }
  async function processUrlInvoiceBatchInPage(recipe, urlInvoices) {
    if (!urlInvoices.length) return { processed: 0, failed: urlInvoices };
    await chrome.runtime.sendMessage({
      action: "customPortalDownloadsStart",
      supplier: recipe.id,
      label: recipe.label,
      invoices: urlInvoices,
      startUrl: recipe.invoices || window.location.href
    });
    const capturedInvoices = [];
    const downloads = [];
    const failed = [];
    for (let i = 0; i < urlInvoices.length; i++) {
      const invoice = urlInvoices[i];
      showProgressBanner(t("banner.fetchingInvoice", { portal: recipe.label, current: i + 1, total: urlInvoices.length }));
      let result = await fetchDownloadUrlInPage(invoice.url, 2e4);
      if (!result?.ok) {
        await sleep2(1e3);
        result = await fetchDownloadUrlInPage(invoice.url, 3e4);
      }
      if (result?.ok && result.fileData?.length) {
        capturedInvoices.push(invoice);
        downloads.push({
          url: invoice.url,
          type: result.type || "application/pdf",
          size: result.size || result.fileData.length,
          source: "page-fetch",
          fileData: result.fileData
        });
      } else {
        failed.push(invoice);
        console.warn("[generic_content.js] Page fetch failed for linked invoice:", {
          url: invoice.url,
          status: result?.status,
          error: result?.error
        });
      }
    }
    if (downloads.length) {
      await chrome.runtime.sendMessage({
        action: "customPortalCapturedDownloads",
        supplier: recipe.id,
        label: recipe.label,
        invoices: capturedInvoices,
        downloads,
        closeTab: false
      });
    } else {
      await chrome.runtime.sendMessage({
        action: "customPortalDownloadsCancel",
        supplier: recipe.id,
        label: recipe.label
      });
    }
    return { processed: capturedInvoices.length, failed };
  }
  var CAPTURE_HTML_CHUNK = 8;
  async function processCaptureHtmlBatch(recipe, invoices, startDate) {
    if (!invoices.length) return 0;
    showProgressBanner(tn("banner.capturingPages", invoices.length, { portal: recipe.label }));
    let processed = 0;
    let handedOver = false;
    for (let start = 0; start < invoices.length; start += CAPTURE_HTML_CHUNK) {
      const last = start + CAPTURE_HTML_CHUNK >= invoices.length;
      const htmlInvoices = await captureHtmlChunk(recipe, invoices.slice(start, start + CAPTURE_HTML_CHUNK), startDate);
      const progress = { done: start, total: invoices.length };
      if (htmlInvoices.length) {
        showProgressBanner(tn("banner.uploading", htmlInvoices.length, { portal: recipe.label }));
        msg_downloadInvoices(htmlInvoices, recipe.id, [], { keepTabOpen: !last, progress });
        handedOver = true;
      } else if (last && handedOver) {
        msg_downloadInvoices([], recipe.id, [], { progress });
      }
      processed += htmlInvoices.length;
    }
    return processed;
  }
  async function captureHtmlChunk(recipe, invoices, startDate) {
    if (!invoices.length) return [];
    const response = await new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({
          action: "captureInvoicesBatch",
          urls: invoices.map((inv) => inv.url),
          startDate,
          stopOnOlderThanStartDate: true,
          injectCapture: true,
          capture: recipe.capture || null
        }, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ results: [], error: chrome.runtime.lastError.message });
          } else {
            resolve(res || { results: [] });
          }
        });
      } catch (error) {
        resolve({ results: [], error: error?.message || String(error) });
      }
    });
    if (response?.error) {
      console.warn("[generic_content.js] captureInvoicesBatch error:", response.error);
    }
    const results = Array.isArray(response?.results) ? response.results : [];
    const byUrl = new Map(results.map((r) => [r.url, r]));
    const htmlInvoices = [];
    for (const invoice of invoices) {
      const result = byUrl.get(invoice.url);
      if (result?.skipped) {
        console.log("[generic_content.js] Invoice skipped by the capture gate:", invoice.fn);
        continue;
      }
      const html = result?.html;
      if (!html || typeof html !== "string" || !html.startsWith("data:")) {
        console.warn("[generic_content.js] No HTML captured for invoice:", invoice.fn, result?.error);
        continue;
      }
      const date = result?.invoiceDate || invoice.date;
      if (startDate && date && date < startDate) continue;
      htmlInvoices.push({
        ...invoice,
        url: html,
        date,
        fn: invoice.fn.replace(/\.pdf$/i, ".html")
      });
    }
    return htmlInvoices;
  }
  async function collectApiInvoices(recipe, vendorCode) {
    const spec = recipe.api;
    const endpoint = toAbsoluteUrl(spec.url);
    if (!endpoint) return { invoices: [], error: "invalid endpoint URL" };
    try {
      if (new URL(endpoint).origin !== window.location.origin) {
        console.warn("[generic_content.js] api blocked cross-origin fetch:", endpoint);
        return { invoices: [], error: "cross-origin endpoint blocked" };
      }
    } catch {
      return { invoices: [], error: "invalid endpoint URL" };
    }
    let items;
    if (spec.pagination) {
      const result = await fetchRecipeApiPages(spec, window.location.origin);
      if (result.error) return { invoices: [], ...result };
      items = result.items;
    } else {
      const result = await readApiInvoicePage(spec, endpoint);
      if (result.error) return { invoices: [], ...result };
      items = result.items;
    }
    const invoices = [];
    for (const [index, item] of items.entries()) {
      const dateValue = readApiField(item, spec.fields.date);
      const date = normalizeDate(String(dateValue ?? ""), "");
      const linkValue = readApiField(item, spec.fields.link);
      const originalUrl = typeof linkValue === "string" ? toAbsoluteUrl(linkValue) : null;
      if (!originalUrl) continue;
      const url = await resolveDownloadUrl(originalUrl);
      if (!url) continue;
      let price = "";
      if (spec.fields.price) {
        const priceValue = readApiField(item, spec.fields.price);
        const parsed = typeof priceValue === "number" ? priceValue : parsePrice(String(priceValue ?? ""));
        price = Number.isFinite(parsed) ? parsed : "";
      }
      let id = "";
      if (spec.fields.id) {
        const idValue = readApiField(item, spec.fields.id);
        if (idValue !== null && idValue !== void 0) {
          id = String(idValue).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
        }
      }
      if (!id) id = idStubFromUrl(originalUrl) || `api-${index}`;
      const datePrefix = date || "undated";
      invoices.push({
        url,
        fn: `${datePrefix}_${vendorCode}_${id}.pdf`,
        id,
        date,
        price,
        vendor: recipe.label,
        rowIndex: index
      });
    }
    return { invoices };
  }
  async function readApiInvoicePage(spec, endpoint) {
    let data;
    if (spec.source === "nextData") {
      const script = document.getElementById("__NEXT_DATA__");
      if (!script) return { error: "__NEXT_DATA__ not found" };
      try {
        data = JSON.parse(script.textContent || "");
      } catch (error) {
        return { error: error?.message || "__NEXT_DATA__ is not JSON" };
      }
    } else {
      try {
        const response = await fetch(endpoint, {
          credentials: "include",
          headers: { Accept: "application/json" }
        });
        if (!response.ok) return { error: `HTTP ${response.status}`, status: response.status };
        data = await response.json();
      } catch (error) {
        return { error: error?.message || "fetch failed" };
      }
    }
    const items = getJsonPath(data, spec.itemsPath);
    if (!Array.isArray(items)) return { error: "itemsPath did not resolve to an array" };
    return { items: items.slice(0, API_LIMITS.maxItems) };
  }
  async function runApiRecipe(recipe) {
    const vendor = vendorCodeFromLabel(recipe.label);
    const vendorCode = recipe.settingsScope ? `${vendor}_${recipe.settingsScope}` : vendor;
    showProgressBanner(t("banner.fetching", { portal: recipe.label }));
    const { invoices, error, status } = await collectApiInvoices(recipe, vendorCode);
    if (error) {
      if (status === 401 || status === 403 || await waitForLoginPage(8e3)) {
        showProgressBanner(t("banner.loginRequired", { portal: recipe.label }), true);
        return { reason: "login_required", error };
      }
      console.warn("[generic_content.js] API recipe failed:", error);
      showProgressBanner(t("banner.couldNotFetch", { portal: recipe.label }), true);
      await chrome.runtime.sendMessage({ action: "customPortalRunComplete", closeTab: true, error: `api_error: ${error}` });
      return { reason: "api_error", error };
    }
    return finishListedInvoices(recipe, invoices);
  }
  async function finishListedInvoices(recipe, invoices) {
    const startDate = await getStartDate();
    const eligible = invoices.filter((inv) => !startDate || !inv.date || inv.date >= startDate);
    if (eligible.length === 0) {
      showProgressBanner(
        invoices.length === 0 ? t("banner.noneFound", { portal: recipe.label }) : t("banner.none", { portal: recipe.label }),
        true
      );
      await chrome.runtime.sendMessage({ action: "customPortalRunComplete", closeTab: true });
      return { reason: invoices.length === 0 ? "no_rows" : "none_eligible", count: 0 };
    }
    let processed = 0;
    if (recipe.downloadMode === "capture-html") {
      processed = await processCaptureHtmlBatch(recipe, eligible, startDate);
      if (processed === 0) {
        await chrome.runtime.sendMessage({ action: "customPortalRunComplete", closeTab: true });
      }
    } else if (IS_SAFARI_BUILD) {
      showProgressBanner(tn("banner.capturingInPage", eligible.length, { portal: recipe.label }));
      const result = await processUrlInvoiceBatchInPage(recipe, eligible);
      processed = result.processed;
      if (result.failed.length) {
        showProgressBanner(
          tn("banner.captureFailedSafari", result.failed.length, { portal: recipe.label }),
          true
        );
      }
      await chrome.runtime.sendMessage({ action: "customPortalRunComplete", closeTab: true });
    } else {
      showProgressBanner(tn("banner.sending", eligible.length, { portal: recipe.label }));
      msg_downloadInvoices(eligible, recipe.id);
      processed = eligible.length;
    }
    return { reason: processed > 0 ? "ok" : "none_eligible", count: processed };
  }
  async function runStripePortalRecipe(recipe) {
    if (stripePortalUrlMatch(window.location.href) === "no") return null;
    const boot = readPortalBootstrap();
    if (!boot) return null;
    const vendor = vendorCodeFromLabel(recipe.label);
    const vendorCode = recipe.settingsScope ? `${vendor}_${recipe.settingsScope}` : vendor;
    showProgressBanner(t("banner.fetching", { portal: recipe.label }));
    let listed;
    try {
      listed = await fetchPortalInvoices(boot);
    } catch (error) {
      console.warn("[generic_content.js] Stripe portal invoice list failed:", error?.message);
      if (await waitForDeepSelector('a[href*="invoice.stripe.com"]', 5e3).then(() => true, () => false)) return null;
      showProgressBanner(t("banner.couldNotFetch", { portal: recipe.label }), true);
      await chrome.runtime.sendMessage({ action: "customPortalRunComplete", closeTab: true, error: `api_error: ${error?.message || "Stripe portal invoice list failed"}` });
      return { reason: "api_error", error: error?.message };
    }
    const startDate = await getStartDate();
    const invoices = [];
    for (const [index, item] of listed.entries()) {
      if (startDate && item.date && item.date < startDate) continue;
      const url = item.pdfUrl || (item.hostedUrl ? await resolveDownloadUrl(item.hostedUrl) : null);
      if (!url) continue;
      const id = String(item.id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
      const price = stripeAmount(item.total, item.currency);
      invoices.push({
        url,
        fn: `${item.date || "undated"}_${vendorCode}_${id}.pdf`,
        id,
        date: item.date || "",
        price: Number.isFinite(price) ? price : "",
        vendor: recipe.label,
        rowIndex: index
      });
    }
    return finishListedInvoices(recipe, invoices);
  }
  async function runRecipe(recipe, interactive) {
    if (recipe.api) {
      return runApiRecipe(recipe);
    }
    const fromStripePortal = await runStripePortalRecipe(recipe);
    if (fromStripePortal) return fromStripePortal;
    const vendor = vendorCodeFromLabel(recipe.label);
    const vendorCode = recipe.settingsScope ? `${vendor}_${recipe.settingsScope}` : vendor;
    resetPeriodPager();
    showProgressBanner(t("banner.scanning", { portal: recipe.label }));
    if (Array.isArray(recipe.steps) && recipe.steps.length) {
      showProgressBanner(t("banner.preparing", { portal: recipe.label }));
      const entryResult = await runRecipeSteps(recipe.steps, recipe, await getStartDate(), interactive);
      if (entryResult?.navigating) return { reported: true };
    }
    try {
      if (recipe.emptyState) {
        const deadline = Date.now() + 15e3;
        while (!deepQuery(document, recipe.rowSelector)) {
          if (matchesRecipeEmptyState(document, recipe.emptyState)) {
            showProgressBanner(t("banner.noneFound", { portal: recipe.label }), true);
            const stats = { reason: "empty_history", count: 0, found: 0, eligible: 0, pages: 1 };
            await chrome.runtime.sendMessage({ action: "customPortalRunComplete", closeTab: true, recipeId: recipe.id, stats });
            return { ...stats, reported: true };
          }
          if (Date.now() >= deadline) throw new Error("Invoice history did not load");
          await sleep2(250);
        }
      } else {
        await waitForDeepSelector(recipe.rowSelector, 15e3);
      }
    } catch {
      if (looksLikeLoginPage()) {
        showProgressBanner(t("banner.loginRequired", { portal: recipe.label }), true);
        return { reason: "login_required", count: 0, pages: 0, found: 0, eligible: 0 };
      }
      showProgressBanner(t("banner.noneFound", { portal: recipe.label }), true);
      return { reason: "no_rows", count: 0, pages: 0, found: 0, eligible: 0 };
    }
    const startDate = await getStartDate();
    const dedup = /* @__PURE__ */ new Set();
    const usesRowActions = recipe.downloadMode === "actions" && Array.isArray(recipe.rowActions) && recipe.rowActions.length > 0;
    if (recipe.downloadMode === "actions" && !usesRowActions) {
      console.warn("[generic_content.js] downloadMode 'actions' without rowActions; falling back to link handling.");
    }
    const maxPages = recipe.pagination?.maxPages || 100;
    let processed = 0;
    let found = 0;
    let pagesProcessed = 0;
    let eligibleTotal = 0;
    const urlInvoices = [];
    const safariFailedUrlInvoices = [];
    const startPage = Number.isInteger(recipe.__startPage) && recipe.__startPage > 0 ? recipe.__startPage : 0;
    for (let page = startPage; page < maxPages; page++) {
      const pageInvoices = await collectRows(recipe, vendorCode, dedup, page);
      if (page > 0 && pageInvoices.length === 0) break;
      pagesProcessed += 1;
      found += pageInvoices.length;
      const eligible = pageInvoices.filter((inv) => !startDate || !inv.date || inv.date >= startDate);
      eligibleTotal += eligible.length;
      const reachedStartDate = !!startDate && pageInvoices.some((inv) => inv.date && inv.date < startDate);
      if (eligible.length) {
        showProgressBanner(tn("banner.foundOnPage", eligible.length, { portal: recipe.label, page: page + 1 }));
        if (usesRowActions) {
          processed += recipe.detailTab ? await processDetailTabBatch(recipe, eligible) : await processRowActionBatch(recipe, eligible);
        } else if (recipe.downloadMode === "newtab") {
          urlInvoices.push(...eligible.filter((inv) => inv.url));
          processed += await processClickInvoiceBatch(recipe, eligible.filter((inv) => !inv.url));
        } else {
          urlInvoices.push(...eligible.filter((inv) => inv.url));
        }
      }
      if (reachedStartDate) {
        showProgressBanner(t("banner.reachedStartDate", { portal: recipe.label }), true);
        break;
      }
      if (page >= maxPages - 1) break;
      if (recipe.paginateViaNavigation) {
        const nextUrl = nextNavigationUrl(recipe);
        if (!nextUrl) {
          showProgressBanner(t("banner.lastPage", { portal: recipe.label }), true);
          break;
        }
        if (urlInvoices.length) {
          if (recipe.downloadMode === "capture-html") {
            processed += await processCaptureHtmlBatch(recipe, urlInvoices, startDate);
          } else if (IS_SAFARI_BUILD) {
            showProgressBanner(tn("banner.capturingInPage", urlInvoices.length, { portal: recipe.label }));
            const result = await processUrlInvoiceBatchInPage(recipe, urlInvoices);
            processed += result.processed;
          } else {
            showProgressBanner(tn("banner.sending", urlInvoices.length, { portal: recipe.label }));
            msg_downloadInvoices(urlInvoices, recipe.id, [], { keepTabOpen: true, progress: { done: processed, total: processed + urlInvoices.length } });
            processed += urlInvoices.length;
          }
          urlInvoices.length = 0;
        }
        showProgressBanner(t("banner.loadingPage", { portal: recipe.label, page: page + 2 }));
        await chrome.runtime.sendMessage({
          action: "customPortalPaginate",
          url: nextUrl,
          recipe: { ...recipe, __startPage: page + 1 }
        });
        return { reason: "paginating", count: processed, pages: pagesProcessed, found, eligible: eligibleTotal };
      }
      showProgressBanner(t("banner.checkingMore", { portal: recipe.label }));
      const signatureBefore = rowsSignature(recipe);
      const advanced = await advanceListPage(recipe);
      if (!advanced) {
        showProgressBanner(t("banner.lastPage", { portal: recipe.label }), true);
        break;
      }
      if (rowsSignature(recipe) === signatureBefore) {
        showProgressBanner(t("banner.lastPage", { portal: recipe.label }), true);
        break;
      }
    }
    if (urlInvoices.length) {
      if (recipe.downloadMode === "capture-html") {
        processed += await processCaptureHtmlBatch(recipe, urlInvoices, startDate);
      } else if (IS_SAFARI_BUILD) {
        showProgressBanner(tn("banner.capturingLinked", urlInvoices.length, { portal: recipe.label }));
        const result = await processUrlInvoiceBatchInPage(recipe, urlInvoices);
        processed += result.processed;
        safariFailedUrlInvoices.push(...result.failed);
      } else {
        showProgressBanner(tn("banner.sendingLinked", urlInvoices.length, { portal: recipe.label }));
        msg_downloadInvoices(urlInvoices, recipe.id);
        processed += urlInvoices.length;
      }
    }
    if (processed === 0) {
      showProgressBanner(
        found === 0 ? t("banner.noneFound", { portal: recipe.label }) : t("banner.none", { portal: recipe.label }),
        true
      );
      const emptyStats = { reason: found === 0 ? "no_rows" : "none_eligible", count: 0, pages: pagesProcessed, found, eligible: eligibleTotal };
      await chrome.runtime.sendMessage({ action: "customPortalRunComplete", closeTab: true, recipeId: recipe.id, stats: emptyStats });
      return { ...emptyStats, reported: true };
    }
    if (safariFailedUrlInvoices.length) {
      showProgressBanner(
        tn("banner.captureFailedSafari", safariFailedUrlInvoices.length, { portal: recipe.label }),
        true
      );
    }
    const finalStats = { reason: "ok", count: processed, pages: pagesProcessed, found, eligible: eligibleTotal };
    if (urlInvoices.length === 0 || IS_SAFARI_BUILD) {
      await chrome.runtime.sendMessage({ action: "customPortalRunComplete", closeTab: true, recipeId: recipe.id, stats: finalStats });
      return { ...finalStats, reported: true };
    }
    return finalStats;
  }
  async function runDetailTabActions(message) {
    const actions = Array.isArray(message.rowActions) ? message.rowActions : [];
    const usable = actions.filter((action) => action.action !== "back");
    if (!usable.length) return { ok: false, error: "no usable actions" };
    const recipe = { clickMode: message.clickMode, rowSelector: "body" };
    rowFailures = [];
    if (message.navigates) {
      for (const action of usable) {
        const ok = await runRowAction({ ...action, scope: "page" }, document, recipe);
        if (!ok) return { ok: false, error: `step ${action.action} failed` };
      }
      if (rowFailures.length) return { ok: false, error: rowFailures[0] };
      return { ok: true, navigating: true };
    }
    const before = capturedBlobDownloads.length;
    const native = await nativeDownloadState();
    const nativeStarted = async () => {
      const now = native && await nativeDownloadState();
      return Boolean(now && now.done + now.active > native.done + native.active);
    };
    await setDownloadBridgeCapture(true, 9e4);
    try {
      for (const action of usable) {
        const ok = await runRowAction({ ...action, scope: "page" }, document, recipe);
        if (!ok) return { ok: false, error: `step ${action.action} failed` };
      }
      if (rowFailures.length) return { ok: false, error: rowFailures[0] };
      const startedAt = Date.now();
      while (capturedBlobDownloads.length <= before && Date.now() - startedAt < 2e4) {
        if (await nativeStarted()) return { ok: true, downloads: [], native: true };
        await sleep2(400);
      }
    } finally {
      await setDownloadBridgeCapture(false);
    }
    const captured = capturedBlobDownloads.slice(before);
    if (!captured.length) return { ok: false, error: "no file captured" };
    return { ok: true, downloads: captured };
  }
  function reportRunStats(recipe, stats) {
    try {
      chrome.runtime.sendMessage(
        { action: "customPortalRunStats", recipeId: recipe.id, stats },
        () => {
          if (chrome.runtime.lastError) {
          }
        }
      );
    } catch {
    }
  }
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "customPortalEntryFailed") {
      showProgressBanner(message.error || "Could not open Stripe billing portal", true);
      sendResponse?.({ ok: true });
      return false;
    }
    if (message.action === "customPortalRunDetailActions") {
      runDetailTabActions(message).then(sendResponse).catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
      return true;
    }
    if (message.action === "updateProgress" && message.text) {
      showProgressBanner(message.text);
      sendResponse?.({ ok: true });
      return false;
    }
    if (message.action === "customPortalFetchDownloadUrl" && message.url) {
      fetchDownloadUrlInPage(message.url).then((result) => sendResponse({ ...result, downloadId: message.downloadId })).catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
      return true;
    }
    if (message.action === "startCustomPortalProcessing" && message.recipe) {
      if (message.preparationOrigin && location.origin !== message.preparationOrigin) {
        sendResponse({ started: false, error: "Recipe preparation left its origin" });
        return false;
      }
      if (window.__tailrideCustomRunActive) {
        sendResponse({ started: true, busy: true });
        return false;
      }
      window.__tailrideCustomRunActive = true;
      sendResponse({ started: true, mode: "generic" });
      runRecipe(message.recipe, message.interactive === true).then((result) => {
        if (!result?.reported) reportRunStats(message.recipe, result || {});
      }).catch((error) => {
        if (error instanceof RecipeAccountError) return reportRecipeAccountFailure(message.recipe.id, error).catch(console.error);
        console.error("[generic_content.js] Error:", error);
        showProgressBanner(t("banner.errorPortal"), true);
        reportRunStats(message.recipe, { reason: "error", error: error?.message || String(error) });
      }).finally(() => {
        window.__tailrideCustomRunActive = false;
      });
      return false;
    }
    return false;
  });
  console.log("[generic_content.js] ready");
})();
