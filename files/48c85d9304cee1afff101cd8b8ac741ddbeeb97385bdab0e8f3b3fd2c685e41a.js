(() => {
  // src/shared/suppliers/utils_monkeyPatchFetch.ts
  var proxyFetch = function(callback) {
    const originalFetch = fetch;
    window.fetch = async (...args) => {
      let [resource, config] = args;
      const response = await originalFetch(resource, config);
      callback(response);
      return response;
    };
  };

  // src/shared/browser-compat.ts
  function getExtensionId() {
    if ("") {
      return "";
    }
    return chrome?.runtime?.id ?? "";
  }

  // src/shared/suppliers/utils_wm_msgext.ts
  async function msg_downloadInvoicesNewTabExt(invoices, supplier) {
    const extensionId = getExtensionId();
    return await chrome.runtime.sendMessage(extensionId, { action: 1 /* downloadInvoicesNewTab */, invoices, supplier });
  }

  // src/shared/suppliers/leboncoinfr_content_worldmain.ts
  if (window.location.href.startsWith("https://www.leboncoin.fr/compte/part/mes-transactions")) {
    proxyFetch(async (response) => {
      if (!response.url.startsWith("https://api.leboncoin.fr/api/consumergoods/proxy/v3/pages/transactions")) return;
      const response2 = response.clone();
      const data = await response2.json();
      let invoices = [];
      for (const t of data) {
        const date = t.created_at.substring(0, 10);
        const price = t.price / 100;
        const id = t.id.purchase_id;
        invoices.push({
          id,
          date,
          url: "https://www.leboncoin.fr/compte/part/transaction/" + id,
          price,
          fn: `${date}_leboncoin_${price}_${id}.pdf`
          //used for cache
        });
      }
      msg_downloadInvoicesNewTabExt(invoices, "leboncoinfr");
    });
  }
})();
