import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const API_SETTING = "import.meta?.env?.VITE_API_BASE_URL";

export default defineConfig({
  root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
  cacheDir: path.join(os.tmpdir(), "moviezone-e2e-vite"),
  server: { hmr: false },
  plugins: [
    {
      // The app does not read VITE_API_BASE_URL in the browser yet, so put the test API's address in here.
      name: "e2e-api-address",
      enforce: "pre",
      transform(code, id) {
        if (!id.includes("/services/apiConfig.js")) return null;
        if (!code.includes(API_SETTING)) throw new Error(`${API_SETTING} was not found in apiConfig.js`);
        return code.replace(API_SETTING, JSON.stringify(process.env.E2E_API_URL));
      },
    },
    react(),
  ],
});
