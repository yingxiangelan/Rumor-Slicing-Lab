import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { createRequestHandler } from "../server.mjs";
import { resolvePublicPath } from "../lib/static-server.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const screenshotArtifactPath = "artifacts/screenshots";
const failures = [];

function fail(message) {
  failures.push(message);
}

async function readText(relativePath) {
  return readFile(join(root, relativePath), "utf8");
}

function mustExist(relativePath) {
  if (!existsSync(join(root, relativePath))) {
    fail(`Missing required file: ${relativePath}`);
  }
}

function mustInclude(label, text, patterns) {
  for (const pattern of patterns) {
    if (!pattern.test(text)) {
      fail(`${label} does not include required pattern: ${pattern}`);
    }
  }
}

function checkStaticBoundary() {
  const blocked = [
    "/lib/*",
    "/lib/prompts.mjs",
    "/AGENTS.md",
    "/package.json",
    "/data/runtime-store.json"
  ];

  for (const path of blocked) {
    if (resolvePublicPath(path, root)) {
      fail(`Static server unexpectedly exposes ${path}`);
    }
  }

  if (!resolvePublicPath("/", root)) fail("Static server should expose /");
  if (!resolvePublicPath("/src/main.js", root)) fail("Static server should expose /src/main.js");
  if (!resolvePublicPath("/data/mock-cases.json", root)) {
    fail("Static server should expose /data/mock-cases.json");
  }
}

function checkNoRealKeys(label, text) {
  const patterns = [
    /sk-[A-Za-z0-9_-]{16,}/,
    /AIza[A-Za-z0-9_-]{16,}/,
    /ghp_[A-Za-z0-9_]{16,}/
  ];
  for (const pattern of patterns) {
    if (pattern.test(text)) {
      fail(`${label} appears to contain a real-looking key: ${pattern}`);
    }
  }
}

function checkNoResponseJson(label, text) {
  if (/response\.json\(\)/.test(text)) {
    fail(`${label} still contains direct response.json() parsing.`);
  }
}

async function checkApiSmoke() {
  const storage = {
    async readState() {
      return { version: 1, cases: [], slice_runs: {}, card_drafts: {}, article_audits: {}, article_audit_reviews: {} };
    }
  };
  const server = createServer(createRequestHandler({
    rootDir: root,
    env: {
      ...process.env,
      LLM_PROVIDER: "mock",
      MULTIMODAL_PROVIDER: "mock"
    },
    storage
  }));

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const { port } = server.address();
    for (const path of ["/api/state", "/api/llm/config", "/api/multimodal/config"]) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        fail(`${path} did not return JSON in API smoke check.`);
        continue;
      }
      const payload = await response.json();
      if (payload.ok !== true) {
        fail(`${path} returned ok !== true in API smoke check.`);
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function run() {
  mustExist("README.md");
  mustExist("docs/demo/demo-script.md");
  mustExist("docs/demo/acceptance-checklist.md");
  mustExist("docs/demo/presentation-outline.md");
  mustExist("docs/demo/feature-matrix.md");
  mustExist("docs/demo/screenshot-checklist.md");
  mustExist("src/pages/audit-page.js");
  mustExist("src/pages/audit-card-page.js");
  mustExist("src/pages/runs-page.js");
  mustExist("src/pages/slice-page.js");
  mustExist("src/main.js");
  mustExist("START_ALL.cmd");
  mustExist("START_FOR_TEAMMATE.cmd");
  mustExist("START_MOCK.cmd");
  mustExist(".gitignore");
  mustExist(".node-version");
  mustExist(".env.example");
  mustExist("data/runtime-store.example.json");
  mustExist("scripts/check-environment.mjs");
  mustExist("scripts/verify-local-llm-slice.mjs");
  mustExist("scripts/verify-local-article-audit.mjs");
  mustExist("scripts/verify-local-proxy-text-chat.mjs");
  mustExist("scripts/seed-demo-runtime.mjs");
  mustExist("scripts/verify-browser-smoke.mjs");

  const packageJson = JSON.parse(await readText("package.json"));
  const readme = await readText("README.md");
  const demoScript = await readText("docs/demo/demo-script.md");
  const checklist = await readText("docs/demo/acceptance-checklist.md");
  const presentationOutline = await readText("docs/demo/presentation-outline.md");
  const featureMatrix = await readText("docs/demo/feature-matrix.md");
  const screenshotChecklist = await readText("docs/demo/screenshot-checklist.md");
  const slicePage = await readText("src/pages/slice-page.js");
  const mainSource = await readText("src/main.js");
  const startAll = await readText("START_ALL.cmd");
  const startForTeammate = await readText("START_FOR_TEAMMATE.cmd");
  const startMock = await readText("START_MOCK.cmd");
  const gitignore = await readText(".gitignore");
  const nodeVersion = await readText(".node-version");
  const envExample = await readText(".env.example");
  const checkEnvironmentScript = await readText("scripts/check-environment.mjs");
  const browserSmokeScript = await readText("scripts/verify-browser-smoke.mjs");
  const runtimeStoreExample = JSON.parse(await readText("data/runtime-store.example.json"));
  const sliceVerificationScript = await readText("scripts/verify-local-llm-slice.mjs");
  const auditVerificationScript = await readText("scripts/verify-local-article-audit.mjs");
  const proxyTextChatScript = await readText("scripts/verify-local-proxy-text-chat.mjs");
  const seedDemoRuntimeScript = await readText("scripts/seed-demo-runtime.mjs");
  const mockCases = JSON.parse(await readText("data/mock-cases.json"));

  mustInclude(".gitignore", gitignore, [
    /data\/runtime-store\.json/,
    /data\/runtime-store\.json\.backup-\*/,
    /data\/runtime-store\.json\.tmp/,
    /artifacts\/screenshots\//,
    /\.env/,
    /!\.env\.example/,
    /\.npm-cache\//
  ]);

  if (!/^24\s*$/.test(nodeVersion)) {
    fail(".node-version must recommend Node major version 24.");
  }
  if (packageJson.engines?.node !== ">=22") {
    fail("package.json must declare engines.node >=22.");
  }
  for (const [scriptName, expected] of [
    ["setup:check", "node scripts/check-environment.mjs"],
    ["verify:all", "npm.cmd run setup:check && npm.cmd test && npm.cmd run verify:demo"],
    ["seed:demo", "node scripts/seed-demo-runtime.mjs"],
    ["clean:demo", "node scripts/seed-demo-runtime.mjs --clean"]
  ]) {
    if (packageJson.scripts?.[scriptName] !== expected) {
      fail(`package.json script ${scriptName} must be ${expected}.`);
    }
  }
  mustInclude(".env.example", envExample, [
    /^PORT=/m,
    /^LLM_PROVIDER=/m,
    /^MULTIMODAL_PROVIDER=/m,
    /^OPENAI_COMPATIBLE_BASE_URL=/m,
    /^OPENAI_COMPATIBLE_API_KEY=/m,
    /^OPENAI_COMPATIBLE_MODEL=/m,
    /^BROWSER_EXECUTABLE=/m
  ]);
  if (
    runtimeStoreExample.version !== 1 ||
    !Array.isArray(runtimeStoreExample.cases) ||
    !runtimeStoreExample.slice_runs ||
    !runtimeStoreExample.card_drafts ||
    !runtimeStoreExample.article_audits ||
    !runtimeStoreExample.article_audit_reviews ||
    runtimeStoreExample.updated_at !== ""
  ) {
    fail("data/runtime-store.example.json must contain the empty runtime store structure.");
  }

  if (!Array.isArray(mockCases) || mockCases.length < 10) {
    fail("data/mock-cases.json must contain at least 10 demo-ready cases.");
  }

  const verifiedCases = mockCases.filter((item) => item.source_status === "verified");
  if (verifiedCases.length < 5) {
    fail("data/mock-cases.json must contain at least 5 verified source cases.");
  }

  verifiedCases.forEach((item) => {
    if (!item.source_title || !item.source_material_type || !item.source_material_note) {
      fail(`verified case ${item.id ?? item.title} is missing source material granularity fields.`);
    }
    if (!["full_text", "excerpt", "summary"].includes(item.source_material_type)) {
      fail(`verified case ${item.id ?? item.title} has invalid source_material_type.`);
    }
    if (!item.source_url || item.source_url.startsWith("mock:") || !item.source_name || !item.published_at) {
      fail(`verified case ${item.id ?? item.title} is missing traceable source metadata.`);
    }
    const hasEvidenceExcerpt = Array.isArray(item.evidence_points) &&
      item.evidence_points.some((point) => point?.source_excerpt);
    if (!hasEvidenceExcerpt) {
      fail(`verified case ${item.id ?? item.title} is missing evidence_points.source_excerpt.`);
    }
  });

  const runtimeStorePath = join(root, "data", "runtime-store.json");
  if (existsSync(runtimeStorePath)) {
    const runtimeState = JSON.parse(await readText("data/runtime-store.json"));
    const seededCaseId = "case_verified_bone_soup_001";
    const seededAudit = runtimeState.article_audits?.[seededCaseId]?.result;
    const seededReviews = runtimeState.article_audit_reviews?.[seededCaseId];
    if (seededAudit && seededReviews) {
      const approvedClaims = (seededAudit.article_claims ?? []).filter((claim) =>
        seededReviews[claim.id]?.status === "approved"
      );
      if (!approvedClaims.some((claim) => Array.isArray(claim.evidence_points) && claim.evidence_points.length > 0)) {
        fail("seeded demo runtime must include at least one approved evidence-backed claim.");
      }
    }
  }

  mustInclude("README.md", readme, [
    /导入文章[\s\S]+文章审查[\s\S]+主张级复核[\s\S]+多点卡片[\s\S]+PNG 导出[\s\S]+AI 链路/,
    /npm\.cmd run dev/,
    /npm\.cmd run verify:demo/,
    /npm\.cmd run verify:browser/,
    /MULTIMODAL_PROVIDER="openai_compatible"/,
    /真实本地模型验收/,
    /verify-local-llm-slice\.mjs/,
    /verify-local-article-audit\.mjs/,
    /verify-local-proxy-text-chat\.mjs/,
    /如何确认本地代理 4142 已启动/,
    /mock/,
    /openai_compatible/,
    /image_payload_unsupported/,
    /不是 AI 独立判断真假/,
    /证据不足/,
    /needs_human_review/
  ]);
  if (packageJson.scripts?.["verify:browser"] !== "node scripts/verify-browser-smoke.mjs") {
    fail("package.json must include verify:browser script.");
  }
  mustInclude("scripts/verify-browser-smoke.mjs", browserSmokeScript, [
    /LLM_PROVIDER:\s*"mock"/,
    /MULTIMODAL_PROVIDER:\s*"mock"/,
    /artifacts\/screenshots/,
    /desktop/,
    /narrow/,
    /Page\.captureScreenshot/,
    /Emulation\.setDeviceMetricsOverride/,
    /Network\.requestWillBeSent/,
    /autoModelRequests/,
    /#\/review/,
    /#\/audit-card\/case_verified_bone_soup_001/,
    /#\/runs/
  ]);
  mustInclude("src/pages/detail-page.js", await readText("src/pages/detail-page.js"), [
    /source_material_type/,
    /人工整理摘要/,
    /AI 基于当前保存材料做结构化转译/,
    /不代表已覆盖原文全部内容/
  ]);

  mustInclude("START_ALL.cmd", startAll, [
    /if not defined COPILOT_DIR/,
    /if not defined COPILOT_CMD/,
    /if not defined OPENAI_COMPATIBLE_BASE_URL/,
    /if not defined OPENAI_COMPATIBLE_MODEL/,
    /LLM_PROVIDER=openai_compatible/,
    /MULTIMODAL_PROVIDER=openai_compatible/,
    /OPENAI_COMPATIBLE_BASE_URL=http:\/\/127\.0\.0\.1:4142\/v1/,
    /OPENAI_COMPATIBLE_MODEL=gemini-3-flash-preview/,
    /START_GEMINI_FLASH_API\.cmd/,
    /START_MOCK\.cmd/,
    /Waiting for Rumor Slice Lab AI/
  ]);
  if (/echo\s+.*OPENAI_COMPATIBLE_API_KEY/i.test(startAll)) {
    fail("START_ALL.cmd must not echo OPENAI_COMPATIBLE_API_KEY.");
  }
  mustInclude("START_MOCK.cmd", startMock, [
    /LLM_PROVIDER=mock/,
    /MULTIMODAL_PROVIDER=mock/,
    /npm\.cmd run dev/,
    /http:\/\/localhost:%PORT%/
  ]);
  if (/gcli2api|START_GEMINI_FLASH_API/.test(startMock)) {
    fail("START_MOCK.cmd must not require the local Copilot proxy.");
  }
  mustInclude("START_FOR_TEAMMATE.cmd", startForTeammate, [
    /npm\.cmd run setup:check/,
    /START_MOCK\.cmd/,
    /mock demo/i,
    /does not require any API key/i
  ]);
  if (/START_GEMINI_FLASH_API/.test(startForTeammate)) {
    fail("START_FOR_TEAMMATE.cmd must not require the local Copilot proxy.");
  }
  mustInclude("scripts/check-environment.mjs", checkEnvironmentScript, [
    /process\.versions\.node/,
    /npm\.cmd|npm --version/,
    /BROWSER_EXECUTABLE/,
    /server\.mjs/,
    /127\.0\.0\.1:4142\/v1/
  ]);
  mustInclude("scripts/verify-local-proxy-text-chat.mjs", proxyTextChatScript, [
    /COPILOT_PROXY_OK/,
    /http:\/\/127\.0\.0\.1:4142\/v1\/chat\/completions/,
    /gemini-3-flash-preview/
  ]);
  if (/runMock|LLM_PROVIDER:\s*"mock"/.test(proxyTextChatScript)) {
    fail("scripts/verify-local-proxy-text-chat.mjs must not fallback to mock.");
  }
  mustInclude("scripts/seed-demo-runtime.mjs", seedDemoRuntimeScript, [
    /课程演示用人工复核样例/,
    /不代表 AI 独立判断真假/,
    /article_audit_reviews/,
    /--force/,
    /--clean/,
    /--no-backup/,
    /RUNTIME_STORE_PATH/,
    /backup/
  ]);

  for (const [label, source] of [
    ["scripts/verify-local-llm-slice.mjs", sliceVerificationScript],
    ["scripts/verify-local-article-audit.mjs", auditVerificationScript]
  ]) {
    mustInclude(label, source, [
      /LLM_PROVIDER:\s*"openai_compatible"/,
      /OPENAI_COMPATIBLE_BASE_URL:\s*"http:\/\/127\.0\.0\.1:4142\/v1"/,
      /OPENAI_COMPATIBLE_MODEL:\s*"gemini-3-flash-preview"/,
      /validation/,
      /needs_human_review/
    ]);
    if (/LLM_PROVIDER:\s*"mock"|runMock/.test(source)) {
      fail(`${label} must not fallback to mock.`);
    }
  }

  mustInclude("docs/demo/demo-script.md", demoScript, [
    /30 秒项目介绍/,
    /文章审查演示/,
    /主张级复核演示/,
    /多点卡片生成演示/,
    /AI 链路解释/
  ]);

  mustInclude("docs/demo/acceptance-checklist.md", checklist, [
    /页面可访问/,
    /PNG 导出/,
    /run log 不泄露 API key/,
    /AI 是结构化转译助手/
  ]);
  for (const [label, doc] of [
    ["docs/demo/presentation-outline.md", presentationOutline],
    ["docs/demo/feature-matrix.md", featureMatrix],
    ["docs/demo/screenshot-checklist.md", screenshotChecklist]
  ]) {
    mustInclude(label, doc, [
      /不是 AI 独立判断真假/,
      /权威来源/,
      /needs_human_review/,
      /Grounded Evidence/,
      /多主张审查/,
      /多点卡片/
    ]);
  }

  checkStaticBoundary();
  checkNoResponseJson("src/pages/slice-page.js", slicePage);
  checkNoResponseJson("src/main.js", mainSource);
  mustInclude("src/pages/slice-page.js", slicePage, [
    /postJson\("\/api\/slice", \{ case: item \}, "Slice API"\)/,
    /from "\.\.\/core\/api-client\.js"/
  ]);
  mustInclude("src/main.js", mainSource, [
    /readApiJson/,
    /postJson/,
    /Array\.isArray\(seedCases\)/,
    /renderLoadError/
  ]);
  if (/async function postJson/.test(mainSource)) {
    fail("src/main.js should not define a duplicate postJson helper.");
  }
  await checkApiSmoke();

  const srcFiles = [
    "src/pages/list-page.js",
    "src/pages/audit-page.js",
    "src/pages/audit-card-page.js",
    "src/pages/runs-page.js",
    "src/core/audit-card-draft.js",
    "src/core/card-png-exporter.js"
  ];
  for (const file of srcFiles) {
    checkNoRealKeys(file, await readText(file));
  }
  checkNoRealKeys("README.md", readme);
  checkNoRealKeys("docs/demo/demo-script.md", demoScript);
  checkNoRealKeys("docs/demo/acceptance-checklist.md", checklist);

  if (failures.length) {
    console.error("Demo readiness check failed:");
    failures.forEach((item) => console.error(`- ${item}`));
    process.exit(1);
  }

  console.log("Demo readiness check passed.");
}

run().catch((error) => {
  console.error("Demo readiness check failed:");
  console.error(`- ${error?.message ?? String(error)}`);
  process.exit(1);
});
