(() => {
  // src/shared/suppliers/sunocom_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-suno-bridge-ready";
    const root = document.documentElement;
    if (!root || root.getAttribute(READY_ATTR) === "1") return;
    root.setAttribute(READY_ATTR, "1");
    const originalOpen = window.open;
    window.open = function(url, ...rest) {
      const href = url instanceof URL ? url.href : url;
      if (typeof href === "string" && href.startsWith("https://billing.stripe.com/")) {
        window.location.href = href;
        return null;
      }
      return originalOpen.call(window, url, ...rest);
    };
  })();
})();
