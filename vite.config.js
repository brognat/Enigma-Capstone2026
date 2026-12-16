import { defineConfig } from "vite";
import { resolve } from "path";

export default defineConfig({
  server: {
    watch: {
      ignored: ["**/env/**"],
    },
    proxy: {
      "/api": {
        target: "http://127.0.0.1:49201",
        changeOrigin: false,
        rewrite: (url) => url.slice("/api".length) || "/",
      },
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        game: resolve(import.meta.dirname, "pages/game.html"),
        complete: resolve(import.meta.dirname, "pages/complete.html")
      },
    },
  },
});