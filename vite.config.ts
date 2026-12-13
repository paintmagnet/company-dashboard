import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// The backend runs on Supabase; these aliases swap the Convex client libraries
// for small stand-ins with the same hooks (src/backend/*).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: /^convex\/react$/, replacement: at("./src/backend/react.tsx") },
      { find: /^@convex-dev\/auth\/react$/, replacement: at("./src/backend/auth.tsx") },
      { find: /^@convex-dev\/auth\/methods\/username-password\/react$/, replacement: at("./src/backend/auth.tsx") },
      { find: /^.*\/convex\/_generated\/api$/, replacement: at("./backend/runtime/api.ts") },
    ],
  },
});
