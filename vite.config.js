import { defineConfig } from "vite";

export default defineConfig({
  base: '/sky-hopper-adventure-by-RK/',
  base: "./",
  publicDir: "public",
  build: {
    outDir: "dist",
    assetsDir: "assets",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ["three"],
        },
      },
    },
  },
  server: {
    port: 5173,
    open: false,
  },
});

