(() => {
  // src/shared/suppliers/generic_download_bridge.js
  (function() {
    const blobByUrl = /* @__PURE__ */ new Map();
    const dispatched = /* @__PURE__ */ new Set();
    const handledFetchRequests = /* @__PURE__ */ new Set();
    const recentBlobSignatures = /* @__PURE__ */ new Map();
    const eventName = "__tailrideCustomPortalBlobDownload";
    const controlEventName = "__tailrideCustomPortalDownloadBridgeControl";
    const fetchEventName = "__tailrideCustomPortalDownloadBridgeFetchUrl";
    const fetchResultEventName = "__tailrideCustomPortalDownloadBridgeFetchResult";
    const pingEventName = "__tailrideCustomPortalDownloadBridgePing";
    const readyEventName = "__tailrideCustomPortalDownloadBridgeReady";
    const messageType = "__tailrideCustomPortalDownloadBridgeMessage";
    let captureActiveUntil = 0;
    function postMessage(kind, detail = {}) {
      window.postMessage({
        type: messageType,
        kind,
        detail
      }, "*");
    }
    function isBridgeMessage(event, kind) {
      return event.source === window && event.data?.type === messageType && (!kind || event.data.kind === kind);
    }
    function dispatchReady() {
      document.dispatchEvent(new CustomEvent(readyEventName, {
        detail: { ok: true }
      }));
      postMessage("ready", { ok: true });
    }
    if (window.__tailrideCustomDownloadBridgeActive) {
      dispatchReady();
      return;
    }
    window.__tailrideCustomDownloadBridgeActive = true;
    function isCaptureActive() {
      return Date.now() < captureActiveUntil;
    }
    document.addEventListener(pingEventName, dispatchReady);
    function updateCapture(detail = {}) {
      if (detail.active) {
        const timeoutMs = Number(detail.timeoutMs) || 45e3;
        captureActiveUntil = Date.now() + timeoutMs;
      } else {
        captureActiveUntil = 0;
      }
    }
    document.addEventListener(controlEventName, (event) => {
      updateCapture(event?.detail || {});
    });
    window.addEventListener("message", (event) => {
      if (isBridgeMessage(event, "ping")) {
        dispatchReady();
        return;
      }
      if (isBridgeMessage(event, "control")) {
        updateCapture(event.data?.detail || {});
        return;
      }
      if (isBridgeMessage(event, "fetch")) {
        handleFetchRequest(event.data?.detail || {});
      }
    });
    document.addEventListener(fetchEventName, (event) => {
      handleFetchRequest(event?.detail || {});
    });
    function dispatchFetchResult(detail) {
      document.dispatchEvent(new CustomEvent(fetchResultEventName, {
        detail
      }));
      postMessage("fetchResult", detail);
    }
    async function handleFetchRequest(detail = {}) {
      const requestId = detail.requestId;
      const url = detail.url;
      if (!requestId || !url) return;
      if (handledFetchRequests.has(requestId)) return;
      handledFetchRequests.add(requestId);
      setTimeout(() => handledFetchRequests.delete(requestId), 6e4);
      try {
        const response = await originalFetch(url, { credentials: "include" });
        if (!response || !response.ok) {
          dispatchFetchResult({
            requestId,
            url,
            ok: false,
            status: response?.status || 0,
            error: `Fetch failed with status ${response?.status || "no_response"}`
          });
          return;
        }
        const blob = await response.blob();
        if (!looksLikePdfBlob(blob)) {
          dispatchFetchResult({
            requestId,
            url,
            ok: false,
            status: response.status,
            type: blob.type || "",
            size: blob.size || 0,
            error: "Fetched response did not look like a PDF"
          });
          return;
        }
        const buffer = await blob.arrayBuffer();
        dispatchFetchResult({
          requestId,
          url,
          ok: true,
          status: response.status,
          type: blob.type || "application/pdf",
          size: blob.size,
          fileData: Array.from(new Uint8Array(buffer))
        });
      } catch (error) {
        dispatchFetchResult({
          requestId,
          url,
          ok: false,
          error: error?.message || String(error)
        });
      }
    }
    function looksLikePdfBlob(blob) {
      if (!(blob instanceof Blob)) return false;
      const type = (blob.type || "").toLowerCase();
      return type.includes("pdf") || type.includes("octet-stream") || blob.size > 2048;
    }
    function looksLikeInvoiceResponse(url, headers = {}) {
      const text = `${url || ""} ${headers.contentType || ""} ${headers.disposition || ""}`.toLowerCase();
      return text.includes("application/pdf") || text.includes("attachment") || text.includes(".pdf") || text.includes("facture") || text.includes("invoice") || text.includes("bill");
    }
    function safeHeader(headers, name) {
      try {
        return headers?.get?.(name) || "";
      } catch {
        return "";
      }
    }
    async function dispatchBlob(url, blob, source) {
      if (!url || !blob || dispatched.has(url) || !looksLikePdfBlob(blob)) return false;
      const signature = `${blob.size}:${blob.type || ""}`;
      const lastSeen = recentBlobSignatures.get(signature) || 0;
      if (Date.now() - lastSeen < 3e3) return false;
      recentBlobSignatures.set(signature, Date.now());
      setTimeout(() => recentBlobSignatures.delete(signature), 5e3);
      dispatched.add(url);
      try {
        const buffer = await blob.arrayBuffer();
        const fileData = Array.from(new Uint8Array(buffer));
        document.dispatchEvent(new CustomEvent(eventName, {
          detail: {
            url,
            type: blob.type || "application/pdf",
            size: blob.size,
            source,
            fileData
          }
        }));
        postMessage("blobDownload", {
          url,
          type: blob.type || "application/pdf",
          size: blob.size,
          source,
          fileData
        });
        return true;
      } catch (error) {
        dispatched.delete(url);
        return false;
      }
    }
    function captureBlobUrl(url, source) {
      if (!isCaptureActive()) return false;
      if (!url || !url.startsWith("blob:")) return false;
      const blob = blobByUrl.get(url);
      if (blob) {
        dispatchBlob(url, blob, source);
        return true;
      }
      try {
        originalFetch(url).then((response) => response.blob()).then((fetchedBlob) => dispatchBlob(url, fetchedBlob, `${source}:fetch-blob-url`)).catch(() => {
        });
      } catch {
        return false;
      }
      return true;
    }
    const originalFetch = window.fetch;
    window.fetch = async function(...args) {
      const response = await originalFetch.apply(this, args);
      try {
        if (!isCaptureActive()) return response;
        const url = response.url || String(args[0]?.url || args[0] || "");
        const contentType = safeHeader(response.headers, "content-type");
        const disposition = "";
        if (looksLikeInvoiceResponse(url, { contentType, disposition })) {
          response.clone().blob().then((blob) => dispatchBlob(url, blob, "fetch"));
        }
      } catch {
      }
      return response;
    };
    const originalXHROpen = XMLHttpRequest.prototype.open;
    const originalXHRSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function(method, url, ...rest) {
      this.__tailrideUrl = String(url || "");
      return originalXHROpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function(...args) {
      this.addEventListener("loadend", () => {
        try {
          if (!isCaptureActive()) return;
          const url = this.responseURL || this.__tailrideUrl || "";
          let contentType = "";
          let disposition = "";
          try {
            contentType = this.getResponseHeader("content-type") || "";
          } catch {
          }
          if (!looksLikeInvoiceResponse(url, { contentType, disposition })) return;
          let blob = null;
          if (this.response instanceof Blob) {
            blob = this.response;
          } else if (this.response instanceof ArrayBuffer) {
            blob = new Blob([this.response], { type: contentType || "application/pdf" });
          } else if (!this.responseType || this.responseType === "text") {
            const text = this.responseText || "";
            if (text.startsWith("%PDF")) {
              blob = new Blob([text], { type: contentType || "application/pdf" });
            }
          }
          if (blob) dispatchBlob(url, blob, "xhr");
        } catch {
        }
      });
      return originalXHRSend.apply(this, args);
    };
    const originalCreateObjectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = function(value) {
      const url = originalCreateObjectURL(value);
      if (isCaptureActive() && value instanceof Blob) {
        blobByUrl.set(url, value);
      }
      return url;
    };
    const originalRevokeObjectURL = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = function(url) {
      setTimeout(() => blobByUrl.delete(url), 1e4);
      return originalRevokeObjectURL(url);
    };
    const originalAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function(...args) {
      const href = this.href || this.getAttribute("href") || "";
      if (captureBlobUrl(href, "anchor.click")) return void 0;
      return originalAnchorClick.apply(this, args);
    };
    const originalAnchorDispatchEvent = HTMLAnchorElement.prototype.dispatchEvent;
    HTMLAnchorElement.prototype.dispatchEvent = function(event) {
      const href = this.href || this.getAttribute("href") || "";
      if (event?.type === "click" && captureBlobUrl(href, "anchor.dispatchEvent")) return true;
      return originalAnchorDispatchEvent.call(this, event);
    };
    document.addEventListener("click", (event) => {
      const anchor = event.target && event.target.closest ? event.target.closest("a[href]") : null;
      const href = anchor?.href || anchor?.getAttribute?.("href") || "";
      if (captureBlobUrl(href, "click")) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
    const originalOpen = window.open;
    window.open = function(url, ...args) {
      if (typeof url === "string" && captureBlobUrl(url, "window.open")) return null;
      return originalOpen.call(window, url, ...args);
    };
    dispatchReady();
  })();
})();
