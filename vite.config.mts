import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default () => {
  return defineConfig({
    root: ".",
    plugins: [react()],
    server: {
      host: "0.0.0.0",
      port: 5174,
      strictPort: true,
      hmr: {
        host: "127.0.0.1",
        port: 5174,
        clientPort: 5174,
      },
      allowedHosts: ["h2.chamcongchua.com"],
      proxy: {
        "/api/tuya": {
          target: "http://127.0.0.1:3300",
          changeOrigin: true,
        },
        "/api/public/pb": {
          target: "http://127.0.0.1:8390",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/public\/pb/, ""),
        },
      },
    },
    build: {
      assetsInlineLimit: 0,
    },
    resolve: {
      alias: {
        "@": "/src",
      },
    },
  });
};
