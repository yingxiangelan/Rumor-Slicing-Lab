import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const failures = [];
const warnings = [];
const notes = [];

function ok(message) {
  notes.push(`[ok] ${message}`);
}

function warn(message) {
  warnings.push(`[warn] ${message}`);
}

function fail(message) {
  failures.push(`[fail] ${message}`);
}

function checkNodeVersion() {
  const version = process.versions.node;
  const major = Number(version.split(".")[0]);
  if (Number.isFinite(major) && major >= 22) {
    ok(`Node ${version} satisfies >=22.`);
  } else {
    fail(`Node ${version} is too old. Install Node 22+; Node 24 is recommended.`);
  }
}

function checkNpm() {
  const npmExecPath = process.env.npm_execpath || "";
  const npmUserAgent = process.env.npm_config_user_agent || "";
  if (npmExecPath || npmUserAgent) {
    ok(`npm is available${npmUserAgent ? ` (${npmUserAgent})` : ""}.`);
    return;
  }

  try {
    const version = process.platform === "win32"
      ? execFileSync("cmd.exe", ["/c", "npm.cmd", "--version"], { encoding: "utf8" }).trim()
      : execFileSync("npm", ["--version"], { encoding: "utf8" }).trim();
    ok(`npm is available: ${version}.`);
  } catch (error) {
    const message = error?.message ?? "unknown error";
    if (error?.code === "EPERM" || error?.code === "EINVAL") {
      warn(`Could not execute npm --version in this environment (${message}). If npm.cmd run setup:check launched this script, npm is already available.`);
      return;
    }
    fail(`npm is not available: ${message}`);
  }
}

function browserCandidates() {
  return [
    process.env.BROWSER_EXECUTABLE,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"
  ].filter(Boolean);
}

function checkBrowser() {
  const found = browserCandidates().find((candidate) => existsSync(candidate));
  if (found) {
    ok(`Browser executable found: ${found}`);
  } else {
    fail("No Edge/Chrome executable found. Install a browser or set BROWSER_EXECUTABLE.");
  }
}

function checkRequiredFiles() {
  const required = [
    "package.json",
    "server.mjs",
    "data/mock-cases.json",
    "src/index.html",
    "src/main.js",
    "START_MOCK.cmd",
    "START_ALL.cmd",
    ".env.example",
    ".node-version"
  ];

  for (const relativePath of required) {
    const absolutePath = join(rootDir, relativePath);
    if (existsSync(absolutePath)) {
      ok(`Found ${relativePath}.`);
    } else {
      fail(`Missing ${relativePath}.`);
    }
  }
}

async function checkOptionalLocalProxy() {
  const baseUrl = process.env.OPENAI_COMPATIBLE_BASE_URL || "http://127.0.0.1:4142/v1";
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/models`, {
      headers: { Authorization: "Bearer [setup-check-placeholder]" },
      signal: AbortSignal.timeout(2000)
    });
    if (response.ok) {
      ok(`Optional local OpenAI-compatible proxy is reachable at ${baseUrl}.`);
    } else {
      warn(`Optional local proxy responded with HTTP ${response.status}; mock demo can still run.`);
    }
  } catch {
    warn(`Optional local proxy is not reachable at 127.0.0.1:4142/v1; use START_MOCK.cmd for mock demo.`);
  }
}

async function main() {
  checkNodeVersion();
  checkNpm();
  checkBrowser();
  checkRequiredFiles();
  await checkOptionalLocalProxy();

  for (const line of notes) console.log(line);
  for (const line of warnings) console.warn(line);
  for (const line of failures) console.error(line);

  if (failures.length) {
    console.error("Environment check failed.");
    process.exitCode = 1;
    return;
  }

  console.log(warnings.length ? "Environment check passed with warnings." : "Environment check passed.");
}

main().catch((error) => {
  console.error(`[fail] Environment check crashed: ${error?.message ?? "unknown error"}`);
  process.exitCode = 1;
});
