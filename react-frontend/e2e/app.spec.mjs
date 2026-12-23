import zlib from "node:zlib";
import { API, PASSWORD, createUser, expect, findMovie, signIn, test } from "./helpers.mjs";

const card = (page, title) => page.locator(".cinematic-poster-card", { hasText: title });
const resultCount = (page, text) =>
  page.locator(".catalog-results-header", { hasText: new RegExp(`^${text}\\b`) });
const dialog = (page) => page.locator(".cinematic-modal");
const save = async (page) => {
  await dialog(page).getByRole("button", { name: /Save Changes/ }).click();
  await expect(dialog(page).getByRole("button", { name: /Saved!/ })).toBeVisible();
};

test("register, log in and log out", async ({ page }) => {
  const email = `newcomer-${Date.now()}@e2e.test`;
  await page.goto("/");
  await expect(page).toHaveURL(/\/auth/);
  await page.getByRole("button", { name: "Register" }).click();
  await page.getByPlaceholder("John Doe").fill("Newcomer");
  await page.getByPlaceholder("user@example.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.getByRole("button", { name: /Create Account/ }).click();
  // Registering signs you in as well
  await expect(page).toHaveURL(/\/dashboard/);
  await page.getByRole("button", { name: "Sign Out" }).click();

  // The same email cannot be registered twice, and the message goes away with the form
  await page.getByRole("button", { name: "Register" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAccessibleDescription(/At least 8 characters/);
  await page.getByPlaceholder("John Doe").fill("Newcomer");
  await page.getByPlaceholder("user@example.com").fill(email.toUpperCase());
  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.getByRole("button", { name: /Create Account/ }).click();
  await expect(page.getByText("This email already has an account.")).toBeVisible();
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page.locator(".auth-alert-message")).toHaveCount(0);

  await page.getByPlaceholder("user@example.com").fill(email);
  await page.getByPlaceholder("••••••••").fill("wrong-password");
  await page.getByRole("button", { name: /Sign In to Cinema/ }).click();
  await expect(page.locator(".auth-alert-message")).toContainText("Wrong email or password. If you have no account");
  await expect(page).toHaveURL(/\/auth/);

  await signIn(page, email);
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText("No personalized picks yet")).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.getByRole("button", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/auth/);
  await page.goto("/watchlist");
  await expect(page).toHaveURL(/\/auth/);
});

test("change the name and the password on the profile page", async ({ page, request, browser }) => {
  const user = await createUser(request, "Changer");
  const newPassword = `New-${PASSWORD}`;
  const elsewhere = await browser.newContext({ baseURL: process.env.E2E_WEB_URL });
  const otherPage = await elsewhere.newPage();
  await signIn(otherPage, user.email);

  await signIn(page, user.email);
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page.getByText(user.email)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save name" })).toBeDisabled();
  await page.getByLabel("Name").fill("Changed Name");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Your name is saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Name")).toHaveValue("Changed Name");

  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByLabel("Current password", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Current password", { exact: true })).not.toHaveAttribute("placeholder");
  const change = async (current) => {
    await page.getByLabel("Current password", { exact: true }).fill(current);
    await page.getByLabel("New password", { exact: true }).fill(newPassword);
    await page.getByRole("button", { name: "Save new password" }).click();
  };
  await change("not-my-password");
  await expect(page.getByText("Your current password is not right.")).toBeVisible();
  await change(PASSWORD);
  await expect(page.getByText("Your password is changed.")).toBeVisible();
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);

  // This session goes on, also when it needs a new token; the other one ends
  for (const tab of [page, otherPage]) {
    await tab.evaluate(() => sessionStorage.setItem("mz_access_token", "expired"));
    await tab.goto("/profile");
  }
  await expect(page.getByText(user.email)).toBeVisible();
  await expect(otherPage).toHaveURL(/\/auth/);
  await elsewhere.close();
  const login = (password) => request.post(`${API}/auth/login`, { data: { email: user.email, password } });
  expect((await login(PASSWORD)).status()).toBe(401);
  expect((await login(newPassword)).status()).toBe(200);
});

test("the profile shows my numbers, taste, rated films and favorites", async ({ page, request }) => {
  const user = await createUser(request, "Filmfan");
  await signIn(page, user.email);
  await page.goto("/profile");
  await expect(page.getByRole("heading", { level: 1, name: "Filmfan" })).toBeVisible();
  await expect(page.getByText("You haven't rated any films yet. Rate 5 to see your favorite genres here.")).toBeVisible();
  await page.getByRole("button", { name: "Edit profile" }).click();
  await expect(page.getByLabel("Name")).toBeFocused();

  const movies = await (await request.get(`${API}/movies?page=1`)).json();
  for (const [i, movie] of movies.results.slice(0, 5).entries()) {
    await user.post("/ratings", { score: i === 4 ? 2 : 4, reviewText: i ? null : "Good.", movie: { movieId: movie.movieId } });
  }
  await user.post("/watchlist", { movieId: movies.results[0].movieId, status: "FAVORITE" });
  await page.reload();
  const numbers = page.getByRole("list", { name: "Your numbers" });
  for (const text of ["5 films rated", "1 review", "1 on your watchlist", "0 followers", "0 following"]) {
    await expect(numbers.getByRole("link", { name: text, exact: true })).toBeVisible();
  }
  await expect(page.getByText("From the 4 films you gave 4 or 5 stars.")).toBeVisible();
  const rated = page.locator("#rated .movie-card");
  await expect(rated).toHaveCount(5);
  await expect(rated.first().getByRole("img", { name: "Your rating: 2 of 5 stars" })).toBeVisible();
  await expect(page.locator("#favorites .movie-card")).toHaveCount(1);

  // A rating changed in the film window shows up when it closes
  await rated.first().getByRole("button").click();
  await dialog(page).getByRole("button", { name: /^5 Stars/ }).click();
  await dialog(page).getByRole("button", { name: "Save Changes" }).click();
  await expect(dialog(page).getByText("Saved!")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(rated.first().getByRole("img", { name: "Your rating: 5 of 5 stars" })).toBeVisible();

  await page.route("**/auth/me/activity", (route) => route.fulfill({ status: 503, json: { detail: "Busy." } }));
  await page.reload();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Filmfan");
  await page.unroute("**/auth/me/activity");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(rated).toHaveCount(5);
  await numbers.getByRole("link", { name: /watchlist/ }).click();
  await expect(page).toHaveURL(/\/watchlist/);
});

test("data left by the old site or an expired session does not stop anyone from signing in", async ({ page, request }) => {
  const user = await createUser(request, "Returning");
  await page.goto("/auth");
  await page.evaluate(() => {
    for (const [key, value] of [["token", "old.site.token"], ["userId", "999"], ["email", "old@e2e.test"], ["role", "ADMIN"]]) {
      localStorage.setItem(key, value);
    }
  });
  await signIn(page, user.email);
  await expect(page).toHaveURL(/\/dashboard/);

  await page.evaluate(() => {
    sessionStorage.setItem("mz_access_token", "expired.or.broken");
    sessionStorage.setItem("mz_refresh_token", "expired.or.broken");
  });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/auth/);
  await expect(page.locator(".auth-alert-message")).toContainText("Your session expired");
  await signIn(page, user.email);
  await expect(page).toHaveURL(/\/dashboard/);
});

test("the security policy allows the hosts the site uses and blocks others", async ({ context }) => {
  const page = await context.newPage(); // not the `page` fixture, which fails on blocked content
  await page.goto("/auth");
  const blocked = await page.evaluate(async () => {
    const found = [];
    document.addEventListener("securitypolicyviolation", (event) => found.push(new URL(event.blockedURI).host));
    const add = (tag, props) => document.body.append(Object.assign(document.createElement(tag), props));
    for (const host of ["image.tmdb.org", "m.media-amazon.com", "upload.wikimedia.org", "images.unsplash.com"]) {
      add("img", { src: `https://${host}/x.jpg` });
    }
    for (const host of ["www.youtube.com", "frames.example"]) add("iframe", { src: `https://${host}/embed/x` });
    for (const host of ["fonts.googleapis.com", "styles.example"]) add("link", { rel: "stylesheet", href: `https://${host}/x` });
    for (const host of ["fonts.gstatic.com", "fonts.example"]) await new FontFace("X", `url(https://${host}/x)`).load().catch(() => {});
    for (const host of ["api.themoviedb.org", "data.example"]) await fetch(`https://${host}/x`).catch(() => {});
    add("script", { src: "https://scripts.example/x.js" });
    await new Promise((resolve) => setTimeout(resolve, 500));
    return found.sort();
  });
  expect(blocked).toEqual([
    "api.themoviedb.org", "data.example", "fonts.example", "fonts.googleapis.com", "fonts.gstatic.com", "frames.example", "scripts.example", "styles.example",
  ]);
});

test("a film with TMDB data shows its poster, description and trailer, and TMDB is credited", async ({ page, request }) => {
  const poster = "https://image.tmdb.org/t/p/w500/sample118.png";
  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  await page.route(poster, (route) => route.fulfill({ contentType: "image/png", body: pixel }));
  await signIn(page, (await createUser(request, "Poster")).email);
  await page.goto("/movies");
  await page.getByPlaceholder(/Search by title/).fill("Sample Film 118");
  await expect(card(page, "Sample Film 118").locator(`img[src="${poster}"]`)).toBeVisible();
  await card(page, "Sample Film 118").click();
  await expect(dialog(page)).toContainText("A description from TMDB.");
  await dialog(page).getByRole("button", { name: "Watch Trailer" }).click();
  await expect(dialog(page).locator("iframe")).toHaveAttribute("src", /^https:\/\/www\.youtube\.com\/embed\/sample-t118\?/);
  await dialog(page).getByRole("button", { name: "Close" }).first().click();
  await page.getByRole("link", { name: "Credits" }).click();
  await expect(page.getByText("This product uses the TMDB API but is not endorsed or certified by TMDB.")).toBeVisible();
});

test("the credits open from the sign-in page and survive a refresh, without an account", async ({ page }) => {
  await page.goto("/auth");
  await page.getByRole("link", { name: "Credits" }).click();
  await expect(page).toHaveURL(/\/credits$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Credits", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "MovieLens" })).toBeVisible();
  await expect(page.getByAltText("TMDB")).toBeVisible();
  await page.getByRole("link", { name: "MovieZone" }).click();
  await expect(page.getByRole("button", { name: /Sign In to Cinema/ })).toBeVisible();
});

test("browse the catalog by page, search and filters", async ({ page, request }) => {
  const user = await createUser(request, "Browser");
  const listRequests = [];
  page.on("request", (r) => r.method() === "GET" && r.url().startsWith(`${API}/movies?`) && listRequests.push(r.url()));
  await signIn(page, user.email);
  await page.getByRole("link", { name: /Explore Catalog/ }).click();
  const cards = page.locator(".cinematic-poster-card");
  await expect(resultCount(page, "120 movies")).toBeVisible();
  await expect(cards).toHaveCount(24);
  expect(listRequests.every((url) => url.includes("pageSize="))).toBeTruthy();

  const firstTitle = await cards.first().locator(".card-title").textContent();
  await page.getByRole("button", { name: /Next/ }).click();
  await expect(page.getByText("Page 2 of 5")).toBeVisible();
  await expect(cards.first().locator(".card-title")).not.toHaveText(firstTitle);

  // A search covers the whole catalog and starts again at page 1
  const search = page.getByPlaceholder(/Search by title/);
  await search.fill("The Matrix");
  await expect(resultCount(page, "1 movie")).toBeVisible();
  await expect(cards).toHaveCount(1);
  await expect(card(page, "The Matrix")).toBeVisible();
  await search.fill("a bug's life");
  await expect(card(page, "A Bug's Life")).toBeVisible();
  await search.fill("sci-fi");
  await expect(resultCount(page, "2 movies")).toBeVisible();
  await search.fill("no such film");
  await expect(page.getByText("No movies matched your filter criteria")).toBeVisible();

  await search.fill("");
  await page.getByRole("button", { name: "Animation" }).click();
  await expect(cards).toHaveCount(2);
  await page.locator(".filter-option-item", { hasText: "Release Era" }).locator("select").selectOption("1990");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(card(page, "Blade Runner")).toHaveCount(0);
});

test("a failed catalog request shows an error and can be retried", async ({ page, request }) => {
  const user = await createUser(request, "Retry");
  await signIn(page, user.email);
  await page.route(`${API}/movies?**`, (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto("/movies");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText("No movies matched")).toHaveCount(0);
  await page.unroute(`${API}/movies?**`);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(resultCount(page, "120 movies")).toBeVisible();
});

test("rate and review a movie, then change only the review", async ({ page, request }) => {
  const user = await createUser(request, "Reviewer");
  await signIn(page, user.email);
  await page.goto("/movies");
  await page.getByPlaceholder(/Search by title/).fill("Toy Story");
  await card(page, "Toy Story").click();
  await dialog(page).getByTitle("4 Stars — Great film!").click();
  await page.locator("#movie-public-review").fill("Lovely film");
  await page.locator("#movie-private-notes").fill("Watch with family");
  await save(page);

  await page.goto("/dashboard");
  await page.locator(".dashboard-section", { hasText: "Your Recently Rated Movies" }).locator(".cinematic-poster-card").click();
  await expect(page.locator("#movie-public-review")).toHaveValue("Lovely film");
  await expect(page.locator("#movie-private-notes")).toHaveValue("Watch with family");
  await expect(dialog(page).getByText("4 Stars — Great film!")).toBeVisible();
  await page.locator("#movie-public-review").fill("Still lovely");
  await save(page);

  const movie = await findMovie(request, "Toy Story");
  const rating = await user.get(`/ratings/user/${user.userId}/movie/${movie.movieId}`);
  expect([rating.score, rating.reviewText]).toEqual([4, "Still lovely"]);
  const [entry] = await user.get(`/watchlist/${user.userId}`);
  expect(entry.notes).toBe("Watch with family");
});

test("Quick Add keeps an existing watchlist entry, and entries can be removed", async ({ page, request }) => {
  const user = await createUser(request, "Keeper");
  const toyStory = await findMovie(request, "Toy Story");
  await user.post("/ratings", { score: 5, movie: { movieId: toyStory.movieId } });
  await signIn(page, user.email);
  const title = await page.locator(".hero-title").textContent();
  const hero = await findMovie(request, title);
  await user.post("/watchlist", { movieId: hero.movieId, status: "FAVORITE", notes: "Do not lose this" });

  await page.getByRole("button", { name: /Quick Add to Watchlist/ }).click();
  await expect(page.getByText(`"${title}" is in your Watchlist (Favorite).`)).toBeVisible();
  await page.getByRole("link", { name: /My Watchlist/ }).click();
  const entry = page.locator(".watchlist-card", { hasText: title });
  await expect(entry).toContainText("Favorite");
  await expect(entry).toContainText("Do not lose this");
  await entry.getByRole("button", { name: /Remove/ }).click();
  await expect(entry).toHaveCount(0);
  expect(await user.get(`/watchlist/${user.userId}`)).toEqual([]);
});

test("follow someone and see their ratings", async ({ page, request }) => {
  const alice = await createUser(request, "Alice");
  const critic = await createUser(request, `Critic${Date.now()}`);
  const movie = await findMovie(request, "Blade Runner");
  await critic.post("/ratings", { score: 5, reviewText: "A classic", movie: { movieId: movie.movieId } });
  await critic.post("/watchlist", { movieId: movie.movieId, notes: "critic secret" });

  await signIn(page, alice.email);
  await page.getByRole("link", { name: /Friends/ }).click();
  await page.getByText("Find Users").click();
  const userCard = page.locator(".ig-user-card", { hasText: critic.name });
  await userCard.getByRole("button", { name: "Follow", exact: true }).click();
  await expect(userCard.getByRole("button", { name: "Following" })).toBeVisible();
  await userCard.getByRole("button", { name: "Message" }).click();
  await page.getByRole("button", { name: "Details" }).click();
  const drawer = page.locator(".ig-details-sidebar");
  await expect(drawer).toContainText("A classic");
  await expect(drawer).toContainText("Blade Runner");
  await expect(page.getByText("critic secret")).toHaveCount(0);
});

test("chat with a stranger, see new messages, and open a shared watchlist", async ({ page, request, context }) => {
  const alice = await createUser(request, "Alice");
  const bob = await createUser(request, `Bob${Date.now()}`);
  const movie = await findMovie(request, "Blade Runner");
  await bob.post("/watchlist", { movieId: movie.movieId, status: "FAVORITE", notes: "bob secret" });
  await bob.post("/messages", { receiverId: alice.userId, message: "Hello Alice" });
  await bob.post("/messages", { receiverId: alice.userId, message: "Are you there?" });

  // Alice follows nobody, but Bob's unread messages are in her inbox
  await signIn(page, alice.email);
  await page.goto("/friends");
  const thread = page.locator(".ig-thread-item", { hasText: bob.name });
  await expect(thread.getByLabel("2 unread messages")).toBeVisible();
  await thread.click();
  await expect(page.locator(".ig-bubble", { hasText: "Are you there?" })).toBeVisible();
  await expect(thread.locator(".ig-unread-badge")).toHaveCount(0);
  await expect(page.locator(".ig-intro-bio")).toContainText("if you follow this person or they share it");

  // New messages arrive without selecting the chat again, and none is shown twice
  await bob.post("/messages", { receiverId: alice.userId, message: "My list", sharedListType: "WATCHLIST" });
  await expect(page.locator(".ig-bubble", { hasText: "My list" })).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".ig-bubble", { hasText: "Hello Alice" })).toHaveCount(1);
  await page.getByRole("button", { name: /Open Shared Watchlist/ }).click();
  await expect(page.locator(".ig-details-sidebar")).toContainText("Blade Runner");
  await expect(page.getByText("bob secret")).toHaveCount(0);

  // Alice shares a movie back; Bob's own page shows it
  await page.getByTitle("Share a movie").click();
  await page.locator(".ig-picker-input").fill("the matrix");
  await page.locator(".ig-picker-item", { hasText: "The Matrix" }).click();
  await page.locator(".ig-dm-input-field").fill("Try this one");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator(".ig-message-row.outgoing", { hasText: "Try this one" })).toContainText("The Matrix (1999)");
  const received = await bob.get(`/messages/user/${bob.userId}`);
  expect(received[0].sharedMovieTitle).toBe("Matrix, The (1999)");

  // Nobody was followed along the way, and another device agrees that everything was read
  expect(await alice.get(`/follow/${alice.userId}`)).toEqual([]);
  const phone = await context.browser().newContext({ baseURL: process.env.E2E_WEB_URL });
  const other = await phone.newPage();
  await signIn(other, alice.email);
  await other.goto("/friends");
  const otherThread = other.locator(".ig-thread-item", { hasText: bob.name });
  await expect(otherThread).toBeVisible();
  await expect(otherThread.locator(".ig-unread-badge")).toHaveCount(0);
  await page.goto("/movies");
  await bob.post("/messages", { receiverId: alice.userId, message: "One more thing" });
  await expect(otherThread.getByLabel("1 unread messages")).toBeVisible({ timeout: 15000 });
  await phone.close();
});

test("a reaction is kept after a reload, reaches the other person, and can be changed or removed", async ({ page, request }) => {
  const alice = await createUser(request, "Alice");
  const bob = await createUser(request, `Bob${Date.now()}`);
  const message = await bob.post("/messages", { receiverId: alice.userId, message: "Seen Blade Runner?" });
  await signIn(page, alice.email);
  const bubble = page.locator(".ig-bubble-wrapper", { hasText: "Seen Blade Runner?" });
  const badge = bubble.locator(".ig-reaction-badge");
  const openChat = async () => {
    await page.goto("/friends");
    await page.locator(".ig-thread-item", { hasText: bob.name }).click();
  };
  await openChat();
  await bubble.hover();
  await bubble.getByRole("button", { name: "React with 🔥" }).click();
  await expect(badge).toHaveText("🔥");
  await openChat(); // a full page load
  await expect(badge).toHaveText("🔥");
  expect((await bob.get("/messages/state")).reactions).toEqual([{ messageId: message.id, userId: alice.userId, emoji: "🔥" }]);

  await bob.put(`/messages/${message.id}/reaction`, { emoji: "😂" });
  await expect(badge).toHaveText("🔥😂", { timeout: 15000 });
  await bubble.getByRole("button", { name: "React with ❤️" }).focus();
  await page.keyboard.press("Enter");
  await expect(badge).toContainText("❤️");
  await expect(badge).not.toContainText("🔥");

  // Any emoji from the list, and who reacted in words
  await bubble.hover();
  await bubble.getByRole("button", { name: "More reactions" }).click();
  await page.getByLabel("Search emojis").fill("dino");
  await page.keyboard.press("Enter");
  await expect(badge).toContainText("🦖");
  await expect(badge).toHaveAccessibleName(new RegExp(`you dinosaur t-rex.*${bob.name} tears of joy`));
  await badge.click();
  const list = page.getByRole("dialog", { name: "Reactions" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("button", { name: "Remove" }).click();
  await expect(badge).toHaveText("😂");

  await bubble.getByRole("button", { name: "React with ❤️" }).press("Enter");
  await expect(badge).toContainText("❤️");
  await bubble.getByRole("button", { name: "React with ❤️" }).press("Enter");
  await expect(badge).toHaveText("😂");
});

test("emojis are added at the cursor, found by word or arrow keys, and shown large on their own", async ({ page, request }) => {
  const alice = await createUser(request, "Alice");
  const bob = await createUser(request, `Bob${Date.now()}`);
  await bob.post("/messages", { receiverId: alice.userId, message: "Popcorn?" });
  await bob.post("/messages", { receiverId: alice.userId, message: "👨‍👩‍👧‍👦👍🏽" });
  await signIn(page, alice.email);
  await page.goto("/friends");
  await page.locator(".ig-thread-item", { hasText: bob.name }).click();
  await expect(page.locator(".ig-bubble.is-emoji")).toHaveText("👨‍👩‍👧‍👦👍🏽");

  const input = page.getByLabel(`Message ${bob.name}`);
  await input.fill("Yes please");
  for (let i = 0; i < 7; i++) await input.press("ArrowLeft");
  await page.getByRole("button", { name: "Add an emoji" }).click();
  await expect(page.getByLabel("Search emojis")).toBeFocused();
  await page.keyboard.type("popcorn");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("Yes🍿 please");
  await page.getByLabel("Search emojis").fill("");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".emoji-grid button:focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("group", { name: "Emojis" })).toHaveCount(0);
  await expect(input).toBeFocused();
  await page.keyboard.type("!");
  await expect(input).toHaveValue("Yes🍿! please");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".ig-bubble", { hasText: "Yes🍿! please" })).toBeVisible();

  // The last one used comes first
  await page.getByRole("button", { name: "Add an emoji" }).click();
  await page.getByRole("region", { name: "Recent" }).getByRole("button", { name: /popcorn/ }).click();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".ig-bubble.is-emoji", { hasText: "🍿" })).toBeVisible();
});

test("on a phone, holding a message shows the reactions", async ({ request, browser }) => {
  const alice = await createUser(request, "Alice");
  const bob = await createUser(request, `Bob${Date.now()}`);
  await bob.post("/messages", { receiverId: alice.userId, message: "Hold me" });
  const phone = await browser.newContext({
    baseURL: process.env.E2E_WEB_URL, viewport: { width: 360, height: 700 }, hasTouch: true, isMobile: true,
  });
  const page = await phone.newPage();
  await signIn(page, alice.email);
  await page.goto("/friends");
  await page.locator(".ig-thread-item", { hasText: bob.name }).tap();
  const bubble = page.locator(".ig-bubble-wrapper", { hasText: "Hold me" });
  const heart = bubble.getByRole("button", { name: "React with ❤️" });
  await expect(heart).toBeHidden();
  const box = await bubble.locator("p").boundingBox();
  const touch = await phone.newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 10, y: box.y + 10 }] });
  await expect(heart).toBeVisible();
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await heart.tap();
  await expect(bubble.locator(".ig-reaction-badge")).toHaveText("❤️");
  await expect(heart).toBeHidden();

  // The same without holding, with an emoji of the full list
  await bubble.getByRole("button", { name: "React to this message" }).tap();
  await bubble.getByRole("button", { name: "More reactions" }).tap();
  await page.getByRole("region", { name: "Smileys" }).getByRole("button", { name: /mind blown/ }).tap();
  await expect(bubble.locator(".ig-reaction-badge")).toHaveText("🤯");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await phone.close();
});

/** A PNG with red on the left and blue on the right. */
function makePng(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row[1 + x * 3 + (x < width / 2 ? 0 : 2)] = 255;
  const pixels = zlib.deflateSync(Buffer.concat(Array(height).fill(row)));
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", head), chunk("IDAT", pixels), chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("change the profile picture: photo with crop, drawing, initial; others see it and an admin can remove it", async ({ page, request, browser }) => {
  const alice = await createUser(request, "Alice");
  const bob = await createUser(request, `Bob${Date.now()}`);
  await alice.post("/messages", { receiverId: bob.userId, message: "New picture!" });
  await signIn(page, alice.email);
  await page.goto("/profile");
  const change = page.getByRole("button", { name: "Change picture" });
  const pictures = page.getByRole("dialog", { name: "Your picture" });
  const save = pictures.getByRole("button", { name: "Save picture" });
  await change.click();
  await expect(save).toBeDisabled();

  const file = page.locator("input[type=file]");
  await file.setInputFiles({ name: "fake.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
  await expect(pictures.getByRole("alert")).toContainText("can't be opened");
  await file.setInputFiles({ name: "x.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") });
  await expect(pictures.getByRole("alert")).toContainText("JPEG, PNG or WebP");

  // Wide: the middle is half red, half blue; moved to its left end it is all red
  await file.setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: makePng(1200, 400) });
  const crop = pictures.locator("canvas");
  const box = await crop.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 5, box.y + 50, { steps: 4 });
  await page.mouse.up();
  await crop.press("ArrowRight");
  await pictures.getByLabel("Zoom").fill("2");
  await save.click();
  await expect(pictures).toHaveCount(0);

  const photo = page.locator(".profile-head .profile-card img");
  await expect.poll(() => photo.evaluate((img) => img.complete && img.naturalWidth)).toBe(320);
  await expect(page.locator(".navbar .avatar img")).toBeVisible();
  const { picture } = await alice.get("/auth/me");
  const color = await page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const context = new OffscreenCanvas(320, 320).getContext("2d");
    context.drawImage(bitmap, 0, 0);
    return [...context.getImageData(300, 160, 1, 1).data];
  }, API + picture);
  expect(color[0]).toBeGreaterThan(200);
  expect(color[2]).toBeLessThan(60);

  // Bob sees it in his chats
  const other = await browser.newContext({ baseURL: process.env.E2E_WEB_URL });
  const bobPage = await other.newPage();
  await signIn(bobPage, bob.email);
  await bobPage.goto("/friends");
  await expect(bobPage.locator(".ig-thread-item .avatar img")).toHaveAttribute("src", API + picture);

  await change.click();
  await pictures.getByRole("button", { name: "Robot" }).click();
  await save.click();
  await expect(page.locator(".profile-head .profile-card svg")).toBeVisible();
  await bobPage.reload();
  await expect(bobPage.locator(".ig-thread-item .avatar svg")).toBeVisible();
  await other.close();
  expect((await request.get(API + picture)).status()).toBe(404);

  const admin = await browser.newContext({ baseURL: process.env.E2E_WEB_URL });
  const adminPage = await admin.newPage();
  await signIn(adminPage, "admin@e2e.test");
  const row = adminPage.locator(".admin-table tr", { hasText: alice.email });
  await expect(row.locator(".avatar svg")).toBeVisible();
  await row.getByRole("button", { name: "Inspect" }).click();
  await adminPage.getByRole("button", { name: "Remove picture" }).click();
  await expect(row.locator(".avatar")).toHaveText("A");
  await expect(adminPage.getByRole("button", { name: "Remove picture" })).toHaveCount(0);
  await admin.close();
  await page.reload();
  await expect(page.locator(".profile-head .profile-card")).toHaveText("A");

  await change.click();
  await pictures.getByRole("button", { name: "Ghost" }).click();
  await save.click();
  await expect(pictures).toHaveCount(0);
  await change.click();
  await pictures.getByRole("button", { name: "Use my initial" }).click();
  await save.click();
  await expect(pictures).toHaveCount(0);
  await expect(page.locator(".profile-head .profile-card")).toHaveText("A");
});

test("the owner can see who has access to the watchlist and stop sharing it", async ({ page, request, context }) => {
  const olga = await createUser(request, "Olga");
  const vic = await createUser(request, `Vic${Date.now()}`);
  const fan = await createUser(request, `Fan${Date.now()}`);
  const movie = await findMovie(request, "Blade Runner");
  await olga.post("/watchlist", { movieId: movie.movieId });
  for (const person of [vic, fan]) {
    await olga.post("/messages", { receiverId: person.userId, message: "My list", sharedListType: "WATCHLIST" });
  }
  await fan.post(`/follow/${fan.userId}/${olga.userId}`);

  const vicContext = await context.browser().newContext({ baseURL: process.env.E2E_WEB_URL });
  const vicPage = await vicContext.newPage();
  await signIn(vicPage, vic.email);
  await vicPage.goto("/friends");
  await vicPage.locator(".ig-thread-item", { hasText: "Olga" }).click();
  const open = vicPage.getByRole("button", { name: /Open Shared Watchlist/ });
  await open.click();
  await expect(vicPage.locator(".ig-details-sidebar")).toContainText("Blade Runner");

  await signIn(page, olga.email);
  await page.goto("/watchlist");
  await page.getByRole("button", { name: "Who can see my watchlist?" }).click();
  const access = page.locator(".watchlist-access-panel");
  await expect(access.locator("li", { hasText: fan.name })).toContainText("shared in chat, follows you");
  await access.locator("li", { hasText: vic.name }).getByRole("button", { name: "Stop sharing" }).click();
  await expect(access.getByRole("status")).toContainText("They can no longer see your watchlist.");
  await expect(access.locator("li", { hasText: vic.name })).toHaveCount(0);
  await access.locator("li", { hasText: fan.name }).getByRole("button", { name: "Stop sharing" }).click();
  await expect(access.getByRole("status")).toContainText("follows you and can still see your watchlist");

  // Vic's open page notices, the list disappears, and the old link says why
  await expect(vicPage.getByText("This watchlist is no longer shared with you.")).toBeVisible({ timeout: 15000 });
  await expect(open).toHaveCount(0);
  await expect(vicPage.locator(".ig-details-sidebar")).not.toContainText("Blade Runner");
  await olga.post("/messages", { receiverId: vic.userId, message: "Here again", sharedListType: "WATCHLIST" });
  await expect(open).toHaveCount(1, { timeout: 15000 });
  await open.click();
  await expect(vicPage.locator(".ig-details-sidebar")).toContainText("Blade Runner");
  await vicContext.close();
});

test("Message opens a chat without following that person", async ({ page, request }) => {
  const alice = await createUser(request, "Alice");
  const dana = await createUser(request, `Dana${Date.now()}`);
  await signIn(page, alice.email);
  await page.goto("/friends");
  await page.getByText("Find Users").click();
  await page.locator(".ig-user-card", { hasText: dana.name }).getByRole("button", { name: "Message" }).click();
  await page.locator(".ig-dm-input-field").fill("Hi Dana");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator(".ig-thread-item", { hasText: dana.name })).toContainText("Hi Dana");
  expect(await alice.get(`/follow/${alice.userId}`)).toEqual([]);
});

test("recommendations and mood search come from the real service", async ({ page, request }) => {
  const user = await createUser(request, "Viewer");
  for (const [title, score] of [["The Matrix", 5], ["Sample Film 010", 2], ["Sample Film 020", 5]]) {
    const movie = await findMovie(request, title);
    await user.post("/ratings", { score, movie: { movieId: movie.movieId } });
  }
  await signIn(page, user.email);
  const picks = page.locator(".dashboard-section", { hasText: "Top Picks For You" });
  await expect(picks.locator(".cinematic-poster-card")).toHaveCount(10);
  await expect(picks.locator(".card-title", { hasText: "The Matrix" })).toHaveCount(0);

  await page.getByPlaceholder(/Fast-paced sci-fi/).fill("sci-fi");
  await page.getByRole("button", { name: /Find Movies/ }).click();
  // Only two films in this catalog fit, and nothing else fills the gap
  await expect(page.locator(".ai-movie-card")).toHaveCount(2);
  await expect(page.locator(".ai-results-grid")).toContainText("Blade Runner");
  await expect(page.locator(".ai-match-badge").first()).toHaveText("100% MATCH");
  await page.getByPlaceholder(/Fast-paced sci-fi/).fill("something good");
  await page.getByRole("button", { name: /Find Movies/ }).click();
  await expect(page.getByText("No film matched your request. Popular picks instead")).toBeVisible();
  await expect(page.locator(".ai-match-badge").first()).toHaveText("Popular pick");
});

const WAKING = "Waking up the recommendations. This can take a minute or two.";

/** The first `times` answers to `path` say that the service is warming up. Returns the times of all requests. */
async function warmUp(page, path, times) {
  const requests = [];
  await page.route(path, (route) => {
    if (route.request().method() === "OPTIONS") return route.continue();
    requests.push(Date.now());
    if (requests.length > times) return route.continue();
    return route.fulfill({
      status: 503,
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { detail: "Recommendations are warming up. This can take a minute or two, so please try again soon." },
    });
  });
  return requests;
}

test("picks and mood search load by themselves once the recommendations are awake", async ({ page, request }) => {
  const user = await createUser(request, "Waker");
  // One rated film, so that there is a trending film to show at the top
  const movie = await findMovie(request, "The Matrix");
  await user.post("/ratings", { score: 5, movie: { movieId: movie.movieId } });
  await page.clock.install();
  const picks = await warmUp(page, `${API}/ml/${user.userId}`, 2);
  await signIn(page, user.email);
  await expect(page.getByText(WAKING)).toBeVisible();
  // The rest of the page doesn't wait
  await expect(page.locator(".hero")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect.poll(() => picks.length).toBe(1);
  await page.clock.runFor(10500);
  await expect.poll(() => picks.length).toBe(2);
  await expect(page.getByText(WAKING)).toBeVisible();
  await page.clock.runFor(10500);
  await expect(page.getByText(WAKING)).toHaveCount(0);
  await expect.poll(() => picks.length).toBe(3);
  await page.clock.runFor(30000);
  expect(picks).toHaveLength(3);

  const mood = await warmUp(page, `${API}/ml/ai-recommend`, 1);
  await page.getByRole("button", { name: "Romance" }).click();
  await expect(page.getByText(WAKING)).toBeVisible();
  await page.clock.runFor(10500);
  await expect(page.locator(".ai-movie-card").first()).toBeVisible();
  expect(mood).toHaveLength(2);
});

test("waiting for the recommendations stops after three minutes, or when the page is left", async ({ page, request }) => {
  const user = await createUser(request, "Sleeper");
  await page.clock.install();
  const picks = await warmUp(page, `${API}/ml/${user.userId}`, 1000);
  await signIn(page, user.email);
  await expect(page.getByText(WAKING)).toBeVisible();
  for (let i = 0; i < 25 && (await page.getByRole("button", { name: "Try again" }).count()) === 0; i += 1) {
    const before = picks.length;
    await page.clock.runFor(10500);
    await expect.poll(() => picks.length).toBe(before + 1);
    await page.waitForTimeout(50);
  }
  await expect(page.getByText(/Recommendations are warming up/)).toBeVisible();
  await expect(page.getByText(WAKING)).toHaveCount(0);
  expect(picks.length).toBeGreaterThan(15);
  expect(picks.length).toBeLessThan(21);

  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(WAKING)).toBeVisible();
  const asked = picks.length;
  await page.getByRole("link", { name: "My Watchlist" }).click();
  await expect(page.getByRole("heading", { name: "Top Picks For You" })).toHaveCount(0);
  await page.clock.runFor(60000);
  expect(picks).toHaveLength(asked);
});

test("when recommendations are down, the dashboard says so and recovers", async ({ page, request }) => {
  const user = await createUser(request, "Patient");
  const movie = await findMovie(request, "The Matrix");
  await user.post("/ratings", { score: 5, movie: { movieId: movie.movieId } });
  // Send these requests to a second Django whose recommendation service is not running
  await page.route(`${API}/ml/**`, (route) =>
    route.continue({ url: route.request().url().replace(API, process.env.E2E_API_WITHOUT_ML_URL) })
  );
  await signIn(page, user.email);
  const picks = page.locator(".dashboard-section", { hasText: "Top Picks For You" });
  await expect(picks.getByRole("alert")).toContainText("currently unavailable");
  await expect(page.getByText("No personalized picks yet")).toHaveCount(0);
  await expect(page.locator(".hero-title")).toBeVisible();

  await page.unroute(`${API}/ml/**`);
  await picks.getByRole("button", { name: "Try again" }).click();
  await expect(picks.locator(".cinematic-poster-card")).toHaveCount(10);
});

test("a normal user cannot open the admin pages; an admin can", async ({ page, request }) => {
  const user = await createUser(request, "Normal");
  await signIn(page, user.email);
  await expect(page.getByRole("link", { name: /Admin Portal/ })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/dashboard/);
  // Pretending to be an admin in the browser does not help: the server decides
  await page.evaluate(() => {
    const stored = JSON.parse(sessionStorage.getItem("mz_user"));
    sessionStorage.setItem("mz_user", JSON.stringify({ ...stored, role: "ADMIN" }));
  });
  const refused = page.waitForResponse(`${API}/admin/users`);
  await page.goto("/admin");
  expect((await refused).status()).toBe(403);
  await expect(page.getByText(user.email)).toHaveCount(0);

  await page.evaluate(() => sessionStorage.clear());
  await signIn(page, "admin@e2e.test");
  await expect(page).toHaveURL(/\/admin/);
  await expect(page.getByText(user.email)).toBeVisible();
  await page.getByRole("button", { name: /Movie Catalog Manager/ }).click();
  await expect(page.getByText("Page 1 of 3")).toBeVisible();
  await page.getByPlaceholder("Search catalog movies...").fill("the matrix");
  await expect(page.locator(".admin-table tbody tr")).toHaveCount(1);
});

/** Elements that stick out of the page sideways, and areas that scroll sideways without being meant to. */
const sidewaysOverflow = (page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (element) => {
      for (let e = element; e && e !== document.body; e = e.parentElement) {
        if (["auto", "scroll"].includes(getComputedStyle(e).overflowX)) return true;
      }
      return false;
    };
    const wide = [...document.querySelectorAll("body *")].filter((element) => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && (box.right > width + 1 || box.left < -1) && !scrolls(element.parentElement);
    });
    const meantToScroll = ".genre-pills-scroll, .admin-table-scroller";
    for (const element of document.querySelectorAll("body *")) {
      const { overflowX } = getComputedStyle(element);
      const inner = element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1;
      if (["auto", "scroll"].includes(overflowX) && inner && !element.matches(meantToScroll)) wide.unshift(element);
    }
    if (document.documentElement.scrollWidth > width) wide.unshift(document.documentElement);
    return wide.slice(0, 15).map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right)}`);
  });

test("a film opens with the keyboard, and its window keeps the focus until it closes", async ({ page, request }) => {
  const user = await createUser(request, "Tabber");
  await signIn(page, user.email);
  await page.goto("/movies");
  const film = page.getByRole("button", { name: "Blade Runner" });
  await film.press("Enter");
  await expect(dialog(page)).toHaveAccessibleName("Blade Runner");
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest("dialog"))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(film).toBeFocused();
});

test("an admin is asked before a movie is deleted", async ({ page, request }) => {
  await signIn(page, "admin@e2e.test");
  await page.getByRole("button", { name: /Movie Catalog Manager/ }).click();
  await page.getByPlaceholder("Search catalog movies...").fill("Sample Film 119");
  await page.getByRole("button", { name: /^Delete Sample Film 119/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect(await findMovie(request, "Sample Film 119")).toBeTruthy();
});

test.describe("on a 375 px wide phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("no page scrolls sideways", async ({ page, request }) => {
    const user = await createUser(request, "Phone");
    const friend = await createUser(request, `Friend-with-a-rather-long-name-${Date.now()}`);
    const movie = await findMovie(request, "The Matrix");
    await user.post("/ratings", { score: 4, reviewText: "W".repeat(120), movie: { movieId: movie.movieId } });
    await user.post("/watchlist", { movieId: movie.movieId, notes: "n".repeat(120) });
    await friend.post("/watchlist", { movieId: movie.movieId });
    await friend.post("/messages", { receiverId: user.userId, message: "m".repeat(150), sharedListType: "WATCHLIST" });
    const fits = async (name) => expect.soft(await sidewaysOverflow(page), name).toEqual([]);

    await page.goto("/auth");
    await fits("sign in");
    await page.getByRole("button", { name: "Register" }).click();
    await fits("register");
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await signIn(page, user.email);
    await expect(page.locator(".hero-title")).toBeVisible();
    await fits("dashboard");
    await page.goto("/movies");
    await page.locator(".cinematic-poster-card").first().click();
    await fits("movie details");
    const close = await dialog(page).getByRole("button", { name: "Close" }).boundingBox();
    const trailer = await dialog(page).locator(".trailer-play-btn").boundingBox();
    expect(trailer.x + trailer.width).toBeLessThanOrEqual(close.x);
    await dialog(page).getByRole("button", { name: "Close" }).click();
    await fits("movies");
    await page.goto("/watchlist");
    await expect(page.locator(".watchlist-card")).toBeVisible();
    await user.post("/messages", { receiverId: friend.userId, message: "x", sharedListType: "WATCHLIST" });
    await page.getByRole("button", { name: "Who can see my watchlist?" }).click();
    await expect(page.locator(".watchlist-access-panel li")).toHaveCount(1);
    await fits("watchlist");
    await page.goto("/profile");
    await expect(page.getByRole("button", { name: "Change password" })).toBeVisible();
    await fits("profile");
    await page.goto("/friends");
    await expect(page.locator(".ig-thread-item")).toBeVisible();
    await fits("friends");
    await page.locator(".ig-thread-item").click();
    await expect(page.locator(".ig-bubble").first()).toBeVisible();
    await fits("chat");
    await page.getByRole("button", { name: /Open Shared Watchlist/ }).click();
    await expect(page.locator(".ig-details-sidebar")).toContainText("Matrix");
    await fits("shared watchlist");
    // On a phone the conversation takes the place of the list
    await expect(page.locator(".ig-thread-item")).toBeHidden();
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await page.getByText("Find Users").click();
    await fits("find users");

    await page.evaluate(() => sessionStorage.clear());
    await signIn(page, "admin@e2e.test");
    await expect(page.locator(".admin-table tbody tr").first()).toBeVisible();
    await fits("admin");
    await page.getByRole("button", { name: /Movie Catalog Manager/ }).click();
    await expect(page.getByText("Page 1 of 3")).toBeVisible();
    await fits("admin movies");
  });
  test("the menu works with the keyboard", async ({ page, request }) => {
    const user = await createUser(request, "Keys");
    await signIn(page, user.email);
    const menu = page.getByRole("button", { name: "Menu" });
    const links = page.getByRole("navigation", { name: "Main" });
    await expect(links).toBeHidden();
    await menu.focus();
    await page.keyboard.press("Enter");
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await expect(links).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(links.getByRole("link", { name: /Dashboard/ })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(links).toBeHidden();
    await expect(menu).toBeFocused();
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/movies/);
    await expect(links).toBeHidden();
    await menu.click();
    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(page).toHaveURL(/\/auth/);
  });
});

test("wide screens keep the full navigation bar", async ({ page }) => {
  await signIn(page, "admin@e2e.test");
  await expect(page.getByRole("button", { name: "Menu" })).toBeHidden();
  await expect(page.getByRole("link", { name: /Admin Portal/ })).toBeVisible();
  for (const width of [1280, 1081, 1080, 768]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await sidewaysOverflow(page), `${width} px`).toEqual([]);
  }
});
