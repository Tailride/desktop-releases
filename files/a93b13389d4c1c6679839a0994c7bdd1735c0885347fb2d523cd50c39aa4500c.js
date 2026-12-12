(() => {
  // src/shared/suppliers/amazonsellercentral_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-sellercentral-bridge-ready";
    const OPENED_EVENT = "tailride:sellercentral:opened";
    const root = document.documentElement;
    if (!root || root.getAttribute(READY_ATTR) === "1") return;
    root.setAttribute(READY_ATTR, "1");
    const originalOpen = window.open;
    window.open = function(url, ...rest) {
      if (typeof url === "string" && /^https?:\/\//.test(url)) {
        document.dispatchEvent(new CustomEvent(OPENED_EVENT, { detail: JSON.stringify({ url }) }));
        return null;
      }
      return originalOpen.call(window, url, ...rest);
    };
  })();
})();
