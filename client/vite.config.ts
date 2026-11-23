import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    // host:true exposes the dev server on the local network, so phones on the
    // same wifi can reach it by the machine's LAN IP during development.
    host: true,
    port: 5173,
  },
});
