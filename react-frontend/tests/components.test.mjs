import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

// Renders real components to HTML through Vite. Effects do not run in this mode.
const vite = await createServer({
  appType: "custom",
  logLevel: "error",
  cacheDir: path.join(os.tmpdir(), `moviezone-vite-tests-${process.pid}`),
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  plugins: [
    {
      // Vite's module runner rejects the optional-chained form that apiConfig.js needs under plain Node.
      name: "plain-import-meta-env",
      enforce: "pre",
      transform: (code) => code.replaceAll("import.meta?.env?.", "import.meta.env."),
    },
  ],
});
test.after(() => vite.close());

async function render(modulePath, props) {
  const { default: Component } = await vite.ssrLoadModule(modulePath);
  return renderToStaticMarkup(React.createElement(Component, props));
}

const MODAL = "/src/components/MovieDetailModal/MovieDetailModal.jsx";

test("A3: the movie dialog keeps private notes and the public review in separate inputs", async () => {
  const html = await render(MODAL, {
    movie: { movieId: 5, title: "Heat", releaseYear: 1995, genre: "Crime", notes: "my note" },
    userId: 1,
    onClose() {},
  });
  const notesBox = html.match(/<textarea id="movie-private-notes"[^>]*>([^<]*)<\/textarea>/);
  const reviewBox = html.match(/<textarea id="movie-public-review"[^>]*>([^<]*)<\/textarea>/);
  assert.equal(notesBox[1], "my note");
  assert.equal(reviewBox[1], "");
  assert.match(html, /only you can see these/);
  assert.match(html, /your followers can read this/);
});
