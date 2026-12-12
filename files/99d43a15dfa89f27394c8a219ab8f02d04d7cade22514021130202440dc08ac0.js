(() => {
  // src/shared/suppliers/openrouterai_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-openrouter-bridge-ready";
    const root = document.documentElement;
    if (!root || root.getAttribute(READY_ATTR) === "1") return;
    root.setAttribute(READY_ATTR, "1");
    const originalOpen = window.open;
    window.open = function(url, ...rest) {
      if (typeof url === "string" && url.startsWith("https://billing.stripe.com/")) {
        window.location.href = url;
        return null;
      }
      return originalOpen.call(window, url, ...rest);
    };
  })();
})();
