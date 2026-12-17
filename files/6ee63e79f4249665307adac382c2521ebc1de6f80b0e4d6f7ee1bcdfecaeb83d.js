(() => {
  // src/shared/suppliers/remoteRecipeSettings.ts
  var REMOTE_SETTING_VALUE_LIMIT = 128;
  var KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
  var SLOT = /^\{([a-zA-Z][a-zA-Z0-9_]{0,39})\}$/;
  var VALUE = /^[a-zA-Z0-9_-]+$/;
  function record(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }
  function validValue(value) {
    return typeof value === "string" && value.length <= REMOTE_SETTING_VALUE_LIMIT && VALUE.test(value);
  }
  function validLabel(label) {
    return typeof label === "string" && !!label.trim() && label === label.trim() && label.length <= 100 && !/[<>\x00-\x1f\x7f]/.test(label);
  }
  function importedValue(value) {
    return typeof value === "string" && value.length <= REMOTE_SETTING_VALUE_LIMIT && !/[\x00-\x1f\x7f]/.test(value);
  }
  function parseRecipeSetting(raw, imported = false) {
    if (!record(raw) || typeof raw.key !== "string" || !(imported ? /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/ : KEY).test(raw.key) || Object.hasOwn(Object.prototype, raw.key) || !validLabel(raw.label) || raw.type !== "text" && raw.type !== "select") {
      throw new Error("Invalid recipe setting");
    }
    const allowed = ["key", "label", "type", "default", ...imported ? ["optional"] : [], ...raw.type === "select" ? ["options"] : []];
    if (Object.keys(raw).some((key) => !allowed.includes(key))) throw new Error("Unknown recipe setting field");
    if (raw.optional !== void 0 && raw.optional !== true) throw new Error("Invalid optional setting");
    const setting = { key: raw.key, label: raw.label, ...raw.optional === true ? { optional: true } : {} };
    const valid = imported ? importedValue : validValue;
    if (raw.default !== void 0 && !valid(raw.default)) throw new Error("Invalid recipe setting default");
    const defaults = typeof raw.default === "string" ? { default: raw.default } : {};
    if (raw.type === "text") return { ...setting, ...defaults, type: "text" };
    const maxOptions = imported ? 256 : 50;
    if (!Array.isArray(raw.options) || raw.options.length < 1 || raw.options.length > maxOptions) {
      throw new Error(`A recipe select must have 1 to ${maxOptions} options`);
    }
    const options = raw.options.map((option) => {
      if (!record(option) || !validLabel(option.label) || !valid(option.value) || Object.keys(option).some((key) => key !== "label" && key !== "value")) {
        throw new Error("Invalid recipe setting option");
      }
      return { label: option.label, value: option.value };
    });
    const values = new Set(options.map((option) => option.value));
    if (values.size !== options.length || defaults.default !== void 0 && !values.has(defaults.default)) {
      throw new Error("Duplicate option or invalid recipe setting default");
    }
    return { ...setting, ...defaults, type: "select", options };
  }
  function parseRemoteSettings(input) {
    if (input.settings === void 0 && input.entryUrlTemplate === void 0) return void 0;
    if (input.accountSwitch !== void 0 && input.entryUrlTemplate === void 0) {
      if (!Array.isArray(input.settings) || input.settings.length !== 1) throw new Error("An account switch needs exactly one setting");
      const setting = parseRecipeSetting(input.settings[0]);
      if (setting.key !== "account" || setting.type !== "select" || setting.options.length < 2) throw new Error("An account switch needs an account select");
      return { settings: [setting] };
    }
    if (input.overrides !== void 0 || !Array.isArray(input.settings) || input.settings.length < 1 || input.settings.length > 8) {
      throw new Error("Configure 1 to 8 settings on a catalog recipe");
    }
    const settings = input.settings.map((setting) => parseRecipeSetting(setting));
    const keys2 = new Set(settings.map((setting) => setting.key));
    if (keys2.size !== settings.length) throw new Error("Duplicate recipe setting key");
    const template = input.entryUrlTemplate;
    const preview = typeof input.invoices === "string" ? new URL(input.invoices) : null;
    if (!preview || preview.protocol !== "https:" || preview.username || preview.password || preview.port || typeof template !== "string" || template.length > 2048 || !template.startsWith(preview.origin + "/") || /[#\\\s]/.test(template)) {
      throw new Error("The entry URL template must use the recipe\u2019s fixed HTTPS origin");
    }
    if (Array.isArray(input.matches) && input.matches.length > 0 && !input.matches.some((pattern) => typeof pattern === "string" && pattern.startsWith(preview.origin + "/"))) {
      throw new Error("A recipe with settings needs a match pattern on its entry page\u2019s own origin, not only wildcard hosts");
    }
    const rest = template.slice(preview.origin.length);
    const queryStart = rest.indexOf("?");
    const path = queryStart < 0 ? rest : rest.slice(0, queryStart);
    const query = queryStart < 0 ? "" : rest.slice(queryStart + 1);
    const used = /* @__PURE__ */ new Set();
    function checkSlot(value) {
      if (!/[{}]/.test(value)) return;
      const key = SLOT.exec(value)?.[1];
      if (!key || !keys2.has(key)) throw new Error("Use a declared setting as a whole path segment or query value");
      used.add(key);
    }
    path.split("/").forEach(checkSlot);
    for (const parameter of query.split("&")) {
      const separator = parameter.indexOf("=");
      const name2 = separator < 0 ? parameter : parameter.slice(0, separator);
      if (/[{}]/.test(name2)) throw new Error("Query parameter names must be fixed");
      if (separator >= 0) checkSlot(parameter.slice(separator + 1));
    }
    if (used.size !== keys2.size) throw new Error("Every setting must appear in the entry URL template");
    if (Array.isArray(input.matches) && input.matches.length > 0) {
      const matches = input.matches.filter((m) => typeof m === "string");
      const sample = Object.fromEntries(settings.map((setting) => [
        setting.key,
        setting.default ?? (setting.type === "select" ? setting.options[0].value : "sample")
      ]));
      for (const setting of settings) {
        if (setting.type !== "select") continue;
        for (const option of setting.options) {
          if (!allowedByMatches(fillTemplate(template, { ...sample, [setting.key]: option.value }), matches)) {
            throw new Error(`\u201C${option.label}\u201D in \u201C${setting.label}\u201D opens a page outside the recipe\u2019s matches`);
          }
        }
      }
    }
    return { settings, entryUrlTemplate: template };
  }
  function fillTemplate(template, values) {
    return new URL(template.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(values[key])));
  }
  function allowedByMatches(url, matches) {
    return matches.some((pattern) => {
      const slash = pattern.indexOf("/", "https://".length);
      if (slash < 0 || pattern.slice(0, slash) !== url.origin) return false;
      const path = pattern.slice(slash).split("*").map((part) => part.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&")).join(".*");
      return new RegExp(`^${path}$`).test(url.pathname + url.search) || new RegExp(`^${path}$`).test(url.pathname);
    });
  }

  // src/shared/suppliers/importedWorkflow.ts
  var CANVA_BRAND_VALUE = "__tailrideCanvaBrandId";
  var KEY2 = /^[A-Za-z_][A-Za-z_0-9-]{0,79}$/;
  function data(value) {
    return value && typeof value === "object" && !Array.isArray(value) ? value : void 0;
  }
  function scriptsOffReason(what) {
    return `${what} uses JavaScript, which is off for imported recipes (Settings \u203A Custom portals)`;
  }
  function fail(path, message) {
    throw new Error(`${path}: ${message}`);
  }
  function string(value, path, max = 2048, empty = false) {
    if (typeof value !== "string" || !empty && !value || value.length > max || /[\x00-\x1f\x7f]/.test(value)) {
      return fail(path, "expected a bounded string");
    }
    return value;
  }
  function name(value, path) {
    const key = string(value, path, 80);
    if (!KEY2.test(key) || Object.hasOwn(Object.prototype, key)) return fail(path, "invalid variable name");
    return key;
  }
  function keys(raw, allowed, path) {
    const extra = Object.keys(raw).find((key) => !allowed.includes(key));
    if (extra) fail(path, `unsupported property ${/^[A-Za-z][\w]{0,39}$/.test(extra) ? extra : "(unknown)"}`);
  }
  function scriptSource(value, path, allowScripts) {
    if (!allowScripts) return fail(path, scriptsOffReason("script"));
    if (typeof value !== "string" || !value.trim() || value.length > 12e4 || /[\x00]/.test(value)) {
      return fail(path, "expected bounded JavaScript");
    }
    return value;
  }
  function transform(value, path, allowScripts) {
    const native = data(value);
    if (native) {
      if (native.op === "script") {
        keys(native, ["op", "code"], path);
        return { op: "script", code: scriptSource(native.code, path, allowScripts) };
      }
      if (native.op === "trim" || native.op === "identity" || native.op === "collapseWhitespace" || native.op === "dayMonthYear") {
        keys(native, ["op"], path);
        return { op: native.op };
      }
      if (native.op === "split") {
        keys(native, ["op", "delimiter", "index", "trim"], path);
        if (typeof native.index !== "number" || !Number.isInteger(native.index) || native.index < -1 || native.index > 100 || typeof native.trim !== "boolean") fail(path, "invalid split transform");
        return { op: "split", delimiter: string(native.delimiter, path, 100, true), index: native.index, trim: native.trim };
      }
      if (native.op === "replace") {
        keys(native, ["op", "from", "to"], path);
        return { op: "replace", from: string(native.from, path, 100), to: string(native.to, path, 100, true) };
      }
      return fail(path, "unsupported transform");
    }
    const fallback = () => {
      if (!allowScripts) return fail(path, scriptsOffReason("transform"));
      return { op: "script", code: scriptSource(value, path, true) };
    };
    if (typeof value !== "string" || value.length > 320 || /[\r\n]/.test(value)) return fallback();
    const text = value.trim();
    const arrow = /^(?:\(\s*([a-zA-Z_$][\w$]*)\s*\)|([a-zA-Z_$][\w$]*))\s*=>\s*(.*?)\s*;?$/.exec(text);
    if (!arrow) return fallback();
    const variable = arrow[1] ?? arrow[2];
    if (!arrow[3].startsWith(variable)) return fallback();
    const suffix = arrow[3].slice(variable.length);
    if (!suffix) return { op: "identity" };
    if (suffix === ".trim()") return { op: "trim" };
    if (suffix === ".replace(/\\s+/g, ' ').trim()" || suffix === '.replace(/\\s+/g," ").trim()') return { op: "collapseWhitespace" };
    if (/^\.split\((["'])\.\1\)\.reverse\(\)\.join\((["'])-\2\)$/.test(suffix)) return { op: "dayMonthYear" };
    const split = /^\??\.split\((["'])([^"\\']{0,100})\1\)(?:\.pop\(\)|\[(\d{1,2})\])(\.trim\(\))?$/.exec(suffix);
    if (split) return { op: "split", delimiter: split[2], index: split[3] === void 0 ? -1 : Number(split[3]), trim: !!split[4] };
    const replacement = /^\.replace\((["'])([^"'\\]{1,100})\1\s*,\s*(["'])([^"'\\$`]{0,100})\3\)$/.exec(suffix);
    if (replacement) return { op: "replace", from: replacement[2], to: replacement[4] };
    return fallback();
  }
  function fields(value, path, allowScripts) {
    const raw = data(value);
    if (!raw || Object.keys(raw).length > 50) return fail(path, "expected extraction fields");
    return Object.fromEntries(Object.entries(raw).map(([key, field]) => {
      name(key, path);
      if (typeof field === "string") return [key, { selector: string(field, path, 500, true) }];
      const spec = data(field);
      if (!spec) return fail(path, "invalid extraction field");
      keys(spec, ["selector", "attribute", "transform"], path);
      const attr = spec.attribute === void 0 ? void 0 : string(spec.attribute, path, 64);
      if (attr && !/^[A-Za-z][\w:-]*$/.test(attr)) fail(path, "invalid attribute");
      return [key, {
        selector: string(spec.selector ?? "", path, 500, true),
        attribute: attr,
        ...spec.transform === void 0 ? {} : { transform: transform(spec.transform, path, allowScripts) }
      }];
    }));
  }
  function reference(value, path) {
    const source = string(value, path, 240).trim();
    const match = /^\{\{\s*([\w.-]+)\s*\}\}((?:\.[\w-]+)*)$/.exec(source);
    const field = match && match[1] + match[2];
    if (!field || field.split(".").some((key) => !key || Object.hasOwn(Object.prototype, key))) {
      return fail(path, "unsupported script (expected a direct variable reference)");
    }
    return field;
  }
  function expression(value, path, allowScripts, conditions = false) {
    const original = typeof value === "string" ? value.trim() : "";
    if (original.length <= 240 && /^!?\s*\{\{[\w.\s-]+\}\}(?:\.[\w-]+)*$/.test(original)) {
      const negate = conditions && original.startsWith("!");
      return { sourcePath: reference(negate ? original.slice(1).trim() : original, path), ...negate ? { negate } : {} };
    }
    return { script: scriptSource(value, path, allowScripts) };
  }
  function parsePagination(input, at, allowScripts) {
    if (input === void 0) return void 0;
    const raw = data(input);
    if (!raw || raw.type !== void 0 && raw.type !== "next") return fail(at, "unsupported pagination type");
    keys(raw, ["type", "selector", "script", "maxPages", "behavior", "waitForSelector", "waitForCondition"], at);
    const maxPages = raw.maxPages ?? 100;
    if (typeof maxPages !== "number" || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 200) fail(at, "invalid page limit");
    const behavior = raw.behavior;
    if (behavior !== void 0 && behavior !== "paginateThenProcess" && behavior !== "processThenPaginate") fail(at, "unsupported pagination order");
    const common = { maxPages, ...behavior === void 0 ? {} : { behavior } };
    if (raw.script !== void 0 && raw.selector === void 0) {
      return { ...common, script: scriptSource(raw.script, at, allowScripts) };
    }
    if (raw.script !== void 0) return fail(at, "pagination must use one continuation");
    return {
      ...common,
      selector: string(raw.selector, at, 500),
      ...raw.waitForSelector === void 0 ? {} : { waitForSelector: string(raw.waitForSelector, at, 500) },
      ...raw.waitForCondition === void 0 ? {} : { waitForCondition: scriptSource(raw.waitForCondition, at, allowScripts) }
    };
  }
  function steps(input, path, allowScripts, depth = 0) {
    if (!Array.isArray(input) || input.length > 100 || depth > 14) return fail(path, "invalid or oversized step list");
    const nested = (value, path2) => steps(value, path2, allowScripts, depth + 1);
    return input.map((item, index) => {
      const at = `${path}[${index}]`;
      const raw = data(item);
      if (!raw || typeof raw.action !== "string") return fail(at, "step needs an action");
      const action = raw.action;
      const common = {};
      if (raw.optional !== void 0) {
        if (typeof raw.optional !== "boolean") fail(at, "optional must be boolean");
        common.optional = raw.optional;
      }
      if (raw.timeout !== void 0) {
        if (typeof raw.timeout !== "number" || !Number.isInteger(raw.timeout) || raw.timeout < 1 || raw.timeout > 12e6) fail(at, "invalid timeout");
        common.timeout = Math.min(raw.timeout, 9e5);
      }
      const only = (...fields2) => keys(raw, ["action", "description", "optional", "timeout", ...fields2], at);
      const scope = () => typeof raw.scopeSelector === "boolean" ? raw.scopeSelector : raw.scopeSelector === void 0 ? void 0 : string(raw.scopeSelector, at, 500);
      const selector = () => ({
        selector: string(raw.selector, at, 500, raw.scopeSelector !== false),
        scopeSelector: scope(),
        ...raw.iframe === void 0 ? {} : { iframe: raw.iframe === true ? true : string(raw.iframe, at, 250) }
      });
      switch (action) {
        case "navigate":
        case "checkURL":
        case "waitForURL":
          only("url", ...action === "navigate" ? ["waitForNetworkIdle", "scopeSelector"] : []);
          if (raw.waitForNetworkIdle !== void 0 && typeof raw.waitForNetworkIdle !== "boolean") fail(at, "invalid network wait flag");
          return { ...common, action, url: string(raw.url, at), waitForNetworkIdle: raw.waitForNetworkIdle === true };
        case "click":
        case "checkElementExists":
        case "waitForElement":
          only("selector", "scopeSelector", "iframe", ...action === "waitForElement" ? ["duration"] : []);
          if (raw.duration !== void 0 && (typeof raw.duration !== "number" || !Number.isInteger(raw.duration) || raw.duration < 1 || raw.duration > 9e5)) fail(at, "invalid wait duration");
          return { ...common, action, ...selector(), ...typeof raw.duration === "number" && !common.timeout ? { timeout: raw.duration } : {} };
        case "type":
        case "dropdownSelect":
          only("selector", "scopeSelector", "value", "iframe");
          return { ...common, action, ...selector(), value: string(raw.value, at, 1e3, true) };
        case "if": {
          const content = {
            then: nested(raw.then, `${at}.then`),
            else: raw.else === void 0 ? void 0 : nested(raw.else, `${at}.else`)
          };
          if (raw.script !== void 0 || raw.condition !== void 0) {
            only("script", "condition", "scopeSelector", "then", "else");
            return { ...common, action, ...content, scopeSelector: scope(), ...expression(raw.script ?? raw.condition, at, allowScripts, true) };
          }
          only("selector", "scopeSelector", "then", "else", "iframe");
          return { ...common, action, ...content, ...selector() };
        }
        case "extractAll": {
          if (raw.script !== void 0) {
            only("script", "selector", "scopeSelector", "variable", "forEach", "transform", "pagination");
            const pagination2 = parsePagination(raw.pagination, at, allowScripts);
            return {
              ...common,
              action,
              ...expression(raw.script, at, allowScripts),
              ...raw.scopeSelector === void 0 ? {} : { scopeSelector: scope() },
              ...raw.transform === void 0 ? {} : { transform: scriptSource(raw.transform, at, allowScripts) },
              ...pagination2 ? { pagination: pagination2 } : {},
              variable: name(raw.variable ?? "item", at),
              forEach: nested(raw.forEach, `${at}.forEach`)
            };
          }
          only("selector", "scopeSelector", "fields", "variable", "forEach", "pagination", "iframe", "transform");
          const pagination = parsePagination(raw.pagination, at, allowScripts);
          return {
            ...common,
            action,
            ...selector(),
            fields: fields(raw.fields ?? {}, `${at}.fields`, allowScripts),
            ...raw.transform === void 0 ? {} : { transform: scriptSource(raw.transform, at, allowScripts) },
            variable: name(raw.variable ?? "item", at),
            forEach: nested(raw.forEach, `${at}.forEach`),
            pagination
          };
        }
        case "extract": {
          if (raw.script !== void 0) {
            only("script", "scopeSelector", "variable", "pageValue");
            const binding = expression(raw.script, at, allowScripts);
            if (raw.pageValue !== void 0 && (raw.pageValue !== "canvaBrandId" || !binding.script?.includes("{{" + CANVA_BRAND_VALUE + "}}"))) fail(at, "invalid page value binding");
            return {
              ...common,
              action,
              scopeSelector: scope(),
              ...binding,
              variable: name(raw.variable, at),
              ...raw.pageValue === "canvaBrandId" ? { pageValue: raw.pageValue } : {}
            };
          }
          only("selector", "scopeSelector", "fields", "variable", "attribute");
          if (raw.fields === void 0 && raw.selector === void 0) fail(at, "extract needs a selector or fields");
          return {
            ...common,
            action,
            selector: raw.selector === void 0 ? void 0 : string(raw.selector, at, 500),
            scopeSelector: scope(),
            variable: name(raw.variable, at),
            fields: raw.fields === void 0 ? void 0 : fields(raw.fields, `${at}.fields`, allowScripts),
            attribute: raw.attribute === void 0 ? void 0 : string(raw.attribute, at, 64)
          };
        }
        case "downloadPdf":
        case "downloadBase64Pdf":
        case "printPdf":
        case "waitForPdfDownload": {
          only("document", "metadata", ...action === "downloadPdf" ? ["url", "headers"] : action === "downloadBase64Pdf" ? ["base64"] : action === "printPdf" ? ["selector"] : []);
          const document2 = data(raw.document) ?? (raw.document === void 0 && action === "waitForPdfDownload" ? {} : string(raw.document, at));
          if (typeof document2 === "object") {
            keys(document2, ["id", "invoiceId", "date", "total", "currency", "type", "filename", "metadata", "url", "title", "name"], `${at}.document`);
            if (Object.entries(document2).some(([key, value]) => key === "metadata" ? !data(value) && typeof value !== "string" : typeof value !== "string" && typeof value !== "number")) fail(at, "invalid document fields");
          }
          const metadata = data(raw.metadata);
          if (raw.metadata !== void 0 && (!metadata || Object.keys(metadata).length > 50 || Object.values(metadata).some((value) => !["string", "boolean", "number"].includes(typeof value)))) {
            fail(at, "invalid document metadata");
          }
          const headers = data(raw.headers);
          if (raw.headers !== void 0 && (!headers || Object.keys(headers).length > 20)) fail(at, "invalid download headers");
          const requestHeaders = headers && Object.fromEntries(Object.entries(headers).map(([key, value]) => {
            if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(key) || /^(?:cookie|host|connection|origin|referer|content-length|proxy-|sec-)/i.test(key)) {
              fail(at, "forbidden download header");
            }
            return [key, string(value, at, 4096, true)];
          }));
          return {
            ...common,
            action,
            document: document2,
            ...metadata ? { metadata } : {},
            ...requestHeaders ? { headers: requestHeaders } : {},
            ...raw.selector === void 0 ? {} : { selector: string(raw.selector, at, 500) },
            url: action === "downloadPdf" ? string(raw.url, at) : void 0,
            base64: action === "downloadBase64Pdf" ? string(raw.base64, at) : void 0
          };
        }
        case "extractNetworkResponse":
          only("url", "variable", "transform");
          return {
            ...common,
            action,
            url: string(raw.url, at),
            variable: name(raw.variable, at),
            ...raw.transform === void 0 ? {} : { transform: scriptSource(raw.transform, at, allowScripts) }
          };
        case "runJs":
        case "waitForCondition": {
          only("script", "scopeSelector", ...action === "waitForCondition" ? ["interval"] : ["variable"]);
          if (!allowScripts) return fail(at, scriptsOffReason(action));
          const interval = raw.interval;
          if (interval !== void 0 && (typeof interval !== "number" || !Number.isInteger(interval) || interval < 1 || interval > 3e4)) {
            fail(at, "invalid polling interval");
          }
          return {
            ...common,
            action,
            script: scriptSource(raw.script, at, true),
            scopeSelector: scope(),
            ...interval === void 0 ? {} : { interval },
            ...raw.variable === void 0 ? {} : { variable: name(raw.variable, at) }
          };
        }
        case "runSnippet": {
          only("snippet", "args", "steps");
          if (raw.steps !== void 0) {
            const args2 = data(raw.args);
            if (!args2) return fail(at, "invalid snippet arguments");
            return { ...common, action: "workflowGroup", args: args2, steps: nested(raw.steps, `${at}.steps`) };
          }
          const native = raw.snippet === "getInvoiceFromStripeUrl" ? "stripeHostedInvoice" : raw.snippet === "getInvoicesFromStripeBillingPortal" ? "stripeBillingPortal" : raw.snippet === "getInvoicesFromChargebeePortal" ? "chargebeeBillingPortal" : void 0;
          if (!native) return fail(at, "unsupported shared payment portal workflow");
          const args = data(raw.args);
          if (!args) return fail(at, "missing Stripe invoice link");
          keys(args, ["url"], at);
          return { ...common, action: native, url: string(args.url, at) };
        }
        case "workflowGroup": {
          only("args", "steps");
          const args = data(raw.args);
          if (!args) return fail(at, "invalid snippet arguments");
          return { ...common, action, args, steps: nested(raw.steps, `${at}.steps`) };
        }
        case "stripeHostedInvoice":
        case "stripeBillingPortal":
        case "chargebeeBillingPortal":
          only("url");
          return { ...common, action, url: string(raw.url, at) };
        case "exposeOption": {
          only("config", "option");
          const option = data(raw.option) ?? string(raw.option, at);
          if (typeof option === "object" && Object.values(option).some((value) => typeof value !== "string" && typeof value !== "number")) {
            fail(at, "invalid account option");
          }
          return { ...common, action, config: name(raw.config, at), option };
        }
        case "promptOptionSelection":
          only("config");
          return { ...common, action, config: name(raw.config, at) };
        case "sleep":
          only("duration");
          if (typeof raw.duration !== "number" || !Number.isInteger(raw.duration) || raw.duration < 0 || raw.duration > 3e4) fail(at, "invalid delay");
          return { ...common, action, duration: raw.duration };
        case "waitForNetworkIdle":
        case "waitForNavigation":
          only();
          return { ...common, action };
        case "stop":
          only("message");
          return { ...common, action, message: raw.message === void 0 ? void 0 : string(raw.message, at, 200) };
        default:
          return fail(at, `unsupported action ${/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(action) ? action : "(unknown)"}`);
      }
    });
  }
  function settingsList(input) {
    if (!Array.isArray(input) || input.length > 8) return fail("settings", "expected up to eight settings");
    const settings = input.map((item) => parseRecipeSetting(item, true));
    if (new Set(settings.map((setting) => setting.key)).size !== settings.length) fail("settings", "duplicate setting name");
    return settings;
  }
  function collectDynamicSettings(flow, config) {
    const labels = /* @__PURE__ */ Object.create(null);
    function visit(steps2) {
      for (const step of steps2) {
        if (step.action === "exposeOption" || step.action === "promptOptionSelection") {
          const item = data(config?.[step.config]);
          if (item && item.type !== "string" && item.type !== "number") fail("settings", "invalid dynamically discovered setting");
          labels[step.config] = string(item?.title ?? step.config, "setting title", 100);
        }
        if (step.action === "extractAll") visit(step.forEach);
        if (step.action === "workflowGroup") visit(step.steps);
        if (step.action === "if") {
          visit(step.then);
          visit(step.else ?? []);
        }
      }
    }
    visit(flow);
    if (Object.keys(labels).length > 8) fail("settings", "too many dynamic account settings");
    return labels;
  }
  function parseUserAgent(input) {
    if (input === void 0 || typeof input === "boolean") return input;
    return string(input, "user agent", 300);
  }
  var LINEAR_LIST_SCRIPTS = [`(() => {
  const section = document.querySelector('#recent-invoices')
  const receipts = Array.from(section?.querySelectorAll('a[href*="invoice.stripe.com"]') || []).map((a) => ({ url: a.href }))
  if (receipts.length === 0) throw new Error('No invoices found')
  return receipts
})()`, `(() => {
const section=document.querySelector("#recent-invoices");const receipts=Array.from(section?.querySelectorAll('a[href*="invoice.stripe.com"]')||[]).map(a=>({url:a.href}));if(receipts.length===0)throw new Error("No invoices found");return receipts
})()`].map((script) => script.replace(/\s+/g, " "));
  function parseDesktopWorkflow(input, allowScripts = false) {
    const raw = data(input);
    if (!raw || raw.version !== 1 || raw.source !== "invoiceRadar" && raw.source !== "booksmate") fail("desktopWorkflow", "invalid workflow format");
    const { source, sourceId } = raw;
    function restore(list) {
      return Array.isArray(list) ? list.map((item) => {
        const step = data(item);
        if (!step) return item;
        const result = Object.fromEntries(Object.entries(step).filter(([, value]) => value !== void 0));
        if (step.action === "extractAll" && data(step.pagination)) result.pagination = { ...data(step.pagination), type: "next" };
        if (step.action !== "navigate") delete result.waitForNetworkIdle;
        if (typeof result.sourcePath === "string") {
          result.script = (result.negate === true ? "!" : "") + "{{" + result.sourcePath + "}}";
          delete result.sourcePath;
          delete result.negate;
        }
        for (const key of ["then", "else", "forEach", "steps"]) if (result[key] !== void 0) result[key] = restore(result[key]);
        return result;
      }) : list;
    }
    const collect = steps(restore(raw.collect), "collect", allowScripts);
    if (collect.length === 0) fail("collect", "no collection steps");
    const discover = raw.discover === void 0 ? void 0 : steps(restore(raw.discover), "getConfigOptions", allowScripts);
    const rawLabels = data(raw.dynamicSettings);
    const dynamicSettings = discover ? collectDynamicSettings(discover, Object.fromEntries(Object.entries(rawLabels ?? {}).map(([key, title]) => [key, { type: "string", title }]))) : void 0;
    const settingKinds = Object.fromEntries(Object.entries(data(raw.settingKinds) ?? {}).map(([key, value]) => {
      if (value !== "number" && value !== "boolean") fail("settings", "invalid setting type");
      return [name(key, "settings"), value];
    }));
    return {
      version: 1,
      source,
      sourceId: string(sourceId, "source id", 160),
      settingKinds,
      start: steps(restore(raw.start), "start", allowScripts),
      check: steps(restore(raw.check), "check", allowScripts),
      collect,
      ...raw.settings === void 0 ? {} : { settings: settingsList(raw.settings) },
      userAgent: parseUserAgent(raw.userAgent),
      ...discover ? { discover, dynamicSettings } : {}
    };
  }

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
  function blueprintForUrl(url) {
    const stripe = stripePortalUrlMatch(url);
    if (stripe !== "no") return { blueprint: STRIPE_PORTAL_BLUEPRINT, match: stripe };
    return null;
  }
  function blueprintMatches(blueprint, entryUrl) {
    const patterns = new Set(blueprint.extraMatches || []);
    try {
      const parsed = new URL(entryUrl);
      patterns.add(`${parsed.protocol}//${parsed.hostname}/*`);
    } catch {
    }
    return Array.from(patterns);
  }
  function blueprintRecipeFields(blueprint) {
    return {
      rowSelector: blueprint.recipe.rowSelector,
      downloadMode: blueprint.recipe.downloadMode,
      clickMode: blueprint.recipe.clickMode,
      steps: blueprint.recipe.steps,
      fields: blueprint.recipe.fields
    };
  }

  // src/shared/suppliers/scanCursor.ts
  var MAX_SCAN_OVERLAP_DAYS = 365;
  function sanitizeScanOverlapDays(value) {
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_SCAN_OVERLAP_DAYS ? value : void 0;
  }
  var DAY_MS = 24 * 60 * 60 * 1e3;

  // src/shared/suppliers/accountSwitch.ts
  var MAX_OPEN = 3;
  function cleanString(value, max) {
    return typeof value === "string" && value.trim() && value.length <= max && !/[\x00-\x1f\x7f]/.test(value) ? value.trim() : void 0;
  }
  function parseAccountSwitch(raw) {
    if (raw === void 0) return void 0;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid account switch");
    const input = raw;
    const entry = cleanString(input.entry, 300);
    if (!entry || !Array.isArray(input.open) || input.open.length < 1 || input.open.length > MAX_OPEN) throw new Error("Invalid account switch");
    const open = input.open.map((step) => {
      const item = step && typeof step === "object" ? step : {};
      const selector = cleanString(item.selector, 300);
      if (!selector) throw new Error("Invalid account switch step");
      const text = item.text === void 0 ? void 0 : cleanString(item.text, 100);
      if (item.text !== void 0 && !text) throw new Error("Invalid account switch step");
      return text ? { selector, text } : { selector };
    });
    return { open, entry };
  }

  // src/shared/suppliers/remoteRecipeAuth.ts
  function record2(raw, keys2) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some((key) => !keys2.includes(key))) {
      throw new Error("Invalid recipe authentication or empty-state rule");
    }
    return raw;
  }
  function boundedString(raw, label, limit = 500) {
    if (typeof raw !== "string" || !raw.trim() || raw !== raw.trim() || raw.length > limit || /[\x00-\x1f\x7f]/.test(raw)) {
      throw new Error(`Invalid recipe ${label}`);
    }
    return raw;
  }
  function parseRecipePageRules(definition) {
    const rules = {};
    if (definition.auth !== void 0) {
      if (definition.overrides !== void 0) throw new Error("Recipe auth requires a catalog recipe");
      const raw = record2(definition.auth, ["loginUrl", "signedInSelector"]);
      const loginUrl = boundedString(raw.loginUrl, "login URL", 2048);
      const url = new URL(loginUrl);
      if (url.protocol !== "https:" || url.origin !== new URL(String(definition.invoices)).origin || url.username || url.password || url.hash) {
        throw new Error("Recipe login URL must use the same HTTPS origin as its entry page");
      }
      rules.auth = { loginUrl, signedInSelector: boundedString(raw.signedInSelector, "signed-in selector") };
    }
    if (definition.emptyState !== void 0) {
      const raw = record2(definition.emptyState, ["selector", "text"]);
      const selector = boundedString(raw.selector, "empty-state selector");
      rules.emptyState = raw.text === void 0 ? { selector } : { selector, text: boundedString(raw.text, "empty-state text", 240) };
    }
    return rules;
  }

  // src/shared/suppliers/recipePlatforms.ts
  var RECIPE_PLATFORMS = ["desktop", "extension"];
  function currentRecipePlatform() {
    return typeof process !== "undefined" && process.versions?.electron ? "desktop" : "extension";
  }
  function sanitizeRecipePlatforms(input) {
    if (!Array.isArray(input)) return void 0;
    return RECIPE_PLATFORMS.filter((platform) => input.includes(platform));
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
  var STEP_LIMITS = {
    maxSteps: 20,
    maxSelectorLength: 500,
    maxTimeoutMs: 3e4,
    maxWaitMs: 1e4,
    maxSleepMs: 1e4,
    maxClicks: 200,
    maxScrollTimes: 30
  };
  var CLICK_MODES = ["auto", "native", "pointer"];
  var FIELD_LIMITS = {
    maxSelectorLength: 500,
    maxAttrLength: 100,
    maxStripPrefixLength: 200,
    maxRegexLength: 300,
    maxSelectors: 5,
    maxRewriteLength: 300
  };
  var API_TRANSFORMS = ["epochSeconds", "epochMillis", "isoDate", "cents", "number"];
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
  var API_PATH_RE = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/;
  var API_CURSOR_PARAM_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
  var PAGINATION_LIMITS = {
    maxSelectorLength: 500,
    maxPages: 200,
    maxOpenWaitMs: 1e4
  };
  var CAPTURE_LIMITS = {
    maxTargets: 3,
    maxSelectorLength: 500,
    maxRemoveSelectors: 10,
    maxRewriteLength: 300,
    maxTimeoutMs: 3e4,
    maxSettleMs: 1e4
  };
  var STORAGE_KEY = "customRecipes";
  var CUSTOM_RECIPE_PREFIX = "custom_";
  function isCustomRecipeId(id) {
    return typeof id === "string" && id.startsWith(CUSTOM_RECIPE_PREFIX);
  }
  function randomId() {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${CUSTOM_RECIPE_PREFIX}${Date.now().toString(36)}${rand}`;
  }
  function sanitizeRecipeLabel(label) {
    return String(label ?? "").replace(/[\u0000-\u001F\u007F<>]/g, "").trim().slice(0, 120);
  }
  function sanitizeSelector(value, maxLength) {
    if (typeof value !== "string") return "";
    return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, maxLength);
  }
  function clampNumber(value, max, fallback) {
    const num = typeof value === "number" && Number.isFinite(value) ? value : fallback;
    if (num === void 0) return void 0;
    return Math.max(0, Math.min(Math.floor(num), max));
  }
  function sanitizeRecipeSteps(input) {
    if (!Array.isArray(input)) return void 0;
    const steps2 = [];
    for (const raw of input.slice(0, STEP_LIMITS.maxSteps)) {
      if (!raw || typeof raw !== "object") continue;
      const step = raw;
      const selector = sanitizeSelector(step.selector, STEP_LIMITS.maxSelectorLength);
      const text = sanitizeActionText(step.text);
      switch (step.action) {
        case "selectAccount": {
          if (!selector || typeof step.key !== "string" || !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(step.key)) continue;
          steps2.push({ action: "selectAccount", selector, key: step.key });
          break;
        }
        case "fill": {
          if (!selector || typeof step.value !== "string" || step.value.length > 500) continue;
          steps2.push({ action: "fill", selector, value: step.value });
          break;
        }
        case "openStripePortal": {
          if (!selector) continue;
          steps2.push({ action: "openStripePortal", selector, text, timeoutMs: clampNumber(step.timeoutMs, STEP_LIMITS.maxTimeoutMs) });
          break;
        }
        case "waitFor": {
          if (!selector) continue;
          steps2.push({
            action: "waitFor",
            selector,
            text,
            timeoutMs: clampNumber(step.timeoutMs, STEP_LIMITS.maxTimeoutMs),
            optional: step.optional === true || void 0
          });
          break;
        }
        case "click": {
          if (!selector) continue;
          steps2.push({
            action: "click",
            ...step.waitForNavigation === true ? { waitForNavigation: true } : {},
            selector,
            text,
            optional: step.optional === true || void 0,
            waitMs: clampNumber(step.waitMs, STEP_LIMITS.maxWaitMs)
          });
          break;
        }
        case "clickWhileExists": {
          if (!selector) continue;
          steps2.push({
            action: "clickWhileExists",
            selector,
            text,
            maxClicks: clampNumber(step.maxClicks, STEP_LIMITS.maxClicks),
            waitMs: clampNumber(step.waitMs, STEP_LIMITS.maxWaitMs),
            ...step.stopAtStartDate === true ? { stopAtStartDate: true } : {}
          });
          break;
        }
        case "scrollToBottom": {
          steps2.push({
            action: "scrollToBottom",
            times: clampNumber(step.times, STEP_LIMITS.maxScrollTimes),
            waitMs: clampNumber(step.waitMs, STEP_LIMITS.maxWaitMs)
          });
          break;
        }
        case "sleep": {
          const ms = clampNumber(step.ms, STEP_LIMITS.maxSleepMs);
          if (!ms) continue;
          steps2.push({ action: "sleep", ms });
          break;
        }
        default:
          continue;
      }
    }
    return steps2.length > 0 ? steps2 : void 0;
  }
  function sanitizeSelectorList(input) {
    if (!Array.isArray(input)) return void 0;
    const list = input.map((value) => sanitizeSelector(value, FIELD_LIMITS.maxSelectorLength)).filter(Boolean).slice(0, FIELD_LIMITS.maxSelectors);
    return list.length > 0 ? list : void 0;
  }
  function sanitizeRegex(value) {
    if (typeof value !== "string" || !value || value.length > FIELD_LIMITS.maxRegexLength) return void 0;
    try {
      new RegExp(value);
      return value;
    } catch {
      return void 0;
    }
  }
  function sanitizeRewritePrefix(input) {
    if (!input || typeof input !== "object") return void 0;
    const raw = input;
    if (typeof raw.from !== "string" || !raw.from || raw.from.length > FIELD_LIMITS.maxRewriteLength) return void 0;
    if (typeof raw.to !== "string" || raw.to.length > FIELD_LIMITS.maxRewriteLength) return void 0;
    return { from: raw.from, to: raw.to };
  }
  function sanitizeFailure(value) {
    if (typeof value !== "string") return void 0;
    const text = value.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    return text || void 0;
  }
  function sanitizeActionText(value) {
    if (typeof value !== "string") return void 0;
    const text = value.replace(/\s+/g, " ").trim().slice(0, ROW_ACTION_LIMITS.maxTextLength);
    return text || void 0;
  }
  function sanitizeRowActions(input) {
    if (!Array.isArray(input)) return void 0;
    const actions = [];
    for (const raw of input.slice(0, ROW_ACTION_LIMITS.maxActions)) {
      if (!raw || typeof raw !== "object") continue;
      const step = raw;
      const selector = sanitizeSelector(step.selector, ROW_ACTION_LIMITS.maxSelectorLength);
      const scope = step.scope === "page" ? "page" : void 0;
      const text = sanitizeActionText(step.text);
      switch (step.action) {
        case "click": {
          if (!selector) continue;
          const untilHidden = sanitizeSelector(step.untilHidden, ROW_ACTION_LIMITS.maxSelectorLength);
          actions.push({
            action: "click",
            selector,
            text,
            scope,
            optional: step.optional === true || void 0,
            waitMs: clampNumber(step.waitMs, ROW_ACTION_LIMITS.maxWaitMs),
            navigates: step.navigates === true || void 0,
            ...untilHidden ? {
              untilHidden,
              timeoutMs: clampNumber(step.timeoutMs, ROW_ACTION_LIMITS.maxTimeoutMs),
              failure: sanitizeFailure(step.failure)
            } : {}
          });
          break;
        }
        case "failIf": {
          const failure = sanitizeFailure(step.failure);
          if (!selector || !failure) continue;
          actions.push({ action: "failIf", selector, text, failure });
          break;
        }
        case "openFrame": {
          const src = typeof step.src === "string" ? step.src.trim().toLowerCase() : "";
          if (!/^[a-z0-9.-]+(:\d+)?(\/[^\s?#"'<>]*)?$/.test(src) || src.length > 300) continue;
          actions.push({ action: "openFrame", src });
          break;
        }
        case "waitFor": {
          if (!selector) continue;
          actions.push({
            action: "waitFor",
            selector,
            text,
            scope,
            timeoutMs: clampNumber(step.timeoutMs, ROW_ACTION_LIMITS.maxTimeoutMs),
            optional: step.optional === true || void 0
          });
          break;
        }
        case "sleep": {
          const ms = clampNumber(step.ms, ROW_ACTION_LIMITS.maxSleepMs);
          if (!ms) continue;
          actions.push({ action: "sleep", ms });
          break;
        }
        case "back": {
          actions.push({ action: "back", waitMs: clampNumber(step.waitMs, ROW_ACTION_LIMITS.maxWaitMs) });
          break;
        }
        default:
          continue;
      }
    }
    if (!actions.some((a) => a.action === "click")) return void 0;
    return actions;
  }
  function sanitizeFieldSpec(input) {
    if (!input || typeof input !== "object") return void 0;
    const raw = input;
    const spec = {};
    const selector = sanitizeSelector(raw.selector, FIELD_LIMITS.maxSelectorLength);
    if (selector) spec.selector = selector;
    const selectors = sanitizeSelectorList(raw.selectors);
    if (selectors) spec.selectors = selectors;
    const attr = sanitizeSelector(raw.attr, FIELD_LIMITS.maxAttrLength);
    if (attr && /^[a-zA-Z_][\w:.-]*$/.test(attr)) spec.attr = attr;
    if (typeof raw.stripPrefix === "string" && raw.stripPrefix.length <= FIELD_LIMITS.maxStripPrefixLength) {
      spec.stripPrefix = raw.stripPrefix;
    }
    const regex = sanitizeRegex(raw.regex);
    if (regex) spec.regex = regex;
    const rewritePrefix = sanitizeRewritePrefix(raw.rewritePrefix);
    if (rewritePrefix) spec.rewritePrefix = rewritePrefix;
    return Object.keys(spec).length > 0 ? spec : void 0;
  }
  function sanitizeRecipeFields(input) {
    if (!input || typeof input !== "object") return void 0;
    const raw = input;
    const fields2 = {};
    const date = sanitizeFieldSpec(raw.date);
    if (date) fields2.date = date;
    const price = sanitizeFieldSpec(raw.price);
    if (price) fields2.price = price;
    const link = sanitizeFieldSpec(raw.link);
    if (link) fields2.link = link;
    const id = sanitizeFieldSpec(raw.id);
    if (id) fields2.id = id;
    return Object.keys(fields2).length > 0 ? fields2 : void 0;
  }
  function sanitizeRowFilter(input) {
    if (!input || typeof input !== "object") return void 0;
    const raw = input;
    const filter = {};
    const selector = sanitizeSelector(raw.selector, FIELD_LIMITS.maxSelectorLength);
    if (selector) filter.selector = selector;
    const skipIfMatches = sanitizeRegex(raw.skipIfMatches);
    if (skipIfMatches) filter.skipIfMatches = skipIfMatches;
    const requireMatch = sanitizeRegex(raw.requireMatch);
    if (requireMatch) filter.requireMatch = requireMatch;
    if (raw.skipZeroPrice === true) filter.skipZeroPrice = true;
    const skipIfSelector = sanitizeSelector(raw.skipIfSelector, FIELD_LIMITS.maxSelectorLength);
    if (skipIfSelector) filter.skipIfSelector = skipIfSelector;
    const requireSelector = sanitizeSelector(raw.requireSelector, FIELD_LIMITS.maxSelectorLength);
    if (requireSelector) filter.requireSelector = requireSelector;
    const gates = filter.skipIfMatches || filter.requireMatch || filter.skipZeroPrice || filter.skipIfSelector || filter.requireSelector;
    return gates ? filter : void 0;
  }
  function sanitizeCapturePage(input) {
    if (!input || typeof input !== "object") return void 0;
    const raw = input;
    const page = {};
    const rewrite = raw.rewritePrefix;
    if (rewrite && typeof rewrite === "object" && typeof rewrite.from === "string" && rewrite.from.length > 0 && rewrite.from.length <= CAPTURE_LIMITS.maxRewriteLength && typeof rewrite.to === "string" && rewrite.to.length <= CAPTURE_LIMITS.maxRewriteLength) {
      page.rewritePrefix = { from: rewrite.from, to: rewrite.to };
    }
    for (const key of ["readySelector", "failSelector", "skipSelector", "requireSelector", "keepSelector"]) {
      const selector = sanitizeSelector(raw[key], CAPTURE_LIMITS.maxSelectorLength);
      if (selector) page[key] = selector;
    }
    if (Array.isArray(raw.removeSelectors)) {
      const list = raw.removeSelectors.map((value) => sanitizeSelector(value, CAPTURE_LIMITS.maxSelectorLength)).filter(Boolean).slice(0, CAPTURE_LIMITS.maxRemoveSelectors);
      if (list.length) page.removeSelectors = list;
    }
    const timeoutMs = clampNumber(raw.timeoutMs, CAPTURE_LIMITS.maxTimeoutMs);
    if (timeoutMs) page.timeoutMs = timeoutMs;
    const settleMs = clampNumber(raw.settleMs, CAPTURE_LIMITS.maxSettleMs);
    if (settleMs) page.settleMs = settleMs;
    return page;
  }
  function sanitizeCaptureSpec(input) {
    if (!input || typeof input !== "object") return void 0;
    const raw = input;
    const spec = {};
    const gate = sanitizeCapturePage(raw.gate);
    if (gate && (gate.skipSelector || gate.requireSelector)) spec.gate = gate;
    if (Array.isArray(raw.targets)) {
      const targets = raw.targets.slice(0, CAPTURE_LIMITS.maxTargets).map(sanitizeCapturePage).filter((page) => !!page);
      if (targets.length) spec.targets = targets;
    }
    return spec.gate || spec.targets ? spec : void 0;
  }
  function sanitizeClickMode(value) {
    return CLICK_MODES.includes(value) && value !== "auto" ? value : void 0;
  }
  function sanitizeMultiInvoicePrice(value) {
    return value === "zero" ? "zero" : void 0;
  }
  function sanitizeRecipePagination(input) {
    if (!input || typeof input !== "object") return void 0;
    const raw = input;
    const pagination = {};
    const nextSelector = sanitizeSelector(raw.nextSelector, PAGINATION_LIMITS.maxSelectorLength);
    if (nextSelector) pagination.nextSelector = nextSelector;
    const itemsSelector = sanitizeSelector(raw.itemsSelector, PAGINATION_LIMITS.maxSelectorLength);
    if (itemsSelector) pagination.itemsSelector = itemsSelector;
    const openSelector = sanitizeSelector(raw.openSelector, PAGINATION_LIMITS.maxSelectorLength);
    if (openSelector) pagination.openSelector = openSelector;
    const mode = raw.mode === "items" || raw.mode === "menu" || raw.mode === "next" ? raw.mode : void 0;
    if (openSelector) {
      pagination.mode = "menu";
    } else if (mode === "menu") {
      pagination.mode = "items";
    } else if (mode) {
      pagination.mode = mode;
    }
    const openWaitMs = clampNumber(raw.openWaitMs, PAGINATION_LIMITS.maxOpenWaitMs);
    if (openWaitMs) pagination.openWaitMs = openWaitMs;
    const maxPages = clampNumber(raw.maxPages, PAGINATION_LIMITS.maxPages);
    if (maxPages) pagination.maxPages = maxPages;
    return Object.keys(pagination).length > 0 ? pagination : void 0;
  }
  function sanitizeLinkResolve(input) {
    if (!input || typeof input !== "object") return void 0;
    const raw = input;
    const attr = sanitizeSelector(raw.attr, FIELD_LIMITS.maxAttrLength);
    const extractSelector = sanitizeSelector(raw.extractSelector, FIELD_LIMITS.maxSelectorLength);
    if (!attr || !/^[a-zA-Z_][\w:.-]*$/.test(attr) || !extractSelector) return void 0;
    const spec = { attr, extractSelector };
    const jsonKey = sanitizeSelector(raw.jsonKey, FIELD_LIMITS.maxAttrLength);
    if (jsonKey) spec.jsonKey = jsonKey;
    const extractSelectors = sanitizeSelectorList(raw.extractSelectors);
    if (extractSelectors) spec.extractSelectors = extractSelectors;
    const extractAttr = sanitizeSelector(raw.extractAttr, FIELD_LIMITS.maxAttrLength);
    if (extractAttr && /^[a-zA-Z_][\w:.-]*$/.test(extractAttr)) spec.extractAttr = extractAttr;
    const excludeRegex = sanitizeRegex(raw.excludeRegex);
    if (excludeRegex) spec.excludeRegex = excludeRegex;
    return spec;
  }
  function sanitizeApiPath(value) {
    if (typeof value !== "string") return void 0;
    const path = value.trim();
    if (!path || path.length > API_LIMITS.maxPathLength) return void 0;
    if (!API_PATH_RE.test(path)) return void 0;
    if (path.split(".").length > API_LIMITS.maxPathDepth) return void 0;
    return path;
  }
  function sanitizeApiFieldSpec(input) {
    if (!input || typeof input !== "object") return void 0;
    const raw = input;
    const path = sanitizeApiPath(raw.path);
    if (!path) return void 0;
    const spec = { path };
    if (typeof raw.transform === "string" && API_TRANSFORMS.includes(raw.transform)) {
      spec.transform = raw.transform;
    }
    const rewrite = raw.rewritePrefix;
    if (rewrite && typeof rewrite === "object" && typeof rewrite.from === "string" && rewrite.from.length > 0 && rewrite.from.length <= API_LIMITS.maxRewriteLength && typeof rewrite.to === "string" && rewrite.to.length <= API_LIMITS.maxRewriteLength) {
      spec.rewritePrefix = { from: rewrite.from, to: rewrite.to };
    }
    return spec;
  }
  function sanitizeApiSpec(input) {
    if (!input || typeof input !== "object") return void 0;
    const raw = input;
    if (typeof raw.url !== "string") return void 0;
    const url = raw.url.trim().slice(0, API_LIMITS.maxUrlLength);
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return void 0;
    } catch {
      return void 0;
    }
    const fieldsRaw = raw.fields && typeof raw.fields === "object" ? raw.fields : {};
    const date = sanitizeApiFieldSpec(fieldsRaw.date);
    const link = sanitizeApiFieldSpec(fieldsRaw.link);
    if (!date || !link) return void 0;
    const spec = { url, fields: { date, link } };
    if (raw.source === "nextData") spec.source = "nextData";
    if (raw.pagination !== void 0) {
      const pagination = raw.pagination;
      if (raw.source !== void 0 && raw.source !== "fetch" || !pagination || typeof pagination !== "object" || Array.isArray(pagination) || Object.keys(pagination).some((key) => !["nextUrlPath", "nextCursorPath", "cursorParam", "maxPages"].includes(key))) return void 0;
      const maxPages = pagination.maxPages;
      if (maxPages !== void 0 && (typeof maxPages !== "number" || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > API_LIMITS.maxPages)) {
        return void 0;
      }
      if (raw.itemsPath !== void 0 && !sanitizeApiPath(raw.itemsPath)) return void 0;
      const limit = maxPages === void 0 ? {} : { maxPages };
      if (pagination.nextUrlPath !== void 0) {
        const nextUrlPath = sanitizeApiPath(pagination.nextUrlPath);
        if (!nextUrlPath || pagination.nextCursorPath !== void 0 || pagination.cursorParam !== void 0) return void 0;
        spec.pagination = { nextUrlPath, ...limit };
      } else {
        const nextCursorPath = sanitizeApiPath(pagination.nextCursorPath);
        const cursorParam = pagination.cursorParam;
        if (!nextCursorPath || typeof cursorParam !== "string" || !API_CURSOR_PARAM_RE.test(cursorParam)) return void 0;
        spec.pagination = { nextCursorPath, cursorParam, ...limit };
      }
    }
    const itemsPath = sanitizeApiPath(raw.itemsPath);
    if (itemsPath) spec.itemsPath = itemsPath;
    const price = sanitizeApiFieldSpec(fieldsRaw.price);
    if (price) spec.fields.price = price;
    const id = sanitizeApiFieldSpec(fieldsRaw.id);
    if (id) spec.fields.id = id;
    return spec;
  }
  function hasApiPagination(api) {
    return Boolean(api && typeof api === "object" && api.pagination !== void 0);
  }
  function workflowForSave(input, allowScripts) {
    if (input.desktopWorkflow === void 0) return void 0;
    if (currentRecipePlatform() !== "desktop" || input.platforms?.length !== 1 || input.platforms[0] !== "desktop") {
      throw new Error("External portal workflows must be imported on Tailride Desktop");
    }
    return parseDesktopWorkflow(input.desktopWorkflow, allowScripts);
  }
  function recipeApiForSave(input, invoices) {
    const api = sanitizeApiSpec(input.api);
    if (hasApiPagination(input.api)) {
      const platforms = input.platforms;
      if (currentRecipePlatform() !== "desktop" || platforms?.length !== 1 || platforms[0] !== "desktop") {
        throw new Error("API pagination requires a desktop-only recipe");
      }
      if (!api?.pagination) throw new Error("Invalid API pagination");
      const url = new URL(api.url);
      if (url.protocol !== "https:" || url.origin !== new URL(invoices).origin || url.username || url.password || url.hash) {
        throw new Error("Paginated API must use the same HTTPS origin as its entry page");
      }
    }
    return api;
  }
  function sanitizeDownloadMode(value) {
    return value === "newtab" || value === "capture-html" || value === "actions" ? value : "href";
  }
  function matchesForUrl(startUrl) {
    try {
      const u = new URL(startUrl);
      return [`${u.protocol}//${u.hostname}/*`];
    } catch {
      return [];
    }
  }
  var FAVICON_DATA_URL_PATTERN = /^data:image\/(png|jpe?g|gif|webp|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/]+={0,2}$/;
  var MAX_FAVICON_DATA_URL_LENGTH = 10240;
  function isAllowedFaviconUrl(value) {
    if (typeof value !== "string") return false;
    try {
      const url = new URL(value);
      if (url.protocol === "https:") return true;
      if (url.protocol === "http:") return ["localhost", "127.0.0.1"].includes(url.hostname);
    } catch {
      return false;
    }
    return value.length <= MAX_FAVICON_DATA_URL_LENGTH && FAVICON_DATA_URL_PATTERN.test(value);
  }
  function fallbackFaviconForUrl(startUrl) {
    const candidates = faviconCandidatesForUrl(startUrl);
    return candidates[candidates.length - 1];
  }
  function faviconCandidatesForUrl(startUrl) {
    try {
      const u = new URL(startUrl);
      return [
        `${u.origin}/favicon.ico`,
        `https://www.google.com/s2/favicons?domain=${encodeURIComponent(u.hostname)}&sz=64`
      ];
    } catch {
      return [];
    }
  }
  async function getCustomRecipes() {
    const result = await chrome.storage.local.get({ [STORAGE_KEY]: [] });
    const list = result[STORAGE_KEY];
    return Array.isArray(list) ? list.map((recipe) => ({
      ...recipe,
      // Also for recipes stored before the check existed.
      faviconUrl: isAllowedFaviconUrl(recipe.faviconUrl) ? recipe.faviconUrl : fallbackFaviconForUrl(recipe.invoices)
    })) : [];
  }
  function recipeRunRules(input, invoices, matches) {
    const accountSwitch = parseAccountSwitch(input.accountSwitch);
    return {
      ...parseRemoteSettings({ ...input, invoices, matches }),
      ...parseRecipePageRules({ ...input, invoices }),
      ...accountSwitch ? { accountSwitch } : {}
    };
  }
  async function saveCustomRecipe(input, { allowScripts = false } = {}) {
    const recipes = await getCustomRecipes();
    const id = input.id && isCustomRecipeId(input.id) ? input.id : randomId();
    const recipe = {
      id,
      label: sanitizeRecipeLabel(input.label),
      invoices: input.invoices,
      faviconUrl: isAllowedFaviconUrl(input.faviconUrl) ? input.faviconUrl : fallbackFaviconForUrl(input.invoices),
      matches: input.matches && input.matches.length ? input.matches : matchesForUrl(input.invoices),
      rowSelector: input.rowSelector,
      dateSelector: input.dateSelector,
      priceSelector: input.priceSelector,
      linkSelector: input.linkSelector,
      downloadMode: sanitizeDownloadMode(input.downloadMode),
      pagination: sanitizeRecipePagination(input.pagination),
      dateFormat: input.dateFormat,
      // Stored only when on, so exports of ordinary portals stay unchanged.
      foreground: input.foreground === true ? true : void 0,
      automatable: input.automatable === false ? false : void 0,
      scanOverlapDays: sanitizeScanOverlapDays(input.scanOverlapDays),
      steps: sanitizeRecipeSteps(input.steps),
      rowActions: sanitizeRowActions(input.rowActions),
      detailTab: input.detailTab === true ? true : void 0,
      fields: sanitizeRecipeFields(input.fields),
      rowFilter: sanitizeRowFilter(input.rowFilter),
      capture: sanitizeDownloadMode(input.downloadMode) === "capture-html" ? sanitizeCaptureSpec(input.capture) : void 0,
      clickMode: sanitizeClickMode(input.clickMode),
      multiInvoicePrice: sanitizeMultiInvoicePrice(input.multiInvoicePrice),
      linkResolve: sanitizeLinkResolve(input.linkResolve),
      api: recipeApiForSave(input, input.invoices),
      desktopWorkflow: workflowForSave(input, allowScripts),
      // Kept so an export says which app the recipe is for (see importCustomRecipes).
      platforms: sanitizeRecipePlatforms(input.platforms),
      replaces: typeof input.replaces === "string" && input.replaces ? input.replaces : void 0,
      unverified: input.unverified === true ? true : void 0,
      addOnFor: typeof input.addOnFor === "string" && input.addOnFor ? input.addOnFor : void 0,
      replacesRevision: typeof input.replaces === "string" && input.replaces && typeof input.replacesRevision === "string" ? input.replacesRevision : void 0,
      createdAt: input.createdAt || Date.now(),
      source: input.source || "manual"
    };
    Object.assign(recipe, recipeRunRules(input, recipe.invoices, recipe.matches));
    const idx = recipes.findIndex((r) => r.id === id);
    if (idx >= 0) {
      recipes[idx] = recipe;
    } else {
      recipes.push(recipe);
    }
    await chrome.storage.local.set({ [STORAGE_KEY]: recipes });
    return recipe;
  }

  // src/shared/suppliers/generic_teach_state.js
  function buildTeachPagination(state2) {
    if (state2.paginationType === "menu" && state2.itemsSelector && state2.openSelector) {
      return {
        mode: "menu",
        itemsSelector: state2.itemsSelector,
        openSelector: state2.openSelector,
        maxPages: 100
      };
    }
    if ((state2.paginationType === "items" || state2.paginationType === "menu") && state2.itemsSelector) {
      return { mode: "items", itemsSelector: state2.itemsSelector, maxPages: 100 };
    }
    if (state2.nextSelector) {
      return { mode: "next", nextSelector: state2.nextSelector, maxPages: 100 };
    }
    return void 0;
  }
  function buildTeachFields(state2) {
    if (!state2.idSelector) return void 0;
    return { id: { selector: state2.idSelector } };
  }
  function buildTeachRecipeExtras(state2, blueprintRecipe) {
    if (state2.blueprintApplied && blueprintRecipe) {
      return {
        steps: blueprintRecipe.steps,
        fields: blueprintRecipe.fields,
        clickMode: blueprintRecipe.clickMode
      };
    }
    return {
      steps: void 0,
      fields: buildTeachFields(state2),
      clickMode: void 0
    };
  }
  function buildTeachRowFilter(state2) {
    const words = String(state2.rowFilterSkipIfMatches || "").split(",").map((word) => word.trim()).filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const filter = {};
    if (words.length) filter.skipIfMatches = words.join("|");
    if (state2.rowFilterSkipZeroPrice) filter.skipZeroPrice = true;
    if (!filter.skipIfMatches && !filter.skipZeroPrice) return void 0;
    if (state2.rowFilterSelector && filter.skipIfMatches) filter.selector = state2.rowFilterSelector;
    return filter;
  }
  function applyAiRowFilter(state2, rowFilter) {
    if (!rowFilter) return;
    if (typeof rowFilter.skipIfMatches === "string" && rowFilter.skipIfMatches.trim()) {
      state2.rowFilterSkipIfMatches = rowFilter.skipIfMatches.split("|").map((word) => word.replace(/\\(.)/g, "$1").trim()).filter(Boolean).join(", ");
      if (typeof rowFilter.selector === "string" && rowFilter.selector.trim()) {
        state2.rowFilterSelector = rowFilter.selector.trim();
      }
    }
    if (rowFilter.skipZeroPrice === true) state2.rowFilterSkipZeroPrice = true;
  }
  var MAX_RECORDED_ACTIONS = 12;
  function appendRecordedAction(actions, click) {
    const { selector, scope, text } = click || {};
    if (!selector) return actions;
    const pageScope = scope === "page" ? "page" : void 0;
    const next = [...actions];
    if (scope === "page" && next.length > 0) {
      next.push({ action: "waitFor", selector, text, scope: "page", timeoutMs: 1e4 });
    }
    next.push({ action: "click", selector, text, scope: pageScope, waitMs: 800 });
    return next.slice(0, MAX_RECORDED_ACTIONS);
  }
  function removeRecordedAction(actions, index) {
    const target = actions[index];
    if (!target) return actions;
    const next = [...actions];
    next.splice(index, 1);
    if (target.action === "click" && index > 0) {
      const previous = next[index - 1];
      if (previous?.action === "waitFor" && previous.selector === target.selector && previous.text === target.text) {
        next.splice(index - 1, 1);
      }
    }
    return next;
  }
  function reconcileRecordedNavigation(rowActions, navigation) {
    const actions = Array.isArray(rowActions) ? rowActions : [];
    const detailTab = !!navigation?.detailTab;
    const movedPage = !!navigation?.movedPage;
    const enteredDetailPage = movedPage && !detailTab;
    const returnedToStart = movedPage && detailTab && !!navigation?.returnedToStart;
    if (!enteredDetailPage && !returnedToStart) {
      return { detailTab: detailTab || movedPage, rowActions: actions };
    }
    let transportClickIndex = Number.isInteger(navigation?.transportClickIndex) && actions[navigation.transportClickIndex]?.action === "click" ? navigation.transportClickIndex : -1;
    if (returnedToStart && transportClickIndex < 0) {
      return { detailTab: true, rowActions: actions };
    }
    if (transportClickIndex < 0) {
      for (let index = actions.length - 1; index >= 0; index--) {
        if (actions[index]?.action === "click") {
          transportClickIndex = index;
          break;
        }
      }
    }
    const normalized = transportClickIndex >= 0 ? removeRecordedAction(actions, transportClickIndex) : actions;
    return { detailTab: true, rowActions: normalized };
  }
  function sequenceRepeatsSameRow(rowActions, detailTab) {
    if (!Array.isArray(rowActions) || rowActions.length === 0) return false;
    if (detailTab) return false;
    return !rowActions.some((action) => action.action === "click" && action.scope !== "page");
  }
  var DEFAULT_ACTION_TEXTS = {
    "teach.action.click": "Click ({where}) {what}",
    "teach.action.waitFor": "Wait for ({where}) {what}",
    "teach.action.sleep": "Wait {ms}ms",
    "teach.action.back": "Go back to the list",
    "teach.scope.page": "page",
    "teach.scope.row": "row"
  };
  function defaultTranslate(key, subs = {}) {
    return String(DEFAULT_ACTION_TEXTS[key] ?? key).replace(/\{(\w+)\}/g, (match, name2) => name2 in subs ? String(subs[name2]) : match);
  }
  function describeRecordedAction(action, translate = defaultTranslate) {
    const where = translate(action.scope === "page" ? "teach.scope.page" : "teach.scope.row");
    const what = action.text ? `\u201C${action.text}\u201D` : action.selector;
    switch (action.action) {
      case "click":
        return translate("teach.action.click", { where, what });
      case "waitFor":
        return translate("teach.action.waitFor", { where, what });
      case "sleep":
        return translate("teach.action.sleep", { ms: action.ms });
      case "back":
        return translate("teach.action.back");
      default:
        return action.action;
    }
  }
  function clearTeachStep(state2, step) {
    state2.pickTarget = null;
    if (step === "row") {
      state2.rowSelector = "";
      state2.dateSelector = "";
      state2.priceSelector = "";
      state2.linkSelector = "";
      state2.idSelector = "";
      state2.rowFilterSelector = "";
      state2.downloadMode = "href";
      return;
    }
    if (step === "date") {
      state2.dateSelector = "";
      return;
    }
    if (step === "price") {
      state2.priceSelector = "";
      return;
    }
    if (step === "link") {
      state2.linkSelector = "";
      state2.downloadMode = "href";
      return;
    }
    if (step === "id") {
      state2.idSelector = "";
      return;
    }
    if (step === "filter") {
      state2.rowFilterSelector = "";
      return;
    }
    if (step === "menuopen") {
      state2.openSelector = "";
      return;
    }
    if (step === "next") {
      state2.nextSelector = "";
      state2.itemsSelector = "";
      state2.openSelector = "";
    }
  }

  // src/shared/suppliers/sanitizeDomForAi.js
  var EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,}/g;
  var CURRENCY_LETTERS = "(?<![A-Za-z\\u00C0-\\u024F\\u0400-\\u04FF])";
  var CURRENCY = `[$\u20AC\xA3\xA5\u20BD\u20B9\u20BA\u20A9\u20AA\u20AB\u20B4\u20B1\u20A6\u20B8\u20BC\u20BE\u0E3F\u5186\u5143\uC6D0]|${CURRENCY_LETTERS}(?:R\\$|z\u0142|K\u010D|Ft|lei|kr|Rp|RM|\u0440\u0443\u0431|\u0433\u0440\u043D|\u043B\u0432|\u0434\u0438\u043D|\u0441\u0443\u043C)(?![A-Za-z\\u00C0-\\u024F\\u0400-\\u04FF])|${CURRENCY_LETTERS}(?:USD|EUR|GBP|JPY|RUB|UAH|CHF|CAD|AUD|NZD|INR|PLN|CZK|HUF|RON|BGN|SEK|NOK|DKK|TRY|ILS|AED|SAR|BRL|MXN|ARS|CLP|COP|CNY|HKD|SGD|MYR|IDR|THB|VND|PHP|KRW|ZAR)(?![A-Za-z])`;
  var NUM = "-?\\d[\\d.,\\u00a0 ]{0,30}\\d|-?\\d";
  var CURRENCY_PREFIX_RE = new RegExp(`(${CURRENCY})\\s?(?:${NUM})`, "gi");
  var CURRENCY_SUFFIX_RE = new RegExp(`(?:${NUM})\\s?(${CURRENCY})`, "gi");
  var MONEY_DECIMAL_RE = /\d[\d.,\u00a0 ]{0,30}[.,]\d{2}(?!\d)/g;
  var DATE_NUMERIC_RE = /\b\d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4}\b/g;
  var MONTHS = "(?:" + [
    // English
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "sept",
    "oct",
    "nov",
    "dec",
    "january",
    "february",
    "march",
    "april",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
    // French
    "janv",
    "f\xE9vr",
    "fevr",
    "mars",
    "avr",
    "mai",
    "juin",
    "juil",
    "ao\xFBt",
    "aout",
    "d\xE9c",
    // Spanish
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
    // Italian
    "gen",
    "mag",
    "giu",
    "lug",
    "ago",
    "set",
    "sett",
    "ott",
    "dic",
    "gennaio",
    "febbraio",
    "aprile",
    "maggio",
    "giugno",
    "luglio",
    "settembre",
    "ottobre",
    "dicembre",
    // German
    "m\xE4r",
    "mrz",
    "okt",
    "dez",
    "januar",
    "februar",
    "m\xE4rz",
    "dezember",
    // Portuguese
    "fev",
    "out",
    "janeiro",
    "fevereiro",
    "mar\xE7o",
    "maio",
    "junho",
    "julho",
    "setembro",
    "outubro",
    "dezembro"
  ].join("|") + ")";
  var DATE_NAME_RE = new RegExp(
    `\\b(?:\\d{1,2}\\s+(?:de\\s+)?${MONTHS}\\.?,?\\s+(?:de\\s+)?\\d{2,4}|${MONTHS}\\.?\\s+\\d{1,2},?\\s+\\d{2,4})\\b`,
    "gi"
  );
  var UUID_RE = /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g;
  var IBAN_RE = /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g;
  var DIGIT_GROUP_RE = /\b\d[\d\s-]{4,}\d\b/g;
  var LONG_NUMBER_RE = /\b\d{5,}\b/g;
  var MAX_WORDS_PER_TEXT_NODE = 24;
  var MAX_CHARS_PER_TEXT_NODE = 240;
  var MAX_CHARS_READ = 2e3;
  function truncateText(text, maxWords, maxChars) {
    const parts = String(text).split(/(\s+)/);
    let count = 0;
    const out = [];
    for (const part of parts) {
      if (part === "" || /^\s+$/.test(part)) {
        out.push(part);
        continue;
      }
      count++;
      if (count <= maxWords) {
        out.push(part);
      } else {
        out.push("\u2026");
        break;
      }
    }
    const joined = out.join("");
    return joined.length > maxChars ? `${joined.slice(0, maxChars).trimEnd()}\u2026` : joined;
  }
  function maskText(input) {
    if (input == null) return input;
    let text = String(input).slice(0, MAX_CHARS_READ);
    if (!text.trim()) return text;
    text = text.replace(EMAIL_RE, "\xABEMAIL\xBB");
    const preservedDates = [];
    const preserveDate = (match) => {
      const token = `\uE000${preservedDates.length}\uE001`;
      preservedDates.push(match);
      return token;
    };
    text = text.replace(DATE_NUMERIC_RE, preserveDate);
    text = text.replace(DATE_NAME_RE, preserveDate);
    text = text.replace(CURRENCY_PREFIX_RE, (_m, cur) => `${cur} \xABAMOUNT\xBB`);
    text = text.replace(CURRENCY_SUFFIX_RE, (_m, cur) => `\xABAMOUNT\xBB ${cur}`);
    text = text.replace(MONEY_DECIMAL_RE, "\xABAMOUNT\xBB");
    text = text.replace(UUID_RE, "\xABID\xBB");
    text = text.replace(IBAN_RE, "\xABID\xBB");
    text = text.replace(DIGIT_GROUP_RE, "\xABID\xBB");
    text = text.replace(LONG_NUMBER_RE, "\xABID\xBB");
    text = truncateText(text, MAX_WORDS_PER_TEXT_NODE, MAX_CHARS_PER_TEXT_NODE);
    text = text.replace(/\uE000(\d+)\uE001/g, (_match, index) => preservedDates[Number(index)] || "");
    return text;
  }
  function maskUrl(value) {
    if (value == null) return value;
    let v = String(value);
    if (!v) return v;
    const cutIdx = v.search(/[?#]/);
    const hadQuery = cutIdx >= 0;
    let base = hadQuery ? v.slice(0, cutIdx) : v;
    base = base.replace(/\/\d{4,}(?=\/|$)/g, "/\xABID\xBB").replace(/\/[0-9a-fA-F]{8}-[0-9a-fA-F-]{8,}(?=\/|$)/g, "/\xABID\xBB").replace(/\/[A-Za-z0-9_-]{24,}(?=\/|$)/g, "/\xABID\xBB");
    return hadQuery ? `${base}?\xABREDACTED\xBB` : base;
  }
  function maskAttributeValue(value) {
    if (value == null) return value;
    let v = String(value);
    if (!v) return v;
    v = v.replace(EMAIL_RE, "\xABEMAIL\xBB");
    v = v.replace(UUID_RE, "\xABID\xBB");
    v = v.replace(/\b\d{4,}\b/g, "\xABID\xBB");
    v = v.replace(/\b(?=[A-Za-z0-9_-]{24,}\b)(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]+\b/g, "\xABID\xBB");
    return v;
  }
  var DROP_ELEMENTS = /* @__PURE__ */ new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEMPLATE",
    "SVG",
    "CANVAS",
    "IFRAME",
    "OBJECT",
    "EMBED",
    "LINK",
    "META",
    "VIDEO",
    "AUDIO",
    "PICTURE",
    "SOURCE"
  ]);
  var KEEP_ATTRS = /* @__PURE__ */ new Set([
    "class",
    "id",
    "role",
    "type",
    "name",
    "headers",
    "scope",
    "colspan",
    "rowspan",
    "download",
    "rel",
    "target",
    "disabled",
    "hidden",
    "lang"
  ]);
  var URL_ATTRS = /* @__PURE__ */ new Set(["href", "src", "action", "formaction", "poster", "data-href", "data-url", "data-src"]);
  var TEXT_ATTRS = /* @__PURE__ */ new Set([
    "title",
    "alt",
    "placeholder",
    "value",
    "datetime",
    "aria-label",
    "aria-description",
    "aria-roledescription"
  ]);
  function sanitizeAttributes(el2) {
    const attrs = Array.from(el2.attributes || []);
    for (const attr of attrs) {
      const name2 = attr.name.toLowerCase();
      if (name2.startsWith("on") || name2 === "style") {
        el2.removeAttribute(attr.name);
      } else if (URL_ATTRS.has(name2)) {
        el2.setAttribute(attr.name, maskUrl(attr.value));
      } else if (TEXT_ATTRS.has(name2)) {
        el2.setAttribute(attr.name, maskText(attr.value));
      } else if (name2.startsWith("data-") || name2.startsWith("aria-")) {
        el2.setAttribute(attr.name, maskAttributeValue(attr.value));
      } else if (KEEP_ATTRS.has(name2)) {
        el2.setAttribute(attr.name, maskAttributeValue(attr.value));
      } else if (!KEEP_ATTRS.has(name2)) {
        el2.removeAttribute(attr.name);
      }
    }
  }
  function sanitizeNode(node) {
    const children = Array.from(node.childNodes || []);
    for (const child of children) {
      if (child.nodeType === 3) {
        child.nodeValue = maskText(child.nodeValue);
        continue;
      }
      if (child.nodeType === 1) {
        if (DROP_ELEMENTS.has(child.tagName)) {
          node.removeChild(child);
          continue;
        }
        sanitizeAttributes(child);
        sanitizeNode(child);
        continue;
      }
      if (child.nodeType === 8) {
        node.removeChild(child);
      }
    }
  }
  function sanitizeElementForAi(el2) {
    if (!el2 || typeof el2.cloneNode !== "function") return "";
    const clone = el2.cloneNode(true);
    if (clone.nodeType === 1) {
      sanitizeAttributes(clone);
    }
    sanitizeNode(clone);
    return clone.outerHTML || "";
  }

  // src/shared/suppliers/generic_teach_events.js
  function observeRecordingClicks(target, listener) {
    target.addEventListener("click", listener, true);
    return () => target.removeEventListener("click", listener, true);
  }
  function isUserRecordingClick(event) {
    return event?.isTrusted === true;
  }
  function normalizedUrl(url) {
    try {
      const parsed = new URL(url);
      parsed.hash = "";
      return parsed.href;
    } catch {
      return String(url || "");
    }
  }
  function isReturnNavigationControl(control, startUrl) {
    const href = control?.href;
    if (href && normalizedUrl(href) === normalizedUrl(startUrl)) return true;
    const label = String(control?.label || "").replace(/\s+/g, " ").trim();
    return /^(?:(?:go|navigate)\s+)?back(?:\s+to\b.*)?$|^return(?:\s+to\b.*)?$|^previous(?:\s+page)?$/i.test(label);
  }
  async function waitForUrlChange(readUrl, previousUrl, options = {}) {
    const attempts = options.attempts ?? 50;
    const intervalMs = options.intervalMs ?? 100;
    const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    for (let attempt = 0; attempt < attempts; attempt++) {
      await sleep(intervalMs);
      const currentUrl = readUrl();
      if (currentUrl !== previousUrl) return currentUrl;
    }
    return null;
  }
  function createRecordingNavigationTracker({
    readUrl,
    waitForChange = waitForUrlChange,
    onNavigate
  }) {
    let generation = 0;
    let pending = null;
    function deliver(recordedClick, nextUrl) {
      pending = null;
      generation += 1;
      onNavigate(recordedClick, nextUrl);
    }
    function reconcileCurrent() {
      if (!pending) return false;
      const nextUrl = readUrl();
      if (!nextUrl || nextUrl === pending.urlBefore) return false;
      const { recordedClick } = pending;
      deliver(recordedClick, nextUrl);
      return true;
    }
    function observe(recordedClick, urlBefore) {
      reconcileCurrent();
      const watchGeneration = ++generation;
      pending = { recordedClick, urlBefore };
      void Promise.resolve(waitForChange(readUrl, urlBefore)).then((nextUrl) => {
        if (!nextUrl || watchGeneration !== generation || pending?.recordedClick !== recordedClick) return;
        deliver(recordedClick, nextUrl);
      }).catch(() => {
      });
    }
    function cancel() {
      generation += 1;
      pending = null;
    }
    function historyNavigation(recordedClick) {
      const nextUrl = readUrl();
      const shouldAttribute = !!recordedClick && pending?.recordedClick === recordedClick && !!nextUrl && nextUrl !== pending.urlBefore;
      cancel();
      if (!shouldAttribute) return false;
      onNavigate(recordedClick, nextUrl);
      return true;
    }
    return {
      observe,
      reconcileCurrent,
      historyNavigation,
      cancel
    };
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
    return template.replace(/\{(\w+)\}/g, (match, name2) => name2 in subs ? String(subs[name2]) : match);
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
        const name2 = match[1];
        const start = match.index ?? 0;
        if (!(name2 in values)) continue;
        if (start > index) parts.push(template.slice(index, start));
        parts.push(values[name2]);
        index = start + match[0].length;
      }
      if (index < template.length) parts.push(template.slice(index));
      return parts;
    }
    function init2() {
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
    return { t: t2, tn: tn2, tParts, init: init2, getLocale: getLocale2, getPreference, setPreference, onLocaleChanged };
  }

  // src/shared/i18n/runtime.ts
  var i18n = createI18n({ en: en_default, fr: fr_default, de: de_default, pt_PT: pt_PT_default, es: es_default, nl: nl_default, it: it_default });
  var t = i18n.t;
  var tn = i18n.tn;
  var initI18n = i18n.init;
  var getLocale = i18n.getLocale;

  // src/shared/suppliers/generic_teach.js
  var AI_SANITIZE_DOM_STORAGE_KEY = "aiSanitizeDom";
  var STEP_COLORS = {
    row: "#0ca678",
    // teal
    date: "#1c7ed6",
    // blue
    price: "#f08c00",
    // amber
    link: "#7048e8",
    // violet
    next: "#e64980",
    // pink
    id: "#0b7285",
    // deep teal
    filter: "#c92a2a",
    // red — this one EXCLUDES rows
    menuopen: "#e64980"
    // pink, same family as the pagination step it belongs to
  };
  var STEP_LABELS = {
    row: "rows",
    date: "date",
    price: "amount",
    link: "link",
    next: "next",
    id: "invoice id",
    filter: "skip-if cell",
    menuopen: "menu button"
  };
  var state = {
    pickTarget: null,
    // current step we're picking, or null
    startUrl: "",
    label: "",
    rowSelector: "",
    dateSelector: "",
    priceSelector: "",
    linkSelector: "",
    nextSelector: "",
    // How the portal pages through invoices:
    //   "next"   – a single Next / Load more button or link
    //   "select" – a month/period <select> dropdown (step through each option)
    //   "items"  – a list of month/period links/tabs (click each one)
    //   "menu"   – period entries that only exist while a dropdown is open and
    //              are destroyed when it closes (React portal menus). Needs
    //              BOTH the opener (openSelector) and one entry (itemsSelector).
    paginationType: "next",
    itemsSelector: "",
    openSelector: "",
    downloadMode: "href",
    // Stable per-row identity (an order/invoice number). Without it the engine
    // derives an id from the download URL, which breaks dedup on portals that
    // mint a fresh single-use link on every render.
    idSelector: "",
    // Row gate: drop rows that are not invoices to download (cancelled charges,
    // €0 trial lines). The cell is picked; the pattern is typed.
    rowFilterSelector: "",
    rowFilterSkipIfMatches: "",
    rowFilterSkipZeroPrice: false,
    // Send a full pointer sequence instead of a plain click. Radix/Headless-UI
    // menus commit on pointerdown and ignore element.click().
    pointerClicks: false,
    // Multi-step download sequence (downloadMode "actions"). While `recording`
    // is on, clicks on the page are OBSERVED rather than intercepted so the
    // portal actually reacts and the next step becomes reachable.
    recording: false,
    rowActions: [],
    // The row the sequence is being recorded against; every row-scoped selector
    // is expressed relative to it.
    recordRowIndex: 0,
    // Set when recording survived a full page load: the invoice lives on its
    // own page, so the engine must open it in a background tab per row.
    detailTab: false,
    // Open this portal in a focused tab, including during scheduled scans —
    // for sites that only render their invoice list when actually on screen.
    foreground: false,
    // A recognised portal product (e.g. Stripe's hosted portal) whose recipe we
    // already ship, and whether the user has accepted it.
    blueprint: null,
    blueprintApplied: false,
    // Entry URL to store. Normally the current page, but a blueprint whose page
    // is a one-time session link supplies something durable instead.
    entryUrl: "",
    entryUrlNeedsAttention: false
  };
  var hostEl = null;
  var shadow = null;
  var panel = null;
  var hoverBox = null;
  var matchBoxes = [];
  var boxTrackRaf = null;
  var panelDrag = null;
  var stopObservingRecordingClicks = null;
  var recordingNavigationTracker = null;
  var recordingReturnTransportClickIndex = -1;
  function isStableClass(cls) {
    if (!cls || cls.length < 2) return false;
    if (/^(css|sc|jsx|emotion|svelte|ng|v-)[-_]?/i.test(cls)) return false;
    if (/\d{4,}/.test(cls)) return false;
    if (/^[a-z0-9]{8,}$/i.test(cls) && /\d/.test(cls)) return false;
    return true;
  }
  var LAYOUT_CLASS_RE = /^(container|row|col|offset|pull|push|order|d|flex|grid|gap|float|clearfix|align|justify|items|content|self|hidden|visible|show|hide|btn|active|disabled|collapse|collapsed|fade|in|out|open|close|left|right|center|top|bottom|middle|start|end|fright|fleft|whitespace|wrapper|inner|outer|first|last|even|odd|text|fw|fs|fr)([-_].*)?$/i;
  var RESPONSIVE_SUFFIX_RE = /-(xs|sm|md|lg|xl|xxl)(-\d+)?$/i;
  var SPACING_CLASS_RE = /^[pm][trblxye]?-\d/i;
  function isLayoutClass(cls) {
    return LAYOUT_CLASS_RE.test(cls) || RESPONSIVE_SUFFIX_RE.test(cls) || SPACING_CLASS_RE.test(cls);
  }
  function stableClasses(el2) {
    const stable = Array.from(el2.classList).filter(isStableClass);
    const semantic = stable.filter((cls) => !isLayoutClass(cls));
    return (semantic.length ? semantic : stable).slice(0, 2);
  }
  function attrValue(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }
  function stableAttributeSelector(el2) {
    const attrs = ["data-testid", "data-test", "data-cy", "data-qa", "data-id", "role", "aria-label"];
    const tag = el2.tagName.toLowerCase();
    for (const attr of attrs) {
      const value = el2.getAttribute(attr);
      if (!value || value.length > 80) continue;
      if (attr !== "role" && /^[a-z0-9_-]{12,}$/i.test(value) && /\d/.test(value)) continue;
      if ((attr === "aria-label" || attr === "data-id") && /\d/.test(value)) continue;
      return `${tag}[${attr}="${attrValue(value)}"]`;
    }
    return "";
  }
  function generalizedSelector(el2) {
    if (!el2 || !el2.tagName) return "";
    const attrSelector = stableAttributeSelector(el2);
    if (attrSelector) return attrSelector;
    const tag = el2.tagName.toLowerCase();
    const classes = stableClasses(el2);
    if (classes.length) {
      return tag + classes.map((c) => "." + CSS.escape(c)).join("");
    }
    return tag;
  }
  var VOLATILE_ID_RE = new RegExp([
    "^ember\\d+$",
    // Ember
    "^:[Rr][0-9a-z]*:?$",
    // React useId
    "^radix-",
    // Radix UI
    "^headlessui-",
    // Headless UI
    "^downshift-",
    // Downshift
    "^mui-\\d",
    // MUI
    "^react-aria-?\\d",
    // React Aria
    "^[0-9a-f]{8,}$",
    // hash / uuid fragment
    "\\d{4,}"
    // long digit run
  ].join("|"), "i");
  function isStableId(id) {
    if (!id || id.length > 64) return false;
    if (!/[a-z]/i.test(id)) return false;
    return !VOLATILE_ID_RE.test(id);
  }
  function uniqueSelector(el2) {
    if (!el2 || !el2.tagName) return "";
    if (isStableId(el2.id)) {
      const byId = `#${CSS.escape(el2.id)}`;
      try {
        if (document.querySelectorAll(byId).length === 1) return byId;
      } catch {
      }
    }
    const g = generalizedSelector(el2);
    if (g && g !== el2.tagName.toLowerCase()) {
      try {
        if (document.querySelectorAll(g).length === 1) return g;
      } catch {
      }
    }
    const parts = [];
    let node = el2;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      const tag = node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (!parent) break;
      const sameTag = Array.from(parent.children).filter((child) => child.tagName === node.tagName);
      const idx = sameTag.indexOf(node) + 1;
      parts.unshift(sameTag.length > 1 ? `${tag}:nth-of-type(${idx})` : tag);
      const selector = parts.join(" > ");
      try {
        if (document.querySelectorAll(selector).length === 1) return selector;
      } catch {
      }
      node = parent;
    }
    return parts.join(" > ");
  }
  function directSiblingSelector(node) {
    const parent = node?.parentElement;
    if (!parent || parent === document.body || parent === document.documentElement) return "";
    const parentSelector = uniqueSelector(parent);
    if (!parentSelector) return "";
    const childSelector = generalizedSelector(node) || node.tagName.toLowerCase();
    return `${parentSelector} > ${childSelector}`;
  }
  function matchesAnotherRow(selector, root) {
    if (!state.rowSelector || !selector) return true;
    try {
      const rows = Array.from(document.querySelectorAll(state.rowSelector)).filter((row) => row !== root);
      if (rows.length === 0) return true;
      return rows.slice(0, 25).some((row) => row.querySelector(selector));
    } catch {
      return true;
    }
  }
  function selectorStats(selector, sampleNode) {
    try {
      const matches = Array.from(document.querySelectorAll(selector));
      const count = matches.length;
      if (count < 2 || count > 2e3) return null;
      const rect = sampleNode.getBoundingClientRect();
      const text = (sampleNode.innerText || sampleNode.textContent || "").trim();
      const tooLarge = rect.height > Math.max(260, window.innerHeight * 0.45);
      if (tooLarge || text.length > 2500) return null;
      return { selector, count, rect, text };
    } catch {
      return null;
    }
  }
  function scoreRepeatingCandidate(stats, node, kind) {
    const semantic = node.matches("tr, li, article, [role='row'], [role='listitem']");
    const hasAction = !!node.querySelector("a, button, [role='button']");
    const hasNumbers = /\d/.test(stats.text);
    const area = Math.min(stats.rect.width * stats.rect.height, 12e4);
    return area + (semantic ? 9e4 : 0) + (hasAction ? 35e3 : 0) + (hasNumbers ? 15e3 : 0) + (kind === "sibling" ? 12e3 : 0);
  }
  function isGoodClickedRowCandidate(stats, node) {
    if (!stats || !node) return false;
    const rect = stats.rect;
    const semantic = node.matches("tr, li, article, [role='row'], [role='listitem']");
    const hasAction = !!node.querySelector("a, button, [role='button']");
    const hasNumbers = /\d/.test(stats.text);
    return stats.count >= 2 && rect.width >= 80 && rect.height >= 18 && (semantic || hasAction && hasNumbers);
  }
  function findRepeatingContainer(el2) {
    let best = null;
    let node = el2;
    let depth = 0;
    while (node && node !== document.body && node.nodeType === 1) {
      const sel = generalizedSelector(node);
      if (sel && sel !== node.tagName.toLowerCase()) {
        const stats = selectorStats(sel, node);
        if (stats) {
          if (depth <= 2 && isGoodClickedRowCandidate(stats, node)) {
            return { node, selector: sel };
          }
          const score = scoreRepeatingCandidate(stats, node, "general");
          if (!best || score > best.score) best = { node, selector: sel, score };
        }
      }
      const siblingSel = directSiblingSelector(node);
      if (siblingSel) {
        const stats = selectorStats(siblingSel, node);
        if (stats) {
          if (depth <= 2 && isGoodClickedRowCandidate(stats, node)) {
            return { node, selector: siblingSel };
          }
          const score = scoreRepeatingCandidate(stats, node, "sibling");
          if (!best || score > best.score) best = { node, selector: siblingSel, score };
        }
      }
      depth++;
      node = node.parentElement;
    }
    if (best) return { node: best.node, selector: best.selector };
    const semantic = el2.closest("tr, li, article, [role='row'], [role='listitem']");
    if (semantic && semantic.parentElement) {
      const tag = semantic.tagName.toLowerCase();
      const siblings = semantic.parentElement.querySelectorAll(":scope > " + tag);
      if (siblings.length >= 2) {
        return { node: semantic, selector: directSiblingSelector(semantic) || generalizedSelector(semantic) || tag };
      }
    }
    return null;
  }
  function relativeSelector(el2, root) {
    if (el2 === root) return "";
    const g = generalizedSelector(el2);
    if (g && root.querySelectorAll(g).length === 1 && matchesAnotherRow(g, root)) return g;
    if (el2.tagName === "A" && root.querySelectorAll("a").length === 1) return "a";
    const parts = [];
    let node = el2;
    while (node && node !== root && node.nodeType === 1) {
      const tag = node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (!parent) break;
      const sameTag = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
      const idx = sameTag.indexOf(node) + 1;
      parts.unshift(sameTag.length > 1 ? `${tag}:nth-of-type(${idx})` : tag);
      node = parent;
    }
    return parts.join(" > ");
  }
  function makeBox(color, dashed, fill = true) {
    const box = document.createElement("div");
    box.style.cssText = `
        position: absolute;
        pointer-events: none;
        z-index: 2147483646;
        border: 2px ${dashed ? "dashed" : "solid"} ${color};
        background: ${fill ? `${color}1a` : "transparent"};
        border-radius: 4px;
        box-sizing: border-box;
        transition: all 0.05s linear;
    `;
    shadow.appendChild(box);
    return box;
  }
  function positionBox(box, el2, inset = 0) {
    const r = el2.getBoundingClientRect();
    box.style.top = `${r.top + window.scrollY + inset}px`;
    box.style.left = `${r.left + window.scrollX + inset}px`;
    box.style.width = `${Math.max(0, r.width - inset * 2)}px`;
    box.style.height = `${Math.max(0, r.height - inset * 2)}px`;
    box.style.display = "block";
  }
  function addBoxLabel(box, text, color) {
    if (!text) return;
    const tag = document.createElement("span");
    tag.textContent = text;
    tag.style.cssText = `
        position: absolute; top: 0; left: 0;
        background: ${color}; color: #fff;
        font: 700 9px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        letter-spacing: 0.02em; text-transform: uppercase;
        padding: 0 4px; border-radius: 3px 0 3px 0;
        white-space: nowrap; pointer-events: none;
    `;
    box.appendChild(tag);
  }
  function clearMatchBoxes() {
    while (matchBoxes.length) {
      matchBoxes.pop().box.remove();
    }
  }
  function syncMatchBoxes() {
    for (const { box, el: el2, inset } of matchBoxes) {
      if (!el2 || !el2.isConnected) {
        box.style.display = "none";
        continue;
      }
      const r = el2.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        box.style.display = "none";
        continue;
      }
      box.style.display = "block";
      box.style.top = `${r.top + window.scrollY + inset}px`;
      box.style.left = `${r.left + window.scrollX + inset}px`;
      box.style.width = `${Math.max(0, r.width - inset * 2)}px`;
      box.style.height = `${Math.max(0, r.height - inset * 2)}px`;
    }
  }
  function startBoxTracking() {
    if (boxTrackRaf != null) return;
    const tick = () => {
      if (!shadow) {
        boxTrackRaf = null;
        return;
      }
      if (matchBoxes.length) syncMatchBoxes();
      boxTrackRaf = requestAnimationFrame(tick);
    };
    boxTrackRaf = requestAnimationFrame(tick);
  }
  function stopBoxTracking() {
    if (boxTrackRaf != null) {
      cancelAnimationFrame(boxTrackRaf);
      boxTrackRaf = null;
    }
  }
  function drawStepBox(el2, step, { fill = true, inset = 0 } = {}) {
    const color = STEP_COLORS[step] || "#11998e";
    const box = makeBox(color, false, fill);
    positionBox(box, el2, inset);
    addBoxLabel(box, STEP_LABELS[step], color);
    matchBoxes.push({ box, el: el2, inset });
    return box;
  }
  function renderHighlights() {
    clearMatchBoxes();
    if (!shadow) return 0;
    let rows = [];
    if (state.rowSelector) {
      try {
        rows = Array.from(document.querySelectorAll(state.rowSelector));
      } catch {
        rows = [];
      }
    }
    const shownRows = rows.slice(0, 300);
    shownRows.forEach((row) => drawStepBox(row, "row", { fill: false }));
    const fieldSteps = [
      ["date", state.dateSelector],
      ["price", state.priceSelector],
      ["link", state.linkSelector],
      ["id", state.idSelector],
      ["filter", state.rowFilterSelector]
    ];
    for (const [step, selector] of fieldSteps) {
      if (!selector) continue;
      shownRows.forEach((row) => {
        let el2 = null;
        try {
          el2 = row.querySelector(selector);
        } catch {
          el2 = null;
        }
        if (el2) drawStepBox(el2, step, { inset: 3 });
      });
    }
    const usesItems = state.paginationType === "items" || state.paginationType === "menu";
    const pagSelector = usesItems ? state.itemsSelector : state.nextSelector;
    for (const [step, selector] of [["next", pagSelector], ["menuopen", state.openSelector]]) {
      if (!selector) continue;
      let pagEls = [];
      try {
        pagEls = Array.from(document.querySelectorAll(selector));
      } catch {
        pagEls = [];
      }
      pagEls.slice(0, 60).forEach((el2) => drawStepBox(el2, step));
    }
    startBoxTracking();
    return rows.length;
  }
  function isOverlayEl(el2) {
    return hostEl && (el2 === hostEl || hostEl.contains(el2));
  }
  function onMouseMove(e) {
    if (!state.pickTarget) return;
    const el2 = document.elementFromPoint(e.clientX, e.clientY);
    if (!el2 || isOverlayEl(el2)) {
      hoverBox.style.display = "none";
      return;
    }
    const color = STEP_COLORS[state.pickTarget] || "#667eea";
    hoverBox.style.borderColor = color;
    hoverBox.style.background = `${color}1a`;
    const preview = state.pickTarget === "row" ? findRepeatingContainer(el2)?.node || el2 : el2;
    positionBox(hoverBox, preview);
  }
  function detectBlueprint() {
    const found = blueprintForUrl(window.location.href);
    if (!found) return null;
    const { blueprint, match } = found;
    if (match === "likely" && blueprint.domProbe) {
      try {
        if (!document.querySelector(blueprint.domProbe)) return null;
      } catch {
        return null;
      }
    }
    return blueprint;
  }
  function applyBlueprint() {
    const blueprint = state.blueprint;
    if (!blueprint) return;
    const fields2 = blueprintRecipeFields(blueprint);
    state.rowSelector = fields2.rowSelector || "";
    state.downloadMode = fields2.downloadMode || "href";
    state.blueprintApplied = true;
    state.dateSelector = "";
    state.priceSelector = "";
    state.linkSelector = "";
    state.rowActions = [];
    state.entryUrl = window.location.href;
    state.entryUrlNeedsAttention = false;
    if (!state.label) state.label = defaultPortalName();
    renderHighlights();
    setStatus(t("teach.status.blueprintApplied", { portal: blueprintLabel(blueprint) }));
    renderPanel();
  }
  var RECORDING_STORAGE_KEY = "teachRecordingSession";
  var CLICKABLE_ANCESTOR_SELECTOR = 'button, a, [role="button"], [role="menuitem"], [role="option"], input, select, summary, label, [onclick], [tabindex]';
  function clickableTarget(el2, boundary) {
    if (!el2 || typeof el2.closest !== "function") return el2;
    const candidate = el2.closest(CLICKABLE_ANCESTOR_SELECTOR);
    if (!candidate) return el2;
    if (boundary && (candidate === boundary || !boundary.contains(candidate))) return el2;
    return candidate;
  }
  function linkControl(el2, row) {
    const control = clickableTarget(el2, row);
    if (control !== el2 || el2.matches?.(CLICKABLE_ANCESTOR_SELECTOR)) return control;
    const links = el2.querySelectorAll?.("a[href]") || [];
    return links.length === 1 ? links[0] : el2;
  }
  function recordingRows() {
    try {
      return Array.from(document.querySelectorAll(state.rowSelector));
    } catch {
      return [];
    }
  }
  function rowIndexContaining(el2) {
    return recordingRows().findIndex((row) => row.contains(el2));
  }
  function controlLabel(el2) {
    const raw = (el2.getAttribute?.("aria-label") || el2.textContent || "").replace(/\s+/g, " ").trim();
    return raw.length > 0 && raw.length <= 80 ? raw : "";
  }
  function pageActionTarget(el2) {
    const text = controlLabel(el2);
    const role = el2.getAttribute?.("role");
    if (text) {
      if (role) return { selector: `[role="${attrValue(role)}"]`, text };
      const tag = el2.tagName.toLowerCase();
      if (/^(button|a|li)$/.test(tag)) return { selector: tag, text };
      const general = generalizedSelector(el2);
      if (general) return { selector: general, text };
    }
    return { selector: uniqueSelector(el2) || generalizedSelector(el2), text: text || void 0 };
  }
  function ariaPrefixSelector(el2) {
    const label = el2.getAttribute?.("aria-label")?.trim();
    if (!label) return "";
    const words = label.split(/\s+/);
    if (words.length < 3) return "";
    const prefix = words.slice(0, Math.min(3, words.length - 1)).join(" ");
    if (prefix.length < 4) return "";
    return `${el2.tagName.toLowerCase()}[aria-label^="${attrValue(prefix)}"]`;
  }
  function rowsMatching(selector) {
    if (!selector) return 0;
    const rows = recordingRows();
    let count = 0;
    for (const row of rows) {
      try {
        if (row.querySelector(selector)) count++;
      } catch {
        return 0;
      }
    }
    return count;
  }
  function rowActionTarget(el2, row) {
    const candidates = [
      relativeSelector(el2, row),
      // "More actions on <product> transaction" — the label is stable up to
      // the point it names this row's content, so match on that prefix.
      ariaPrefixSelector(el2),
      el2.getAttribute?.("role") ? `${el2.tagName.toLowerCase()}[role="${attrValue(el2.getAttribute("role"))}"]` : "",
      (() => {
        const classes = stableClasses(el2);
        return classes.length ? el2.tagName.toLowerCase() + classes.map((c) => "." + CSS.escape(c)).join("") : "";
      })(),
      el2.tagName.toLowerCase()
    ].filter(Boolean);
    const rows = recordingRows();
    const needed = Math.max(1, rows.length);
    for (const selector of candidates) {
      if (rowsMatching(selector) >= needed) return { selector };
    }
    return { selector: candidates[0] || "" };
  }
  function recordingAnchorRow() {
    return recordingRows()[state.recordRowIndex] || null;
  }
  function onRecordClick(event) {
    if (!state.recording) return;
    if (!isUserRecordingClick(event)) return;
    recordingNavigationTracker?.reconcileCurrent();
    const raw = event.target;
    if (!raw || isOverlayEl(raw) || !(raw instanceof Element)) return;
    if (state.rowActions.length === 0) {
      const demonstratedOn = rowIndexContaining(raw);
      if (demonstratedOn >= 0) state.recordRowIndex = demonstratedOn;
    }
    const row = recordingAnchorRow();
    const el2 = clickableTarget(raw, row);
    const inRow = row && row.contains(el2);
    const target = inRow ? rowActionTarget(el2, row) : pageActionTarget(el2);
    if (!target.selector) return;
    const urlBeforeClick = stripHash(window.location.href);
    state.rowActions = appendRecordedAction(state.rowActions, {
      selector: target.selector,
      text: target.text,
      scope: inRow ? "row" : "page"
    });
    const recordedClick = state.rowActions[state.rowActions.length - 1];
    const recordedClickIndex = state.rowActions.indexOf(recordedClick);
    const anchor = el2.closest?.("a[href]");
    recordingReturnTransportClickIndex = state.detailTab && recordedClickIndex >= 0 && isReturnNavigationControl({
      href: anchor?.href,
      label: controlLabel(el2)
    }, state.startUrl) ? recordedClickIndex : -1;
    void persistRecordingSession();
    recordingNavigationTracker?.observe(recordedClick, urlBeforeClick);
    if (state.rowActions.length >= MAX_RECORDED_ACTIONS) {
      stopRecording(t("teach.status.stepLimit", { limit: MAX_RECORDED_ACTIONS }));
      return;
    }
    const anchorNote = inRow ? t("teach.status.recordedAnchor", { row: state.recordRowIndex + 1 }) : "";
    setStatus(tn("teach.status.recorded", state.rowActions.length, { anchor: anchorNote }));
    renderPanel();
  }
  function reconcileSameDocumentNavigation(recordedClick, nextUrl) {
    if (!state.recording) return;
    const transportClickIndex = state.rowActions.indexOf(recordedClick);
    if (transportClickIndex < 0) return;
    const navigation = reconcileRecordedNavigation(state.rowActions, {
      detailTab: state.detailTab,
      movedPage: true,
      returnedToStart: nextUrl === stripHash(state.startUrl),
      transportClickIndex
    });
    state.rowActions = navigation.rowActions;
    state.detailTab = navigation.detailTab;
    recordingReturnTransportClickIndex = -1;
    void persistRecordingSession();
    setStatus(nextUrl === stripHash(state.startUrl) ? t("teach.status.backOnList") : t("teach.status.stillOnInvoicePage"));
    renderPanel();
  }
  function onRecordingHistoryNavigation() {
    if (!state.recording) return;
    const explicitReturnClick = recordingReturnTransportClickIndex >= 0 ? state.rowActions[recordingReturnTransportClickIndex] : null;
    if (recordingNavigationTracker?.historyNavigation(explicitReturnClick)) return;
    recordingReturnTransportClickIndex = -1;
    void persistRecordingSession();
    const returnedToStart = stripHash(window.location.href) === stripHash(state.startUrl);
    setStatus(returnedToStart ? t("teach.status.backOnList") : t("teach.status.stillRecordingHistory"));
    renderPanel();
  }
  function startRecording() {
    if (!state.rowSelector) {
      setStatus(t("teach.status.pickRowsFirst"));
      return;
    }
    recordingNavigationTracker?.cancel();
    recordingReturnTransportClickIndex = -1;
    state.recording = true;
    state.pickTarget = null;
    state.rowActions = [];
    state.detailTab = false;
    state.recordRowIndex = 0;
    void persistRecordingSession();
    setStatus(t("teach.status.recording"));
    renderPanel();
  }
  function stopRecording(message) {
    recordingNavigationTracker?.cancel();
    recordingReturnTransportClickIndex = -1;
    state.recording = false;
    void clearRecordingSession();
    setStatus(message || tn("teach.status.recordedStopped", state.rowActions.length));
    renderPanel();
  }
  async function persistRecordingSession() {
    try {
      await chrome.storage.local.set({
        [RECORDING_STORAGE_KEY]: {
          active: state.recording,
          startUrl: state.startUrl || window.location.href,
          documentUrl: window.location.href,
          label: state.label,
          rowSelector: state.rowSelector,
          dateSelector: state.dateSelector,
          priceSelector: state.priceSelector,
          linkSelector: state.linkSelector,
          idSelector: state.idSelector,
          rowFilterSelector: state.rowFilterSelector,
          rowFilterSkipIfMatches: state.rowFilterSkipIfMatches,
          rowFilterSkipZeroPrice: state.rowFilterSkipZeroPrice,
          pointerClicks: state.pointerClicks,
          foreground: state.foreground,
          paginationType: state.paginationType,
          nextSelector: state.nextSelector,
          itemsSelector: state.itemsSelector,
          openSelector: state.openSelector,
          rowActions: state.rowActions,
          recordRowIndex: state.recordRowIndex,
          detailTab: state.detailTab,
          returnTransportClickIndex: recordingReturnTransportClickIndex >= 0 ? recordingReturnTransportClickIndex : void 0,
          savedAt: Date.now()
        }
      });
    } catch {
    }
  }
  async function clearRecordingSession() {
    try {
      await chrome.storage.local.remove(RECORDING_STORAGE_KEY);
    } catch {
    }
  }
  async function restoreRecordingSession() {
    let session = null;
    try {
      const stored = await chrome.storage.local.get(RECORDING_STORAGE_KEY);
      session = stored?.[RECORDING_STORAGE_KEY] || null;
    } catch {
      return false;
    }
    if (!session?.active || Date.now() - (session.savedAt || 0) > 30 * 60 * 1e3) return false;
    const movedPage = stripHash(window.location.href) !== stripHash(session.documentUrl || "");
    const returnedToStart = movedPage && stripHash(window.location.href) === stripHash(session.startUrl || "");
    const navigation = reconcileRecordedNavigation(session.rowActions, {
      detailTab: session.detailTab,
      movedPage,
      returnedToStart,
      transportClickIndex: returnedToStart ? session.returnTransportClickIndex : void 0
    });
    Object.assign(state, {
      startUrl: session.startUrl,
      label: session.label || "",
      rowSelector: session.rowSelector || "",
      dateSelector: session.dateSelector || "",
      priceSelector: session.priceSelector || "",
      linkSelector: session.linkSelector || "",
      idSelector: session.idSelector || "",
      rowFilterSelector: session.rowFilterSelector || "",
      rowFilterSkipIfMatches: session.rowFilterSkipIfMatches || "",
      rowFilterSkipZeroPrice: !!session.rowFilterSkipZeroPrice,
      pointerClicks: !!session.pointerClicks,
      foreground: !!session.foreground,
      paginationType: session.paginationType || "next",
      nextSelector: session.nextSelector || "",
      itemsSelector: session.itemsSelector || "",
      openSelector: session.openSelector || "",
      rowActions: navigation.rowActions,
      recordRowIndex: session.recordRowIndex || 0,
      recording: true
    });
    state.detailTab = navigation.detailTab;
    recordingReturnTransportClickIndex = -1;
    await persistRecordingSession();
    return true;
  }
  function stripHash(url) {
    try {
      const parsed = new URL(url);
      parsed.hash = "";
      return parsed.href;
    } catch {
      return url;
    }
  }
  function isMenuOpenerClick(el2) {
    if (state.pickTarget !== "next" || state.paginationType !== "menu") return false;
    try {
      if (state.openSelector && el2.closest(state.openSelector)) return true;
      return !!el2.closest("[aria-haspopup], [aria-expanded]");
    } catch {
      return false;
    }
  }
  function onClickCapture(e) {
    if (state.recording) return;
    if (!state.pickTarget) return;
    const el2 = document.elementFromPoint(e.clientX, e.clientY);
    if (!el2 || isOverlayEl(el2)) return;
    if (isMenuOpenerClick(el2)) return;
    e.preventDefault();
    e.stopPropagation();
    const target = state.pickTarget;
    if (target === "row") {
      const found = findRepeatingContainer(el2);
      if (found) {
        state.rowSelector = found.selector;
      } else {
        state.rowSelector = generalizedSelector(el2);
      }
      markListPage();
    } else {
      let row = null;
      try {
        const rows = Array.from(document.querySelectorAll(state.rowSelector));
        row = rows.find((r) => r.contains(el2)) || el2.closest(state.rowSelector);
      } catch {
        row = null;
      }
      if (!row && state.rowSelector && target !== "menuopen" && target !== "next") {
        setStatus(t("teach.status.pickInsideRow"));
        return;
      }
      if (!row) row = el2.parentElement || el2;
      if (target === "menuopen") {
        const opener = el2.closest('button, [role="button"], [aria-haspopup]') || el2;
        state.openSelector = uniqueSelector(opener) || generalizedSelector(opener);
      } else if (target === "next") {
        if (state.paginationType === "items" || state.paginationType === "menu") {
          state.itemsSelector = deriveItemsSelector(el2);
          state.nextSelector = "";
        } else if (state.paginationType === "select") {
          const selEl = el2.tagName === "SELECT" ? el2 : el2.closest("select");
          state.nextSelector = selEl ? uniqueSelector(selEl) : uniqueSelector(el2) || generalizedSelector(el2);
          state.itemsSelector = "";
        } else {
          state.nextSelector = uniqueSelector(el2) || generalizedSelector(el2);
          state.itemsSelector = "";
        }
      } else {
        const rel = relativeSelector(el2, row);
        if (target === "date") state.dateSelector = rel;
        if (target === "price") state.priceSelector = rel;
        if (target === "id") state.idSelector = rel;
        if (target === "filter") state.rowFilterSelector = rel;
        if (target === "link") {
          const control = linkControl(el2, row);
          state.linkSelector = relativeSelector(control, row) || rel;
          const anchor = control.tagName === "A" ? control : control.closest("a");
          state.downloadMode = anchor && anchor.getAttribute("href") ? "href" : "newtab";
        }
      }
    }
    state.pickTarget = null;
    hoverBox.style.display = "none";
    renderHighlights();
    if (target === "next" && state.paginationType === "items" && state.itemsSelector) {
      setStatus(tn("teach.status.matchedControls", safeCount(state.itemsSelector)));
    }
    renderPanel();
  }
  function deriveItemsSelector(el2) {
    const candidates = [];
    const general = generalizedSelector(el2);
    if (general) candidates.push(general);
    const sibling = directSiblingSelector(el2);
    if (sibling) candidates.push(sibling);
    for (const sel of candidates) {
      try {
        const n = document.querySelectorAll(sel).length;
        if (n >= 2 && n <= 400) return sel;
      } catch {
      }
    }
    return candidates[0] || general || el2.tagName.toLowerCase();
  }
  async function getAiSanitizeDomSetting() {
    try {
      const result = await chrome.storage.local.get({ [AI_SANITIZE_DOM_STORAGE_KEY]: true });
      return result[AI_SANITIZE_DOM_STORAGE_KEY] !== false;
    } catch {
      return true;
    }
  }
  function compactText(value, max = 260, sanitize = true) {
    const normalized = String(value || "").replace(/\s+/g, " ").trim();
    const text = sanitize ? maskText(normalized) : normalized;
    return text.length > max ? `${text.slice(0, max).trimEnd()}...` : text;
  }
  function elementSignalText(el2) {
    if (!el2) return "";
    return [
      el2.innerText || el2.textContent || "",
      el2.getAttribute?.("datetime") || "",
      el2.getAttribute?.("title") || "",
      el2.getAttribute?.("aria-label") || "",
      el2.getAttribute?.("data-date") || "",
      el2.getAttribute?.("data-value") || ""
    ].filter(Boolean).join(" ");
  }
  function looksLikeDateSignal(text) {
    const value = String(text || "");
    return /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/.test(value) || /\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/.test(value) || /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|janv|févr|fevr|mars|avr|mai|juin|juil|août|aout|déc|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|gen|mag|giu|lug|ago|set|sett|ott|dic|januar|februar|märz|dezember)\b/i.test(value);
  }
  function looksLikeAmountSignal(text) {
    const value = String(text || "");
    return /[$€£¥₽₹]|(?:USD|EUR|GBP|JPY|RUB|CHF|CAD|AUD|INR|PLN|SEK|NOK|DKK|BRL|MXN)\b/i.test(value) || /\d[\d.,\u00a0 ]*[.,]\d{2}(?!\d)/.test(value);
  }
  function stableRowSelectorFor(row) {
    const sibling = directSiblingSelector(row);
    if (sibling) return sibling;
    return generalizedSelector(row) || row.tagName.toLowerCase();
  }
  function tableHeadersFor(row, sanitize = true) {
    const table = row.closest?.("table");
    if (!table) return [];
    const headerCells = Array.from(table.querySelectorAll("thead th, tr:first-child th, [role='columnheader']"));
    return headerCells.slice(0, 12).map((cell) => compactText(elementSignalText(cell), 80, sanitize)).filter(Boolean);
  }
  function summarizeFieldCandidates(row, predicate, selectorList, maxItems = 4, sanitize = true) {
    const found = [];
    const elements = Array.from(row.querySelectorAll(selectorList));
    for (const el2 of elements) {
      const raw = elementSignalText(el2);
      if (!raw || !predicate(raw)) continue;
      const selector = relativeSelector(el2, row);
      if (!selector && el2 !== row) continue;
      if (found.some((item) => item.selector === selector)) continue;
      found.push({
        selector,
        tag: el2.tagName.toLowerCase(),
        text: compactText(raw, 120, sanitize)
      });
      if (found.length >= maxItems) break;
    }
    return found;
  }
  function summarizeLinkCandidates(row, maxItems = 5, sanitize = true) {
    const found = [];
    const elements = Array.from(row.querySelectorAll(
      'a[href], button, [role="button"], input[type="button"], input[type="submit"], [data-href], [data-url], [data-download-url], [data-pdf-url]'
    ));
    for (const el2 of elements) {
      const selector = relativeSelector(el2, row);
      if (!selector && el2 !== row) continue;
      const anchor = el2.tagName === "A" ? el2 : el2.closest?.("a");
      const href = anchor?.getAttribute?.("href") || el2.getAttribute?.("href") || el2.getAttribute?.("formaction") || el2.dataset?.href || el2.dataset?.url || el2.dataset?.downloadUrl || el2.dataset?.pdfUrl || "";
      found.push({
        selector,
        tag: el2.tagName.toLowerCase(),
        text: compactText(elementSignalText(el2), 120, sanitize),
        href: sanitize ? maskUrl(href) : href
      });
      if (found.length >= maxItems) break;
    }
    return found;
  }
  var ROW_SIGNAL_SELECTOR = 'a[href], button, [role="button"], [data-href], [data-url], [data-download-url], [data-pdf-url], time, [datetime]';
  var ROW_LIKE_EXACT = /* @__PURE__ */ new Set([
    "card",
    "item",
    "record",
    "entry",
    "invoice",
    "bill",
    "facture",
    "transaction",
    "tile",
    "listitem",
    "panel",
    "line"
  ]);
  var ROW_LIKE_SUFFIX_RE = /-(item|card|record|entry|row|line|tile)$/i;
  function isRowLikeElement(el2) {
    if (!el2 || !el2.tagName) return false;
    if (el2.matches("tr, li, article, [role='row'], [role='listitem']")) return true;
    const cls = typeof el2.className === "string" ? el2.className : el2.getAttribute?.("class") || "";
    return cls.split(/\s+/).filter(Boolean).some(
      (token) => ROW_LIKE_EXACT.has(token.toLowerCase()) || ROW_LIKE_SUFFIX_RE.test(token)
    );
  }
  function repeatingAncestorsOf(node, maxDepth = 8) {
    const out = [];
    let el2 = node;
    for (let depth = 0; el2 && depth < maxDepth; depth++, el2 = el2.parentElement) {
      if (el2.nodeType !== 1 || el2 === document.body || el2 === document.documentElement) break;
      if (el2.closest?.("#tailride-teach-host")) break;
      const selector = stableRowSelectorFor(el2);
      if (!selector) continue;
      let count = 0;
      try {
        count = document.querySelectorAll(selector).length;
      } catch {
        continue;
      }
      if (count >= 2 && count <= 500) out.push(el2);
    }
    return out;
  }
  function rowGroupScore(row) {
    const text = elementSignalText(row);
    const hasAction = !!row.querySelector('a[href], button, [role="button"], [data-href], [data-url], [data-download-url], [data-pdf-url]');
    const hasDate = looksLikeDateSignal(text);
    const hasAmount = looksLikeAmountSignal(text);
    const semantic = isRowLikeElement(row);
    return (semantic ? 40 : 0) + (hasAction ? 35 : 0) + (hasDate ? 30 : 0) + (hasAmount ? 20 : 0);
  }
  function collectAiRowGroups() {
    const seeds = /* @__PURE__ */ new Set();
    document.querySelectorAll("tbody tr, tr, li, article, [role='row'], [role='listitem']").forEach((el2) => seeds.add(el2));
    document.querySelectorAll(ROW_SIGNAL_SELECTOR).forEach((sig) => {
      if (sig.closest?.("#tailride-teach-host")) return;
      repeatingAncestorsOf(sig).forEach((el2) => seeds.add(el2));
    });
    const rows = Array.from(seeds).filter((row) => {
      if (!row || row.closest?.("#tailride-teach-host")) return false;
      const text = elementSignalText(row);
      if (!text || text.length < 8) return false;
      if (row.matches("tr") && row.querySelector("th") && !row.querySelector("td")) return false;
      return row.querySelector('a[href], button, [role="button"], [data-href], [data-url], [data-download-url], [data-pdf-url]') || looksLikeDateSignal(text) || looksLikeAmountSignal(text);
    });
    const groups = /* @__PURE__ */ new Map();
    for (const row of rows) {
      const selector = stableRowSelectorFor(row);
      if (!selector) continue;
      let count = 0;
      try {
        count = document.querySelectorAll(selector).length;
      } catch {
        continue;
      }
      if (count < 2 || count > 500) continue;
      const existing = groups.get(selector);
      const score = rowGroupScore(row);
      if (!existing || score > existing.score) {
        groups.set(selector, { selector, row, count, score });
      }
    }
    return Array.from(groups.values()).sort((a, b) => b.score - a.score || b.count - a.count).slice(0, 10);
  }
  function buildAiDomSummary(sanitize = true, structureOnly = false) {
    const groups = collectAiRowGroups();
    const lines = [
      "TAILRIDE_AI_PAGE_SUMMARY",
      `payloadMode: ${sanitize ? "SANITIZED" : "RAW_UNSANITIZED"}`,
      "Prefer these candidate selectors when they match the HTML below and live DOM.",
      "Field selectors below are RELATIVE to one row and can be returned directly.",
      `Page title: ${compactText(document.title, 160, sanitize)}`,
      `URL: ${structureOnly ? window.location.origin : sanitize ? maskUrl(window.location.href) : window.location.href}`,
      ""
    ];
    groups.forEach((group, index) => {
      const sampleRows = Array.from(document.querySelectorAll(group.selector)).slice(0, 3);
      lines.push(`Candidate ${index + 1}`);
      lines.push(`rowSelector: ${group.selector}`);
      lines.push(`matchCount: ${group.count}`);
      const headers = tableHeadersFor(group.row, sanitize);
      if (headers.length) lines.push(`headers: ${headers.join(" | ")}`);
      sampleRows.forEach((row, sampleIndex) => {
        lines.push(`sampleRow${sampleIndex + 1}: ${compactText(elementSignalText(row), 360, sanitize)}`);
      });
      const first = sampleRows[0] || group.row;
      const dateCandidates = summarizeFieldCandidates(first, looksLikeDateSignal, "time, [datetime], td, th, span, div, p, small", 4, sanitize);
      const amountCandidates = summarizeFieldCandidates(first, looksLikeAmountSignal, "td, th, span, div, p, small, strong", 4, sanitize);
      const linkCandidates = summarizeLinkCandidates(first, 5, sanitize);
      if (dateCandidates.length) lines.push(`dateCandidates: ${JSON.stringify(dateCandidates)}`);
      if (amountCandidates.length) lines.push(`amountCandidates: ${JSON.stringify(amountCandidates)}`);
      if (linkCandidates.length) lines.push(`linkCandidates: ${JSON.stringify(linkCandidates)}`);
      lines.push("");
    });
    if (groups.length === 0) {
      lines.push("No repeated row groups were confidently detected locally; inspect HTML below.");
      lines.push("");
    }
    return lines.join("\n");
  }
  function serializeElementForAi(el2, sanitize) {
    if (sanitize) return sanitizeElementForAi(el2);
    return el2?.outerHTML || "";
  }
  function rowsContainerFor(group) {
    let el2 = group.row.parentElement;
    for (let depth = 0; el2 && depth < 5; depth++, el2 = el2.parentElement) {
      if (el2 === document.body || el2 === document.documentElement) break;
      try {
        if (el2.querySelectorAll(group.selector).length >= 2) return el2;
      } catch {
        break;
      }
    }
    return group.row.closest("table, ul, ol, section, article, main, div");
  }
  function serializePrunedDom(sanitize = true, structureOnly = false) {
    const candidates = /* @__PURE__ */ new Set();
    collectAiRowGroups().forEach((group) => {
      const container = rowsContainerFor(group);
      if (container) candidates.add(container);
    });
    document.querySelectorAll("table, ul, ol, [role='table'], [role='grid'], [role='list']").forEach((el2) => {
      const text = elementSignalText(el2);
      if (el2.querySelector("a, button, [role='button']") || looksLikeDateSignal(text) || looksLikeAmountSignal(text)) candidates.add(el2);
    });
    document.querySelectorAll('a[href$=".pdf"], a[href*="invoice"], a[href*="facture"], a[href*="download"]').forEach((a) => {
      const container = a.closest("table, ul, ol, section, div");
      if (container) candidates.add(container);
    });
    const unique = Array.from(candidates).filter(
      (el2) => !Array.from(candidates).some((other) => other !== el2 && other.contains(el2))
    );
    let html = [
      buildAiDomSummary(sanitize, structureOnly),
      sanitize ? "TAILRIDE_SANITIZED_HTML" : "TAILRIDE_RAW_UNSANITIZED_HTML",
      ...unique.slice(0, 8).map((el2) => serializeElementForAi(el2, sanitize))
    ].join("\n");
    const MAX = 12e4;
    if (html.length > MAX) html = html.slice(0, MAX);
    return html;
  }
  function applyAiPagination(pagination) {
    if (!pagination) return;
    if (pagination.itemsSelector) {
      const isMenu = pagination.mode === "menu" && !!pagination.openSelector;
      state.paginationType = isMenu ? "menu" : "items";
      state.openSelector = isMenu ? pagination.openSelector : "";
      state.itemsSelector = pagination.itemsSelector;
      state.nextSelector = "";
      return;
    }
    if (pagination.nextSelector) {
      state.nextSelector = pagination.nextSelector;
      state.itemsSelector = "";
      let isSelect = false;
      try {
        isSelect = document.querySelector(pagination.nextSelector)?.tagName === "SELECT";
      } catch {
        isSelect = false;
      }
      state.paginationType = isSelect ? "select" : "next";
    }
  }
  async function runAiAssist(automatic = false) {
    if (automatic && state.rowSelector) return;
    const structureOnly = automatic || globalThis.__tailrideRecipeRepair === true;
    const sanitize = structureOnly || await getAiSanitizeDomSetting();
    setStatus(t(sanitize ? "teach.status.aiAsking" : "teach.status.aiAskingRaw"));
    try {
      const response = await chrome.runtime.sendMessage({
        action: "aiFindInvoices",
        automatic,
        url: structureOnly ? window.location.origin : window.location.href,
        html: serializePrunedDom(sanitize, structureOnly)
      });
      if (response?.skipped || automatic && state.rowSelector) return;
      if (!response || response.error) {
        setStatus(t("teach.status.aiError", { error: response?.error || t("teach.status.aiNoResponse") }));
        return;
      }
      const recipe = response.recipe;
      if (recipe && recipe.rowSelector) {
        state.rowSelector = recipe.rowSelector || state.rowSelector;
        markListPage();
        state.dateSelector = recipe.dateSelector || state.dateSelector;
        state.priceSelector = recipe.priceSelector || state.priceSelector;
        state.linkSelector = recipe.linkSelector || state.linkSelector;
        state.idSelector = recipe.idSelector || state.idSelector;
        if (!globalThis.__tailrideRecipeRepair) {
          applyAiPagination(recipe.pagination);
          applyAiRowFilter(state, recipe.rowFilter);
          if (recipe.clickMode === "pointer") state.pointerClicks = true;
          if (recipe.downloadMode) state.downloadMode = recipe.downloadMode;
        }
        const n = renderHighlights();
        const filterNote = state.rowFilterSkipIfMatches || state.rowFilterSkipZeroPrice ? t("teach.status.aiFilterNote") : "";
        renderPanel();
        setStatus(tn("teach.status.aiProposed", n, { filterNote }));
      } else {
        setStatus(t("teach.status.aiNothing"));
      }
    } catch (err) {
      setStatus(t("teach.status.aiError", { error: err?.message || err }));
    }
  }
  async function saveRecipe(run) {
    const labelInput = shadow.getElementById("tr-label");
    const label = (labelInput?.value || state.label || "").trim();
    if (!label) {
      setStatus(t("teach.status.nameRequired"));
      return;
    }
    if (!state.rowSelector) {
      setStatus(t("teach.status.rowsRequired"));
      return;
    }
    const validationError = validateRecipeBeforeSave();
    if (validationError) {
      setStatus(validationError);
      return;
    }
    try {
      const invoicesUrl = state.entryUrl || state.startUrl || window.location.href;
      const matches = state.blueprintApplied && state.blueprint ? blueprintMatches(state.blueprint, invoicesUrl) : matchesForUrl(invoicesUrl);
      const blueprintRecipe = state.blueprintApplied && state.blueprint ? blueprintRecipeFields(state.blueprint) : void 0;
      const recipeExtras = buildTeachRecipeExtras(state, blueprintRecipe);
      const recipe = await saveCustomRecipe({
        label,
        invoices: invoicesUrl,
        faviconUrl: globalThis.__tailrideRecipeRepair ? void 0 : await detectFaviconUrl(),
        matches,
        rowSelector: state.rowSelector,
        dateSelector: state.dateSelector || void 0,
        priceSelector: state.priceSelector || void 0,
        linkSelector: state.linkSelector || void 0,
        // A recorded sequence IS the download mechanism; it supersedes the
        // single-click handling the flat link selector implies.
        downloadMode: state.rowActions.length ? "actions" : state.downloadMode,
        rowActions: state.rowActions.length ? state.rowActions : void 0,
        detailTab: state.rowActions.length && state.detailTab ? true : void 0,
        pagination: buildTeachPagination(state),
        steps: recipeExtras.steps,
        fields: recipeExtras.fields,
        rowFilter: buildTeachRowFilter(state),
        clickMode: recipeExtras.clickMode || (state.pointerClicks ? "pointer" : void 0),
        foreground: state.foreground || void 0,
        source: "teach"
      });
      setStatus(t("teach.status.saved"));
      if (run) {
        chrome.runtime.sendMessage({ action: "runCustomRecipe", id: recipe.id });
      }
      setTimeout(teardown, 800);
    } catch (err) {
      setStatus(t("teach.status.saveFailed", { error: err?.message || err }));
    }
  }
  function faviconCandidates() {
    const urls = [];
    const selectors = [
      'link[rel="icon"][href]',
      'link[rel="shortcut icon"][href]',
      'link[rel~="icon"][href]',
      'link[rel="apple-touch-icon"][href]',
      'link[rel="mask-icon"][href]'
    ];
    for (const selector of selectors) {
      document.querySelectorAll(selector).forEach((el2) => {
        const href = el2?.getAttribute?.("href");
        if (!href) return;
        try {
          urls.push(new URL(href, window.location.href).href);
        } catch {
        }
      });
    }
    try {
      urls.push(new URL("/favicon.ico", window.location.origin).href);
    } catch {
    }
    urls.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(window.location.hostname)}&sz=64`);
    return Array.from(new Set(urls));
  }
  async function inlineFavicon(url) {
    try {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob.size || blob.size > 8e4 || !/^image\//.test(blob.type || "")) return null;
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  }
  async function detectFaviconUrl() {
    const candidates = faviconCandidates();
    let remoteFallback = null;
    try {
      const response = await chrome.runtime.sendMessage({
        action: "resolveCustomPortalFavicon",
        candidates
      });
      if (response?.faviconUrl?.startsWith?.("data:image/")) return response.faviconUrl;
      remoteFallback = response?.faviconUrl || null;
    } catch {
    }
    for (const url of candidates) {
      const dataUrl = await inlineFavicon(url);
      if (dataUrl) return dataUrl;
    }
    return remoteFallback || candidates[0];
  }
  function setStatus(msg) {
    const s = shadow?.getElementById("tr-status");
    if (s) s.textContent = msg;
  }
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === "class") {
        node.className = value;
      } else if (key === "text") {
        node.textContent = value;
      } else if (key === "style" && typeof value === "object") {
        Object.assign(node.style, value);
      } else if (key === "dataset" && typeof value === "object") {
        Object.assign(node.dataset, value);
      } else if (key in node) {
        node[key] = value;
      } else {
        node.setAttribute(key, String(value));
      }
    }
    for (const child of children) {
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }
  function createStepRow(step, label, value) {
    const done = !!value;
    const active = state.pickTarget === step;
    const color = STEP_COLORS[step] || "#3f2312";
    const pick = el("button", {
      class: `tr-pick ${active ? "active" : ""}`,
      dataset: { pick: step },
      style: active ? { background: color, borderColor: color } : {}
    }, [
      el("span", { class: "tr-dot", style: { background: color } }),
      `${done ? "\u2713" : "\u25CE"} ${label}`
    ]);
    const row = el("div", {
      class: `tr-step ${done ? "done" : ""}`,
      style: { borderLeft: `3px solid ${color}` }
    }, [
      pick,
      el("code", { class: "tr-sel", text: value || "\u2014" })
    ]);
    if (done) {
      row.append(el("button", {
        class: "tr-clear",
        dataset: { clear: step },
        title: t("teach.clearStep", { step: label }),
        text: t("teach.clear")
      }));
    }
    return row;
  }
  function createPaginationStep() {
    const type = state.paginationType || "next";
    const usesItems = type === "items" || type === "menu";
    const value = usesItems ? state.itemsSelector : state.nextSelector;
    const pickLabel = t(`teach.pagination.pick.${type}`);
    const hint = t(`teach.pagination.hint.${type}`);
    const select = el("select", { id: "tr-pag-type", class: "tr-pag-type" });
    for (const option of ["next", "select", "items", "menu"]) {
      select.append(el("option", {
        value: option,
        selected: type === option,
        text: t(`teach.pagination.type.${option}`)
      }));
    }
    const children = [
      el("div", { class: "tr-pag-head" }, [
        el("span", { text: t("teach.pagination.title") }),
        select
      ])
    ];
    if (type === "menu") {
      children.push(createStepRow("menuopen", t("teach.pagination.pick.menuOpen"), state.openSelector));
    }
    children.push(
      createStepRow("next", pickLabel, value),
      el("small", { class: "tr-pag-hint", text: hint })
    );
    return el("div", { class: "tr-pag" }, children);
  }
  function createAdvancedSection() {
    const body = el("div", { class: "tr-adv-body" }, [
      createStepRow("id", t("teach.step.id"), state.idSelector),
      el("small", { class: "tr-pag-hint", text: t("teach.step.idHint") }),
      createStepRow("filter", t("teach.step.filter"), state.rowFilterSelector),
      el("input", {
        id: "tr-skip-words",
        type: "text",
        class: "tr-adv-input",
        value: state.rowFilterSkipIfMatches,
        placeholder: t("teach.step.skipPlaceholder")
      }),
      el("small", { class: "tr-pag-hint", text: t("teach.step.skipHint") }),
      el("label", { class: "tr-check" }, [
        el("input", { id: "tr-skip-zero", type: "checkbox", checked: state.rowFilterSkipZeroPrice }),
        t("teach.step.skipZero")
      ]),
      el("label", { class: "tr-check", title: t("teach.step.pointerClicksTitle") }, [
        el("input", { id: "tr-pointer-clicks", type: "checkbox", checked: state.pointerClicks }),
        t("teach.step.pointerClicks")
      ])
    ]);
    return el("details", { class: "tr-adv", open: hasAdvancedSettings() }, [
      el("summary", { text: t("teach.step.more") }),
      body
    ]);
  }
  function createSequenceSection() {
    const hasSteps = state.rowActions.length > 0;
    const children = [
      el("div", { class: "tr-pag-head" }, [
        el("span", { text: t("teach.sequence.title") }),
        el("button", {
          id: "tr-record",
          class: `tr-record ${state.recording ? "recording" : ""}`,
          text: state.recording ? t("teach.sequence.stop") : t(hasSteps ? "teach.sequence.reRecord" : "teach.sequence.record")
        })
      ])
    ];
    if (state.recording) {
      children.push(el("small", {
        class: "tr-pag-hint tr-recording-hint",
        text: t("teach.sequence.recordingHint")
      }));
    } else if (!hasSteps) {
      children.push(el("small", {
        class: "tr-pag-hint",
        text: t("teach.sequence.hint")
      }));
    }
    if (hasSteps) {
      const list = el("ol", { class: "tr-seq" });
      state.rowActions.forEach((action, index) => {
        list.append(el("li", { class: "tr-seq-item" }, [
          el("span", { class: "tr-seq-text", title: action.selector || "", text: describeRecordedAction(action, t) }),
          el("button", { class: "tr-seq-del", dataset: { seqDel: String(index) }, title: t("teach.sequence.removeStep"), text: "\u2715" })
        ]));
      });
      children.push(list);
      if (state.detailTab) {
        children.push(el("small", {
          class: "tr-pag-hint",
          text: t("teach.sequence.detailTab")
        }));
      } else if (sequenceRepeatsSameRow(state.rowActions, state.detailTab)) {
        children.push(el("small", {
          class: "tr-pag-hint tr-seq-warn",
          text: t("teach.sequence.sameRowWarning")
        }));
      }
    }
    return el("div", { class: "tr-seq-wrap" }, children);
  }
  function createBlueprintSection() {
    const blueprint = state.blueprint;
    if (!blueprint) return null;
    if (!state.blueprintApplied) {
      return el("div", { class: "tr-bp" }, [
        el("div", { class: "tr-bp-title", text: t("teach.blueprint.detected", { portal: blueprintLabel(blueprint) }) }),
        el("small", { class: "tr-pag-hint", text: blueprintText(blueprint, "note") }),
        el("button", { id: "tr-bp-apply", class: "tr-bp-apply", text: t("teach.blueprint.apply") })
      ]);
    }
    const children = [
      el("div", { class: "tr-bp-title", text: t("teach.blueprint.applied", { portal: blueprintLabel(blueprint) }) })
    ];
    if (blueprint.editableEntryUrl) {
      children.push(
        el("label", { class: "tr-bp-label", text: t("teach.blueprint.entryUrlLabel") }),
        el("input", {
          id: "tr-entry-url",
          type: "text",
          class: `tr-adv-input ${state.entryUrlNeedsAttention ? "tr-input-warn" : ""}`,
          value: state.entryUrl,
          placeholder: t("teach.blueprint.entryUrlPlaceholder")
        }),
        el("small", {
          class: `tr-pag-hint ${state.entryUrlNeedsAttention ? "tr-seq-warn" : ""}`,
          text: blueprintText(blueprint, "entryUrlHint")
        })
      );
    }
    children.push(el("button", { id: "tr-bp-clear", class: "tr-clear", text: t("teach.blueprint.manual") }));
    return el("div", { class: "tr-bp" }, children);
  }
  function blueprintText(blueprint, field) {
    const key = `teach.blueprint.${field}.${blueprint.id.replace(/-portal$/, "")}`;
    const translated = t(key);
    return translated === key ? blueprint[field] : translated;
  }
  function blueprintLabel(blueprint) {
    return blueprintText(blueprint, "label");
  }
  function hasAdvancedSettings() {
    return !!(state.idSelector || state.rowFilterSelector || state.rowFilterSkipIfMatches || state.rowFilterSkipZeroPrice || state.pointerClicks);
  }
  function markListPage() {
    state.startUrl = window.location.href;
  }
  function defaultPortalName() {
    try {
      return new URL(state.startUrl || window.location.href).hostname.replace(/^www\./, "");
    } catch {
      return t("teach.defaultName");
    }
  }
  function promptForPortalName(input) {
    const next = window.prompt(t("teach.namePrompt"), state.label || input?.value || defaultPortalName());
    if (!next) return;
    state.label = next.trim();
    if (input) input.value = state.label;
  }
  function maybePromptWhenFocusIsTrapped(input) {
    setTimeout(() => {
      if (!shadow || !input) return;
      if (shadow.activeElement !== input) {
        promptForPortalName(input);
      }
    }, 80);
  }
  function clampPanelPosition(left, top) {
    if (!panel) return { left, top };
    const rect = panel.getBoundingClientRect();
    const margin = 8;
    return {
      left: Math.max(margin, Math.min(left, window.innerWidth - rect.width - margin)),
      top: Math.max(margin, Math.min(top, window.innerHeight - rect.height - margin))
    };
  }
  function setPanelPosition(left, top) {
    const pos = clampPanelPosition(left, top);
    panel.style.left = `${pos.left}px`;
    panel.style.top = `${pos.top}px`;
    panel.style.right = "auto";
    panel.style.bottom = "auto";
  }
  function onPanelDragMove(event) {
    if (!panelDrag) return;
    event.preventDefault();
    setPanelPosition(event.clientX - panelDrag.offsetX, event.clientY - panelDrag.offsetY);
  }
  function onPanelDragEnd() {
    panelDrag = null;
    document.removeEventListener("mousemove", onPanelDragMove, true);
    document.removeEventListener("mouseup", onPanelDragEnd, true);
  }
  function enablePanelDrag() {
    const header = shadow?.getElementById("tr-drag-handle");
    if (!header || !panel) return;
    header.addEventListener("mousedown", (event) => {
      const target = event.target;
      if (target?.closest?.("button")) return;
      const rect = panel.getBoundingClientRect();
      panelDrag = {
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top
      };
      event.preventDefault();
      document.addEventListener("mousemove", onPanelDragMove, true);
      document.addEventListener("mouseup", onPanelDragEnd, true);
    });
  }
  function stopOverlayEventPropagation(event) {
    event.stopPropagation();
  }
  function preservePageFocusOnButtons() {
    if (!shadow) return;
    shadow.addEventListener("mousedown", (event) => {
      const target = event.target;
      if (typeof target?.closest !== "function") return;
      if (target.closest("input, select, textarea, label, summary")) return;
      if (target.closest("button")) event.preventDefault();
    }, true);
  }
  function isolateOverlayEvents() {
    if (!shadow) return;
    const events = [
      "click",
      "dblclick",
      "mousedown",
      "mouseup",
      "pointerdown",
      "pointerup",
      "touchstart",
      "touchmove",
      "touchend",
      "submit"
    ];
    for (const eventName of events) {
      shadow.addEventListener(eventName, stopOverlayEventPropagation, false);
    }
  }
  function renderPanel() {
    const repairing = Boolean(globalThis.__tailrideRecipeRepair);
    const matched = state.rowSelector ? safeCount(state.rowSelector) : 0;
    const matchedEl = el("div", { class: "tr-matched" });
    if (state.rowSelector) {
      const [before = "", after = ""] = tn("teach.matched", matched, { count: "\0" }).split("\0");
      matchedEl.append(before, el("b", { text: String(matched) }), after);
    }
    panel.replaceChildren(
      el("div", { class: "tr-header", id: "tr-drag-handle", title: t("teach.drag") }, [
        el("strong", { text: t(repairing ? "teach.repairTitle" : "teach.title") }),
        el("button", { id: "tr-close", title: t("teach.cancel"), text: "\u2715" })
      ]),
      state.blueprintApplied ? createBlueprintSection() : el("p", { class: "tr-hint", text: t(repairing ? "teach.repairIntro" : "teach.intro") }),
      ...state.blueprintApplied ? [] : [
        repairing ? null : createBlueprintSection(),
        createStepRow("row", t("teach.step.row"), state.rowSelector),
        createStepRow("date", t("teach.step.date"), state.dateSelector),
        createStepRow("price", t("teach.step.price"), state.priceSelector),
        createStepRow("link", t("teach.step.link"), state.linkSelector),
        repairing ? createStepRow("id", t("teach.step.id"), state.idSelector) : createSequenceSection(),
        repairing ? null : createPaginationStep(),
        repairing ? null : createAdvancedSection()
      ].filter(Boolean),
      matchedEl,
      el("input", {
        id: "tr-label",
        type: "text",
        value: state.label,
        placeholder: t("teach.namePlaceholder")
      }),
      el("label", { class: "tr-check", title: t("teach.foregroundTitle") }, [
        el("input", { id: "tr-foreground", type: "checkbox", checked: state.foreground }),
        t("teach.foreground")
      ]),
      el("div", { class: "tr-actions" }, [
        el("button", { id: "tr-ai", class: "tr-secondary", text: t("teach.findWithAi") }),
        el("button", { id: "tr-save", class: "tr-secondary", text: t("teach.save") }),
        el("button", { id: "tr-saverun", class: "tr-primary", text: t("teach.saveAndRun") })
      ]),
      el("div", { id: "tr-status", class: "tr-status" })
    );
    panel.querySelectorAll("[data-pick]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.pickTarget = btn.getAttribute("data-pick");
        if (!["row", "next", "menuopen"].includes(state.pickTarget) && !state.rowSelector) {
          setStatus(t("teach.status.pickRowsFirst"));
          state.pickTarget = null;
          return;
        }
        setStatus(state.pickTarget === "next" && state.paginationType === "menu" ? t("teach.status.openMenu") : t("teach.status.clickElement"));
        renderPanel();
      });
    });
    panel.querySelectorAll("[data-clear]").forEach((btn) => {
      btn.addEventListener("click", () => {
        clearTeachStep(state, btn.getAttribute("data-clear"));
        renderHighlights();
        setStatus(t("teach.status.selectionCleared"));
        renderPanel();
      });
    });
    const pagTypeEl = shadow.getElementById("tr-pag-type");
    if (pagTypeEl) {
      pagTypeEl.addEventListener("change", () => {
        state.paginationType = pagTypeEl.value;
        state.nextSelector = "";
        state.itemsSelector = "";
        state.openSelector = "";
        state.pickTarget = null;
        renderHighlights();
        setStatus(t("teach.status.paginationChanged"));
        renderPanel();
      });
    }
    shadow.getElementById("tr-bp-apply")?.addEventListener("click", applyBlueprint);
    shadow.getElementById("tr-bp-clear")?.addEventListener("click", () => {
      state.blueprintApplied = false;
      state.rowSelector = "";
      state.entryUrl = "";
      state.entryUrlNeedsAttention = false;
      renderHighlights();
      setStatus(t("teach.status.manualSetup"));
      renderPanel();
    });
    const entryUrlInput = shadow.getElementById("tr-entry-url");
    entryUrlInput?.addEventListener("input", () => {
      state.entryUrl = entryUrlInput.value.trim();
      state.entryUrlNeedsAttention = false;
    });
    shadow.getElementById("tr-close").addEventListener("click", teardown);
    shadow.getElementById("tr-ai").addEventListener("click", (event) => {
      if (!repairing || event.isTrusted) void runAiAssist();
    });
    shadow.getElementById("tr-save").addEventListener("click", (event) => {
      if (!repairing || event.isTrusted) void saveRecipe(false);
    });
    shadow.getElementById("tr-saverun").addEventListener("click", (event) => {
      if (!repairing || event.isTrusted) void saveRecipe(true);
    });
    const foregroundInput = shadow.getElementById("tr-foreground");
    foregroundInput.addEventListener("change", () => {
      state.foreground = foregroundInput.checked;
    });
    const skipWordsInput = shadow.getElementById("tr-skip-words");
    skipWordsInput?.addEventListener("input", () => {
      state.rowFilterSkipIfMatches = skipWordsInput.value;
    });
    const skipZeroInput = shadow.getElementById("tr-skip-zero");
    skipZeroInput?.addEventListener("change", () => {
      state.rowFilterSkipZeroPrice = skipZeroInput.checked;
    });
    const pointerClicksInput = shadow.getElementById("tr-pointer-clicks");
    pointerClicksInput?.addEventListener("change", () => {
      state.pointerClicks = pointerClicksInput.checked;
    });
    shadow.getElementById("tr-record")?.addEventListener("click", () => {
      if (state.recording) stopRecording();
      else startRecording();
    });
    panel.querySelectorAll("[data-seq-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.rowActions = removeRecordedAction(state.rowActions, Number(btn.getAttribute("data-seq-del")));
        if (state.rowActions.length === 0) state.detailTab = false;
        void persistRecordingSession();
        renderPanel();
      });
    });
    const labelInput = shadow.getElementById("tr-label");
    labelInput.addEventListener("input", () => {
      state.label = labelInput.value;
    });
    labelInput.addEventListener("click", () => maybePromptWhenFocusIsTrapped(labelInput));
    enablePanelDrag();
  }
  function safeCount(sel) {
    try {
      return document.querySelectorAll(sel).length;
    } catch {
      return 0;
    }
  }
  function validateRecipeBeforeSave() {
    if (state.recording) {
      return t("teach.validate.stopRecording");
    }
    if (state.blueprintApplied) {
      const url = state.entryUrl.trim();
      if (!/^https?:\/\//i.test(url)) {
        return t("teach.validate.entryUrl");
      }
      return "";
    }
    if (state.rowActions.length && state.detailTab && !state.linkSelector) {
      return t("teach.validate.detailLink");
    }
    if (sequenceRepeatsSameRow(state.rowActions, state.detailTab)) {
      return t("teach.validate.sameRow");
    }
    let rows = [];
    try {
      rows = Array.from(document.querySelectorAll(state.rowSelector));
    } catch {
      return t("teach.validate.rowSelectorInvalid");
    }
    if (rows.length === 0) return t("teach.validate.rowSelectorNoMatch");
    for (const [selector, field] of [
      [state.dateSelector, t("teach.field.date")],
      [state.priceSelector, t("teach.field.amount")],
      [state.linkSelector, t("teach.field.link")]
    ]) {
      if (!selector) continue;
      try {
        const found = rows.some((row) => !selector || row.querySelector(selector));
        if (!found) return t("teach.validate.selectorNoMatch", { field });
      } catch {
        return t("teach.validate.selectorInvalid", { field });
      }
    }
    if (state.downloadMode === "href" && state.linkSelector) {
      const hasHref = rows.some((row) => {
        const el2 = row.querySelector(state.linkSelector);
        const anchor = el2?.tagName === "A" ? el2 : el2?.closest?.("a");
        return !!anchor?.getAttribute("href");
      });
      if (!hasHref) {
        state.downloadMode = "newtab";
        return "";
      }
    }
    return "";
  }
  function teardown() {
    recordingNavigationTracker?.cancel();
    recordingNavigationTracker = null;
    recordingReturnTransportClickIndex = -1;
    document.removeEventListener("mousemove", onMouseMove, true);
    document.removeEventListener("click", onClickCapture, true);
    window.removeEventListener("popstate", onRecordingHistoryNavigation);
    stopObservingRecordingClicks?.();
    stopObservingRecordingClicks = null;
    if (state.recording) void clearRecordingSession();
    onPanelDragEnd();
    stopBoxTracking();
    clearMatchBoxes();
    if (hostEl && hostEl.parentNode) hostEl.parentNode.removeChild(hostEl);
    hostEl = null;
    shadow = null;
    panel = null;
    window.__tailrideTeachActive = false;
  }
  function attachShadowCss(cssText) {
    if (shadow && typeof CSSStyleSheet !== "undefined" && "adoptedStyleSheets" in shadow) {
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(cssText);
        shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
        return;
      } catch {
      }
    }
    const style = document.createElement("style");
    style.textContent = cssText;
    shadow.appendChild(style);
  }
  async function findInvoiceFieldsWhenReady(options) {
    for (let tries = 0; tries < 60 && hostEl?.isConnected; tries++) {
      if (window.location.origin === options.origin && (!options.repairEntry || window.location.href === options.repairEntry)) {
        try {
          const signedIn = !options.signedInSelector || document.querySelector(options.signedInSelector);
          if (options.emptySelector && document.querySelector(options.emptySelector)) return;
          const invoiceLinks = document.querySelector(
            'a[href$=".pdf" i], a[href*="invoice" i][download], a[href*="receipt" i][download]'
          );
          if (signedIn && invoiceLinks && !document.querySelector('input[type="password"]')) {
            await runAiAssist(true);
            return;
          }
        } catch {
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  async function init() {
    if (window.__tailrideTeachActive) return;
    window.__tailrideTeachActive = true;
    await initI18n();
    state.startUrl = window.location.href;
    hostEl = document.createElement("div");
    hostEl.id = "tailride-teach-host";
    hostEl.style.cssText = "all: initial;";
    shadow = hostEl.attachShadow({ mode: "open" });
    isolateOverlayEvents();
    preservePageFocusOnButtons();
    attachShadowCss(`
        :host { all: initial; }
        #tr-panel {
            position: fixed; bottom: 16px; right: 16px; width: 320px;
            z-index: 2147483647;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            background: #fbfbf8; color: #3f2312;
            border: 1px solid #e6d1c0; border-radius: 12px;
            box-shadow: 0 10px 30px rgba(0,0,0,0.25);
            padding: 14px; font-size: 13px;
        }
        .tr-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin: -6px -6px 6px -6px;
            padding: 6px;
            border-radius: 8px;
            cursor: move;
            user-select: none;
        }
        .tr-header:hover { background: rgba(63, 35, 18, 0.06); }
        #tr-close { background: none; border: none; cursor: pointer; font-size: 16px; color: #3f2312; }
        .tr-hint { color: #8a6f5c; margin: 0 0 10px; font-size: 12px; }
        .tr-step { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; padding-left: 6px; border-radius: 0 6px 6px 0; }
        .tr-pick { flex-shrink: 0; width: 150px; text-align: left; background: white; border: 1px solid #e6d1c0;
                   border-radius: 6px; padding: 6px 8px; cursor: pointer; color: #3f2312; }
        .tr-pick.active { color: #ffffff; }
        .tr-dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; vertical-align: middle; box-shadow: 0 0 0 1px rgba(255,255,255,0.6) inset; }
        .tr-pick.active .tr-dot { box-shadow: 0 0 0 1px rgba(255,255,255,0.9) inset; background: #fff !important; }
        .tr-sel { flex: 1; font-size: 10px; color: #8a6f5c; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .tr-pag { border-top: 1px dashed #e6d1c0; margin-top: 6px; padding-top: 8px; }
        .tr-pag-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
        .tr-pag-head span { font-size: 12px; font-weight: 600; }
        .tr-pag-type { font: inherit; font-size: 12px; padding: 4px 6px; border: 1px solid #e6d1c0; border-radius: 6px; background: white; color: #3f2312; }
        .tr-pag-hint { display: block; color: #8a6f5c; font-size: 11px; margin-top: 4px; }
        .tr-clear { flex-shrink: 0; border: 1px solid #e6d1c0; background: white; color: #8a6f5c;
                    border-radius: 6px; padding: 4px 6px; cursor: pointer; font-size: 11px; }
        .tr-clear:hover { color: #3f2312; }
        .tr-matched { font-size: 12px; margin: 6px 0; }
        #tr-label { width: 100%; box-sizing: border-box; padding: 8px; margin: 6px 0;
                    border: 1px solid #e6d1c0; border-radius: 6px; }
        .tr-check { display: flex; align-items: center; gap: 6px; margin: 0 0 8px;
                    font-size: 11px; color: #8a6f5c; cursor: pointer; }
        .tr-check input { margin: 0; cursor: pointer; }
        .tr-seq-wrap { border-top: 1px dashed #e6d1c0; margin-top: 6px; padding-top: 8px; }
        .tr-record { font: inherit; font-size: 12px; padding: 4px 10px; cursor: pointer;
                     border: 1px solid #e6d1c0; border-radius: 6px; background: white; color: #3f2312; }
        .tr-record.recording { background: #c92a2a; border-color: #c92a2a; color: #fff; }
        .tr-recording-hint { color: #c92a2a !important; }
        .tr-seq-warn { color: #c92a2a !important; }
        .tr-bp { border: 1px solid #11998e; background: #f0fbf9; border-radius: 8px;
                 padding: 8px; margin-bottom: 8px; }
        .tr-bp-title { font-size: 12px; font-weight: 600; color: #0b7285; margin-bottom: 4px; }
        .tr-bp-label { display: block; font-size: 11px; color: #8a6f5c; margin-top: 6px; }
        .tr-bp-apply { width: 100%; margin-top: 6px; padding: 7px; cursor: pointer; font-size: 12px;
                       border: none; border-radius: 6px; background: #11998e; color: #fff; }
        .tr-input-warn { border-color: #c92a2a !important; }
        .tr-seq { margin: 6px 0 0; padding-left: 18px; }
        .tr-seq-item { display: flex; align-items: center; gap: 6px; margin-bottom: 3px; }
        .tr-seq-text { flex: 1; font-size: 11px; color: #8a6f5c;
                       overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .tr-seq-del { flex-shrink: 0; border: none; background: none; cursor: pointer;
                      color: #8a6f5c; font-size: 11px; padding: 0 2px; }
        .tr-seq-del:hover { color: #c92a2a; }
        .tr-adv { border-top: 1px dashed #e6d1c0; margin-top: 6px; padding-top: 6px; }
        .tr-adv > summary { font-size: 12px; font-weight: 600; color: #3f2312;
                            cursor: pointer; list-style: none; padding: 2px 0; }
        .tr-adv > summary::-webkit-details-marker { display: none; }
        .tr-adv > summary::before { content: "\u25B8 "; color: #8a6f5c; }
        .tr-adv[open] > summary::before { content: "\u25BE "; }
        .tr-adv-body { padding-top: 6px; }
        .tr-adv-input { width: 100%; box-sizing: border-box; padding: 6px 8px; margin: 4px 0 0;
                        font: inherit; font-size: 12px; border: 1px solid #e6d1c0; border-radius: 6px; }
        .tr-actions { display: flex; gap: 6px; flex-wrap: wrap; }
        .tr-actions button { flex: 1; border-radius: 6px; padding: 8px; cursor: pointer; font-size: 12px; border: 1px solid #e6d1c0; }
        .tr-primary { background: #3f2312; color: #f6eee8; border: none; }
        .tr-secondary { background: white; color: #3f2312; }
        .tr-status { margin-top: 8px; font-size: 12px; color: #11998e; min-height: 16px; }
    `);
    panel = document.createElement("div");
    panel.id = "tr-panel";
    shadow.appendChild(panel);
    hoverBox = makeBox("#667eea", true);
    hoverBox.style.display = "none";
    document.body.appendChild(hostEl);
    document.addEventListener("mousemove", onMouseMove, true);
    document.addEventListener("click", onClickCapture, true);
    stopObservingRecordingClicks = observeRecordingClicks(document, onRecordClick);
    recordingNavigationTracker = createRecordingNavigationTracker({
      readUrl: () => stripHash(window.location.href),
      onNavigate: reconcileSameDocumentNavigation
    });
    window.addEventListener("popstate", onRecordingHistoryNavigation);
    const repair = globalThis.__tailrideRecipeRepair;
    state.blueprint = repair ? null : detectBlueprint();
    renderPanel();
    const ai = globalThis.__tailrideRecipeAi;
    if (ai?.auto) void findInvoiceFieldsWhenReady(ai);
    restoreRecordingSession().then((resumed) => {
      if (!resumed) return;
      renderHighlights();
      setStatus(state.detailTab ? t("teach.status.stillOnInvoicePageResume") : t("teach.status.stillRecordingResume"));
      renderPanel();
    }).catch(() => {
    });
  }
  void init();
})();
