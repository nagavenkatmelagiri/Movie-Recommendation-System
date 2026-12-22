/**
 * Runs the browser tests: npm run test:e2e [-- playwright arguments]
 *
 * Builds the site for production, starts it, Django and the recommendation service on free ports with a temporary
 * database, runs Playwright, then stops everything and drops the database.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const django = path.join(root, "django-backend");
const ml = path.join(root, "ml-recommendation");
const venvPython = process.platform === "win32" ? "venv/Scripts/python.exe" : "venv/bin/python";
const djangoPython = process.env.E2E_DJANGO_PYTHON || path.join(django, venvPython);
const mlPython = process.env.ML_TEST_PYTHON || path.join(ml, venvPython);

for (const python of [djangoPython, mlPython]) {
  if (!fs.existsSync(python)) {
    console.error(`${python} was not found. See "Browser tests" in react-frontend/README.md.`);
    process.exit(1);
  }
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const [apiPort, apiNoMlPort, mlPort, closedPort, webPort] = await Promise.all(Array.from({ length: 5 }, freePort));
const url = (port) => `http://127.0.0.1:${port}`;
const datasetDir = fs.mkdtempSync(path.join(os.tmpdir(), "moviezone-e2e-"));
const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "moviezone-e2e-build-"));
const mlKey = randomBytes(24).toString("hex");
const env = {
  ...process.env,
  PYTHONUNBUFFERED: "1",
  DJANGO_SETTINGS_MODULE: "config.e2e_settings",
  E2E_DATABASE_NAME: `moviezone_e2e_${randomBytes(6).toString("hex")}`,
  E2E_FRONTEND_ORIGIN: url(webPort),
  E2E_ML_URL: url(mlPort),
  E2E_ML_KEY: mlKey,
  E2E_PASSWORD: `E2e-${randomBytes(12).toString("hex")}`,
  E2E_API_URL: url(apiPort),
  VITE_API_BASE_URL: url(apiPort),
  VITE_TMDB_API_KEY: "",
  E2E_API_WITHOUT_ML_URL: url(apiNoMlPort),
  E2E_WEB_URL: url(webPort),
};

const children = [];
function start(name, command, args, options = {}) {
  const log = [];
  const child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"], ...options });
  child.stdout.on("data", (data) => log.push(data));
  child.stderr.on("data", (data) => log.push(data));
  children.push({ name, child, log });
}

async function waitFor(name, address, headers) {
  const { child, log } = children.find((c) => c.name === name);
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      if ((await fetch(address, { headers })).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${name} did not start:\n${Buffer.concat(log).toString().slice(-3000)}`);
}

const database = (...args) => {
  const done = spawnSync(djangoPython, [path.join(here, "database.py"), ...args], { env, stdio: "inherit" });
  if (done.status !== 0) throw new Error(`database.py ${args[0]} failed`);
};

let exitCode = 1;
let cleaned = false;
function cleanUp() {
  if (cleaned) return;
  cleaned = true;
  for (const { child } of children) {
    if (child.exitCode !== null) continue;
    // Python in a Windows virtual environment runs as a child of a launcher
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
    else child.kill();
  }
  for (const dir of [datasetDir, buildDir]) fs.rmSync(dir, { recursive: true, force: true });
  try {
    database("drop");
  } catch (error) {
    exitCode = 1;
    console.error(`${error.message}. Drop the temporary database ${env.E2E_DATABASE_NAME} yourself.`);
  }
}
// Let Ctrl+C reach Playwright, which then returns here
process.on("SIGINT", () => {});
process.on("SIGTERM", () => {});

try {
  database("create", datasetDir);
  const runserver = (port) => ["manage.py", "runserver", `127.0.0.1:${port}`, "--noreload"];
  start("Django", djangoPython, runserver(apiPort), { cwd: django });
  start("Django without recommendations", djangoPython, runserver(apiNoMlPort), {
    cwd: django,
    env: { ...env, E2E_ML_URL: url(closedPort) },
  });
  start("Recommendation service", mlPython, ["-m", "uvicorn", "api.app:app", "--port", String(mlPort)], {
    cwd: ml,
    env: { ...process.env, ML_SERVICE_API_KEY: mlKey, ML_DATASET_DIR: datasetDir, ML_LOAD_ON_STARTUP: "true" },
  });
  const vite = path.join(here, "../node_modules/vite/bin/vite.js");
  const viteOptions = ["--config", path.join(here, "vite.config.mjs"), "--outDir", buildDir];
  const build = spawnSync(process.execPath, [vite, "build", "--emptyOutDir", "--logLevel", "warn", ...viteOptions], { env, stdio: "inherit" });
  if (build.status !== 0) throw new Error("The production build failed");
  start("Vite", process.execPath, [
    vite, "preview", ...viteOptions,
    "--host", "127.0.0.1", "--port", String(webPort), "--strictPort",
  ]);
  await Promise.all([
    waitFor("Django", `${url(apiPort)}/movies?page=1`),
    waitFor("Django without recommendations", `${url(apiNoMlPort)}/movies?page=1`),
    waitFor("Recommendation service", `${url(mlPort)}/ready`, { "X-ML-Service-Key": mlKey }),
    waitFor("Vite", url(webPort)),
  ]);

  const playwright = spawn(
    process.execPath,
    [path.join(here, "../node_modules/@playwright/test/cli.js"), "test", "--config", here, ...process.argv.slice(2)],
    { env, stdio: "inherit" }
  );
  exitCode = await new Promise((resolve) => playwright.on("exit", (code) => resolve(code ?? 1)));
} catch (error) {
  console.error(error.message);
} finally {
  cleanUp();
}
process.exit(exitCode);
