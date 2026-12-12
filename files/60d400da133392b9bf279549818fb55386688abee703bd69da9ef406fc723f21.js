(() => {
  // src/shared/suppliers/cloudflarecom_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-cloudflarecom-bridge-ready";
    const REQUEST_EVENT = "tailride:cloudflarecom:request";
    const RESPONSE_EVENT = "tailride:cloudflarecom:response";
    const ACCOUNT_ID = /^[0-9a-f]{32}$/i;
    const DOCUMENT_ID = /^[\w-]{1,100}$/;
    const root = document.documentElement;
    if (!root || root.getAttribute(READY_ATTR) === "1") return;
    root.setAttribute(READY_ATTR, "1");
    const token = () => window.bootstrap && window.bootstrap.atok || "";
    const call = (path, accept) => fetch(path, {
      credentials: "include",
      headers: { Accept: accept, "x-atok": token(), "x-cross-site-security": "dash" }
    });
    const toBase64 = (buffer) => {
      const bytes = new Uint8Array(buffer);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 32768) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
      }
      return btoa(binary);
    };
    const history = async ({ accountId, page }) => {
      const number = Math.max(1, Math.floor(Number(page)) || 1);
      const response = await call(`/api/v4/accounts/${accountId}/billing/history?page=${number}&per_page=50`, "application/json");
      const body = await response.json().catch(() => null);
      return {
        status: response.status,
        items: Array.isArray(body && body.result) ? body.result : [],
        info: body && body.result_info || null,
        errorCode: body && body.errors && body.errors[0] && body.errors[0].code || null
      };
    };
    const pdf = async ({ accountId, documentId }) => {
      if (!DOCUMENT_ID.test(String(documentId || ""))) return { error: "bad_document_id" };
      const response = await call(`/api/v4/accounts/${accountId}/billing/receipts/${documentId}/pdf?doctype=invoice&isLegacy=false`, "application/pdf");
      if (!response.ok) return { status: response.status };
      return { status: response.status, base64: toBase64(await response.arrayBuffer()) };
    };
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
        if (request.kind === "ready") return respond({ ready: Boolean(token()) });
        if (!ACCOUNT_ID.test(String(request.accountId || ""))) return respond({ error: "bad_account_id" });
        if (request.kind === "history") return respond(await history(request));
        if (request.kind === "pdf") return respond(await pdf(request));
        respond({ error: "unknown_request" });
      } catch (e) {
        respond({ error: String(e && e.message || e) });
      }
    });
  })();
})();
