(() => {
  // src/shared/suppliers/canvacom_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-canva-bridge-ready";
    const REQUEST_EVENT = "tailride:canva:request";
    const RESPONSE_EVENT = "tailride:canva:response";
    const root = document.documentElement;
    if (!root || root.getAttribute(READY_ATTR) === "1") return;
    root.setAttribute(READY_ATTR, "1");
    document.addEventListener(REQUEST_EVENT, (event) => {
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
      if (location.origin !== "https://www.canva.com" || !/^\/settings\/purchase-history\/?$/.test(location.pathname)) {
        respond({ error: "not_purchase_history" });
        return;
      }
      let brand;
      try {
        const base = window.bootstrap && window.bootstrap.base;
        brand = base && base.a && base.a.D || base && base.b && base.b.D && base.b.D.e;
      } catch (e) {
        brand = void 0;
      }
      if (typeof brand === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(brand)) respond({ brand });
      else respond({ error: "no_brand" });
    });
  })();
})();
