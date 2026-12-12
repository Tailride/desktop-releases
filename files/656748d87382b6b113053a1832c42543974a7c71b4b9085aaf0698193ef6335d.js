(() => {
  // src/shared/suppliers/unthrottle_worldmain.ts
  (() => {
    const patchedWindow = window;
    if (patchedWindow.__trUnthrottled) return;
    const nativeVisibility = Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState");
    const realVisibilityState = () => {
      try {
        return nativeVisibility?.get?.call(document) || "visible";
      } catch {
        return "visible";
      }
    };
    if (realVisibilityState() === "visible") return;
    patchedWindow.__trUnthrottled = true;
    const markPatched = (on) => {
      try {
        if (on) document.documentElement?.setAttribute("data-tr-unthrottled", "1");
        else document.documentElement?.removeAttribute("data-tr-unthrottled");
      } catch {
      }
    };
    markPatched(true);
    document.addEventListener("readystatechange", () => markPatched(true), { once: true });
    Object.defineProperty(document, "visibilityState", { get: () => "visible", configurable: true });
    Object.defineProperty(document, "hidden", { get: () => false, configurable: true });
    Object.defineProperty(document, "hasFocus", { value: () => true, configurable: true });
    const channel = new MessageChannel();
    const pending = [];
    channel.port1.onmessage = () => {
      const batch = pending.splice(0, pending.length);
      for (const task of batch) {
        try {
          task();
        } catch {
        }
      }
    };
    const postTask = (task) => {
      pending.push(task);
      channel.port2.postMessage(0);
    };
    const BOOT_WINDOW_MS = 3e4;
    const bootDeadline = Date.now() + BOOT_WINDOW_MS;
    const nativeRaf = window.requestAnimationFrame;
    const nativeCaf = window.cancelAnimationFrame;
    const nativeRic = window.requestIdleCallback;
    let nextHandle = 1;
    const cancelled = /* @__PURE__ */ new Set();
    const scheduleFrame = (callback) => {
      const handle = nextHandle++;
      const run = () => {
        if (cancelled.delete(handle)) return;
        callback();
      };
      if (Date.now() < bootDeadline) {
        postTask(run);
      } else {
        setTimeout(run, 16);
      }
      return handle;
    };
    window.requestAnimationFrame = ((callback) => scheduleFrame(() => callback(performance.now())));
    window.cancelAnimationFrame = (handle) => {
      cancelled.add(handle);
    };
    if (typeof nativeRic === "function") {
      window.requestIdleCallback = ((callback) => scheduleFrame(() => callback({
        didTimeout: false,
        timeRemaining: () => 16
      })));
    }
    const wake = () => {
      try {
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("focus"));
      } catch {
      }
    };
    wake();
    document.addEventListener("DOMContentLoaded", wake, { once: true });
    window.addEventListener("load", wake, { once: true });
    document.addEventListener("visibilitychange", (event) => {
      if (!event.isTrusted || realVisibilityState() !== "visible") return;
      markPatched(false);
      delete document.visibilityState;
      delete document.hidden;
      delete document.hasFocus;
      window.requestAnimationFrame = nativeRaf;
      window.cancelAnimationFrame = nativeCaf;
      if (typeof nativeRic === "function") window.requestIdleCallback = nativeRic;
      patchedWindow.__trUnthrottled = false;
    }, true);
  })();
})();
