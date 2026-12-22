import { test as base, expect } from "@playwright/test";

export { expect };
export const API = process.env.E2E_API_URL;
export const PASSWORD = process.env.E2E_PASSWORD;

export const test = base.extend({
  // Nothing may leave this computer, and nothing may reach a Django that is already running
  context: async ({ context }, use) => {
    const allowed = [process.env.E2E_WEB_URL, API, process.env.E2E_API_WITHOUT_ML_URL];
    await context.route(
      (url) => url.protocol.startsWith("http") && !allowed.includes(url.origin),
      (route) => route.abort()
    );
    await use(context);
  },
  // Every test fails on an uncaught error in the page, or if the security policy blocks something
  page: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error));
    page.on("console", (message) => {
      if (message.type() === "error" && message.text().includes("Content Security Policy")) errors.push(message.text());
    });
    await use(page);
    expect(errors).toEqual([]);
  },
});

let counter = 0;

/** Registers a new user through the API and returns helpers that act as that user. */
export async function createUser(request, name) {
  const email = `${name.toLowerCase()}-${process.pid}-${Date.now()}-${counter++}@e2e.test`;
  const registered = await request.post(`${API}/auth/register`, { data: { name, email, password: PASSWORD } });
  expect(registered.ok(), await registered.text()).toBeTruthy();
  const login = await request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } });
  const { userId, token } = await login.json();
  const headers = { Authorization: `Bearer ${token}` };
  const call = async (method, path, data) => {
    const response = await request.fetch(`${API}${path}`, { method, headers, data });
    expect(response.ok(), `${method} ${path}: ${response.status()}`).toBeTruthy();
    return response.status() === 204 ? null : response.json();
  };
  return { name, email, userId, get: (path) => call("GET", path), post: (path, data) => call("POST", path, data), put: (path, data) => call("PUT", path, data) };
}

export async function findMovie(request, title) {
  const response = await request.get(`${API}/movies`, { params: { q: title } });
  return (await response.json())[0];
}

export async function signIn(page, email) {
  await page.goto("/auth");
  await page.getByPlaceholder("user@example.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.getByRole("button", { name: /Sign In to Cinema/ }).click();
  await expect(page).not.toHaveURL(/\/auth/);
}
