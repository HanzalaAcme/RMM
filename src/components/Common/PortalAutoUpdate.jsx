import { useEffect } from "react";

const CHECK_INTERVAL_MS = 60_000;

const RELOAD_KEY = "rmm-portal-reload-version";

export default function PortalAutoUpdate() {
  useEffect(() => {
    if (!__RMM_BUILD_VERSION__) return;
    let pending;
    const lifecycle = new AbortController();

    async function checkVersion() {
      if (pending || document.visibilityState !== "visible") return;
      pending = new AbortController();
      const timeout = window.setTimeout(() => pending.abort(), 8_000);
      try {
        const response = await fetch("/portal-build.json", { cache: "no-store", signal: pending.signal });
        if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return;
        const { version } = await response.json();
        if (!lifecycle.signal.aborted && typeof version === "string" && version && version !== __RMM_BUILD_VERSION__) {
          const activeElement = document.activeElement;
          const editing = activeElement?.matches('input:not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"]');
          if (editing || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
          if (sessionStorage.getItem(RELOAD_KEY) === version) return;
          sessionStorage.setItem(RELOAD_KEY, version);
          window.location.reload();
        }
      } catch {
        // A temporary network failure is retried on the next check.
      } finally {
        window.clearTimeout(timeout);
        pending = null;
      }
    }

    const events = { signal: lifecycle.signal };
    document.addEventListener("visibilitychange", checkVersion, events);
    window.addEventListener("pageshow", checkVersion, events);
    window.addEventListener("focus", checkVersion, events);
    window.addEventListener("vite:preloadError", checkVersion, events);
    const poll = window.setInterval(checkVersion, CHECK_INTERVAL_MS);
    checkVersion();

    return () => {
      lifecycle.abort();
      pending?.abort();
      window.clearInterval(poll);
    };
  }, []);

  return null;
}
