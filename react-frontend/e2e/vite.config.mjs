import fs from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = path.resolve(import.meta.dirname, "..");

// Serve the production build with the security policy that nginx sends
const policy = fs.readFileSync(path.join(root, "nginx.conf"), "utf8").match(/Content-Security-Policy "([^"]+)"/)[1];

export default defineConfig({
  root,
  plugins: [react()],
  preview: {
    headers: { "Content-Security-Policy": policy.replaceAll("${API_ORIGIN}", process.env.VITE_API_BASE_URL) },
  },
});
