import { defineConfig, loadEnv } from "vite";

// The pages (Inventar, IFC-Import, Studio). /api goes to the core (`npm start` or `npm run core`).
// The core's port can be changed with REUSE_TWIN_CORE_PORT (default 8765).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "REUSE_TWIN_");
  return {
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        "/api": `http://127.0.0.1:${env.REUSE_TWIN_CORE_PORT || "8765"}`,
      },
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      rollupOptions: { input: { inventory: "index.html", import: "import.html", studio: "studio.html", analyse: "analyse.html" } },
    },
  };
});
