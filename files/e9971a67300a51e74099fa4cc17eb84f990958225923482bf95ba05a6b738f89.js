(() => {
  // src/shared/suppliers/amazonads_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-amazonads-bridge-ready";
    const REQUEST_EVENT = "tailride:amazonads:request";
    const RESPONSE_EVENT = "tailride:amazonads:response";
    const root = document.documentElement;
    if (!root || root.getAttribute(READY_ATTR) === "1") return;
    root.setAttribute(READY_ATTR, "1");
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
        const account = typeof window.getAccountInfo === "function" ? await window.getAccountInfo() : null;
        respond({
          csrf: window.__AAC_FIT_CSRF_TOKEN__ || null,
          account: account ? {
            globalAccountId: account.globalAccountId || null,
            currentEntityId: account.currentEntityId || null,
            currentMarketplaceId: account.currentMarketplaceId || null,
            currentMarketplace: account.currentMarketplace || null
          } : null
        });
      } catch (e) {
        respond({ error: String(e && e.message || e) });
      }
    });
  })();
})();
