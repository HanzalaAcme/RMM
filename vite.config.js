import { randomUUID } from "node:crypto";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command }) => {
  const version = command === "build" ? randomUUID() : null;
  const buildMarker = {
    name: "rmm-portal-build-marker",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "portal-build.json", source: JSON.stringify({ version }) });
    }
  };

  return {
    plugins: [react(), buildMarker],
    define: { __RMM_BUILD_VERSION__: JSON.stringify(version) },
    server: {
      port: 5173,
      strictPort: false,
      proxy: {
        "/api": "http://127.0.0.1:4141"
      }
    }
  };
});
