import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer, resolveConfig } from "vite";

// Renders real components to HTML through Vite. Effects do not run in this mode.
const vite = await createServer({
  appType: "custom",
  logLevel: "error",
  cacheDir: path.join(os.tmpdir(), `moviezone-vite-tests-${process.pid}`),
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  // The ES version of the router; Node would get the CommonJS one
  ssr: { noExternal: [/react-router/], resolve: { conditions: ["module-sync", "module", "import", "default"] } },
});
test.after(() => vite.close());

async function render(modulePath, props) {
  const { default: Component } = await vite.ssrLoadModule(modulePath);
  return renderToStaticMarkup(React.createElement(Component, props));
}

async function renderInRouter(modulePath, props) {
  const { default: Component } = await vite.ssrLoadModule(modulePath);
  const { MemoryRouter } = await vite.ssrLoadModule("react-router-dom");
  return renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(Component, props)));
}

const MODAL = "/src/components/MovieDetailModal/MovieDetailModal.jsx";

test("A3: the movie dialog keeps private notes and the public review in separate inputs", async () => {
  const html = await render(MODAL, {
    movie: { movieId: 5, title: "Heat", releaseYear: 1995, genre: "Crime", userId: 1, notes: "my note" },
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

test("A4: posters and trailers are shown only for the exact film and year", async () => {
  const media = await vite.ssrLoadModule("/src/services/filmMedia.js");
  const { getVerifiedPosterUrl: poster, getTrailerUrl } = media;
  const trailer = (title, releaseYear) => getTrailerUrl({ title, releaseYear });

  // Exact films still work, including MovieLens-style titles
  assert.match(trailer("Matrix, The (1999)", 1999), /vKQi3bBA1y8/);
  assert.match(trailer("The Matrix", 1999), /vKQi3bBA1y8/);
  assert.ok(poster("Godfather, The (1972)"));

  // Partial titles, other films with the same name, unknown years and unknown films get nothing
  for (const [title, year] of [
    ["Go (1999)", 1999],
    ["Pi (1998)", 1998],
    ["Toy Story 2 (1999)", 1999],
    ["Titanic (1953)", 1953],
    ["Avengers, The (1998)", 1998],
    ["Schindler's List (1993)", 1993],
    ["Good Will Hunting (1997)", 1997],
    ["The Matrix", undefined],
    ["constructor", 1999],
    ["", 1999],
  ]) {
    assert.equal(poster(title, year), null, `poster for ${title}`);
    assert.equal(trailer(title, year), null, `trailer for ${title}`);
  }
  // These two stored IDs were for other videos
  assert.equal(trailer("Avatar", 2009), null);
  assert.equal(trailer("Titanic (1997)", 1997), null);

  // What Django sends wins over the list
  assert.match(getTrailerUrl({ title: "The Matrix", releaseYear: 1999, trailerKey: "abcdefghijk" }), /embed\/abcdefghijk\?/);
});

test("films without a poster get a title card with their name as people write it", async () => {
  const { displayTitle, displayTitleWithYear } = await vite.ssrLoadModule("/src/services/displayHelpers.js");
  for (const [stored, shown] of [
    ["Matrix, The (1999)", "The Matrix"],
    ["Bug's Life, A (1998)", "A Bug's Life"],
    ["City of Lost Children, The (Cité des enfants perdus, La) (1995)", "The City of Lost Children (Cité des enfants perdus, La)"],
    ["Good, The Bad and The Ugly, The (1966)", "The Good, The Bad and The Ugly"],
    ["Go (1999)", "Go"],
    ["1984 (1984)", "1984"],
  ]) {
    assert.equal(displayTitle(stored), shown);
  }
  assert.equal(displayTitleWithYear("Matrix, The (1999)"), "The Matrix (1999)");

  const card = (movie) => render("/src/components/Common/MovieCard.jsx", { movie, onOpen() {} });
  const heat = await card({ movieId: 6, title: "Heat (1995)", releaseYear: 1995, genre: "Crime", averageRating: 0 });
  assert.doesNotMatch(heat, /<img/);
  assert.equal(heat.match(/>Heat</g).length, 1);
  assert.match(heat, /Not rated/);
  const matrix = await card({ movieId: 2, title: "Matrix, The (1999)", releaseYear: 1999, genre: "Action" });
  assert.match(matrix, /<img/);
  assert.match(matrix, />The Matrix</);
});

test("the website itself never talks to TMDB's API or holds a key", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const src = new URL("../src/", import.meta.url);
  for (const file of readdirSync(src, { recursive: true }).filter((name) => /\.jsx?$/.test(name))) {
    assert.doesNotMatch(readFileSync(new URL(file.replaceAll("\\", "/"), src), "utf8"), /api\.themoviedb|TMDB_API_KEY/, file);
  }
});

test("the Credits page holds the notices MovieLens and TMDB ask for, and the footer links to it", async () => {
  const credits = await renderInRouter("/src/pages/CreditsView/CreditsView.jsx", { signedIn: false });
  assert.match(credits, /This product uses the TMDB API but is not endorsed or certified by TMDB\./);
  assert.match(credits, /<img[^>]+alt="TMDB"/);
  assert.match(credits, /<a href="https:\/\/grouplens\.org\/datasets\/movielens\/32m\/"[^>]*>MovieLens<\/a>, by GroupLens Research/);
  assert.match(credits, /Non-commercial personal project/);
  assert.match(await renderInRouter("/src/components/Common/SiteFooter.jsx", {}), /<a href="\/credits"[^>]*>Credits<\/a>/);
});

test("A4: the movie dialog says when it has no rating, overview or trailer", async () => {
  const base = { movieId: 5, title: "Heat (1995)", releaseYear: 1995, genre: "Crime", averageRating: 0 };
  const html = await render(MODAL, { movie: base, userId: 1, onClose() {} });
  assert.match(html, /Not rated/);
  assert.match(html, /No overview is available for this movie\./);
  assert.match(html, /Search YouTube for a trailer/);
  assert.doesNotMatch(html, /Watch Trailer|<iframe|<img|An engaging/);

  const real = await render(MODAL, { movie: { ...base, overview: "A real synopsis." }, userId: 1, onClose() {} });
  assert.match(real, /A real synopsis\./);

  const complete = { ...base, posterUrl: "https://image.tmdb.org/t/p/w500/heat.jpg", trailerKey: "abcdefghijk" };
  const withMedia = await render(MODAL, { movie: complete, userId: 1, onClose() {} });
  assert.match(withMedia, /w500\/heat\.jpg/);
  assert.match(withMedia, /Watch Trailer/);
});

test("A4: the admin health cards show only what the server reported", async () => {
  const { HealthCards } = await vite.ssrLoadModule("/src/pages/AdminView/SystemHealth.jsx");
  const show = (health) => renderToStaticMarkup(React.createElement(HealthCards, { health }));

  const down = show({
    api: { status: "ok", version: "6.1.4" },
    database: { status: "ok", engine: "PostgreSQL", version: "16.2" },
    mlService: { status: "unreachable" },
  });
  assert.match(down, /Django API 6\.1\.4/);
  assert.match(down, /PostgreSQL 16\.2/);
  assert.match(down, /UNREACHABLE/);
  assert.match(down, new RegExp(`React ${React.version.replaceAll(".", "\\.")} Frontend`));
  assert.doesNotMatch(down, /ACTIVE|Nginx|READY/);

  const unchecked = show(null);
  assert.equal(unchecked.match(/UNKNOWN/g).length, 3);
});

test("S-13: the admin user view shows message counts, never messages", async () => {
  const { MessageCounts } = await vite.ssrLoadModule("/src/pages/AdminView/AdminView.jsx");
  const html = renderToStaticMarkup(React.createElement(MessageCounts, { sent: 4, received: 0 }));
  assert.match(html, /Messages sent: <strong>4<\/strong>/);
  assert.match(html, /Messages received: <strong>0<\/strong>/);

  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../src/pages/AdminView/AdminView.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /recentMessages|sharedMovieTitle|senderId/);
});

test("C2: a recommendation service that is warming up or down does not look like an empty account", async () => {
  const { NoPicksNotice } = await vite.ssrLoadModule("/src/pages/DashboardView/DashboardView.jsx");
  const show = (props) => renderToStaticMarkup(React.createElement(NoPicksNotice, props));

  const warming = show({ error: "Recommendations are warming up. Please try again in a few seconds." });
  assert.match(warming, /warming up/);
  assert.match(warming, /Try again/);
  assert.doesNotMatch(warming, /No personalized picks yet/);
  assert.match(show({ error: "" }), /No personalized picks yet/);
  assert.doesNotMatch(show({ loading: true }), /No personalized picks yet/);

  const { HealthCards } = await vite.ssrLoadModule("/src/pages/AdminView/SystemHealth.jsx");
  const health = { mlService: { status: "model_loading" } };
  assert.match(renderToStaticMarkup(React.createElement(HealthCards, { health })), /WARMING UP/);
});

test("B2: load errors offer a retry and the pager shows only when there are more pages", async () => {
  const { default: LoadError } = await vite.ssrLoadModule("/src/components/Common/LoadError.jsx");
  const { default: Pager } = await vite.ssrLoadModule("/src/components/Common/Pager.jsx");
  const show = (type, props) => renderToStaticMarkup(React.createElement(type, props));
  assert.match(show(LoadError, { message: "Server is down." }), /role="alert".*Server is down\..*Try again/s);
  assert.equal(show(Pager, { page: 1, pageCount: 1 }), "");
  const first = show(Pager, { page: 1, pageCount: 162 });
  assert.match(first, /disabled=""[^>]*>← Previous/);
  assert.match(first, /Page (<!-- -->)?1(<!-- -->)? of (<!-- -->)?162/);
});

test("A4: no invented ratings, presence or synopsis remain in the views", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  assert.equal(read("pages/WatchlistView/WatchlistView.jsx").includes("3.8"), false);
  assert.equal(read("components/FriendsActivity/FriendsActivity.jsx").includes("Active now"), false);
  assert.equal(read("pages/DashboardView/DashboardView.jsx").includes("An outstanding movie pick"), false);
});

test("A5: the dialog starts from the user's own entry and ignores a friend's status and rating", async () => {
  const entry = { movieId: 5, title: "Heat", releaseYear: 1995, genre: "Crime", status: "FAVORITE", userRating: 5 };
  const own = await render(MODAL, { movie: { ...entry, userId: 1 }, userId: "1", onClose() {} });
  assert.match(own, /<option value="FAVORITE" selected="">/);

  const friends = await render(MODAL, { movie: { ...entry, userId: 2 }, userId: "1", onClose() {} });
  assert.match(friends, /<option value="PLAN_TO_WATCH" selected="">/);
  const unrated = await render(MODAL, { movie: { ...entry, userId: 2, userRating: 0 }, userId: "1", onClose() {} });
  assert.equal(friends, unrated);
});

test("D-2: the browser gets VITE_API_BASE_URL, and a production build without it stops", async () => {
  const { code } = await vite.transformRequest("/src/services/apiConfig.js");
  assert.match(code, /import\.meta\.env/); // Vite does not replace the optional-chained form

  const configFile = new URL("../vite.config.mjs", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
  const before = process.env.VITE_API_BASE_URL;
  try {
    process.env.VITE_API_BASE_URL = "";
    await assert.rejects(resolveConfig({ configFile }, "build", "production"), /VITE_API_BASE_URL is not set/);
    await resolveConfig({ configFile }, "serve");
    process.env.VITE_API_BASE_URL = "https://api.example.com";
    await resolveConfig({ configFile }, "build", "production");
  } finally {
    if (before === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = before;
  }
});

test("people show their photo, a drawing or their initial", async () => {
  const AVATAR = "/src/components/Common/Avatar.jsx";
  assert.match(await render(AVATAR, { name: "élodie" }), />É</);
  assert.match(await render(AVATAR, { name: "Al", picture: "/pictures/abc.jpg" }), /<img src="http[^"]+\/pictures\/abc\.jpg" alt=""/);
  assert.match(await render(AVATAR, { name: "Al", picture: "avatar:robot" }), /<svg/);
  for (const picture of ["avatar:unknown", "avatar:constructor", "https://evil.test/x.jpg", null]) {
    assert.match(await render(AVATAR, { name: "Al", picture }), />A</);
  }
  // The server accepts the same names
  const { AVATARS } = await vite.ssrLoadModule("/src/components/Common/avatarArt.jsx");
  const server = fs.readFileSync(new URL("../../django-backend/apps/accounts/pictures.py", import.meta.url), "utf8");
  const names = [...server.match(/AVATARS = \(([^)]+)\)/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(names, Object.keys(AVATARS));
  for (const name of names) assert.match(await render(AVATAR, { name: "Al", picture: `avatar:${name}` }), /<svg/);
});

test("the profile shows taste only with enough ratings, and cards show my own stars", async () => {
  const { MemoryRouter } = await vite.ssrLoadModule("react-router-dom");
  const { Taste } = await vite.ssrLoadModule("/src/pages/ProfileView/ProfileView.jsx");
  const taste = (activity) =>
    renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(Taste, { activity: { tasteNeeds: 5, ...activity } })));
  assert.match(taste({ filmsRated: 4, taste: null }), /Rate 1 more film to see/);
  assert.match(taste({ filmsRated: 1, taste: null }), /Rate 4 more films to see/);
  const shown = taste({
    filmsRated: 9,
    taste: { averageRating: 4, likedCount: 7, topGenres: [{ name: "Drama", count: 4 }, { name: "Crime", count: 1 }] },
  });
  assert.match(shown, /<strong>4\.0<\/strong>/);
  assert.match(shown, /width:100%.*4 films.*width:25%.*1 film</s);
  assert.match(taste({ filmsRated: 5, taste: { averageRating: 2, likedCount: 0, topGenres: [] } }), /Give a film 4 or 5 stars/);

  const movie = { movieId: 1, title: "Heat (1995)", releaseYear: 1995, genre: "Crime", averageRating: 3.5 };
  const card = (props) => render("/src/components/Common/MovieCard.jsx", { movie, onOpen() {}, ...props });
  assert.match(await card({ myScore: 4 }), /aria-label="Your rating: 4 of 5 stars"/);
  assert.doesNotMatch(await card({ myScore: 4 }), /3\.5/);
  assert.match(await card({}), /★ 3\.5/);
});
