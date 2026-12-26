import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
const local = (name: string) => fileURLToPath(new URL(name, import.meta.url));
export default defineConfig({
  plugins: [
    react(),
    {
      name: "community-moderation-fixture",
      configureServer(server) {
        server.middlewares.use("/fixture/audience", (_request, response) => {
          response.setHeader("Content-Type", "application/json");
          response.end(
            JSON.stringify({ result: { visitors: null, active: 0 } }),
          );
        });
        server.middlewares.use(
          "/fixture/community-actions",
          (_request, response) => {
            response.setHeader("Content-Type", "application/json");
            response.end(
              JSON.stringify({
                result: { hasMore: false, items: [], nextCursor: null },
              }),
            );
          },
        );
      },
    },
  ],
  resolve: {
    alias: [
      {
        find: /^(\.\.\/|\.\/)?services\/communityModeration$/,
        replacement: local("./communityModeration.ts"),
      },
      {
        find: /^(\.\.\/|\.\/)?services\/firebase$|^\.\/firebase$/,
        replacement: local("./firebase.ts"),
      },
      { find: "firebase/firestore", replacement: local("./firestore.ts") },
      { find: "firebase/messaging", replacement: local("./messaging.ts") },
      { find: "firebase/auth", replacement: local("./auth.ts") },
    ],
  },
  server: { host: "127.0.0.1", port: 5174, strictPort: true, hmr: false },
});
