import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import axios from "axios";

// Minimal Web Storage polyfill for Node.js test execution
function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
    clear() {
      store.clear();
    },
  };
}

globalThis.window = {
  sessionStorage: createMemoryStorage(),
  localStorage: createMemoryStorage(),
};

const {
  api,
  API_BASE_URL,
  extractApiErrorMessage,
  registerAuthHandlers,
  resetRefreshStateForTests,
} = await import("../src/services/apiConfig.js");
const authStorage = await import("../src/services/authStorage.js");
const authService = await import("../src/services/authService.js");
const movieService = await import("../src/services/movieService.js");
const ratingService = await import("../src/services/ratingService.js");
const watchlistService = await import("../src/services/watchlistService.js");
const socialService = await import("../src/services/socialService.js");
const chatService = await import("../src/services/chatService.js");
const adminService = await import("../src/services/adminService.js");
const recommendationService = await import("../src/services/recommendationService.js");
const displayHelpers = await import("../src/services/displayHelpers.js");
const sharedMovie = await import("../src/services/sharedMovie.js");
const movieSaveService = await import("../src/services/movieSaveService.js");

function makeAxiosResponse(config, status, data) {
  return {
    data,
    status,
    statusText: String(status),
    headers: {},
    config,
  };
}

function makeAxiosError(config, status, data) {
  const err = new Error(`Request failed with status code ${status}`);
  err.config = config;
  err.response = makeAxiosResponse(config, status, data);
  err.isAxiosError = true;
  return err;
}

function withMockAdapter(handler) {
  const prevApiAdapter = api.defaults.adapter;
  const prevGlobalAdapter = axios.defaults.adapter;
  api.defaults.adapter = handler;
  axios.defaults.adapter = handler;
  return () => {
    api.defaults.adapter = prevApiAdapter;
    axios.defaults.adapter = prevGlobalAdapter;
  };
}

test.beforeEach(() => {
  globalThis.window.sessionStorage.clear();
  globalThis.window.localStorage.clear();
  registerAuthHandlers({});
  resetRefreshStateForTests();
});

test("API_BASE_URL defaults to Django port 8000", () => {
  assert.equal(API_BASE_URL, "http://localhost:8000");
});

test("Auth lifecycle: register, login, me, logout, and error extraction", async () => {
  const calls = [];
  const restore = withMockAdapter(async (config) => {
    calls.push({ method: config.method, url: config.url, data: config.data, headers: config.headers });
    if (config.url.endsWith("/auth/register")) {
      const body = JSON.parse(config.data);
      assert.equal(body.role, undefined);
      return makeAxiosResponse(config, 201, { userId: 10, email: body.email, role: "USER" });
    }
    if (config.url.endsWith("/auth/login")) {
      return makeAxiosResponse(config, 200, {
        token: "access-1",
        refreshToken: "refresh-1",
        tokenType: "Bearer",
        userId: 10,
        name: "Jane",
        email: "jane@example.com",
        role: "USER",
      });
    }
    if (config.url.endsWith("/auth/me")) {
      assert.equal(config.headers.Authorization, "Bearer access-1");
      return makeAxiosResponse(config, 200, { userId: 10, name: "Jane", email: "jane@example.com", role: "USER" });
    }
    if (config.url.endsWith("/auth/logout")) {
      assert.equal(JSON.parse(config.data).refresh, "refresh-1");
      return makeAxiosResponse(config, 200, { detail: "Logged out." });
    }
    throw makeAxiosError(config, 404, { detail: "Not found" });
  });

  try {
    await authService.registerUser({ name: "Jane", email: "jane@example.com", password: "StrongPass!2026" });
    const loginData = await authService.loginUser({ email: "jane@example.com", password: "StrongPass!2026" });
    assert.equal(loginData.userId, 10);
    assert.equal(authStorage.getAccessToken(), "access-1");
    assert.equal(authStorage.getRefreshToken(), "refresh-1");
    assert.equal(globalThis.window.localStorage.getItem("token"), null);

    const me = await authService.fetchCurrentUser();
    assert.equal(me.email, "jane@example.com");

    await authService.logoutUser();
    assert.equal(authStorage.getAccessToken(), "");
    assert.equal(authStorage.getRefreshToken(), "");
    assert.equal(authStorage.getStoredUser(), null);
  } finally {
    restore();
  }
});

test("Simultaneous 401 responses trigger a single refresh rotation and replay each request once", async () => {
  authStorage.setAuthSession({
    token: "expired-access",
    refreshToken: "valid-refresh",
    userId: 1,
    email: "u@example.com",
    role: "USER",
  });

  let refreshCount = 0;
  let moviesAttempts = 0;
  let watchlistAttempts = 0;

  const restore = withMockAdapter(async (config) => {
    if (config.url.endsWith("/auth/refresh")) {
      refreshCount += 1;
      assert.equal(JSON.parse(config.data).refresh, "valid-refresh");
      return makeAxiosResponse(config, 200, {
        token: "fresh-access",
        refreshToken: "rotated-refresh",
      });
    }
    if (config.url.endsWith("/movies")) {
      moviesAttempts += 1;
      if (config.headers.Authorization === "Bearer expired-access") {
        throw makeAxiosError(config, 401, { detail: "Token expired" });
      }
      assert.equal(config.headers.Authorization, "Bearer fresh-access");
      return makeAxiosResponse(config, 200, []);
    }
    if (config.url.endsWith("/watchlist/1")) {
      watchlistAttempts += 1;
      if (config.headers.Authorization === "Bearer expired-access") {
        throw makeAxiosError(config, 401, { detail: "Token expired" });
      }
      assert.equal(config.headers.Authorization, "Bearer fresh-access");
      return makeAxiosResponse(config, 200, []);
    }
    throw makeAxiosError(config, 404, {});
  });

  try {
    const [m, w] = await Promise.all([movieService.getMovies(), watchlistService.getWatchlist(1)]);
    assert.deepEqual(m, []);
    assert.deepEqual(w, []);
    assert.equal(refreshCount, 1);
    assert.equal(moviesAttempts, 2);
    assert.equal(watchlistAttempts, 2);
    assert.equal(authStorage.getAccessToken(), "fresh-access");
    assert.equal(authStorage.getRefreshToken(), "rotated-refresh");
  } finally {
    restore();
  }
});

test("Expired refresh token clears auth session and invokes onAuthFailure without recursion", async () => {
  authStorage.setAuthSession({
    token: "expired-access",
    refreshToken: "blacklisted-refresh",
    userId: 1,
    email: "u@example.com",
    role: "USER",
  });

  let failureCalled = 0;
  registerAuthHandlers({
    onAuthFailure: () => {
      failureCalled += 1;
    },
  });

  const restore = withMockAdapter(async (config) => {
    if (config.url.endsWith("/auth/refresh")) {
      throw makeAxiosError(config, 401, { detail: "Token is blacklisted" });
    }
    throw makeAxiosError(config, 401, { detail: "Token expired" });
  });

  try {
    await assert.rejects(() => movieService.getMovies());
    assert.equal(failureCalled, 1);
    assert.equal(authStorage.getAccessToken(), "");
    assert.equal(authStorage.getRefreshToken(), "");
  } finally {
    restore();
  }
});

test("Movies, Ratings, Watchlist, Social, Chat, Admin, and ML services match Django contract", async () => {
  authStorage.setAuthSession({
    token: "admin-jwt",
    refreshToken: "admin-refresh",
    userId: 1,
    email: "admin@example.com",
    role: "ADMIN",
  });

  const calls = [];
  const restore = withMockAdapter(async (config) => {
    calls.push({ method: config.method.toUpperCase(), url: config.url, data: config.data, params: config.params });
    if (config.url === "/movies/trending") return makeAxiosResponse(config, 200, [{ movieId: 1, title: "Toy Story", genre: null, posterUrl: null }]);
    if (config.url === "/movies/search") return makeAxiosResponse(config, 200, []);
    if (config.url === "/movies/1") return makeAxiosResponse(config, 200, { movieId: 1, title: "Toy Story" });
    if (config.url === "/movies/1/average-rating") return makeAxiosResponse(config, 200, 4.5);
    if (config.url === "/ratings" && config.method === "post") {
      const body = JSON.parse(config.data);
      assert.equal(body.user, undefined);
      assert.deepEqual(body.movie, { movieId: 1 });
      return makeAxiosResponse(config, 201, { ratingId: 5, score: 5 });
    }
    if (config.url === "/ratings/history/1") return makeAxiosResponse(config, 200, []);
    if (config.url === "/ratings/friends/1") return makeAxiosResponse(config, 200, []);
    if (config.url === "/ratings/user/1/movie/1") return makeAxiosResponse(config, 200, { score: 5 });
    if (config.url === "/watchlist" && config.method === "post") return makeAxiosResponse(config, 200, { status: "FAVORITE" });
    if (config.url === "/watchlist/1/status/COMPLETED") return makeAxiosResponse(config, 200, []);
    if (config.url === "/watchlist/1/1" && config.method === "delete") return makeAxiosResponse(config, 204, "");
    if (config.url === "/users") return makeAxiosResponse(config, 200, [{ userId: 2, name: "Bob" }]);
    if (config.url === "/follow/1/2") return makeAxiosResponse(config, 200, { following: true });
    if (config.url === "/follow/is-following/1/2") return makeAxiosResponse(config, 200, true);
    if (config.url === "/follow/is-following/1/3") return makeAxiosResponse(config, 200, false);
    if (config.url === "/messages" && config.method === "post") {
      const body = JSON.parse(config.data);
      assert.equal(body.senderId, undefined);
      return makeAxiosResponse(config, 201, { id: 9, ...body });
    }
    if (config.url === "/messages/1/2") return makeAxiosResponse(config, 200, [{ id: 9, message: "Hi" }]);
    if (config.url === "/admin/stats") return makeAxiosResponse(config, 200, { totalUsers: 2 });
    if (config.url === "/admin/users/2/role") throw makeAxiosError(config, 400, { detail: "Cannot demote last active ADMIN." });
    if (config.url === "/ml/1") return makeAxiosResponse(config, 200, [{ movieId: 1, title: "Toy Story" }]);
    if (config.url === "/ml/search") return makeAxiosResponse(config, 200, []);
    if (config.url === "/ml/ai-recommend") throw makeAxiosError(config, 503, { detail: "ML recommendation service is currently unavailable." });
    return makeAxiosResponse(config, 200, []);
  });

  try {
    // Movies
    const trending = await movieService.getTrendingMovies();
    assert.equal(trending[0].posterUrl, null);
    assert.deepEqual(await movieService.searchMoviesByGenre("Sci-Fi"), []);
    assert.equal((await movieService.getMovieById(1)).movieId, 1);
    assert.equal(await movieService.getMovieAverageRating(1), 4.5);

    // Ratings
    await ratingService.submitRating({ movieId: 1, score: 5 });
    assert.deepEqual(await ratingService.getRatingHistory(1), []);
    assert.deepEqual(await ratingService.getFriendsRatings(1), []);
    assert.equal((await ratingService.getUserMovieRating(1, 1)).score, 5);

    // Watchlist
    for (const st of watchlistService.WATCHLIST_STATUSES) {
      assert.ok(["PLAN_TO_WATCH", "WATCHING", "COMPLETED", "FAVORITE"].includes(st));
    }
    await watchlistService.upsertWatchlist({ movieId: 1, status: "FAVORITE" });
    await watchlistService.getWatchlistByStatus(1, "COMPLETED");
    await watchlistService.removeFromWatchlist(1, 1);

    // Social
    const users = await socialService.getUsersDirectory();
    assert.equal(users[0].userId, 2);
    await socialService.followUser(1, 2);
    assert.equal(await socialService.isFollowing(1, 2), true);
    assert.equal(await socialService.isFollowing(1, 3), false);

    // Chat
    const msg = await chatService.sendMessage({ receiverId: 2, message: "Watch this!", sharedMovieId: 1 });
    assert.equal(msg.sharedMovieId, 1);
    assert.equal((await chatService.getConversation(1, 2)).length, 1);

    // Admin
    assert.equal((await adminService.getAdminStats()).totalUsers, 2);
    await assert.rejects(
      () => adminService.updateAdminUserRole(2, "USER"),
      (err) => extractApiErrorMessage(err) === "Cannot demote last active ADMIN."
    );

    // ML
    assert.equal((await recommendationService.getPersonalizedRecommendations(1))[0].movieId, 1);
    assert.deepEqual(await recommendationService.searchRecommendations("Matrix"), []);
    await assert.rejects(
      () => recommendationService.getAiRecommendations("sci-fi"),
      (err) => extractApiErrorMessage(err).includes("unavailable")
    );
  } finally {
    restore();
  }
});

async function captureSaves(changes) {
  const posts = [];
  const restore = withMockAdapter(async (config) => {
    posts.push({ url: config.url, body: JSON.parse(config.data) });
    return makeAxiosResponse(config, 200, { movieId: 5, status: "FAVORITE", notes: "kept" });
  });
  try {
    return { result: await movieSaveService.saveMovieChanges(changes), posts };
  } finally {
    restore();
  }
}

test("A3: private notes go only to the watchlist and reviews only to the rating", async () => {
  const { posts, result } = await captureSaves({
    movieId: 5,
    status: "WATCHING",
    notes: "secret note",
    score: 4,
    reviewText: "public review",
    edited: { status: true, notes: true, rating: true, review: true },
  });
  const rating = posts.find((p) => p.url === "/ratings");
  const watchlist = posts.find((p) => p.url === "/watchlist");
  assert.deepEqual(rating.body, { score: 4, movie: { movieId: 5 }, reviewText: "public review" });
  assert.deepEqual(watchlist.body, { movieId: 5, status: "WATCHING", notes: "secret note", userRating: 4 });
  assert.equal(JSON.stringify(rating.body).includes("secret note"), false);
  assert.equal(JSON.stringify(watchlist.body).includes("public review"), false);
  assert.equal(result.status, "FAVORITE");
});

test("A3: fields the user did not edit are never sent, so nothing stored is overwritten", async () => {
  const { posts } = await captureSaves({
    movieId: 5, status: "PLAN_TO_WATCH", notes: "", score: 0, reviewText: "", edited: {},
  });
  assert.deepEqual(posts, [{ url: "/watchlist", body: { movieId: 5 } }]);

  const onlyNotes = await captureSaves({
    movieId: 5, status: "PLAN_TO_WATCH", notes: "n", score: 3, reviewText: "", edited: { notes: true },
  });
  assert.deepEqual(onlyNotes.posts, [{ url: "/watchlist", body: { movieId: 5, notes: "n", userRating: 3 } }]);
});

test("A3: an existing review can be edited and cleared, and a review needs a rating", async () => {
  const cleared = await captureSaves({ movieId: 5, score: 4, reviewText: "", edited: { review: true } });
  assert.equal(cleared.posts.find((p) => p.url === "/ratings").body.reviewText, "");

  const rerated = await captureSaves({ movieId: 5, score: 2, reviewText: "old", edited: { rating: true } });
  assert.equal("reviewText" in rerated.posts.find((p) => p.url === "/ratings").body, false);

  await assert.rejects(
    () => captureSaves({ movieId: 5, score: 0, reviewText: "Great", edited: { review: true } }),
    /star rating/
  );
});

test("D2: displayHelpers formats zero/missing/real average ratings and matchScore without fabrication", () => {
  assert.equal(displayHelpers.formatAverageRating(0), "Not rated");
  assert.equal(displayHelpers.formatAverageRating(null), "Not rated");
  assert.equal(displayHelpers.formatAverageRating(undefined), "Not rated");
  assert.equal(displayHelpers.formatAverageRating(4.34), "4.3");

  assert.equal(displayHelpers.formatMatchBadge({ movieId: 1 }), "Recommended for you");
  assert.equal(displayHelpers.formatMatchBadge({ movieId: 1, matchScore: null }), "Recommended for you");
  assert.equal(displayHelpers.formatMatchBadge({ movieId: 1, matchScore: 91 }), "91% MATCH");
  assert.equal(displayHelpers.formatMatchBadge({ movieId: 1, matchScore: 0 }), "Popular pick");

  // Source verification: no fabricated 3.8, 4.2, or 98 - idx * 2 in DashboardView, MoviesView, MovieDetailModal
  const dashSrc = fs.readFileSync(path.resolve("src/pages/DashboardView/DashboardView.jsx"), "utf8");
  const moviesSrc = fs.readFileSync(path.resolve("src/pages/MoviesView/MoviesView.jsx"), "utf8");
  const modalSrc = fs.readFileSync(path.resolve("src/components/MovieDetailModal/MovieDetailModal.jsx"), "utf8");
  assert.equal(dashSrc.includes("98 - idx * 2"), false);
  assert.equal(dashSrc.includes('"3.8"'), false);
  assert.equal(dashSrc.includes('"4.2"'), false);
  assert.equal(moviesSrc.includes('"3.8"'), false);
  assert.equal(modalSrc.includes('"3.8"'), false);
});

test("D3 & Phase 8.1.1: AuthView contains no hardcoded demo credentials or unsupported accuracy/catalog claims", () => {
  const authSrc = fs.readFileSync(path.resolve("src/pages/AuthView/AuthView.jsx"), "utf8");
  for (const forbidden of [
    "admin@moviezone.com",
    "admin123",
    "guest@moviezone.com",
    "guest123",
    "demo_jwt_token",
    "98%",
    "Match Accuracy",
    "3,900+",
  ]) {
    assert.equal(authSrc.includes(forbidden), false, `Found forbidden string in AuthView: ${forbidden}`);
  }
});

test("D1 & D5: DashboardView Quick Add uses the non-destructive endpoint and renders rating history; FriendsActivity renders friend ratings", async () => {
  const dashSrc = fs.readFileSync(path.resolve("src/pages/DashboardView/DashboardView.jsx"), "utf8");
  const friendsSrc = fs.readFileSync(path.resolve("src/components/FriendsActivity/FriendsActivity.jsx"), "utf8");

  // Quick add must not use the overwriting upsert
  for (const src of [dashSrc, friendsSrc]) {
    assert.ok(src.includes("quickAddWatchlist(normalizedUserId,"));
    assert.equal(src.includes("upsertWatchlist"), false);
  }
  assert.ok(dashSrc.includes("quickAddPending"));
  assert.ok(dashSrc.includes("Your Recently Rated Movies"));
  assert.ok(dashSrc.includes("history.slice(0, 8).map"));

  assert.ok(friendsSrc.includes("Recent Friend Ratings"));
  assert.ok(friendsSrc.includes("friendsActivity"));
  assert.ok(friendsSrc.includes("r.score"));

  // Verify upsertWatchlist sends PLAN_TO_WATCH without forged userId
  authStorage.setAuthSession({ token: "jwt-1", refreshToken: "ref-1", userId: 7, email: "u@example.com", role: "USER" });
  let postedBody = null;
  const restore = withMockAdapter(async (config) => {
    if (config.url === "/watchlist" && config.method === "post") {
      postedBody = JSON.parse(config.data);
      return makeAxiosResponse(config, 201, { movieId: 55, status: "PLAN_TO_WATCH" });
    }
    throw makeAxiosError(config, 500, {});
  });
  try {
    const res = await watchlistService.upsertWatchlist({ movieId: 55, status: "PLAN_TO_WATCH", notes: "", userRating: 0 });
    assert.equal(res.status, "PLAN_TO_WATCH");
    assert.equal(postedBody.movieId, 55);
    assert.equal(postedBody.userId, undefined);
  } finally {
    restore();
  }
});

test("A5: quick add sends no status, notes or rating, and reports the entry that is stored", async () => {
  const requests = [];
  const restore = withMockAdapter(async (config) => {
    requests.push({ method: config.method, url: config.url, data: config.data });
    return makeAxiosResponse(config, 200, { movieId: 55, status: "FAVORITE", notes: "keep me" });
  });
  try {
    const entry = await watchlistService.quickAddWatchlist(7, 55);
    assert.deepEqual(requests, [{ method: "post", url: "/watchlist/7/55", data: undefined }]);
    assert.equal(displayHelpers.formatQuickAddMessage("Heat", entry), '"Heat" is in your Watchlist (Favorite).');
  } finally {
    restore();
  }
});

test("B2: a catalog page sends only the filters in use and returns the total", async () => {
  const sent = [];
  const restore = withMockAdapter(async (config) => {
    sent.push([config.url, config.params]);
    return makeAxiosResponse(config, 200, { count: 3883, next: null, previous: null, results: [{ movieId: 1 }] });
  });
  try {
    const data = await movieService.getMoviePage({ page: 2, keyword: "the matrix", genre: "", minRating: 0, minYear: 1990 });
    assert.deepEqual(data, { movies: [{ movieId: 1 }], count: 3883 });
  } finally {
    restore();
  }
  assert.deepEqual(sent, [["/movies", { page: 2, pageSize: 24, keyword: "the matrix", minYear: 1990 }]]);
});

test("B2: no page downloads the whole catalog or swallows a failed load", () => {
  const read = (file) => fs.readFileSync(path.resolve("src", file), "utf8");
  for (const file of [
    "App.jsx",
    "pages/MoviesView/MoviesView.jsx",
    "pages/AdminView/AdminView.jsx",
    "pages/DashboardView/DashboardView.jsx",
    "components/FriendsActivity/FriendsActivity.jsx",
  ]) {
    assert.equal(/\bgetMovies\b/.test(read(file)), false, file);
    assert.equal(/catch\(\(\) => \[\]\)/.test(read(file)), false, file);
  }
});

test("C1: the MovieLens ID is sent as a number when given and left out when empty", async () => {
  const bodies = [];
  const restore = withMockAdapter(async (config) => {
    bodies.push(JSON.parse(config.data));
    return { status: 200, data: { movieId: 9 }, headers: {}, config };
  });
  try {
    const movie = { title: "Heat (1995)", genre: "Crime", releaseYear: 1995 };
    await adminService.createAdminMovie({ ...movie, movielensId: "6" });
    await adminService.createAdminMovie({ ...movie, movielensId: null });
  } finally {
    restore();
  }
  assert.deepEqual(bodies, [
    { title: "Heat (1995)", genre: "Crime", releaseYear: 1995, movielensId: 6 },
    { title: "Heat (1995)", genre: "Crime", releaseYear: 1995 },
  ]);
});

test("A5: getWatchlistEntry returns the user's saved entry, or null", async () => {
  const saved = { movieId: 55, status: "COMPLETED", notes: "mine" };
  const restore = withMockAdapter(async (config) => {
    assert.equal(config.url, "/watchlist/7");
    return makeAxiosResponse(config, 200, [{ movieId: 1, status: "WATCHING" }, saved]);
  });
  try {
    assert.deepEqual(await watchlistService.getWatchlistEntry(7, 55), saved);
    assert.equal(await watchlistService.getWatchlistEntry(7, 99), null);
  } finally {
    restore();
  }
});

test("A5: a shared movie that was deleted never falls back to another movie", () => {
  const live = { sharedMovieId: 9, sharedMovieTitle: "Heat", sharedMovieGenre: "Crime" };
  assert.deepEqual(sharedMovie.getSharedMovie(live), { movieId: 9, title: "Heat", genre: "Crime" });
  for (const id of [null, undefined, 0, "", "x"]) {
    assert.equal(sharedMovie.getSharedMovie({ ...live, sharedMovieId: id }), null);
  }
});

test("D4: Expired access token during logout refreshes, sends rotated refresh token, and always clears local storage", async () => {
  // Case 1: Expired access (401) -> refresh succeeds with rotated token -> retry logout sends rotated refresh token
  authStorage.setAuthSession({
    token: "expired-access",
    refreshToken: "old-refresh",
    userId: 1,
    email: "u@example.com",
    role: "USER",
  });

  const logoutCalls = [];
  let refreshCalls = 0;
  const restore1 = withMockAdapter(async (config) => {
    if (config.url.endsWith("/auth/logout")) {
      const body = JSON.parse(config.data);
      logoutCalls.push({ auth: config.headers.Authorization, refresh: body.refresh });
      if (config.headers.Authorization === "Bearer expired-access") {
        throw makeAxiosError(config, 401, { detail: "Token expired" });
      }
      return makeAxiosResponse(config, 200, { detail: "Logged out." });
    }
    if (config.url.endsWith("/auth/refresh")) {
      refreshCalls += 1;
      assert.equal(JSON.parse(config.data).refresh, "old-refresh");
      return makeAxiosResponse(config, 200, {
        token: "new-access",
        refreshToken: "rotated-refresh-2",
      });
    }
    throw makeAxiosError(config, 404, {});
  });

  try {
    await authService.logoutUser();
    assert.equal(refreshCalls, 1);
    assert.equal(logoutCalls.length, 2);
    assert.equal(logoutCalls[0].auth, "Bearer expired-access");
    assert.equal(logoutCalls[1].auth, "Bearer new-access");
    assert.equal(logoutCalls[1].refresh, "rotated-refresh-2");
    assert.equal(authStorage.getAccessToken(), "");
    assert.equal(authStorage.getRefreshToken(), "");
  } finally {
    restore1();
  }

  // Case 2: Expired/blacklisted refresh token during logout still clears local storage
  authStorage.setAuthSession({
    token: "expired-access",
    refreshToken: "blacklisted-refresh",
    userId: 1,
    email: "u@example.com",
    role: "USER",
  });
  const restore2 = withMockAdapter(async (config) => {
    if (config.url.endsWith("/auth/logout")) {
      throw makeAxiosError(config, 401, { detail: "Token expired" });
    }
    if (config.url.endsWith("/auth/refresh")) {
      throw makeAxiosError(config, 401, { detail: "Token is blacklisted" });
    }
    throw makeAxiosError(config, 500, {});
  });
  try {
    await authService.logoutUser();
    assert.equal(authStorage.getAccessToken(), "");
    assert.equal(authStorage.getRefreshToken(), "");
    assert.equal(authStorage.getStoredUser(), null);
  } finally {
    restore2();
  }

  // Case 3: Logout endpoint 500 failure still clears local storage
  authStorage.setAuthSession({
    token: "valid-access",
    refreshToken: "valid-refresh",
    userId: 1,
    email: "u@example.com",
    role: "USER",
  });
  const restore3 = withMockAdapter(async (config) => {
    throw makeAxiosError(config, 500, { detail: "Server error" });
  });
  try {
    await authService.logoutUser();
    assert.equal(authStorage.getAccessToken(), "");
    assert.equal(authStorage.getRefreshToken(), "");
  } finally {
    restore3();
  }
});

test("E: a busy or unreachable server does not log the user out when the token is refreshed", async () => {
  for (const refreshStatus of [429, 503, null]) {
    authStorage.setAuthSession({ token: "expired", refreshToken: "still-good", userId: 1, email: "u@example.com", role: "USER" });
    const restore = withMockAdapter(async (config) => {
      const failed = makeAxiosError(config, config.url.endsWith("/auth/refresh") ? refreshStatus : 401, {});
      if (config.url.endsWith("/auth/refresh") && !refreshStatus) failed.response = undefined;
      throw failed;
    });
    try {
      await assert.rejects(() => movieService.getMovies());
      assert.equal(authStorage.getRefreshToken(), "still-good");
    } finally {
      restore();
    }
  }
});

test("F: waiting for a sleeping server is shared, explained and ends", async () => {
  const { currentWait, isNoticeVisible, onNoticeChange, waitForServer } = await import("../src/services/serverWake.js");
  const seen = [];
  const stop = onNoticeChange(() => seen.push(isNoticeVisible()));
  const times = { retryMs: 5, giveUpMs: 2000, noticeMs: 10 };
  let calls = 0;
  const wakesOnThirdCall = async () => {
    calls += 1;
    if (calls === 1) throw new Error("no answer");
    if (calls === 2) await new Promise((resolve) => setTimeout(resolve, 40));
    return calls >= 3;
  };
  const first = waitForServer(wakesOnThirdCall, times);
  assert.equal(waitForServer(wakesOnThirdCall, times), first);
  assert.equal(await first, true);
  assert.equal(calls, 3);
  assert.deepEqual(seen, [true, false]);
  assert.equal(currentWait(), null);

  assert.equal(await waitForServer(async () => false, { ...times, giveUpMs: 20 }), false);
  stop();
});

test("a request is repeated only while the recommendations are warming up", async () => {
  const { isWarmingUp, retryWhileWarmingUp } = await import("../src/services/warmUp.js");
  const answer = (status, detail) => Object.assign(new Error(String(status)), { response: { status, data: { detail } } });
  const warming = () => answer(503, "Recommendations are warming up. This can take a minute or two, so please try again soon.");
  assert.equal(isWarmingUp(warming()), true);

  const page = Object.assign(new EventTarget(), { hidden: false });
  const run = (answers, options = {}) => {
    const seen = { calls: 0, atOnce: 0, mostAtOnce: 0, waits: 0 };
    const controller = new AbortController();
    const result = retryWhileWarmingUp(
      async () => {
        seen.calls += 1;
        seen.atOnce += 1;
        seen.mostAtOnce = Math.max(seen.mostAtOnce, seen.atOnce);
        await new Promise((resolve) => setTimeout(resolve, 15));
        seen.atOnce -= 1;
        const next = answers[Math.min(seen.calls, answers.length) - 1];
        if (next instanceof Error) throw next;
        return next;
      },
      { signal: controller.signal, page, retryMs: 5, giveUpMs: 2000, onWaiting: () => (seen.waits += 1), ...options }
    );
    return { result, seen, controller };
  };
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const works = run([warming(), warming(), ["film"]]);
  assert.deepEqual(await works.result, ["film"]);
  assert.deepEqual(works.seen, { calls: 3, atOnce: 0, mostAtOnce: 1, waits: 1 });

  const never = run([warming()], { giveUpMs: 60 });
  await assert.rejects(never.result, isWarmingUp);
  assert.ok(never.seen.calls > 1);

  for (const fault of [
    answer(500, "ML recommendation service error."),
    answer(502, "Invalid response from ML recommendation service."),
    answer(503, "ML recommendation service is not configured."),
    new Error("Network Error"),
  ]) {
    const failed = run([fault]);
    await assert.rejects(failed.result, fault);
    assert.deepEqual([failed.seen.calls, failed.seen.waits], [1, 0]);
  }
  const later = run([warming(), answer(500, "ML recommendation service error.")]);
  await assert.rejects(later.result, /500/);
  assert.equal(later.seen.calls, 2);

  const left = run([warming()], { retryMs: 200 });
  await pause(60);
  left.controller.abort();
  await assert.rejects(left.result, { name: "AbortError" });
  assert.equal(left.seen.calls, 1);

  // A hidden tab waits, and that time doesn't count towards giving up
  page.hidden = true;
  const hidden = run([warming(), warming(), ["film"]], { giveUpMs: 100 });
  await pause(250);
  assert.equal(hidden.seen.calls, 1);
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(await hidden.result, ["film"]);
});

test("F: the static site on Render sends the same security policy as nginx", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
  const policy = read("react-frontend/nginx.conf").match(/Content-Security-Policy "([^"]+)"/)[1];
  assert.ok(read("render.yaml").includes(policy.replaceAll("${API_ORIGIN}", "https://*.onrender.com")));
});

test("errors without a readable answer are explained in plain words", async () => {
  const message = extractApiErrorMessage;
  const failed = (status, data) => ({ isAxiosError: true, message: `Request failed with status code ${status}`, response: { status, data } });
  assert.match(message({ isAxiosError: true, code: "ERR_NETWORK", message: "Network Error" }), /can't be reached/);
  assert.match(message({ isAxiosError: true, code: "ECONNABORTED", message: "timeout of 1ms exceeded" }), /too long/);
  assert.match(message(failed(500, "<!doctype html><h1>Server Error</h1>")), /server has a problem/);
  assert.equal(message(failed(404, "<h1>Not Found</h1>"), "Nothing found."), "Nothing found.");
  // Answers of the server itself, and errors raised in the website, stay as they are
  assert.equal(message(failed(401, { detail: "Invalid email or password." })), "Invalid email or password.");
  assert.equal(message(failed(400, "User registered already")), "User registered already");
  assert.equal(message(new Error("Choose a star rating to post your review.")), "Choose a star rating to post your review.");
});

test("signing in and registering never send an old token, and too many tries are explained", async () => {
  const previous = api.defaults.adapter;
  const sent = [];
  api.defaults.adapter = async (config) => {
    sent.push([config.url, Boolean(config.headers.Authorization)]);
    return { data: { token: "t", userId: 1 }, status: 200, headers: {}, config };
  };
  try {
    window.sessionStorage.setItem("mz_access_token", "expired");
    await authService.registerUser({ name: "A", email: "a@example.com", password: "x" });
    await authService.loginUser({ email: "a@example.com", password: "x" });
    await authService.fetchCurrentUser();
  } finally {
    api.defaults.adapter = previous;
    window.sessionStorage.clear();
  }
  assert.deepEqual(sent, [["/auth/register", false], ["/auth/login", false], ["/auth/me", true]]);
  const throttled = { response: { status: 429, data: { detail: "Request was throttled. Expected available in 42 seconds." } } };
  assert.equal(extractApiErrorMessage(throttled), "Too many tries. Please wait 42 seconds, then try again.");
});

test("nginx tells browsers to check for a new version of the site", async () => {
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(new URL("../nginx.conf", import.meta.url), "utf8"), /add_header Cache-Control "no-cache" always;/);
});
