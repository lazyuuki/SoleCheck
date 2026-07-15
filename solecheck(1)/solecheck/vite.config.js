import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // during local dev, vite serves /api/* separately (see README) —
      // if you use `vercel dev` instead of `vite dev` this isn't needed.
    },
  },
});
