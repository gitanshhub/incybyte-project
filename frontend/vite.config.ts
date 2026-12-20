import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          charts: ["recharts"],
          animation: ["motion/react"],
        },
      },
    },
  },
  plugins: [react(), tailwind()],
  server: {
    proxy: { "/api": process.env.API_PROXY || "http://localhost:8000" },
  },
});
