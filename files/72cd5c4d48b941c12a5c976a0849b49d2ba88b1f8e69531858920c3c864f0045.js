(() => {
  // src/shared/suppliers/aliexpresscom_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-aliexpress-bridge-ready";
    const REQUEST_EVENT = "tailride:aliexpress:request";
    const RESPONSE_EVENT = "tailride:aliexpress:response";
    const root = document.documentElement;
    if (!root || root.getAttribute(READY_ATTR) === "1") return;
    root.setAttribute(READY_ATTR, "1");
    function siteSettings() {
      const cookie = document.cookie.split("; ").find((part) => part.startsWith("aep_usuc_f="));
      const params = new URLSearchParams(cookie ? decodeURIComponent(cookie.slice("aep_usuc_f=".length)) : "");
      return { shipToCountry: params.get("region") || "US", _lang: params.get("b_locale") || "en_US" };
    }
    async function orderStatus(mtop, orderId, settings) {
      const timeZone = ((/* @__PURE__ */ new Date()).toString().match(/([A-Z]+[+-][0-9]+)/) || [])[1];
      const result = await mtop.request({
        api: "mtop.aliexpress.trade.buyer.order.detail",
        type: "GET",
        v: "1.0",
        needLogin: true,
        timeout: 15e3,
        dataType: "originaljsonp",
        data: { tradeOrderId: orderId, timeZone, clientPlatform: "pc", channel: "tracking", shipToCountry: settings.shipToCountry }
      });
      const code = /"orderStatus":"?(\d+)/.exec(JSON.stringify(result && result.data || {}));
      return { ret: result && result.ret, data: { orderStatus: code ? Number(code[1]) : null } };
    }
    document.addEventListener(REQUEST_EVENT, async (event) => {
      let request;
      try {
        request = JSON.parse(event.detail);
      } catch (e) {
        return;
      }
      const requestId = request && request.requestId;
      const orderId = String(request && request.orderId || "");
      const kind = request && request.kind || "receiptInfo";
      if (!requestId || !/^\d{6,24}$/.test(orderId) || !["receiptInfo", "orderStatus"].includes(kind)) return;
      const respond = (payload) => document.dispatchEvent(new CustomEvent(RESPONSE_EVENT, {
        detail: JSON.stringify(Object.assign({ requestId }, payload))
      }));
      const mtop = window.lib && window.lib.mtop;
      if (!mtop || typeof mtop.request !== "function") {
        respond({ error: "no_mtop" });
        return;
      }
      try {
        if (kind === "orderStatus") {
          respond(await orderStatus(mtop, orderId, siteSettings()));
          return;
        }
        const result = await mtop.request({
          needLogin: true,
          api: "mtop.global.finance.taxation.invoice.queryOrderReceiptInfo",
          type: "POST",
          v: "1.0",
          ecode: 1,
          data: Object.assign({ orderId, clientPlatform: "pc" }, siteSettings())
        });
        respond({ ret: result && result.ret, data: result && result.data && result.data.data || null });
      } catch (e) {
        respond({ error: e && e.ret && e.ret[0] || String(e && e.message || e) });
      }
    });
  })();
})();
