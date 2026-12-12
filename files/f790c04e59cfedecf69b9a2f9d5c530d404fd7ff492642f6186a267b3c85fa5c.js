(() => {
  // src/shared/suppliers/openaiads_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-openaiads-bridge-ready";
    const REQUEST_EVENT = "tailride:openaiads:request";
    const RESPONSE_EVENT = "tailride:openaiads:response";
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
      const context = window.__reactRouterContext;
      const token = context && context.state && context.state.loaderData && context.state.loaderData.root && context.state.loaderData.root.user && context.state.loaderData.root.user.accessToken;
      document.dispatchEvent(new CustomEvent(RESPONSE_EVENT, {
        detail: JSON.stringify({ requestId: request.requestId, token: token || null })
      }));
    });
  })();
})();
