import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { createRequestHandler } from "../server.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const screenshotOutputLabel = "artifacts/screenshots";
const screenshotDir = join(rootDir, "artifacts", "screenshots");
const viewports = [
  { name: "desktop", width: 1366, height: 900, deviceScaleFactor: 1 },
  { name: "narrow", width: 390, height: 844, deviceScaleFactor: 2 }
];
const routes = [
  "#/",
  "#/manage",
  "#/case/not_exist",
  "#/card/not_exist",
  "#/case/case_verified_bone_soup_001",
  "#/slice/case_verified_bone_soup_001",
  "#/audit/case_verified_bone_soup_001",
  "#/audit-card/case_verified_bone_soup_001",
  "#/review",
  "#/runs"
];

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getFreePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" ? address.port : 0;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function startAppServer() {
  const server = createHttpServer(createRequestHandler({
    rootDir,
    env: {
      ...process.env,
      LLM_PROVIDER: "mock",
      MULTIMODAL_PROVIDER: "mock"
    }
  }));

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address();
  const port = typeof address === "object" ? address.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    async stop() {
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

function findBrowserExecutable() {
  const candidates = [
    process.env.BROWSER_EXECUTABLE,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate));
}

async function waitForJson(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.json();
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }
  const detail = lastError?.message ? ` Last error: ${lastError.message}` : "";
  throw new Error(`Timed out waiting for ${url}.${detail}`);
}

async function openDebugPage(debugPort) {
  const newPageUrl = `http://127.0.0.1:${debugPort}/json/new?about:blank`;
  try {
    const response = await fetch(newPageUrl, { method: "PUT" });
    if (response.ok) return response.json();
  } catch {
    // Fall back to the first existing page below.
  }
  const pages = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`);
  const page = pages.find((item) => item.type === "page");
  if (!page) throw new Error("No browser page is available for smoke verification.");
  return page;
}

function createCdpClient(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl);
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message ?? "CDP command failed"));
      else resolve(message.result ?? {});
      return;
    }
    if (message.method && listeners.has(message.method)) {
      listeners.get(message.method).forEach((listener) => listener(message.params ?? {}));
    }
  });

  return {
    async ready() {
      if (socket.readyState === WebSocket.OPEN) return;
      await new Promise((resolve, reject) => {
        socket.addEventListener("open", resolve, { once: true });
        socket.addEventListener("error", reject, { once: true });
      });
    },
    on(method, listener) {
      if (!listeners.has(method)) listeners.set(method, []);
      listeners.get(method).push(listener);
    },
    send(method, params = {}) {
      const id = nextId++;
      const payload = JSON.stringify({ id, method, params });
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(payload);
      });
    },
    close() {
      socket.close();
    }
  };
}

async function launchBrowser(debugPort, userDataDir) {
  const executable = findBrowserExecutable();
  if (!executable) {
    throw new Error("No Edge or Chrome executable found. Set BROWSER_EXECUTABLE to run browser smoke verification.");
  }

  const browser = spawn(executable, [
    "--headless=new",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank"
  ], {
    stdio: "ignore",
    windowsHide: true
  });

  browser.unref();
  return browser;
}

async function terminateBrowser(browser) {
  if (!browser || browser.killed) return;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 2000);
    browser.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    browser.kill();
  });
}

async function evaluatePage(client) {
  const result = await client.send("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const app = document.querySelector("#app");
      const text = app?.innerText || "";
      const buttonOverflow = [...document.querySelectorAll("button, .button")]
        .filter((item) => item.scrollWidth > item.clientWidth + 4)
        .slice(0, 5)
        .map((item) => item.textContent.trim().slice(0, 80));
      const horizontalOverflow = document.documentElement.scrollWidth > window.innerWidth + 4;
      return {
        appLength: text.trim().length,
        boundaryFound: /不是 AI 独立判断真假|needs_human_review|人工复核|来源/.test(text),
        buttonOverflow,
        horizontalOverflow,
        textSample: text.slice(0, 240),
        title: document.title
      };
    })()`
  });
  return result.result?.value ?? {};
}

function screenshotName(viewportName, route) {
  const slug = route
    .replace(/^#\/?/, "")
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "") || "home";
  return `${viewportName}-${slug}.png`;
}

async function captureScreenshot(client, viewportName, route) {
  await mkdir(screenshotDir, { recursive: true });
  const result = await client.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: true
  });
  const filePath = join(screenshotDir, screenshotName(viewportName, route));
  await writeFile(filePath, Buffer.from(result.data ?? "", "base64"));
  return filePath;
}

async function runSmoke() {
  const appServer = await startAppServer();
  const debugPort = await getFreePort();
  const userDataDir = await mkdtemp(join(tmpdir(), "rumor-browser-smoke-"));
  let browser = null;
  let client = null;
  const failures = [];
  const checkedPages = [];

  try {
    browser = await launchBrowser(debugPort, userDataDir);
    await waitForJson(`http://127.0.0.1:${debugPort}/json/version`, 20000);
    const page = await openDebugPage(debugPort);
    client = createCdpClient(page.webSocketDebuggerUrl);
    await client.ready();

    let consoleErrors = [];
    let httpFailures = [];
    let autoModelRequests = [];
    client.on("Runtime.consoleAPICalled", (params) => {
      if (params.type === "error") consoleErrors.push("console.error");
    });
    client.on("Runtime.exceptionThrown", (params) => {
      consoleErrors.push(params.exceptionDetails?.text ?? "runtime exception");
    });
    client.on("Log.entryAdded", (params) => {
      const text = params.entry?.text ?? "";
      if (params.entry?.level === "error" && !text.startsWith("Failed to load resource")) {
        consoleErrors.push(text || "log error");
      }
    });
    client.on("Network.requestWillBeSent", (params) => {
      const url = params.request?.url ?? "";
      if (url.includes("/api/slice") || url.includes("/api/article-audit")) {
        autoModelRequests.push(url);
      }
    });
    client.on("Network.responseReceived", (params) => {
      const status = params.response?.status ?? 0;
      const url = params.response?.url ?? "";
      if (status >= 400 && !url.endsWith("/favicon.ico")) {
        httpFailures.push(`${status} ${url}`);
      }
    });

    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Log.enable");
    await client.send("Network.enable");

    for (const viewport of viewports) {
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: viewport.deviceScaleFactor,
        mobile: viewport.name === "narrow"
      });

      for (const route of routes) {
        consoleErrors = [];
        httpFailures = [];
        autoModelRequests = [];
        await client.send("Page.navigate", { url: `${appServer.baseUrl}/${route}` });
        await delay(900);
        const pageState = await evaluatePage(client);
        const screenshotPath = await captureScreenshot(client, viewport.name, route);
        const routeFailures = [];

        if (!pageState.appLength) {
          routeFailures.push("#app is empty");
        }
        if (!pageState.boundaryFound) {
          routeFailures.push("missing source / review / AI boundary text");
        }
        if (pageState.buttonOverflow?.length) {
          routeFailures.push(`button text overflow: ${pageState.buttonOverflow.join("; ")}`);
        }
        if (pageState.horizontalOverflow) {
          routeFailures.push("horizontal layout overflow");
        }
        if (consoleErrors.length) {
          routeFailures.push(`console errors: ${consoleErrors.join("; ")}`);
        }
        if (httpFailures.length) {
          routeFailures.push(`HTTP failures: ${httpFailures.join("; ")}`);
        }
        if (route.startsWith("#/slice/") && autoModelRequests.some((url) => url.includes("/api/slice"))) {
          routeFailures.push("slice page auto-triggered /api/slice");
        }
        if (route.startsWith("#/audit/") && autoModelRequests.some((url) => url.includes("/api/article-audit"))) {
          routeFailures.push("audit page auto-triggered /api/article-audit");
        }

        checkedPages.push({
          route,
          viewport: viewport.name,
          appLength: pageState.appLength,
          title: pageState.title,
          screenshotPath,
          textSample: pageState.textSample,
          failures: routeFailures
        });
        if (routeFailures.length) {
          failures.push(`${viewport.name} ${route}: ${routeFailures.join("; ")}`);
        }
      }
    }

    if (failures.length) {
      console.error(JSON.stringify({ ok: false, failures, checkedPages }, null, 2));
      process.exitCode = 1;
      return;
    }

    console.log(JSON.stringify({
      ok: true,
      provider_mode: {
        LLM_PROVIDER: "mock",
        MULTIMODAL_PROVIDER: "mock"
      },
      checked: checkedPages.length,
      screenshots: screenshotDir,
      screenshot_output: screenshotOutputLabel,
      pages: checkedPages.map(({ route, viewport, appLength, title, screenshotPath }) => ({
        route,
        viewport,
        appLength,
        title,
        screenshotPath
      }))
    }, null, 2));
  } finally {
    client?.close();
    await terminateBrowser(browser);
    await appServer.stop();
    try {
      await rm(userDataDir, { recursive: true, force: true });
    } catch {
      // Browser crashpad files can remain locked for a moment on Windows; this
      // should not hide page failures, and the temp profile can be cleaned by OS.
    }
  }
}

async function main() {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await runSmoke();
      return;
    } catch (error) {
      if (attempt === 2) throw error;
      await delay(1000);
    }
  }
}

main().catch((error) => {
  console.error(JSON.stringify({
    ok: false,
    error: {
      code: "browser_smoke_failed",
      message: error?.message ?? "Browser smoke verification failed."
    }
  }, null, 2));
  process.exitCode = 1;
});
