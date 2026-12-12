(() => {
  // src/shared/suppliers/stripecom_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-stripe-bridge-ready";
    const REQUEST_EVENT = "tailride:stripe:request";
    const RESPONSE_EVENT = "tailride:stripe:response";
    const ORIGIN = "https://dashboard.stripe.com";
    const root = document.documentElement;
    if (!root || root.getAttribute(READY_ATTR) === "1") return;
    root.setAttribute(READY_ATTR, "1");
    function session() {
      const preloaded = window.PRELOADED || {};
      return {
        merchantId: preloaded.merchant && preloaded.merchant.id || null,
        csrfToken: preloaded.csrf_token || null,
        sessionApiKey: preloaded.session_api_key || null
      };
    }
    function apiHeaders(s) {
      return {
        accept: "application/json",
        "stripe-livemode": "true",
        "stripe-account": s.merchantId,
        authorization: "Bearer " + s.sessionApiKey,
        "x-stripe-csrf-token": s.csrfToken,
        "x-requested-with": "XMLHttpRequest"
      };
    }
    async function fetchJson(url, headers, timeoutMs) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await window.fetch(url, { credentials: "include", headers, signal: controller.signal });
        const text = await response.text();
        let json = null;
        try {
          json = JSON.parse(text);
        } catch (e) {
          json = null;
        }
        return { status: response.status, json, text: json ? null : text.slice(0, 300) };
      } finally {
        clearTimeout(timer);
      }
    }
    async function answer(request) {
      const s = session();
      if (request.kind === "invoices") {
        if (!s.merchantId || !s.sessionApiKey) return { error: "no_session" };
        let url = ORIGIN + "/v1/invoices?expand%5B%5D=data.customer&include_only%5B%5D=data.id%2Chas_more%2Cdata.total%2Cdata.currency%2Cdata.created%2Cdata.number%2Cdata.secret%2Cdata.status&limit=100";
        if (request.startingAfter) url += "&starting_after=" + encodeURIComponent(request.startingAfter);
        return fetchJson(url, apiHeaders(s), 3e4);
      }
      if (request.kind === "pdfUrl") {
        if (!s.merchantId || !s.sessionApiKey || !/^[\w-]+$/.test(String(request.secret || ""))) return { error: "bad_request" };
        return fetchJson(ORIGIN + "/invoice/" + s.merchantId + "/" + request.secret + "/pdf_file_url", apiHeaders(s), 2e4);
      }
      return s;
    }
    document.addEventListener(REQUEST_EVENT, async (event) => {
      let request;
      try {
        request = JSON.parse(event.detail);
      } catch (e) {
        return;
      }
      if (!request || !request.requestId) return;
      const respond = (payload) => document.dispatchEvent(new CustomEvent(RESPONSE_EVENT, {
        detail: JSON.stringify(Object.assign({ requestId: request.requestId }, payload))
      }));
      try {
        respond(await answer(request));
      } catch (e) {
        respond({ error: String(e && (e.name === "AbortError" ? "timeout" : e.message) || e) });
      }
    });
  })();
})();
