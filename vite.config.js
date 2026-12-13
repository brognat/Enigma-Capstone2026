import { defineConfig } from "vite";
import { resolve } from "path";

export default defineConfig({
  server: {
    proxy: {
      "/api": "http://127.0.0.1:49170",
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        game: resolve(import.meta.dirname, "pages/game.html"),
        complete: resolve(import.meta.dirname, "pages/complete.html"),
      },
    },
  },
});