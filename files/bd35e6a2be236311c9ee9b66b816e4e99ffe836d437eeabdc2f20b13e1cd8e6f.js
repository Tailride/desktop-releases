(() => {
  // src/shared/suppliers/higgsfieldai_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-higgsfield-bridge-ready";
    const REQUEST_EVENT = "tailride:higgsfield:request";
    const RESPONSE_EVENT = "tailride:higgsfield:response";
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
        const clerk = window.Clerk;
        if (!clerk || !clerk.session || typeof clerk.session.getToken !== "function") {
          respond({ error: "no_clerk_session" });
          return;
        }
        respond({ token: await clerk.session.getToken() });
      } catch (e) {
        respond({ error: String(e && e.message || e) });
      }
    });
  })();
})();
