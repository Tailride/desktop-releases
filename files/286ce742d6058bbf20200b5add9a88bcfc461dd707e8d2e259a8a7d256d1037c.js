(() => {
  // src/shared/suppliers/revolutbusiness_bridge.js
  (() => {
    const BRIDGE_READY_ATTR = "data-tailride-revolut-bridge-ready";
    const BRIDGE_REQUEST_EVENT = "tailride:revolut:request";
    const BRIDGE_RESPONSE_EVENT = "tailride:revolut:response";
    const BRIDGE_CONTROL_EVENT = "tailride:revolut:control";
    const CAPTURED_EVENT = "tailride:revolut:captured";
    const root = document.documentElement;
    if (!root) return;
    if (root.getAttribute(BRIDGE_READY_ATTR) === "1") return;
    root.setAttribute(BRIDGE_READY_ATTR, "1");
    const originalFetch = window.fetch;
    const originalXHROpen = XMLHttpRequest.prototype.open;
    const originalXHRSend = XMLHttpRequest.prototype.send;
    const originalXHRSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
    const capturedAuthHeaders = {};
    let suppressDocumentDownloads = false;
    function isSameOriginApiUrl(url) {
      try {
        const str = String(url || "");
        if (!str) return false;
        if (str.startsWith("/")) return str.includes("/api/");
        const parsed = new URL(str, window.location.href);
        return parsed.origin === window.location.origin && parsed.pathname.includes("/api/");
      } catch (_) {
        return false;
      }
    }
    function collectHeaders(resource, init) {
      const collected = [];
      try {
        if (resource && typeof resource === "object" && resource.headers) {
          for (const [k, v] of resource.headers.entries()) {
            collected.push([k, v]);
          }
        }
      } catch (_) {
      }
      try {
        const headers = init?.headers;
        if (headers instanceof Headers) {
          for (const [k, v] of headers.entries()) collected.push([k, v]);
        } else if (Array.isArray(headers)) {
          for (const [k, v] of headers) collected.push([k, v]);
        } else if (headers && typeof headers === "object") {
          for (const [k, v] of Object.entries(headers)) collected.push([k, v]);
        }
      } catch (_) {
      }
      for (const [key, value] of collected) {
        if (String(key).toLowerCase().startsWith("x-")) {
          capturedAuthHeaders[key] = value;
        }
      }
    }
    function emitCaptured(url, response, text) {
      if (response.status === 401 && isSameOriginApiUrl(url)) {
        window.dispatchEvent(new CustomEvent(CAPTURED_EVENT, {
          detail: { type: "unauthorized", url, status: response.status, ok: false }
        }));
      }
      if (/\/api\//.test(url) && /billing|subscription|invoice|document/i.test(url)) {
        try {
          console.debug("[revolut-bridge] api response:", response.status, url.slice(0, 200));
        } catch (_) {
        }
      }
      const historyMatch = url.match(/\/api\/subscriptions\/history(?:[?#]|$)/);
      if (historyMatch) {
        const fromMatch = url.match(/[?&]from=([^&#]+)/);
        let data = null;
        try {
          data = JSON.parse(text);
        } catch (_) {
        }
        window.dispatchEvent(new CustomEvent(CAPTURED_EVENT, {
          detail: {
            type: "history",
            from: decodeURIComponent(fromMatch?.[1] || ""),
            url,
            status: response.status,
            ok: response.ok,
            data,
            raw: text
          }
        }));
      }
      const docMatch = url.match(/\/api\/subscriptions\/documents\/([^?#]+)/);
      if (docMatch) {
        let data = null;
        try {
          data = JSON.parse(text);
        } catch (_) {
        }
        window.dispatchEvent(new CustomEvent(CAPTURED_EVENT, {
          detail: {
            type: "document",
            documentId: docMatch[1],
            url,
            status: response.status,
            ok: response.ok,
            data,
            raw: text
          }
        }));
      }
    }
    window.fetch = function(...args) {
      const [resource, init] = args;
      const url = typeof resource === "string" ? resource : resource?.url || "";
      if (isSameOriginApiUrl(url)) {
        collectHeaders(resource, init);
      }
      const result = originalFetch.apply(this, args);
      try {
        result.then((response) => {
          const cloned = response.clone();
          cloned.text().then((text) => emitCaptured(url, response, text)).catch(() => {
          });
        }).catch(() => {
        });
      } catch (_) {
      }
      if (suppressDocumentDownloads && /\/api\/subscriptions\/documents\/([^?#]+)/.test(url)) {
        return result.then((response) => {
          if (!response.ok) return response;
          return new Response("{}", {
            status: 200,
            headers: { "content-type": "application/json" }
          });
        });
      }
      return result;
    };
    XMLHttpRequest.prototype.open = function(method, url, ...rest) {
      try {
        this.__tailrideUrl = typeof url === "string" ? url : String(url || "");
      } catch (_) {
      }
      return originalXHROpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
      try {
        if (isSameOriginApiUrl(this.__tailrideUrl) && String(name).toLowerCase().startsWith("x-")) {
          capturedAuthHeaders[name] = value;
        }
      } catch (_) {
      }
      return originalXHRSetRequestHeader.call(this, name, value);
    };
    XMLHttpRequest.prototype.send = function(...args) {
      this.addEventListener("load", () => {
        try {
          const url = this.__tailrideUrl || "";
          if (!url.includes("/api/subscriptions/") && !(this.status === 401 && isSameOriginApiUrl(url))) return;
          const text = typeof this.responseText === "string" ? this.responseText : "";
          emitCaptured(url, {
            status: this.status,
            ok: this.status >= 200 && this.status < 300
          }, text);
        } catch (_) {
        }
      });
      return originalXHRSend.apply(this, args);
    };
    window.addEventListener(BRIDGE_CONTROL_EVENT, (event) => {
      const detail = event?.detail || {};
      suppressDocumentDownloads = !!detail.suppressDownloads;
    });
    function arrayBufferToBase64(buffer) {
      const bytes = new Uint8Array(buffer);
      let binary = "";
      const chunk = 32768;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    }
    window.addEventListener(BRIDGE_REQUEST_EVENT, async (event) => {
      const detail = event?.detail || {};
      const id = detail.id;
      const url = detail.url;
      if (!id || !url) return;
      const CORE_HEADER_NAMES = ["x-device-id", "x-registered-identity", "x-timezone", "x-enabled-toggles"];
      function pickHeaders(coreOnly) {
        const out = {};
        for (const [key, value] of Object.entries(capturedAuthHeaders)) {
          if (!coreOnly || CORE_HEADER_NAMES.includes(key.toLowerCase())) out[key] = value;
        }
        return out;
      }
      const doFetch = (authHeaders) => originalFetch.call(window, url, {
        method: detail.method || "GET",
        mode: "cors",
        credentials: "include",
        headers: {
          Accept: detail.binary ? "application/pdf, application/octet-stream, */*" : "application/json",
          ...detail.body ? { "Content-Type": "application/json" } : {},
          ...authHeaders
        },
        ...detail.body ? { body: detail.body } : {}
      });
      try {
        const fullSet = pickHeaders(false);
        let response = await doFetch(fullSet);
        if (response.status === 401) {
          const coreSet = pickHeaders(true);
          if (Object.keys(coreSet).length !== Object.keys(fullSet).length) {
            try {
              console.warn("[revolut-bridge] 401 with headers", Object.keys(fullSet), "- retrying with core set");
            } catch (_) {
            }
            response = await doFetch(coreSet);
          }
        }
        if (!response.ok) {
          try {
            console.warn("[revolut-bridge] request failed", response.status, url, "replayed headers:", Object.keys(capturedAuthHeaders));
          } catch (_) {
          }
        }
        if (detail.binary) {
          const base64 = response.ok ? arrayBufferToBase64(await response.arrayBuffer()) : "";
          window.dispatchEvent(new CustomEvent(BRIDGE_RESPONSE_EVENT, {
            detail: { id, ok: response.ok, status: response.status, base64 }
          }));
        } else {
          const text = await response.text();
          window.dispatchEvent(new CustomEvent(BRIDGE_RESPONSE_EVENT, {
            detail: { id, ok: response.ok, status: response.status, text }
          }));
        }
      } catch (error) {
        window.dispatchEvent(new CustomEvent(BRIDGE_RESPONSE_EVENT, {
          detail: { id, ok: false, status: 0, error: String(error?.message || error) }
        }));
      }
    });
  })();
})();
