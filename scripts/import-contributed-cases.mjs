import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { createLocalStore } from "../lib/storage/local-store.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const defaultContributedDir = join(rootDir, "data", "contributed-cases");
const defaultMockCasesPath = join(rootDir, "data", "mock-cases.json");
const defaultRuntimePath = join(rootDir, "data", "runtime-store.json");

function clean(value) {
  return String(value ?? "").trim();
}

function compactText(value, maxLength = 180) {
  const text = clean(value).replace(/\s+/g, " ");
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function createCaseId(sourceUrl) {
  const hash = createHash("sha1").update(clean(sourceUrl)).digest("hex").slice(0, 12);
  return `case_contributed_${hash}`;
}

function isHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeEvidencePoints(points = []) {
  return asArray(points)
    .map((point, index) => ({
      claim: clean(point?.claim) || `贡献证据点 ${index + 1}`,
      source_excerpt: clean(point?.source_excerpt),
      source_location: clean(point?.source_location) || `贡献案例包 evidence_points[${index}]`,
      support_level: ["strong", "medium", "weak"].includes(point?.support_level) ? point.support_level : "medium"
    }))
    .filter((point) => point.source_excerpt);
}

export function validateContributedCase(input = {}) {
  const errors = [];
  const evidencePoints = normalizeEvidencePoints(input.evidence_points);

  if (!clean(input.title)) errors.push("missing_title");
  if (!clean(input.source_name)) errors.push("missing_source_name");
  if (!clean(input.source_url)) errors.push("missing_source_url");
  if (clean(input.source_url) && !isHttpUrl(clean(input.source_url))) errors.push("invalid_source_url");
  if (!clean(input.raw_text)) errors.push("missing_raw_text");
  if (!evidencePoints.length) errors.push("missing_evidence_excerpt");

  return errors;
}

export function normalizeContributedCase(input = {}, options = {}) {
  const sourceUrl = clean(input.source_url);
  const title = clean(input.title);
  const rawText = clean(input.raw_text);
  const sourceName = clean(input.source_name);
  const evidencePoints = normalizeEvidencePoints(input.evidence_points);
  const contributor = clean(input.contributor);
  const contributorNotes = clean(input.contributor_notes);
  const correctStatement = clean(input.correct_statement) || "贡献案例包提供了待审核的正确说法，需要来源审核员复核。";
  const sourceExcerpt = evidencePoints[0]?.source_excerpt || compactText(rawText);

  return {
    id: options.id ?? createCaseId(sourceUrl),
    source_status: "pending_review",
    title,
    source_title: title,
    source_material_type: "excerpt",
    source_material_note: "组员离线贡献的候选案例包，需项目审核后才能作为权威来源使用；不能由贡献者自行标记为 verified。",
    source_name: sourceName,
    source_url: sourceUrl,
    published_at: clean(input.published_at) || "待人工确认",
    imported_at: options.now ?? new Date().toISOString(),
    category: clean(input.category) || "other",
    raw_text: rawText,
    images: [],
    rumor_claim: clean(input.rumor_claim) || "需要人工从贡献材料中确认原始说法。",
    verdict: "需核实",
    evidence_points: evidencePoints,
    refutation_logic: [
      {
        step: 1,
        logic: "该案例来自离线贡献包，必须先核对来源 URL、发布机构、发布时间和证据片段。",
        based_on: "contributor_package"
      },
      {
        step: 2,
        logic: "贡献包只能作为候选材料进入本地库，不能自动成为 verified 权威案例。",
        based_on: "review.status"
      }
    ],
    persuasion_tactics: [],
    risk_groups: [],
    correct_statement: correctStatement,
    plain_language_summary: `组员贡献了候选来源材料：${compactText(rawText)}`,
    card_title: title,
    card_body: "该案例仍处于待审核状态；只有完成来源核验、证据复核和人工校验后，才能用于正式展示。",
    card_style_tags: ["离线贡献", "待审核", "需人工复核"],
    visual_suggestions: [
      {
        type: "checklist",
        description: "先核对来源、证据片段和人工复核状态，再考虑生成卡片。"
      }
    ],
    confidence_notes: `离线贡献案例包导入，默认 pending_review。首条证据片段：${compactText(sourceExcerpt)}`,
    needs_human_review: true,
    contributor,
    contributor_notes: contributorNotes,
    review: {
      status: "pending",
      reviewer: "",
      reviewed_at: "",
      notes: contributor
        ? `离线贡献案例包，贡献者：${contributor}。需审核来源、证据片段和贡献说明。`
        : "离线贡献案例包，需审核来源、证据片段和贡献说明。"
    }
  };
}

async function readJsonFile(filePath) {
  const raw = await readFile(filePath, "utf8");
  return JSON.parse(raw);
}

async function readJsonArray(filePath) {
  try {
    const value = await readJsonFile(filePath);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export async function collectContributedCaseFiles(dir = defaultContributedDir) {
  async function walk(currentDir) {
    let entries = [];
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch (error) {
      if (error?.code === "ENOENT") return [];
      throw error;
    }

    const files = [];
    for (const entry of entries) {
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        files.push(...await walk(fullPath));
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".json")) {
        files.push(fullPath);
      }
    }
    return files.sort((left, right) => {
      const leftDepth = relative(dir, left).split(/[\\/]/).length;
      const rightDepth = relative(dir, right).split(/[\\/]/).length;
      return leftDepth - rightDepth || left.localeCompare(right);
    });
  }

  return walk(dir);
}

function createEmptyReport() {
  return {
    added: 0,
    skipped: 0,
    imported: [],
    incompleteFiles: [],
    duplicateUrls: [],
    invalidFiles: [],
    skippedFiles: []
  };
}

export async function importContributedCases(options = {}) {
  const contributedDir = options.contributedDir ?? defaultContributedDir;
  const runtimePath = options.runtimePath ?? defaultRuntimePath;
  const mockCasesPath = options.mockCasesPath ?? defaultMockCasesPath;
  const now = options.now ?? new Date().toISOString();
  const report = createEmptyReport();
  const files = await collectContributedCaseFiles(contributedDir);
  const store = createLocalStore({ filePath: runtimePath });
  const state = await store.readState();
  const mockCases = await readJsonArray(mockCasesPath);
  const seenUrls = new Set([
    ...mockCases.map((item) => clean(item.source_url)).filter(Boolean),
    ...state.cases.map((item) => clean(item.source_url)).filter(Boolean)
  ]);
  const importedCases = [];

  for (const filePath of files) {
    const relPath = relative(options.rootDir ?? rootDir, filePath);
    if (basename(filePath).toLowerCase() === "example-case.json") {
      report.skipped += 1;
      report.skippedFiles.push({ file: relPath, reason: "example_file" });
      continue;
    }

    let parsed;
    try {
      parsed = await readJsonFile(filePath);
    } catch (error) {
      report.skipped += 1;
      report.invalidFiles.push({ file: relPath, error: error?.message ?? "invalid JSON" });
      continue;
    }

    const errors = validateContributedCase(parsed);
    const sourceUrl = clean(parsed.source_url);
    if (errors.length) {
      report.skipped += 1;
      report.incompleteFiles.push({ file: relPath, errors });
      continue;
    }

    if (seenUrls.has(sourceUrl)) {
      report.skipped += 1;
      report.duplicateUrls.push({ file: relPath, source_url: sourceUrl });
      continue;
    }

    const caseItem = normalizeContributedCase(parsed, { now });
    importedCases.push(caseItem);
    seenUrls.add(sourceUrl);
    report.added += 1;
    report.imported.push({
      file: relPath,
      id: caseItem.id,
      title: caseItem.title,
      source_url: caseItem.source_url,
      source_status: caseItem.source_status
    });
  }

  if (importedCases.length) {
    await store.writeState({
      ...state,
      cases: [
        ...importedCases,
        ...state.cases
      ]
    });
  }

  return report;
}

function getSkippedReasonLabel(reason) {
  if (reason === "example_file") return "示例模板，已跳过";
  return reason || "已跳过";
}

export function printReport(report, writeLine = console.log) {
  writeLine("Contributed case import report");
  writeLine(`added: ${report.added}`);
  writeLine(`skipped: ${report.skipped}`);
  if (report.imported.length) {
    writeLine("imported:");
    for (const item of report.imported) {
      writeLine(`- ${item.id} ${item.title} ${item.source_url}`);
    }
  }
  if (report.skippedFiles.length) {
    writeLine("skipped files:");
    for (const item of report.skippedFiles) {
      writeLine(`- ${item.file}: ${getSkippedReasonLabel(item.reason)}`);
    }
  }
  if (report.incompleteFiles.length) {
    writeLine("incomplete files:");
    for (const item of report.incompleteFiles) {
      writeLine(`- ${item.file}: ${item.errors.join(", ")}`);
    }
  }
  if (report.duplicateUrls.length) {
    writeLine("duplicate URLs:");
    for (const item of report.duplicateUrls) {
      writeLine(`- ${item.file}: ${item.source_url}`);
    }
  }
  if (report.invalidFiles.length) {
    writeLine("invalid JSON files:");
    for (const item of report.invalidFiles) {
      writeLine(`- ${item.file}: ${item.error}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await importContributedCases();
  printReport(report);
}
