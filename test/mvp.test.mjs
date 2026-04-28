import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createRequestHandler } from "../server.mjs";
import { fetchArticleHtml } from "../lib/import/article-fetcher.mjs";
import { parseArticleHtml } from "../lib/import/article-parser.mjs";
import { buildUrlCaseDraft } from "../lib/import/case-draft-builder.mjs";
import { importUrls } from "../lib/import/batch-import.mjs";
import { validateImportUrl } from "../lib/import/url-safety.mjs";
import { runMockArticleAuditProvider } from "../lib/llm/article-audit-provider.mjs";
import { runMockSliceProvider } from "../lib/llm/mock-provider.mjs";
import { clearLlmRuns } from "../lib/llm/run-log.mjs";
import { runGeminiMultimodalProvider } from "../lib/multimodal/gemini-provider.mjs";
import { runMockMultimodalProvider } from "../lib/multimodal/mock-provider.mjs";
import {
  getOpenAiCompatibleConfig,
  runOpenAiCompatibleMultimodalProvider
} from "../lib/multimodal/openai-compatible-provider.mjs";
import { runOpenAiCompatibleDiagnostics } from "../lib/multimodal/openai-compatible-diagnostics.mjs";
import { runMultimodalAnalysis } from "../lib/multimodal/provider.mjs";
import { clearMultimodalRuns, getRecentMultimodalRuns } from "../lib/multimodal/run-log.mjs";
import { validateArticleAuditResult } from "../lib/schema/article-audit-schema.mjs";
import { validateMultimodalResult } from "../lib/schema/multimodal-schema.mjs";
import { validateSliceResult } from "../lib/schema/slice-schema.mjs";
import { createLocalStore } from "../lib/storage/local-store.mjs";
import { resolvePublicPath } from "../lib/static-server.mjs";
import {
  cleanSeededDemoState,
  seedDemoRuntimeState
} from "../scripts/seed-demo-runtime.mjs";
import { verifyPendingArticleEvidenceFlow } from "../scripts/verify-pending-article-evidence-flow.mjs";
import { buildImportedCase, buildPendingArticleCase } from "../src/core/case-builder.js";
import {
  evaluateCaseQuality,
  summarizeCaseQuality
} from "../src/core/case-quality.js";
import {
  extractSearchTerms,
  findEvidenceCandidates,
  getAuthorityEvidenceCases,
  summarizeEvidenceCandidate,
  scoreEvidenceCandidate
} from "../src/core/evidence-retrieval.js";
import {
  filterArticleClaims,
  getArticleAuditClaimSummaries,
  getArticleAuditReadiness,
  summarizeArticleAudit
} from "../src/core/article-audit-view-model.js";
import { getEvidenceCandidateViewModel } from "../src/core/evidence-candidate-view-model.js";
import {
  applyArticleClaimReviewUpdate,
  getMatchedEvidenceReviewStatusLabel,
  getMatchedEvidenceReviewStatusTone,
  normalizeArticleClaimReview
} from "../src/core/article-claim-review.js";
import {
  createAuditCardDraft,
  getAuditCardExportDraft,
  getExportableAuditCardClaims,
  isExportableAuditClaim,
  validateAuditCardExport
} from "../src/core/audit-card-draft.js";
import {
  AUDIT_CARD_TEMPLATES,
  renderAuditCardTemplate
} from "../src/core/audit-card-templates.js";
import {
  CARD_TEMPLATES,
  getCardTemplate,
  renderCardTemplate
} from "../src/core/card-templates.js";
import {
  createCardDraft,
  updateCardDraft
} from "../src/core/card-editor-state.js";
import { validateCardExport } from "../src/core/card-export-guard.js";
import {
  exportCardDraftToPng,
  getCardPngFilename,
  renderCardDraftToCanvas,
  sanitizePngFilename,
  wrapCanvasText
} from "../src/core/card-png-exporter.js";
import {
  MULTIMODAL_SYSTEM_PROMPT,
  MULTIMODAL_USER_TEMPLATE
} from "../src/core/multimodal-prompts.js";
import { readApiJson } from "../src/core/api-client.js";
import { SLICE_SYSTEM_PROMPT } from "../src/core/prompts.js";
import { mergeSliceResultIntoCase } from "../src/core/slice-merge.js";
import { getSourceStatusLabel } from "../src/core/source-status.js";
import {
  applyReviewUpdate,
  getReviewCheckLabel,
  getReviewStatusLabel,
  isReviewApproved,
  normalizeReview
} from "../src/core/review-state.js";
import { renderSkippedSliceView } from "../src/components/skipped-slice-view.js";
import { createCaseStore } from "../src/services/case-store.js";
import { createMockSlice, shouldSkipSensitiveInput } from "../src/services/mock-llm.js";
import { extractMockOcrText } from "../src/services/mock-ocr.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const dataPath = join(root, "data", "mock-cases.json");
const tinyPngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";

function createMultimodalRequest(overrides = {}) {
  return {
    image: {
      mime_type: "image/png",
      data_base64: tinyPngBase64,
      ...(overrides.image ?? {})
    },
    context: {
      source_name: "课堂测试来源",
      source_url: "https://example.com/source",
      published_at: "2026-04-24",
      title: "测试文章",
      article_excerpt: "权威来源材料提醒需要核对来源和证据。",
      ocr_text: "紧急转发，这个方法人人都该知道",
      ...(overrides.context ?? {})
    }
  };
}

async function collectJsFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      files.push(fullPath);
    }
  }

  return files;
}

async function startTestServer(extraEnv = {}, options = {}) {
  const server = createHttpServer(createRequestHandler({
    rootDir: options.rootDir ?? root,
    env: {
      ...process.env,
      ...extraEnv
    },
    fetchImpl: options.fetchImpl,
    storage: options.storage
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

async function requestJson(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {})
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  return {
    status: response.status,
    body: await response.json()
  };
}

const completeExportDraft = {
  caseId: "case_export_guard",
  templateId: "myth_fact",
  title: "先看来源，再看证据",
  body: "这张卡片基于来源材料整理，发布前仍需保留来源和复核状态。",
  evidenceIndex: 0,
  evidenceText: "来源材料明确提醒，应核对来源、时间和证据。",
  sourceName: "课堂演示来源",
  sourceUrl: "https://example.com/source",
  sourceStatus: "pending_review",
  needsHumanReview: false,
  rumorClaim: "未经核对的网传说法",
  correctStatement: "应先核对来源、发布时间和证据。",
  refutationLogic: []
};

const completeExportHtml = `
  <article class="rumor-card">
    <h2>先看来源，再看证据</h2>
    <p>原始说法 / 待核对说法：未经核对的网传说法</p>
    <p>来源提示：课堂演示来源 https://example.com/source</p>
    <p>复核状态：needs_human_review: false / 已复核</p>
    <p>本卡片不是 AI 独立判断真假。</p>
  </article>
`;

function createValidArticleAudit(overrides = {}) {
  return {
    status: "completed",
    article_id: overrides.article_id ?? "case_article_audit_test",
    audit_id: overrides.audit_id ?? "audit_test_001",
    provider: overrides.provider ?? "mock",
    model: overrides.model ?? "mock",
    evidence_sufficiency: overrides.evidence_sufficiency ?? "partial",
    article_claims: overrides.article_claims ?? [
      {
        id: "claim_001",
        original_quote: "The article says a popular home method works immediately.",
        normalized_claim: "A home method can immediately solve the described problem.",
        location: "paragraph 1",
        claim_type: "fact",
        evidence_status: "insufficient",
        issue_types: ["来源不明"],
        evidence_points: [{
          source_name: "课堂演示来源",
          source_url: "https://example.com/source",
          source_excerpt: "The source material says readers should verify source, date, and evidence.",
          support_level: "weak"
        }],
        reasoning: "The available article excerpt does not provide enough evidence for the stronger claim.",
        confidence_notes: "Needs human review before any public wording.",
        needs_human_review: true
      },
      {
        id: "claim_002",
        original_quote: "The article frames the method as something everyone should forward.",
        normalized_claim: "The content uses forwarding pressure to increase spread.",
        location: "paragraph 2",
        claim_type: "risk_warning",
        evidence_status: "misleading",
        issue_types: ["夸大风险", "诱导转发"],
        evidence_points: [{
          source_name: "课堂演示来源",
          source_url: "https://example.com/source",
          source_excerpt: "The source material asks users to avoid urgent forwarding before checking evidence.",
          support_level: "medium"
        }],
        reasoning: "The wording emphasizes forwarding before verification.",
        confidence_notes: "This is a discourse-level observation and still needs human confirmation.",
        needs_human_review: true
      },
      {
        id: "claim_003",
        original_quote: "The article mentions a named source but gives no traceable citation.",
        normalized_claim: "The article relies on an authority claim without traceable citation.",
        location: "paragraph 3",
        claim_type: "authority_claim",
        evidence_status: "insufficient",
        issue_types: ["伪装权威", "来源不明"],
        evidence_points: [],
        reasoning: "No traceable source URL or publication metadata is provided for this statement.",
        confidence_notes: "Needs a reviewer to check whether a source exists elsewhere.",
        needs_human_review: true
      }
    ],
    overall_assessment: overrides.overall_assessment ?? {
      risk_level: "medium",
      summary: "The article contains several claims that require claim-level evidence checks; insufficient evidence should stay marked for review.",
      main_issue_types: ["来源不明", "夸大风险"],
      cannot_determine: ["Claims without a traceable citation cannot be determined from the provided article alone."]
    },
    needs_human_review: overrides.needs_human_review ?? true
  };
}

const requiredCaseFields = [
  "id",
  "title",
  "source_name",
  "source_url",
  "published_at",
  "category",
  "raw_text",
  "images",
  "rumor_claim",
  "verdict",
  "evidence_points",
  "refutation_logic",
  "persuasion_tactics",
  "risk_groups",
  "correct_statement",
  "plain_language_summary",
  "card_title",
  "card_body",
  "card_style_tags",
  "confidence_notes",
  "needs_human_review"
];

test("mock cases keep the MVP evidence fields and demo-source caveat", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const demoCases = cases.filter((item) => item.source_status === "demo");

  assert.ok(Array.isArray(cases));
  assert.ok(cases.length >= 3);

  for (const item of cases) {
    for (const field of requiredCaseFields) {
      assert.ok(field in item, `${item.id} is missing ${field}`);
    }

    assert.ok(item.evidence_points.length >= 1);
    assert.ok(item.evidence_points.every((point) => point.source_excerpt));
    assert.ok(item.refutation_logic.every((step) => step.based_on));
  }

  assert.ok(demoCases.length >= 3);
  for (const item of demoCases) {
    assert.match(item.source_name, /演示数据|待替换|未核验/);
    assert.match(item.source_url, /^mock:\/\//);
    assert.equal(item.needs_human_review, true);
    assert.ok(item.confidence_notes.includes("待替换为真实权威来源"));
  }
});

test("verified source cases keep traceable public source metadata", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const verifiedCases = cases.filter((item) => item.source_status === "verified");

  assert.ok(verifiedCases.length >= 3);

  for (const item of verifiedCases) {
    assert.ok(item.source_url);
    assert.doesNotMatch(item.source_url, /^mock:\/\//);
    assert.match(item.source_url, /^https:\/\/www\.piyao\.org\.cn\//);
    assert.ok(item.source_name);
    assert.ok(item.published_at);
    assert.notEqual(item.published_at, "待核验");
    assert.ok(item.evidence_points.length >= 1);
    assert.ok(item.evidence_points.every((point) => point.source_excerpt));
    assert.match(item.confidence_notes, /已核验真实来源/);
  }
});

test("case library contains enough verified material for demo readiness", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const verifiedCases = cases.filter((item) => item.source_status === "verified");

  assert.ok(cases.length >= 10);
  assert.ok(verifiedCases.length >= 5);
  for (const item of verifiedCases) {
    assert.doesNotMatch(item.source_url, /^mock:/);
    assert.ok(item.title);
    assert.ok(item.source_title);
    assert.match(item.source_material_type, /^(full_text|excerpt|summary)$/);
    assert.ok(item.source_material_note);
    assert.ok(item.source_name);
    assert.ok(item.published_at);
    assert.ok(Array.isArray(item.evidence_points) && item.evidence_points.length);
    assert.ok(item.evidence_points.every((point) => point.source_excerpt));
    if (item.source_material_type === "summary") {
      assert.match(item.source_material_note, /摘要|核对原文|未保存完整原文|summary|full article text is not stored|verify source_url/i);
    }
  }
});

test("all cases declare source material granularity", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  for (const item of cases) {
    assert.ok(item.source_title, `${item.id} should keep source_title`);
    assert.ok(item.source_material_type, `${item.id} should keep source_material_type`);
    assert.ok(item.source_material_note, `${item.id} should keep source_material_note`);
    if (item.source_status === "demo") {
      assert.equal(item.source_material_type, "demo");
    }
    assert.doesNotMatch(item.source_material_note, /\?{4,}/);
  }
});

test("pending review source status is labeled for page display", () => {
  assert.equal(getSourceStatusLabel("verified"), "已核验真实来源");
  assert.equal(getSourceStatusLabel("demo"), "演示数据");
  assert.equal(getSourceStatusLabel("pending_review"), "待人工复核");
});

test("case quality helper reports source evidence and demo blockers", () => {
  const caseItem = {
    id: "case_quality",
    title: "质量测试案例",
    source_name: "测试来源",
    source_url: "https://www.piyao.org.cn/test",
    published_at: "2024-02-19",
    raw_text: "来源正文摘要",
    source_title: "来源原始标题",
    source_material_type: "summary",
    source_material_note: "当前为来源摘要，答辩前建议人工核对原文。",
    source_status: "verified",
    evidence_points: [{
      claim: "来源证据可追溯",
      source_excerpt: "短证据片段",
      support_level: "strong"
    }],
    needs_human_review: false
  };
  const audit = createValidArticleAudit({
    article_id: caseItem.id,
    article_claims: [{
      id: "claim_001",
      original_quote: "短证据片段",
      normalized_claim: "来源证据可追溯",
      location: "paragraph 1",
      claim_type: "fact",
      evidence_status: "supported",
      issue_types: ["证据需追溯"],
      evidence_points: [{
        source_name: caseItem.source_name,
        source_url: caseItem.source_url,
        source_excerpt: "短证据片段",
        support_level: "strong"
      }],
      reasoning: "来源材料支持该结构化表达。",
      confidence_notes: "仍需人工复核。",
      needs_human_review: true
    }]
  });
  const quality = evaluateCaseQuality(caseItem, {
    sliceRun: { ok: true },
    articleAudit: { ok: true, result: audit },
    claimReviews: {
      claim_001: { status: "approved" }
    },
    cardDraft: { templateId: "claim_matrix" }
  });

  assert.equal(quality.sourceCompleteness.complete, true);
  assert.equal(quality.hasSourceMaterial, true);
  assert.equal(quality.sourceMaterialType, "summary");
  assert.equal(quality.sourceMaterialIsFullText, false);
  assert.equal(quality.sourceMaterialNeedsManualCheck, true);
  assert.equal(quality.hasTraceableEvidence, true);
  assert.equal(quality.hasSliceRun, true);
  assert.equal(quality.hasArticleAudit, true);
  assert.equal(quality.hasApprovedClaim, true);
  assert.equal(quality.hasExportableCard, true);
  assert.equal(quality.demoReadinessScore, 6);
  assert.deepEqual(quality.blockers, []);
  assert.match(quality.warnings.join("\n"), /来源摘要|人工核对原文/);

  const summary = summarizeCaseQuality([caseItem], new Map([[caseItem.id, quality]]));
  assert.equal(summary.totalCases, 1);
  assert.equal(summary.demoReadyCases, 1);

  const incomplete = evaluateCaseQuality({ id: "bad", title: "", evidence_points: [] });
  assert.equal(incomplete.sourceCompleteness.complete, false);
  assert.equal(incomplete.hasTraceableEvidence, false);
  assert.ok(incomplete.blockers.includes("缺标题"));
  assert.ok(incomplete.blockers.includes("缺来源 URL"));
  assert.ok(incomplete.blockers.includes("缺可追溯证据片段"));
});

test("local evidence retrieval only returns traceable verified authority candidates", () => {
  const verifiedCase = {
    id: "case_verified_bone",
    source_status: "verified",
    title: "骨头汤补钙说法核查",
    source_title: "权威科普：骨头汤补钙并不可靠",
    source_name: "权威科普平台",
    source_url: "https://example.com/bone-soup",
    raw_text: "骨头汤中的钙含量有限，不能把喝骨头汤当作补钙捷径。",
    rumor_claim: "骨头汤最补钙",
    correct_statement: "补钙应看膳食结构和专业建议，不能依赖骨头汤。",
    plain_language_summary: "骨头汤不是补钙捷径。",
    evidence_points: [{
      claim: "骨头汤钙含量有限",
      source_excerpt: "骨头汤中的钙含量有限",
      support_level: "medium"
    }]
  };
  const pendingCase = {
    ...verifiedCase,
    id: "case_pending_user_article",
    source_status: "pending_review",
    source_url: "https://user.example/article"
  };
  const demoCase = {
    ...verifiedCase,
    id: "case_demo",
    source_status: "demo"
  };

  assert.deepEqual(getAuthorityEvidenceCases([verifiedCase, pendingCase, demoCase]).map((item) => item.id), [verifiedCase.id]);

  const terms = extractSearchTerms("网传骨头汤可以补钙，还说食品添加剂都有害。");
  assert.ok(terms.includes("骨头汤"));
  assert.ok(terms.includes("补钙"));

  const scored = scoreEvidenceCandidate("文章说骨头汤补钙很有效，需要核实", verifiedCase);
  assert.equal(scored.case_id, verifiedCase.id);
  assert.equal(scored.source_status, "verified");
  assert.equal(scored.source_url, verifiedCase.source_url);
  assert.ok(scored.score > 0);
  assert.ok(Array.isArray(scored.score_breakdown.title_matches));
  assert.ok(Array.isArray(scored.score_breakdown.source_title_matches));
  assert.ok(Array.isArray(scored.score_breakdown.claim_matches));
  assert.ok(Array.isArray(scored.score_breakdown.evidence_excerpt_matches));
  assert.ok(scored.matched_terms.includes("骨头汤"));

  const pendingScore = scoreEvidenceCandidate("文章说骨头汤补钙很有效，需要核实", pendingCase);
  assert.notEqual(pendingScore.source_status, "verified");
  assert.equal(pendingScore.source_status, "pending_review");
  assert.equal(pendingScore.score, 0);
  assert.deepEqual(pendingScore.matched_terms, []);
  assert.deepEqual(pendingScore.score_breakdown.evidence_excerpt_matches, []);

  const candidates = findEvidenceCandidates("文章说骨头汤补钙很有效，需要核实", [pendingCase, verifiedCase], {
    limit: 3,
    minScore: 1
  });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].case_id, verifiedCase.id);
  assert.equal(candidates[0].source_status, "verified");
  assert.equal(candidates[0].source_name, verifiedCase.source_name);
  assert.equal(candidates[0].source_url, verifiedCase.source_url);
  assert.ok(candidates[0].source_excerpt);

  const candidateSummary = summarizeEvidenceCandidate(candidates[0]);
  assert.match(candidateSummary, /Matched verified case case_verified_bone/);
  assert.ok(candidateSummary.includes(verifiedCase.source_name));
  assert.match(candidateSummary, /matched terms:/);
  assert.match(candidateSummary, /score signals:/);
  assert.match(candidateSummary, /excerpt:/);
  assert.match(candidateSummary, /retrieval assistance only/i);
  assert.match(candidateSummary, /needs human review/i);

  const pendingSummary = summarizeEvidenceCandidate(pendingScore);
  assert.doesNotMatch(pendingSummary, /Matched verified case/);
  assert.doesNotMatch(pendingSummary, /verified authority/i);

  const unrelated = findEvidenceCandidates("手机促销满减活动和快递优惠", [verifiedCase], { minScore: 1 });
  assert.deepEqual(unrelated, []);
});

test("imported case builder creates a complete pending review schema", () => {
  const result = buildImportedCase({
    source_url: "https://example.com/pending-demo",
    source_name: "课堂演示手动录入",
    published_at: "2026-04-24",
    category: "science",
    title: "手动录入演示：某网传说法需要核对来源",
    raw_text: "这是一条课堂演示材料，用于测试导入流程。材料提醒，看到网传健康或科学说法时，应先核对来源、发布时间和证据。",
    ocr_text: "紧急转发，这个方法人人都该知道",
    rumor_claim: "某网传说法未经核对就要求转发。",
    correct_statement: "应先核对来源、发布时间和证据。",
    card_title: "先核来源，再谈结论",
    card_body: "看到要求转发的说法，不要急着扩散。先看来源、时间和证据。"
  }, {
    id: "case_imported_test",
    imported_at: "2026-04-24T17:30:00+08:00"
  });

  assert.equal(result.ok, true);
  const item = result.caseItem;

  for (const field of requiredCaseFields) {
    assert.ok(field in item, `imported case missing ${field}`);
  }
  assert.equal(item.id, "case_imported_test");
  assert.equal(item.source_status, "pending_review");
  assert.equal(item.needs_human_review, true);
  assert.equal(item.review.status, "pending");
  assert.equal(item.verdict, "需核实");
  assert.notEqual(item.source_status, "verified");
  assert.ok(item.evidence_points.length >= 1);
  assert.match(item.evidence_points[0].source_excerpt, /课堂演示材料/);
  assert.equal(item.images.length, 1);
  assert.equal(item.images[0].ocr_text, "紧急转发，这个方法人人都该知道");
  assert.match(item.images[0].source_note, /待核对文本/);
  assert.match(item.confidence_notes, /本地导入材料/);
});

test("imported case builder applies conservative card defaults", () => {
  const result = buildImportedCase({
    source_url: "https://example.com/pending-demo",
    source_name: "课堂演示手动录入",
    title: "手动录入演示：某网传说法需要核对来源",
    raw_text: "材料提醒，看到网传说法时，应先核对来源。"
  }, {
    id: "case_imported_defaults",
    imported_at: "2026-04-24T17:31:00+08:00"
  });

  assert.equal(result.ok, true);
  assert.equal(result.caseItem.card_title, "手动录入演示：某网传说法需要核对来源");
  assert.match(result.caseItem.card_body, /仍需要人工复核/);
});

test("imported case builder rejects missing required fields", () => {
  const result = buildImportedCase({
    source_url: "",
    source_name: "",
    title: "",
    raw_text: ""
  });

  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /标题不能为空/);
  assert.match(result.errors.join("\n"), /原始正文不能为空/);
  assert.match(result.errors.join("\n"), /来源名称不能为空/);
  assert.match(result.errors.join("\n"), /来源 URL 不能为空/);
});

test("pending article builder creates a non-authoritative review case", () => {
  const result = buildPendingArticleCase({
    title: "待审文章：网传健康建议需要核实",
    source_name: "",
    source_url: "",
    raw_text: "这是一篇用户粘贴的待审文章。它包含多个需要拆分和核对的说法，但当前没有匹配权威证据。"
  }, {
    id: "case_user_article_test",
    imported_at: "2026-04-25T12:00:00+08:00"
  });

  assert.equal(result.ok, true);
  const item = result.caseItem;
  assert.equal(item.id, "case_user_article_test");
  assert.equal(item.source_status, "pending_review");
  assert.notEqual(item.source_status, "verified");
  assert.equal(item.needs_human_review, true);
  assert.equal(item.review.status, "pending");
  assert.equal(item.source_name, "用户导入待审文章");
  assert.equal(item.source_url, "");
  assert.equal(item.verdict, "需核实");
  assert.equal(item.source_material_type, "full_text");
  assert.match(item.source_material_note, /不是权威来源/);
  assert.match(item.confidence_notes, /不能生成可发布结论/);
  assert.deepEqual(item.evidence_points, []);

  const invalid = buildPendingArticleCase({ title: "空正文", raw_text: "" });
  assert.equal(invalid.ok, false);
  assert.match(invalid.errors.join("\n"), /请先粘贴需要审查的文章正文/);
});

test("normalizeReview fills legacy review fields", () => {
  const review = normalizeReview({
    status: "pending",
    notes: "旧数据"
  });

  assert.equal(review.status, "pending");
  assert.equal(review.notes, "旧数据");
  assert.equal(review.field_accuracy, "unchecked");
  assert.equal(review.evidence_traceability, "unchecked");
  assert.equal(review.logic_clarity, "unchecked");
  assert.equal(review.card_safety, "unchecked");
});

test("applyReviewUpdate returns a new case and approves human review state", () => {
  const original = {
    id: "case_review_test",
    needs_human_review: true,
    review: {
      status: "pending",
      notes: ""
    }
  };

  const updated = applyReviewUpdate(original, {
    status: "approved",
    field_accuracy: "pass",
    evidence_traceability: "pass",
    logic_clarity: "pass",
    card_safety: "pass",
    notes: "结构化结果和卡片文案可用于展示。"
  }, {
    reviewed_at: "2026-04-24T18:00:00+08:00",
    reviewer: "local-reviewer"
  });

  assert.notEqual(updated, original);
  assert.notEqual(updated.review, original.review);
  assert.equal(original.needs_human_review, true);
  assert.equal(updated.needs_human_review, false);
  assert.equal(updated.review.status, "approved");
  assert.equal(updated.review.reviewed_at, "2026-04-24T18:00:00+08:00");
  assert.equal(updated.review.reviewer, "local-reviewer");
  assert.equal(isReviewApproved(updated.review), true);
});

test("applyReviewUpdate keeps human review required for revision or rejection", () => {
  const base = {
    id: "case_review_revision",
    needs_human_review: false,
    review: {
      status: "approved"
    }
  };

  const needsRevision = applyReviewUpdate(base, { status: "needs_revision" }, {
    reviewed_at: "2026-04-24T18:01:00+08:00"
  });
  const rejected = applyReviewUpdate(base, { status: "rejected" }, {
    reviewed_at: "2026-04-24T18:02:00+08:00"
  });

  assert.equal(needsRevision.needs_human_review, true);
  assert.equal(needsRevision.review.reviewed_at, "2026-04-24T18:01:00+08:00");
  assert.equal(rejected.needs_human_review, true);
  assert.equal(rejected.review.reviewed_at, "2026-04-24T18:02:00+08:00");
});

test("review labels are explicit and do not imply AI truth judgment", () => {
  assert.equal(getReviewStatusLabel("pending"), "待校验");
  assert.equal(getReviewStatusLabel("approved"), "人工校验通过");
  assert.equal(getReviewStatusLabel("needs_revision"), "需要修改");
  assert.equal(getReviewStatusLabel("rejected"), "拒绝展示");
  assert.equal(getReviewCheckLabel("unchecked"), "未检查");
  assert.equal(getReviewCheckLabel("pass"), "通过");
  assert.equal(getReviewCheckLabel("fail"), "未通过");
});

test("mock LLM returns structured JSON without acting as a truth judge", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const result = createMockSlice(cases[0]);

  assert.equal(result.status, "mocked");
  assert.equal(result.is_truth_judgement, false);
  assert.equal(result.needs_human_review, true);
  assert.ok(Array.isArray(result.evidence_points));
  assert.ok(result.confidence_notes.includes("结构化转译"));
});

test("server-side mock provider returns a validated slice run", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const run = await runMockSliceProvider(cases[0]);
  const validation = validateSliceResult(run.parsedResult, cases[0]);

  assert.equal(run.provider, "mock");
  assert.equal(run.model, "mock");
  assert.ok(run.prompt.system.includes("不是独立判断真假"));
  assert.equal(run.parsedResult.status, "mocked");
  assert.equal(validation.valid, true);
  assert.deepEqual(validation.errors, []);
});

test("slice schema validator reports missing fields and evidence shape errors", () => {
  const validation = validateSliceResult({
    status: "ok",
    rumor_claim: "待核对说法",
    evidence_points: [
      {
        claim: "证据点缺少来源片段"
      }
    ],
    needs_human_review: false
  }, {
    needs_human_review: true
  });

  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((error) => error.code === "missing_field"));
  assert.ok(validation.errors.some((error) => error.code === "invalid_evidence_point"));
  assert.ok(validation.errors.some((error) => error.code === "human_review_required"));
});

test("slice schema validator accepts skipped results with human review", () => {
  const validation = validateSliceResult({
    status: "skipped",
    reason: "内容涉及敏感范围，超出本项目 MVP 范围。",
    needs_human_review: true
  });

  assert.equal(validation.valid, true);
  assert.deepEqual(validation.errors, []);
  assert.ok(validation.warnings.some((warning) => warning.code === "sensitive_skipped"));
});

test("article audit schema validates claim-level evidence boundaries", () => {
  const valid = validateArticleAuditResult(createValidArticleAudit());
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.errors, []);
  assert.ok(valid.warnings.some((warning) => warning.code === "needs_human_review"));

  const noReview = validateArticleAuditResult(createValidArticleAudit({
    needs_human_review: false
  }));
  assert.equal(noReview.valid, false);
  assert.ok(noReview.errors.some((error) => error.code === "human_review_required"));

  const unsupportedInsufficient = validateArticleAuditResult(createValidArticleAudit({
    evidence_sufficiency: "insufficient",
    article_claims: [{
      ...createValidArticleAudit().article_claims[0],
      evidence_status: "supported",
      evidence_points: [{
        source_name: "课堂演示来源",
        source_url: "https://example.com/source",
        source_excerpt: "A weak excerpt exists but the overall audit evidence is insufficient.",
        support_level: "weak"
      }]
    }]
  }));
  assert.equal(unsupportedInsufficient.valid, false);
  assert.ok(unsupportedInsufficient.errors.some((error) => error.code === "insufficient_evidence_overreach"));

  const missingEvidence = validateArticleAuditResult(createValidArticleAudit({
    article_claims: [{
      ...createValidArticleAudit().article_claims[0],
      evidence_status: "contradicted",
      evidence_points: []
    }]
  }));
  assert.equal(missingEvidence.valid, false);
  assert.ok(missingEvidence.errors.some((error) => error.code === "missing_claim_evidence"));
});

test("article audit view model summarizes and filters claim evidence", () => {
  const audit = createValidArticleAudit();
  const summary = summarizeArticleAudit(audit);

  assert.equal(summary.totalClaims, 3);
  assert.equal(summary.evidenceStatusCounts.insufficient, 2);
  assert.equal(summary.evidenceStatusCounts.misleading, 1);
  assert.equal(summary.riskLevel, "medium");
  assert.equal(summary.needsHumanReviewCount, 3);

  const insufficient = filterArticleClaims(audit.article_claims, {
    evidenceStatus: "insufficient",
    claimType: "all",
    reviewRequired: "all"
  });
  assert.equal(insufficient.length, 2);

  const authorityClaims = filterArticleClaims(audit.article_claims, {
    evidenceStatus: "all",
    claimType: "authority_claim",
    reviewRequired: "all"
  });
  assert.equal(authorityClaims.length, 1);

  const reviewRequired = filterArticleClaims(audit.article_claims, {
    evidenceStatus: "all",
    claimType: "all",
    reviewRequired: "required"
  });
  assert.equal(reviewRequired.length, 3);

  const claimSummaries = getArticleAuditClaimSummaries(audit, {
    claim_001: {
      status: "pending",
      matchedEvidenceReview: {
        status: "accepted",
        notes: "Candidate applies to this claim.",
        reviewed_at: "2026-04-25T00:00:00.000Z"
      }
    },
    claim_002: {
      status: "needs_revision",
      matchedEvidenceReview: {
        status: "rejected",
        notes: "Candidate does not apply."
      }
    }
  });
  assert.equal(claimSummaries.length, 3);
  assert.equal(claimSummaries[0].reviewStatus, "pending");
  assert.equal(claimSummaries[0].matchedEvidenceReview.status, "accepted");
  assert.equal(claimSummaries[0].matchedEvidenceReview.notes, "Candidate applies to this claim.");
  assert.equal(claimSummaries[0].evidenceCandidate.candidateStatusLabel, "已确认可参考");
  assert.equal(claimSummaries[0].claimStillNeedsHumanReview, true);
  assert.equal(claimSummaries[1].matchedEvidenceReview.status, "rejected");
});

test("article audit readiness reports blockers for card export", () => {
  const audit = createValidArticleAudit();

  const noApproved = getArticleAuditReadiness(audit, {});
  assert.equal(noApproved.hasAudit, true);
  assert.equal(noApproved.totalClaims, 3);
  assert.equal(noApproved.approvedClaims, 0);
  assert.equal(noApproved.readyForAuditCard, false);
  assert.ok(noApproved.blockers.some((blocker) => blocker.includes("已通过人工复核的主张")));
  assert.doesNotMatch(noApproved.blockers.join("\n"), /approved claim|insufficient|out_of_scope|evidence_points/);

  const approvedWithoutEvidence = getArticleAuditReadiness({
    ...audit,
    article_claims: [{
      ...audit.article_claims[0],
      id: "claim_no_evidence",
      evidence_status: "supported",
      evidence_points: []
    }]
  }, {
    claim_no_evidence: { status: "approved" }
  });
  assert.equal(approvedWithoutEvidence.exportableClaims, 0);
  assert.ok(approvedWithoutEvidence.blockers.some((blocker) => blocker.includes("缺少来源证据")));
  assert.doesNotMatch(approvedWithoutEvidence.blockers.join("\n"), /approved claim|insufficient|out_of_scope|evidence_points/);

  const ready = getArticleAuditReadiness({
    ...audit,
    article_claims: [{
      ...audit.article_claims[1],
      evidence_status: "supported"
    }]
  }, {
    claim_002: {
      status: "approved",
      matchedEvidenceReview: { status: "accepted" }
    }
  });
  assert.equal(ready.approvedClaims, 1);
  assert.equal(ready.exportableClaims, 1);
  assert.equal(ready.readyForAuditCard, true);
  assert.deepEqual(ready.blockers, []);

  const rejectedCandidate = getArticleAuditReadiness({
    ...audit,
    article_claims: [{
      ...audit.article_claims[1],
      evidence_status: "supported"
    }]
  }, {
    claim_002: {
      status: "approved",
      matchedEvidenceReview: { status: "rejected" }
    }
  });
  assert.equal(rejectedCandidate.approvedClaims, 1);
  assert.equal(rejectedCandidate.exportableClaims, 0);
  assert.equal(rejectedCandidate.readyForAuditCard, false);
  assert.ok(rejectedCandidate.blockers.some((blocker) => blocker.includes("候选证据未通过")));
  assert.doesNotMatch(rejectedCandidate.blockers.join("\n"), /approved claim|insufficient|out_of_scope|evidence_points/);

  const needsMoreEvidenceCandidate = getArticleAuditReadiness({
    ...audit,
    article_claims: [{
      ...audit.article_claims[1],
      evidence_status: "supported"
    }]
  }, {
    claim_002: {
      status: "approved",
      matchedEvidenceReview: { status: "needs_more_evidence" }
    }
  });
  assert.equal(needsMoreEvidenceCandidate.approvedClaims, 1);
  assert.equal(needsMoreEvidenceCandidate.exportableClaims, 0);
  assert.equal(needsMoreEvidenceCandidate.readyForAuditCard, false);
  assert.ok(needsMoreEvidenceCandidate.blockers.some((blocker) => blocker.includes("候选证据未通过")));
  assert.doesNotMatch(needsMoreEvidenceCandidate.blockers.join("\n"), /approved claim|insufficient|out_of_scope|evidence_points/);
});

test("evidence candidate view model exposes review state without raw schema leakage", () => {
  const claim = {
    id: "claim_candidate",
    evidence_points: [{
      source_name: "Authority Platform",
      source_url: "https://example.com/authority",
      source_excerpt: "Authority excerpt for the matched claim.",
      support_level: "weak"
    }],
    reasoning: "Matched verified case case_verified_bone from Authority Platform; matched terms: bone soup, calcium; excerpt: Authority excerpt. This is retrieval assistance only."
  };

  const accepted = getEvidenceCandidateViewModel(claim, {
    status: "pending",
    matchedEvidenceReview: {
      status: "accepted",
      notes: "Reviewer checked the candidate.",
      reviewed_at: "2026-04-25T00:00:00.000Z"
    }
  });

  assert.equal(accepted.hasCandidate, true);
  assert.equal(accepted.sourceName, "Authority Platform");
  assert.equal(accepted.sourceUrl, "https://example.com/authority");
  assert.deepEqual(accepted.matchedTerms, ["bone soup", "calcium"]);
  assert.equal(accepted.candidateStatusLabel, "已确认可参考");
  assert.equal(accepted.candidateStatusTone, "green");
  assert.equal(accepted.reviewStatus, "pending");
  assert.equal(accepted.reviewStatusLabel, "待复核");
  assert.equal(accepted.isAccepted, true);
  assert.equal(accepted.isRejected, false);
  assert.equal(accepted.needsMoreEvidence, false);
  assert.match(accepted.humanReadableSummary, /证据候选/);
  assert.match(accepted.humanReadableSummary, /不代表自动判断真假/);

  const rejected = getEvidenceCandidateViewModel(claim, {
    matchedEvidenceReview: { status: "rejected" }
  });
  assert.equal(rejected.candidateStatusLabel, "已拒绝");
  assert.equal(rejected.candidateStatusTone, "coral");
  assert.equal(rejected.isRejected, true);

  const needsMore = getEvidenceCandidateViewModel(claim, {
    matchedEvidenceReview: { status: "needs_more_evidence" }
  });
  assert.equal(needsMore.candidateStatusLabel, "需要补充证据");
  assert.equal(needsMore.candidateStatusTone, "amber");
  assert.equal(needsMore.needsMoreEvidence, true);

  const noCandidate = getEvidenceCandidateViewModel({
    id: "claim_no_candidate",
    evidence_points: [],
    reasoning: "Pending user article only."
  }, {});
  assert.equal(noCandidate.hasCandidate, false);
  assert.equal(noCandidate.candidateStatusLabel, "待确认");
  assert.match(noCandidate.humanReadableSummary, /未发现可展示的本地权威证据候选/);
});

test("article claim review helper normalizes and updates claim-level review", () => {
  const normalized = normalizeArticleClaimReview({});
  assert.equal(normalized.status, "pending");
  assert.equal(normalized.evidence_check, "weak");
  assert.equal(normalized.wording_check, "weak");
  assert.equal(normalized.notes, "");
  assert.equal(normalized.matchedEvidenceReview.status, "pending");
  assert.equal(normalized.matchedEvidenceReview.notes, "");
  assert.equal(normalized.matchedEvidenceReview.reviewed_at, "");
  assert.equal(getMatchedEvidenceReviewStatusLabel("pending"), "待确认");
  assert.equal(getMatchedEvidenceReviewStatusLabel("accepted"), "已确认可参考");
  assert.equal(getMatchedEvidenceReviewStatusLabel("rejected"), "已拒绝");
  assert.equal(getMatchedEvidenceReviewStatusLabel("needs_more_evidence"), "需要补充证据");
  assert.equal(getMatchedEvidenceReviewStatusLabel("unknown"), "待确认");
  assert.equal(getMatchedEvidenceReviewStatusTone("pending"), "amber");
  assert.equal(getMatchedEvidenceReviewStatusTone("accepted"), "green");
  assert.equal(getMatchedEvidenceReviewStatusTone("rejected"), "coral");
  assert.equal(getMatchedEvidenceReviewStatusTone("needs_more_evidence"), "amber");
  assert.equal(getMatchedEvidenceReviewStatusTone("unknown"), "amber");

  const reviews = {
    claim_001: {
      status: "pending",
      evidence_check: "weak",
      wording_check: "weak",
      notes: "",
      reviewed_at: ""
    }
  };
  const updated = applyArticleClaimReviewUpdate(reviews, "claim_001", {
    status: "approved",
    evidence_check: "pass",
    wording_check: "pass",
    notes: "Claim structure checked."
  }, {
    now: "2026-04-25T00:00:00.000Z"
  });

  assert.notEqual(updated, reviews);
  assert.equal(reviews.claim_001.status, "pending");
  assert.equal(updated.claim_001.status, "approved");
  assert.equal(updated.claim_001.reviewed_at, "2026-04-25T00:00:00.000Z");

  const candidateOnlyUpdate = applyArticleClaimReviewUpdate(reviews, "claim_001", {
    matchedEvidenceReview: {
      status: "accepted",
      notes: "Verified source candidate applies."
    }
  }, {
    now: "2026-04-25T01:00:00.000Z"
  });
  assert.equal(candidateOnlyUpdate.claim_001.status, "pending");
  assert.equal(candidateOnlyUpdate.claim_001.matchedEvidenceReview.status, "accepted");
  assert.equal(candidateOnlyUpdate.claim_001.matchedEvidenceReview.notes, "Verified source candidate applies.");
  assert.equal(candidateOnlyUpdate.claim_001.matchedEvidenceReview.reviewed_at, "2026-04-25T01:00:00.000Z");

  const rejectedCandidateUpdate = applyArticleClaimReviewUpdate(reviews, "claim_001", {
    matchedEvidenceReview: {
      status: "rejected"
    }
  }, {
    now: "2026-04-25T02:00:00.000Z"
  });
  assert.equal(rejectedCandidateUpdate.claim_001.status, "pending");
  assert.equal(rejectedCandidateUpdate.claim_001.matchedEvidenceReview.status, "rejected");
});

test("audit card draft uses reviewed claims without turning insufficient evidence into conclusions", () => {
  const caseItem = {
    id: "case_audit_card",
    title: "Article audit card case",
    source_name: "Authority source",
    source_url: "https://example.com/source",
    source_status: "pending_review",
    needs_human_review: true
  };
  const audit = createValidArticleAudit({ article_id: caseItem.id });
  const payload = { ok: true, result: audit };
  const reviews = {
    claim_002: { status: "approved", evidence_check: "pass", wording_check: "pass" },
    claim_003: { status: "rejected", evidence_check: "fail", wording_check: "fail" }
  };

  const draft = createAuditCardDraft(caseItem, payload, reviews);
  assert.equal(draft.caseId, caseItem.id);
  assert.equal(draft.sourceUrl, caseItem.source_url);
  assert.ok(draft.claims.some((claim) => claim.reviewStatus === "approved"));
  assert.ok(!draft.selectedClaimIds.includes("claim_003"));
  assert.ok(draft.claims.some((claim) => claim.evidenceStatus === "insufficient" && claim.safeConclusion.includes("当前证据不足")));

  const html = renderAuditCardTemplate(draft);
  assert.match(html, /来源提示/);
  assert.match(html, /needs_human_review/);
  assert.match(html, /不是 AI 独立判断真假/);
  assert.match(html, /证据不足主张不能生成最终反驳/);

  const exportDraft = getAuditCardExportDraft(draft);
  assert.equal(exportDraft.sourceUrl, caseItem.source_url);
  assert.match(exportDraft.evidenceText, /forwarding before verification/);
  assert.doesNotMatch(exportDraft.evidenceText, /当前证据不足/);
});

test("audit card export only allows approved evidence-backed claims", () => {
  const exportableClaim = {
    id: "claim_supported",
    reviewStatus: "approved",
    evidenceStatus: "supported",
    evidencePoints: [{ source_excerpt: "authority excerpt" }]
  };

  assert.equal(isExportableAuditClaim(exportableClaim), true);
  assert.equal(isExportableAuditClaim({ ...exportableClaim, reviewStatus: "pending" }), false);
  assert.equal(isExportableAuditClaim({ ...exportableClaim, evidenceStatus: "insufficient" }), false);
  assert.equal(isExportableAuditClaim({ ...exportableClaim, evidenceStatus: "out_of_scope" }), false);
  assert.equal(isExportableAuditClaim({ ...exportableClaim, reviewStatus: "rejected" }), false);
  assert.equal(isExportableAuditClaim({ ...exportableClaim, evidencePoints: [] }), false);
  assert.equal(isExportableAuditClaim({
    ...exportableClaim,
    matchedEvidenceReview: { status: "accepted" }
  }), true);
  assert.equal(isExportableAuditClaim({
    ...exportableClaim,
    matchedEvidenceReview: { status: "rejected" }
  }), false);
  assert.equal(isExportableAuditClaim({
    ...exportableClaim,
    matchedEvidenceReview: { status: "needs_more_evidence" }
  }), false);
  assert.equal(isExportableAuditClaim({
    ...exportableClaim,
    reviewStatus: "pending",
    matchedEvidenceReview: { status: "accepted" }
  }), false);

  const baseDraft = {
    sourceName: "Authority source",
    sourceUrl: "https://example.com/source",
    selectedClaimIds: ["claim_pending"],
    claims: [{
      id: "claim_pending",
      reviewStatus: "pending",
      evidenceStatus: "supported",
      evidencePoints: [{ source_excerpt: "authority excerpt" }]
    }]
  };
  const pendingValidation = validateAuditCardExport(baseDraft);
  assert.equal(pendingValidation.valid, false);
  assert.ok(pendingValidation.errors.some((error) => error.code === "no_approved_claim"));

  const insufficientValidation = validateAuditCardExport({
    ...baseDraft,
    selectedClaimIds: ["claim_insufficient"],
    claims: [{
      id: "claim_insufficient",
      reviewStatus: "approved",
      evidenceStatus: "insufficient",
      evidencePoints: [{ source_excerpt: "authority excerpt" }]
    }]
  });
  assert.equal(insufficientValidation.valid, false);

  const missingSourceValidation = validateAuditCardExport({
    ...baseDraft,
    sourceUrl: "",
    selectedClaimIds: ["claim_supported"],
    claims: [exportableClaim]
  });
  assert.equal(missingSourceValidation.valid, false);
  assert.ok(missingSourceValidation.errors.some((error) => error.code === "missing_source"));

  const emptySelectionValidation = validateAuditCardExport({
    ...baseDraft,
    selectedClaimIds: [],
    claims: [exportableClaim]
  });
  assert.equal(emptySelectionValidation.valid, false);
  assert.ok(emptySelectionValidation.errors.some((error) => error.code === "no_selected_claim"));

  const validDraft = {
    ...baseDraft,
    selectedClaimIds: ["claim_supported"],
    claims: [exportableClaim]
  };
  assert.equal(validateAuditCardExport(validDraft).valid, true);
  assert.deepEqual(getExportableAuditCardClaims(validDraft).map((claim) => claim.id), ["claim_supported"]);

  const rejectedCandidateDraft = {
    ...baseDraft,
    selectedClaimIds: ["claim_rejected_candidate"],
    claims: [{
      ...exportableClaim,
      id: "claim_rejected_candidate",
      matchedEvidenceReview: { status: "rejected" }
    }]
  };
  assert.equal(validateAuditCardExport(rejectedCandidateDraft).valid, false);
  assert.deepEqual(getExportableAuditCardClaims(rejectedCandidateDraft), []);

  const needsMoreEvidenceDraft = {
    ...baseDraft,
    selectedClaimIds: ["claim_needs_more_evidence"],
    claims: [{
      ...exportableClaim,
      id: "claim_needs_more_evidence",
      matchedEvidenceReview: { status: "needs_more_evidence" }
    }]
  };
  assert.equal(validateAuditCardExport(needsMoreEvidenceDraft).valid, false);
  assert.deepEqual(getExportableAuditCardClaims(needsMoreEvidenceDraft), []);
});

test("audit card templates separate exportable claims from pending review notes", () => {
  const draft = {
    caseId: "case_template_audit_card",
    templateId: "top_risks",
    title: "多点辟谣卡",
    body: "基于文章审查结果整理。",
    sourceName: "Authority source",
    sourceUrl: "https://example.com/source",
    sourceStatus: "pending_review",
    needsHumanReview: true,
    selectedClaimIds: ["claim_approved", "claim_pending", "claim_insufficient"],
    claims: [
      {
        id: "claim_approved",
        normalizedClaim: "approved supported claim",
        safeConclusion: "approved evidence-backed explanation",
        evidenceStatus: "supported",
        reviewStatus: "approved",
        claimType: "fact",
        evidencePoints: [{ source_excerpt: "source excerpt" }]
      },
      {
        id: "claim_pending",
        normalizedClaim: "pending supported claim",
        safeConclusion: "pending explanation",
        evidenceStatus: "supported",
        reviewStatus: "pending",
        claimType: "fact",
        evidencePoints: [{ source_excerpt: "source excerpt" }]
      },
      {
        id: "claim_insufficient",
        normalizedClaim: "insufficient claim",
        safeConclusion: "当前证据不足：insufficient claim",
        evidenceStatus: "insufficient",
        reviewStatus: "approved",
        claimType: "fact",
        evidencePoints: [{ source_excerpt: "source excerpt" }]
      }
    ]
  };

  const topRisksHtml = renderAuditCardTemplate(draft);
  assert.match(topRisksHtml, /已通过人工复核主张/);
  assert.match(topRisksHtml, /待复核提示/);
  assert.match(topRisksHtml, /approved evidence-backed explanation/);
  assert.match(topRisksHtml, /pending supported claim/);
  assert.match(topRisksHtml, /不能导出为最终 PNG 主内容/);

  const matrixHtml = renderAuditCardTemplate({ ...draft, templateId: "claim_matrix" });
  assert.match(matrixHtml, /证据矩阵/);
  assert.match(matrixHtml, /review: approved/);
  assert.match(matrixHtml, /evidence_status: supported/);

  const checklistHtml = renderAuditCardTemplate({ ...draft, templateId: "evidence_checklist" });
  assert.match(checklistHtml, /看来源/);
  assert.match(checklistHtml, /看证据/);
  assert.match(checklistHtml, /看条件/);
  assert.match(checklistHtml, /看复核状态/);

  const exportDraft = getAuditCardExportDraft(draft);
  assert.equal(exportDraft.auditCardMode, true);
  assert.equal(exportDraft.exportableClaimCount, 1);
  assert.match(exportDraft.evidenceText, /approved evidence-backed explanation/);
  assert.doesNotMatch(exportDraft.evidenceText, /pending explanation|当前证据不足/);
});

test("audit card draft defaults to exportable claims only", () => {
  const caseItem = {
    id: "case_audit_card_defaults",
    title: "Article audit card default case",
    source_name: "Authority source",
    source_url: "https://example.com/source",
    source_status: "pending_review",
    needs_human_review: true
  };
  const audit = createValidArticleAudit({
    article_id: caseItem.id,
    article_claims: [
      {
        id: "claim_pending",
        original_quote: "pending quote",
        normalized_claim: "pending supported claim",
        location: "paragraph 1",
        claim_type: "fact",
        evidence_status: "supported",
        issue_types: [],
        evidence_points: [{ source_name: "Authority source", source_url: "https://example.com/source", source_excerpt: "excerpt", support_level: "medium" }],
        reasoning: "pending reasoning",
        confidence_notes: "pending review",
        needs_human_review: true
      },
      {
        id: "claim_approved",
        original_quote: "approved quote",
        normalized_claim: "approved supported claim",
        location: "paragraph 2",
        claim_type: "fact",
        evidence_status: "supported",
        issue_types: [],
        evidence_points: [{ source_name: "Authority source", source_url: "https://example.com/source", source_excerpt: "excerpt", support_level: "medium" }],
        reasoning: "approved reasoning",
        confidence_notes: "approved review",
        needs_human_review: true
      }
    ]
  });

  const withoutApproved = createAuditCardDraft(caseItem, { ok: true, result: audit }, {});
  assert.deepEqual(withoutApproved.selectedClaimIds, []);

  const withApproved = createAuditCardDraft(caseItem, { ok: true, result: audit }, {
    claim_approved: { status: "approved", evidence_check: "pass", wording_check: "pass" }
  });
  assert.deepEqual(withApproved.selectedClaimIds, ["claim_approved"]);
});

test("mock article audit provider returns multiple grounded claims", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const run = await runMockArticleAuditProvider(cases[0]);
  const validation = validateArticleAuditResult(run.parsedResult);

  assert.equal(run.provider, "mock");
  assert.equal(run.model, "mock");
  assert.ok(run.prompt.system.includes("not a truth judge") || run.prompt.system.includes("不是"));
  assert.equal(run.parsedResult.status, "completed");
  assert.ok(run.parsedResult.article_claims.length >= 3);
  assert.equal(run.parsedResult.needs_human_review, true);
  assert.equal(validation.valid, true);
});

test("mock article audit provider stays conservative and does not invent misleading claims", async () => {
  const verifiedCase = {
    id: "case_mock_verified_audit",
    title: "Verified source audit case",
    source_name: "Authority source",
    source_url: "https://example.com/source",
    source_status: "verified",
    raw_text: "Authority source says readers should verify evidence and avoid spreading unverified claims.",
    rumor_claim: "Unverified claim",
    verdict: "需核实",
    evidence_points: [{
      claim: "verify evidence",
      source_excerpt: "readers should verify evidence",
      support_level: "medium"
    }],
    needs_human_review: true
  };
  const pendingCase = {
    ...verifiedCase,
    id: "case_mock_pending_audit",
    source_status: "pending_review"
  };

  const verifiedRun = await runMockArticleAuditProvider(verifiedCase);
  const pendingRun = await runMockArticleAuditProvider(pendingCase);
  const verifiedStatuses = verifiedRun.parsedResult.article_claims.map((claim) => claim.evidence_status);
  const pendingStatuses = pendingRun.parsedResult.article_claims.map((claim) => claim.evidence_status);

  assert.equal(validateArticleAuditResult(verifiedRun.parsedResult).valid, true);
  assert.equal(validateArticleAuditResult(pendingRun.parsedResult).valid, true);
  assert.ok(verifiedRun.parsedResult.article_claims.length >= 3);
  assert.ok(pendingRun.parsedResult.article_claims.length >= 3);
  assert.ok(verifiedRun.parsedResult.article_claims.every((claim) => claim.needs_human_review === true));
  assert.ok(pendingRun.parsedResult.article_claims.every((claim) => claim.needs_human_review === true));
  assert.ok(!verifiedStatuses.includes("misleading"));
  assert.ok(!verifiedStatuses.includes("contradicted"));
  assert.ok(!pendingStatuses.some((status) => ["supported", "misleading", "contradicted"].includes(status)));
  assert.ok(verifiedRun.parsedResult.article_claims
    .filter((claim) => claim.evidence_status === "supported")
    .every((claim) => claim.evidence_points.length > 0));
});

test("mock article audit provider uses verified local evidence without upgrading user material", async () => {
  const verifiedCase = {
    id: "case_verified_bone_evidence",
    source_status: "verified",
    title: "骨头汤补钙说法核查",
    source_title: "权威科普：骨头汤补钙并不可靠",
    source_name: "权威科普平台",
    source_url: "https://example.com/bone-soup",
    raw_text: "骨头汤中的钙含量有限，不能把喝骨头汤当作补钙捷径。",
    evidence_points: [{
      claim: "骨头汤钙含量有限",
      source_excerpt: "骨头汤中的钙含量有限",
      support_level: "medium"
    }],
    needs_human_review: true
  };
  const pendingUserArticle = {
    id: "case_pending_bone_article",
    source_status: "pending_review",
    title: "用户待审文章：骨头汤最补钙",
    source_name: "用户导入待审文章",
    source_url: "https://user.example/pending-bone",
    raw_text: "文章声称骨头汤最补钙，每天喝就能替代其他补钙方式。",
    needs_human_review: true,
    review: { status: "pending" }
  };

  const noMatchRun = await runMockArticleAuditProvider(pendingUserArticle, {
    evidenceCases: []
  });
  assert.equal(validateArticleAuditResult(noMatchRun.parsedResult).valid, true);
  assert.ok(noMatchRun.parsedResult.article_claims.every((claim) => claim.needs_human_review === true));
  assert.ok(noMatchRun.parsedResult.article_claims.every((claim) => claim.evidence_status === "insufficient" || claim.evidence_status === "out_of_scope"));
  assert.match(noMatchRun.parsedResult.article_claims[0].confidence_notes, /本地权威证据库|insufficient/i);

  const matchedRun = await runMockArticleAuditProvider(pendingUserArticle, {
    evidenceCases: [pendingUserArticle, verifiedCase]
  });
  const matchedValidation = validateArticleAuditResult(matchedRun.parsedResult);
  const evidencePoints = matchedRun.parsedResult.article_claims.flatMap((claim) => claim.evidence_points);
  const statuses = matchedRun.parsedResult.article_claims.map((claim) => claim.evidence_status);
  const firstClaim = matchedRun.parsedResult.article_claims[0];
  const firstClaimExplanation = `${firstClaim.reasoning} ${firstClaim.confidence_notes}`;

  assert.equal(matchedValidation.valid, true);
  assert.ok(evidencePoints.some((point) => point.source_url === verifiedCase.source_url));
  assert.ok(!evidencePoints.some((point) => point.source_url === pendingUserArticle.source_url));
  assert.ok(!statuses.includes("misleading"));
  assert.ok(!statuses.includes("contradicted"));
  assert.equal(firstClaim.evidence_status, "insufficient");
  assert.match(firstClaimExplanation, /Matched verified case case_verified_bone_evidence/);
  assert.ok(firstClaimExplanation.includes(verifiedCase.source_name));
  assert.match(firstClaimExplanation, /matched terms:/);
  assert.match(firstClaimExplanation, /excerpt:/);
  assert.match(firstClaimExplanation, /retrieval assistance only/i);
  assert.match(firstClaimExplanation, /pending user article remains non-authoritative/i);
  assert.ok(matchedRun.parsedResult.article_claims.every((claim) => claim.needs_human_review === true));
  assert.equal(pendingUserArticle.source_status, "pending_review");
  assert.equal(pendingUserArticle.review.status, "pending");
});

test("pending article evidence flow script verifies matching review and export boundaries", async () => {
  const result = await verifyPendingArticleEvidenceFlow({ dataPath, silent: true });

  assert.equal(result.ok, true);
  assert.equal(result.pendingCase.source_status, "pending_review");
  assert.equal(result.pendingCase.needs_human_review, true);
  assert.notEqual(result.pendingCase.source_status, "verified");
  assert.equal(result.auditClaims.length >= 3, true);
  assert.equal(result.matchedCandidate.hasCandidate, true);
  assert.ok(result.matchedCandidate.source_name);
  assert.ok(result.matchedCandidate.source_url);
  assert.ok(result.matchedCandidate.source_excerpt);
  assert.equal(result.acceptedCandidateReview.claimStatus, "pending");
  assert.equal(result.rejectedCandidateExportable, false);
  assert.equal(result.needsMoreEvidenceCandidateExportable, false);
});

test("source review helper safely promotes qualified contributed cases only", async () => {
  const {
    markCaseSourceVerified,
    validateCaseCanBeVerified
  } = await import("../src/core/source-review.js");
  const { verifyContributedCase } = await import("../scripts/verify-contributed-case.mjs");
  const baseCase = {
    id: "case_contributed_source_review",
    source_status: "pending_review",
    title: "Contributed source candidate",
    source_name: "Authority Org",
    source_url: "https://authority.example/source-review",
    source_material_type: "excerpt",
    source_material_note: "组员离线贡献的候选案例包。",
    raw_text: "Authority article excerpt prepared by contributor.",
    plain_language_summary: "",
    evidence_points: [
      {
        claim: "Traceable point",
        source_excerpt: "Traceable authority excerpt.",
        support_level: "medium"
      }
    ],
    needs_human_review: true,
    review: { status: "pending", notes: "" }
  };

  assert.deepEqual(validateCaseCanBeVerified({ ...baseCase, source_url: "" }).errors, ["missing_source_url"]);
  assert.ok(validateCaseCanBeVerified({ ...baseCase, source_name: "" }).errors.includes("missing_source_name"));
  assert.ok(validateCaseCanBeVerified({ ...baseCase, evidence_points: [] }).errors.includes("missing_evidence_excerpt"));
  assert.ok(validateCaseCanBeVerified({
    ...baseCase,
    source_name: "用户导入待审文章",
    source_material_note: "用户导入的待审文章，不是权威来源。"
  }).errors.includes("non_authoritative_user_material"));

  const missingReviewer = markCaseSourceVerified(baseCase, {});
  assert.equal(missingReviewer.ok, false);
  assert.ok(missingReviewer.errors.includes("missing_reviewer"));
  assert.equal(missingReviewer.caseItem, undefined);

  const tempRoot = await mkdtemp(join(tmpdir(), "rumor-contributed-verify-"));
  const runtimePath = join(tempRoot, "data", "runtime-store.json");
  const store = createLocalStore({ filePath: runtimePath });
  await store.writeState({
    version: 1,
    cases: [baseCase],
    slice_runs: {},
    card_drafts: {},
    article_audits: {},
    article_audit_reviews: {},
    updated_at: ""
  });

  try {
    const missingReviewerCli = await verifyContributedCase({
      args: { id: baseCase.id },
      store,
      reviewed_at: "2026-04-26T11:00:00.000Z"
    });
    const stateAfterRejectedCli = await store.readState();

    assert.equal(missingReviewerCli.ok, false);
    assert.equal(missingReviewerCli.error.code, "missing_reviewer");
    assert.equal(stateAfterRejectedCli.cases[0].source_status, "pending_review");
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }

  const promoted = markCaseSourceVerified(baseCase, {
    reviewer: "project-owner",
    reviewed_at: "2026-04-26T12:00:00.000Z",
    notes: "来源审核通过，证据片段可追溯。"
  });

  assert.equal(promoted.ok, true);
  assert.equal(promoted.caseItem.source_status, "verified");
  assert.equal(promoted.caseItem.needs_human_review, true);
  assert.equal(promoted.caseItem.review.status, "approved");
  assert.equal(promoted.caseItem.review.reviewer, "project-owner");
  assert.equal(promoted.caseItem.review.reviewed_at, "2026-04-26T12:00:00.000Z");
  assert.match(promoted.caseItem.review.notes, /来源审核通过/);
  assert.match(promoted.caseItem.review.notes, /不代表 AI 独立判断真假/);
  assert.match(promoted.caseItem.source_material_note, /来源已人工核验/);

  const script = await readFile(join(root, "scripts", "verify-contributed-case.mjs"), "utf8");
  const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  assert.match(script, /markCaseSourceVerified/);
  assert.match(script, /--id/);
  assert.match(script, /--reviewer/);
  assert.equal(packageJson.scripts?.["verify:contributed-case"], "node scripts/verify-contributed-case.mjs");
});

test("api article-audit uses runtime verified contributed cases but ignores pending runtime candidates", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "rumor-runtime-evidence-"));
  const dataDir = join(tempRoot, "data");
  const runtimePath = join(dataDir, "runtime-store.json");
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "mock-cases.json"), "[]\n", "utf8");

  const store = createLocalStore({ filePath: runtimePath });
  await store.writeState({
    version: 1,
    cases: [
      {
        id: "case_runtime_verified_bone_soup",
        source_status: "verified",
        title: "Runtime verified bone soup evidence",
        source_title: "Runtime authority: bone soup calcium",
        source_name: "Runtime Authority",
        source_url: "https://authority.example/runtime-verified-bone",
        raw_text: "Bone soup has limited dissolved calcium and cannot replace normal calcium nutrition.",
        evidence_points: [
          {
            claim: "Bone soup calcium is limited",
            source_excerpt: "Bone soup has limited dissolved calcium.",
            support_level: "medium"
          }
        ],
        needs_human_review: true
      },
      {
        id: "case_runtime_pending_bone_soup",
        source_status: "pending_review",
        title: "Pending runtime bone soup text",
        source_name: "Pending Contributor",
        source_url: "https://authority.example/runtime-pending-bone",
        raw_text: "Bone soup has limited dissolved calcium.",
        evidence_points: [
          {
            claim: "Pending point",
            source_excerpt: "Pending contributor excerpt.",
            support_level: "medium"
          }
        ],
        needs_human_review: true
      }
    ],
    slice_runs: {},
    card_drafts: {},
    article_audits: {},
    article_audit_reviews: {},
    updated_at: ""
  });

  const pendingArticle = {
    id: "case_pending_runtime_matching",
    source_status: "pending_review",
    title: "User article claims bone soup is the best calcium source",
    source_name: "用户导入待审文章",
    source_url: "https://user.example/bone-soup-claim",
    raw_text: "The article claims bone soup is the best calcium source and can replace other calcium nutrition.",
    needs_human_review: true,
    review: { status: "pending" }
  };
  const server = await startTestServer({ LLM_PROVIDER: "mock" }, {
    rootDir: tempRoot,
    storage: store
  });

  try {
    const response = await requestJson(server.baseUrl, "/api/article-audit", {
      method: "POST",
      body: { case: pendingArticle }
    });
    const evidencePoints = response.body.result.article_claims.flatMap((claim) => claim.evidence_points);
    const firstClaim = response.body.result.article_claims[0];
    const explanation = `${firstClaim.reasoning} ${firstClaim.confidence_notes}`;

    assert.equal(response.body.ok, true);
    assert.equal(response.body.validation.valid, true);
    assert.ok(evidencePoints.some((point) => point.source_url === "https://authority.example/runtime-verified-bone"));
    assert.ok(!evidencePoints.some((point) => point.source_url === "https://authority.example/runtime-pending-bone"));
    assert.match(explanation, /case_runtime_verified_bone_soup/);
    assert.doesNotMatch(explanation, /case_runtime_pending_bone_soup/);
    assert.equal(pendingArticle.source_status, "pending_review");
  } finally {
    await server.stop();
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("api slice returns mock provider response and records a redacted run", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  clearLlmRuns();
  const server = await startTestServer({
    LLM_PROVIDER: "mock",
    OPENAI_API_KEY: "test-secret-key-should-not-leak"
  });

  try {
    const response = await requestJson(server.baseUrl, "/api/slice", {
      method: "POST",
      body: {
        case: cases[0]
      }
    });
    const runs = await requestJson(server.baseUrl, "/api/llm-runs");
    const serializedRuns = JSON.stringify(runs.body);

    assert.equal(response.status, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.provider, "mock");
    assert.equal(response.body.model, "mock");
    assert.ok(response.body.run_id);
    assert.equal(response.body.validation.valid, true);
    assert.equal(response.body.result.is_truth_judgement, false);
    assert.equal(runs.status, 200);
    assert.equal(runs.body.ok, true);
    assert.ok(runs.body.runs.length >= 1);
    assert.ok(runs.body.runs.some((run) => run.run_id === response.body.run_id && run.type === "slice"));
    assert.doesNotMatch(serializedRuns, /test-secret-key-should-not-leak/);
    assert.ok(serializedRuns.includes(response.body.run_id));
  } finally {
    await server.stop();
  }
});

test("api slice in openai mode without API key returns missing_api_key", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  clearLlmRuns();
  const server = await startTestServer({
    LLM_PROVIDER: "openai",
    OPENAI_API_KEY: "",
    OPENAI_MODEL: "test-model"
  });

  try {
    const response = await requestJson(server.baseUrl, "/api/slice", {
      method: "POST",
      body: {
        case: cases[0]
      }
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.ok, false);
    assert.equal(response.body.provider, "openai");
    assert.equal(response.body.error.code, "missing_api_key");
    assert.equal(response.body.validation.valid, false);
    assert.doesNotMatch(JSON.stringify(response.body), /OPENAI_API_KEY/);
  } finally {
    await server.stop();
  }
});

test("openai-compatible text slice provider validates configuration and local base URL", async () => {
  const {
    getOpenAiCompatibleLlmConfig,
    runOpenAiCompatibleSliceProvider
  } = await import("../lib/llm/openai-compatible-provider.mjs");
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const caseItem = cases[0];

  const missingBaseUrl = await runOpenAiCompatibleSliceProvider(caseItem, {
    env: {
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    }
  });
  assert.equal(missingBaseUrl.ok, false);
  assert.equal(missingBaseUrl.error.code, "missing_base_url");

  const missingKey = await runOpenAiCompatibleSliceProvider(caseItem, {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    }
  });
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.error.code, "missing_api_key");

  const missingModel = await runOpenAiCompatibleSliceProvider(caseItem, {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret"
    }
  });
  assert.equal(missingModel.ok, false);
  assert.equal(missingModel.error.code, "missing_model");

  const remoteRejected = await runOpenAiCompatibleSliceProvider(caseItem, {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "https://example.com/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    }
  });
  assert.equal(remoteRejected.ok, false);
  assert.equal(remoteRejected.error.code, "unsafe_base_url");

  const config = getOpenAiCompatibleLlmConfig({
    OPENAI_COMPATIBLE_BASE_URL: "http://localhost:4142/v1",
    OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
    OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
  });
  assert.equal(config.ok, true);
  assert.equal(config.provider, "openai_compatible");
  assert.equal(config.has_api_key, true);
  assert.doesNotMatch(JSON.stringify(config), /compatible-secret|OPENAI_COMPATIBLE_API_KEY/);
});

test("openai-compatible text slice provider parses fenced JSON and validates schema boundaries", async () => {
  const { runOpenAiCompatibleSliceProvider } = await import("../lib/llm/openai-compatible-provider.mjs");
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const caseItem = {
    ...cases.find((item) => item.source_status === "verified"),
    needs_human_review: true
  };
  const sliceResult = {
    status: "ok",
    rumor_claim: "网传骨头汤能快速补钙。",
    verdict: "误导",
    evidence_points: [{
      claim: "来源材料指出骨头汤钙含量有限。",
      source_excerpt: "骨头汤中的钙含量并不高。",
      source_location: "原文摘要",
      support_level: "strong"
    }],
    refutation_logic: [{
      step: 1,
      logic: "不能把骨头汤当作补钙捷径。",
      based_on: "evidence_points[0]"
    }],
    persuasion_tactics: [{
      tactic: "夸大效果",
      explanation: "把普通食物说成补钙捷径。",
      is_inferred: true
    }],
    risk_groups: [{
      group: "关注补钙的人群",
      reason: "可能被简单补钙说法吸引。",
      is_inferred: true
    }],
    correct_statement: "补钙应依据权威来源建议，不能只依赖骨头汤。",
    plain_language_summary: "这次输出只基于来源材料做结构化转译，仍需人工复核。",
    card_title: "骨头汤不是补钙捷径",
    card_body: "看补钙说法时，应核对来源和证据。",
    card_style_tags: ["克制", "证据优先"],
    confidence_notes: "由本地 OpenAI-compatible 文本模型生成的切片草稿，需人工校验。",
    needs_human_review: true
  };
  let capturedRequest;

  const parsed = await runOpenAiCompatibleSliceProvider(caseItem, {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async (url, init) => {
      capturedRequest = { url, init };
      return new Response(JSON.stringify({
        choices: [{
          message: {
            content: `模型输出如下：\n\`\`\`json\n${JSON.stringify(sliceResult)}\n\`\`\``
          }
        }]
      }), { status: 200 });
    }
  });

  assert.equal(parsed.ok, true);
  assert.equal(parsed.provider, "openai_compatible");
  assert.equal(parsed.model, "gemini-3-flash-preview");
  assert.equal(parsed.parsedResult.card_title, "骨头汤不是补钙捷径");
  assert.equal(capturedRequest.url, "http://127.0.0.1:4142/v1/chat/completions");
  assert.match(capturedRequest.init.body, /response_format/);
  assert.doesNotMatch(JSON.stringify(parsed), /compatible-secret|OPENAI_COMPATIBLE_API_KEY/);

  const invalidJson = await runOpenAiCompatibleSliceProvider(caseItem, {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ message: { content: "not json" } }]
    }), { status: 200 })
  });
  assert.equal(invalidJson.ok, false);
  assert.equal(invalidJson.error.code, "invalid_json");
});

test("api slice supports openai-compatible provider with validation and redacted run log", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const caseItem = {
    ...cases.find((item) => item.source_status === "verified"),
    needs_human_review: true
  };
  const validResult = {
    status: "ok",
    rumor_claim: "网传骨头汤能快速补钙。",
    verdict: "误导",
    evidence_points: [{
      claim: "来源材料指出骨头汤钙含量有限。",
      source_excerpt: "骨头汤中的钙含量并不高。",
      source_location: "原文摘要",
      support_level: "strong"
    }],
    refutation_logic: [{
      step: 1,
      logic: "不能把骨头汤当作补钙捷径。",
      based_on: "evidence_points[0]"
    }],
    persuasion_tactics: [],
    risk_groups: [],
    correct_statement: "补钙应核对权威来源和证据。",
    plain_language_summary: "本结果是结构化草稿，不是 AI 独立判断真假。",
    card_title: "先核对补钙来源",
    card_body: "看到补钙说法时，先看来源和证据。",
    confidence_notes: "OpenAI-compatible 文本模型生成，需人工校验。",
    needs_human_review: true
  };
  clearLlmRuns();
  const server = await startTestServer({
    LLM_PROVIDER: "openai_compatible",
    OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
    OPENAI_COMPATIBLE_API_KEY: "compatible-api-secret",
    OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
  }, {
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ message: { content: `\`\`\`json\n${JSON.stringify(validResult)}\n\`\`\`` } }]
    }), { status: 200 })
  });

  try {
    const response = await requestJson(server.baseUrl, "/api/slice", {
      method: "POST",
      body: { case: caseItem }
    });
    const config = await requestJson(server.baseUrl, "/api/llm/config");
    const runs = await requestJson(server.baseUrl, "/api/llm-runs");
    const serialized = JSON.stringify({ response, config, runs });

    assert.equal(response.status, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.provider, "openai_compatible");
    assert.equal(response.body.model, "gemini-3-flash-preview");
    assert.equal(response.body.validation.valid, true);
    assert.equal(response.body.result.needs_human_review, true);
    assert.equal(config.body.provider, "openai_compatible");
    assert.equal(config.body.has_api_key, true);
    assert.ok(runs.body.runs.some((run) => run.provider === "openai_compatible"));
    assert.doesNotMatch(serialized, /compatible-api-secret|OPENAI_COMPATIBLE_API_KEY/);
  } finally {
    await server.stop();
  }
});

test("api slice returns schema_error for invalid openai-compatible slice output", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  clearLlmRuns();
  const server = await startTestServer({
    LLM_PROVIDER: "openai_compatible",
    OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
    OPENAI_COMPATIBLE_API_KEY: "compatible-schema-secret",
    OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
  }, {
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ status: "ok", needs_human_review: true }) } }]
    }), { status: 200 })
  });

  try {
    const response = await requestJson(server.baseUrl, "/api/slice", {
      method: "POST",
      body: { case: { ...cases[0], needs_human_review: true } }
    });
    const runs = await requestJson(server.baseUrl, "/api/llm-runs");
    const serialized = JSON.stringify({ response, runs });

    assert.equal(response.body.ok, false);
    assert.equal(response.body.provider, "openai_compatible");
    assert.equal(response.body.error.code, "schema_error");
    assert.equal(response.body.validation.valid, false);
    assert.ok(runs.body.runs.some((run) => run.error?.code === "schema_error"));
    assert.doesNotMatch(serialized, /compatible-schema-secret|OPENAI_COMPATIBLE_API_KEY/);
  } finally {
    await server.stop();
  }
});

test("openai-compatible LLM diagnostics checks local model and text chat without leaking key", async () => {
  const { runOpenAiCompatibleLlmDiagnostics } = await import("../lib/llm/openai-compatible-diagnostics.mjs");
  const requests = [];

  const diagnostics = await runOpenAiCompatibleLlmDiagnostics({
    env: {
      LLM_PROVIDER: "openai_compatible",
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "diagnostics-llm-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async (url, init = {}) => {
      requests.push({ url, init });
      if (String(url).endsWith("/models")) {
        return new Response(JSON.stringify({
          data: [{ id: "gemini-3-flash-preview" }]
        }), { status: 200 });
      }

      return new Response(JSON.stringify({
        choices: [{ message: { content: "COPILOT_PROXY_OK" } }]
      }), { status: 200 });
    }
  });

  const serialized = JSON.stringify(diagnostics);
  assert.equal(diagnostics.ok, true);
  assert.equal(diagnostics.provider, "openai_compatible");
  assert.equal(diagnostics.model, "gemini-3-flash-preview");
  assert.equal(diagnostics.capabilities.models_endpoint, "ok");
  assert.equal(diagnostics.capabilities.model_available, true);
  assert.equal(diagnostics.capabilities.text_chat, "ok");
  assert.equal(requests[0].url, "http://127.0.0.1:4142/v1/models");
  assert.equal(requests[1].url, "http://127.0.0.1:4142/v1/chat/completions");
  assert.doesNotMatch(serialized, /diagnostics-llm-secret|OPENAI_COMPATIBLE_API_KEY/);

  const missingKey = await runOpenAiCompatibleLlmDiagnostics({
    env: {
      LLM_PROVIDER: "openai_compatible",
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async () => {
      throw new Error("fetch should not run without key");
    }
  });
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.error.code, "missing_api_key");
});

test("llm diagnostics API reports text-chat capability and keeps key out of response", async () => {
  const server = await startTestServer({
    LLM_PROVIDER: "openai_compatible",
    OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
    OPENAI_COMPATIBLE_API_KEY: "diagnostics-api-llm-secret",
    OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
  }, {
    fetchImpl: async (url) => {
      if (String(url).endsWith("/models")) {
        return new Response(JSON.stringify({
          data: [{ id: "gemini-3-flash-preview" }]
        }), { status: 200 });
      }

      return new Response(JSON.stringify({
        choices: [{ message: { content: "COPILOT_PROXY_OK" } }]
      }), { status: 200 });
    }
  });

  try {
    const diagnostics = await requestJson(server.baseUrl, "/api/llm/diagnostics", {
      method: "POST",
      body: {}
    });
    const serialized = JSON.stringify(diagnostics.body);

    assert.equal(diagnostics.status, 200);
    assert.equal(diagnostics.body.ok, true);
    assert.equal(diagnostics.body.provider, "openai_compatible");
    assert.equal(diagnostics.body.capabilities.text_chat, "ok");
    assert.equal(diagnostics.body.capabilities.model_available, true);
    assert.doesNotMatch(serialized, /diagnostics-api-llm-secret|OPENAI_COMPATIBLE_API_KEY/);
  } finally {
    await server.stop();
  }
});

test("llm diagnostics API is provider-aware for mock and official OpenAI modes", async () => {
  const mockServer = await startTestServer({
    LLM_PROVIDER: "mock"
  });
  try {
    const response = await requestJson(mockServer.baseUrl, "/api/llm/diagnostics", {
      method: "POST",
      body: {}
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.provider, "mock");
    assert.equal(response.body.capabilities.text_chat, "mock");
    assert.match(response.body.message, /mock 模式/);
    assert.doesNotMatch(JSON.stringify(response.body), /missing_api_key/);
  } finally {
    await mockServer.stop();
  }

  const openAiServer = await startTestServer({
    LLM_PROVIDER: "openai",
    OPENAI_MODEL: "gpt-test",
    OPENAI_API_KEY: "official-openai-secret"
  });
  try {
    const response = await requestJson(openAiServer.baseUrl, "/api/llm/diagnostics", {
      method: "POST",
      body: {}
    });
    const serialized = JSON.stringify(response.body);
    assert.equal(response.status, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.provider, "openai");
    assert.equal(response.body.model, "gpt-test");
    assert.match(response.body.message, /openai_compatible/);
    assert.doesNotMatch(serialized, /official-openai-secret|OPENAI_API_KEY/);
  } finally {
    await openAiServer.stop();
  }
});

test("api article-audit returns valid mock audit and records an LLM run", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  clearLlmRuns();
  const server = await startTestServer({ LLM_PROVIDER: "mock" });

  try {
    const response = await requestJson(server.baseUrl, "/api/article-audit", {
      method: "POST",
      body: { case: cases[0] }
    });
    const runs = await requestJson(server.baseUrl, "/api/llm-runs");
    const audits = await requestJson(server.baseUrl, "/api/article-audits");
    const serialized = JSON.stringify({ response, runs, audits });

    assert.equal(response.status, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.provider, "mock");
    assert.equal(response.body.validation.valid, true);
    assert.ok(response.body.run_id);
    assert.ok(response.body.result.article_claims.length >= 3);
    assert.equal(response.body.result.needs_human_review, true);
    assert.ok(runs.body.runs.some((run) => run.run_id === response.body.run_id && run.type === "article_audit"));
    assert.equal(audits.body.ok, true);
    assert.doesNotMatch(serialized, /OPENAI_API_KEY|OPENAI_COMPATIBLE_API_KEY/);
  } finally {
    await server.stop();
  }
});

test("api article-audit supports openai-compatible fenced JSON and schema errors", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const caseItem = { ...cases[0], needs_human_review: true };
  const validAudit = createValidArticleAudit({
    article_id: caseItem.id,
    provider: "openai_compatible",
    model: "gemini-3-flash-preview"
  });
  const server = await startTestServer({
    LLM_PROVIDER: "openai_compatible",
    OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
    OPENAI_COMPATIBLE_API_KEY: "article-audit-secret",
    OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
  }, {
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ message: { content: `\`\`\`json\n${JSON.stringify(validAudit)}\n\`\`\`` } }]
    }), { status: 200 })
  });

  try {
    const response = await requestJson(server.baseUrl, "/api/article-audit", {
      method: "POST",
      body: { case: caseItem }
    });
    const serialized = JSON.stringify(response.body);

    assert.equal(response.body.ok, true);
    assert.equal(response.body.provider, "openai_compatible");
    assert.equal(response.body.model, "gemini-3-flash-preview");
    assert.equal(response.body.validation.valid, true);
    assert.equal(response.body.result.article_claims.length, 3);
    assert.doesNotMatch(serialized, /article-audit-secret|OPENAI_COMPATIBLE_API_KEY/);
  } finally {
    await server.stop();
  }

  const invalidServer = await startTestServer({
    LLM_PROVIDER: "openai_compatible",
    OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
    OPENAI_COMPATIBLE_API_KEY: "article-audit-schema-secret",
    OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
  }, {
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ status: "completed", needs_human_review: false }) } }]
    }), { status: 200 })
  });

  try {
    const response = await requestJson(invalidServer.baseUrl, "/api/article-audit", {
      method: "POST",
      body: { case: caseItem }
    });
    const serialized = JSON.stringify(response.body);

    assert.equal(response.body.ok, false);
    assert.equal(response.body.error.code, "schema_error");
    assert.equal(response.body.validation.valid, false);
    assert.doesNotMatch(serialized, /article-audit-schema-secret|OPENAI_COMPATIBLE_API_KEY/);
  } finally {
    await invalidServer.stop();
  }
});

test("local LLM slice verification script uses real provider path without mock fallback", async () => {
  const script = await readFile(join(root, "scripts", "verify-local-llm-slice.mjs"), "utf8");
  const articleScript = await readFile(join(root, "scripts", "verify-local-article-audit.mjs"), "utf8");
  const proxyScript = await readFile(join(root, "scripts", "verify-local-proxy-text-chat.mjs"), "utf8");

  assert.match(script, /runSlice/);
  assert.match(script, /openai_compatible/);
  assert.match(script, /OPENAI_COMPATIBLE_BASE_URL/);
  assert.match(script, /OPENAI_COMPATIBLE_MODEL/);
  assert.match(script, /gemini-3-flash-preview/);
  assert.match(script, /source_status === "verified"|source_status: "verified"/);
  assert.match(script, /validation/);
  assert.match(script, /confidence_notes/);
  assert.match(script, /needs_human_review/);
  assert.match(script, /rumor_claim/);
  assert.match(script, /evidence_points_count/);
  assert.match(script, /raw_model_output_summary/);
  assert.match(script, /getRecentLlmRuns/);
  assert.match(articleScript, /article_claims_count/);
  assert.match(articleScript, /validation_errors/);
  assert.match(articleScript, /all_claims_need_human_review/);
  assert.match(proxyScript, /text_chat/);
  assert.match(proxyScript, /returned_text/);
  assert.match(proxyScript, /next_step/);
  assert.doesNotMatch(script, /runMockSliceProvider|createMockSlice|LLM_PROVIDER:\s*["']mock["']/);
  assert.doesNotMatch(articleScript, /runMock|LLM_PROVIDER:\s*["']mock["']/);
  assert.doesNotMatch(proxyScript, /runMock|LLM_PROVIDER:\s*["']mock["']/);
  assert.doesNotMatch(script, /OPENAI_API_KEY|GEMINI_API_KEY|console\.log\(.*API/i);
});

test("http server keeps lib private while exposing API and browser modules", async () => {
  const server = await startTestServer({ LLM_PROVIDER: "mock" });

  try {
    const allowedPaths = [
      "/",
      "/src/main.js",
      "/src/pages/slice-page.js",
      "/src/pages/audit-page.js",
      "/src/services/mock-llm.js",
      "/src/core/prompts.js",
      "/data/mock-cases.json"
    ];
    const deniedPaths = [
      "/lib/prompts.mjs",
      "/lib/mock-llm.mjs",
      "/lib/llm/provider.mjs",
      "/lib/import/url-safety.mjs",
      "/lib/storage/local-store.mjs",
      "/lib/multimodal/provider.mjs",
      "/lib/multimodal/openai-compatible-provider.mjs",
      "/lib/multimodal/openai-compatible-diagnostics.mjs",
      "/lib/llm/article-audit-provider.mjs",
      "/lib/schema/article-audit-schema.mjs",
      "/lib/schema/slice-schema.mjs",
      "/data/runtime-store.json",
      "/package.json",
      "/AGENTS.md"
    ];

    for (const path of allowedPaths) {
      const response = await fetch(`${server.baseUrl}${path}`);
      assert.equal(response.status, 200, `${path} should be public`);
    }

    for (const path of deniedPaths) {
      const response = await fetch(`${server.baseUrl}${path}`);
      assert.equal(response.status, 403, `${path} should stay private`);
    }
  } finally {
    await server.stop();
  }
});

test("api unknown routes return JSON errors instead of plain Forbidden", async () => {
  const server = await startTestServer({ LLM_PROVIDER: "mock" });

  try {
    const response = await fetch(`${server.baseUrl}/api/not-registered`);
    const contentType = response.headers.get("content-type") ?? "";
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.match(contentType, /application\/json/);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "not_found");
  } finally {
    await server.stop();
  }
});

test("import URL safety allows only public allowlisted article URLs", () => {
  const allowed = validateImportUrl("https://www.piyao.org.cn/some/article.html");

  assert.equal(allowed.ok, true);
  assert.equal(allowed.domain, "www.piyao.org.cn");

  for (const unsafeUrl of [
    "file:///C:/Windows/win.ini",
    "data:text/html,hello",
    "javascript:alert(1)",
    "ftp://www.piyao.org.cn/file",
    "http://localhost:4173/",
    "http://127.0.0.1:4173/",
    "http://10.0.0.5/article",
    "http://192.168.1.2/article",
    "http://172.16.0.2/article",
    "http://[::1]/article"
  ]) {
    const result = validateImportUrl(unsafeUrl);
    assert.equal(result.ok, false, `${unsafeUrl} should be rejected`);
    assert.equal(result.error.code, "unsafe_url");
  }

  const unsupported = validateImportUrl("https://example.com/article");
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.error.code, "unsupported_domain");
});

test("article parser extracts piyao title metadata body and images from fixture", async () => {
  const html = await readFile(join(root, "test", "fixtures", "piyao-article.html"), "utf8");
  const result = parseArticleHtml(html, {
    url: "https://www.piyao.org.cn/some/article.html",
    domain: "www.piyao.org.cn"
  });

  assert.equal(result.ok, true);
  assert.equal(result.source.parser, "piyao.org.cn");
  assert.equal(result.source.title, "骨头汤补钙效果好吗？权威辟谣提示");
  assert.equal(result.source.source_name, "中国互联网联合辟谣平台");
  assert.equal(result.source.published_at, "2026-04-20");
  assert.match(result.source.raw_text, /骨头汤中的钙含量有限/);
  assert.doesNotMatch(result.source.raw_text, /站点导航/);
  assert.ok(result.source.images.some((image) => image.url === "https://www.piyao.org.cn/images/bone-soup.jpg"));
});

test("article parser marks short content as low confidence warning", () => {
  const result = parseArticleHtml("<html><title>短文</title><article><p>太短</p></article></html>", {
    url: "https://www.piyao.org.cn/short.html",
    domain: "www.piyao.org.cn"
  });

  assert.equal(result.ok, true);
  assert.equal(result.source.confidence, "low");
  assert.ok(result.source.warnings.some((warning) => warning.code === "short_content"));
});

test("article fetcher enforces response size limits", async () => {
  const html = "<html><article><p>ok</p></article></html>";
  const fetched = await fetchArticleHtml("https://www.piyao.org.cn/article.html", {
    fetchImpl: async () => new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8"
      }
    }),
    maxBytes: 1024
  });
  const tooLarge = await fetchArticleHtml("https://www.piyao.org.cn/article.html", {
    fetchImpl: async () => new Response("abcdef", { status: 200 }),
    maxBytes: 3
  });

  assert.equal(fetched.ok, true);
  assert.equal(fetched.html, html);
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.error.code, "fetch_failed");
});

test("article fetcher safely follows same-domain redirects and returns final URL", async () => {
  const calls = [];
  const result = await fetchArticleHtml("https://www.piyao.org.cn/start.html", {
    fetchImpl: async (url, options) => {
      calls.push({ url, redirect: options.redirect });
      if (calls.length === 1) {
        return new Response("", {
          status: 302,
          headers: { location: "/2024/01/article.html" }
        });
      }
      return new Response("<html><article><p>redirect ok</p></article></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.url, "https://www.piyao.org.cn/2024/01/article.html");
  assert.equal(result.domain, "www.piyao.org.cn");
  assert.equal(result.html.includes("redirect ok"), true);
  assert.deepEqual(calls.map((call) => call.redirect), ["manual", "manual"]);
});

test("article fetcher rejects redirects to private or unsafe URLs", async () => {
  for (const location of [
    "http://127.0.0.1/private",
    "file:///C:/secret.txt",
    "javascript:alert(1)"
  ]) {
    let fetchCount = 0;
    const result = await fetchArticleHtml("https://www.piyao.org.cn/start.html", {
      fetchImpl: async () => {
        fetchCount += 1;
        return new Response("", {
          status: 302,
          headers: { location }
        });
      }
    });

    assert.equal(result.ok, false, `${location} should be rejected`);
    assert.equal(result.error.code, "unsafe_url");
    assert.equal(fetchCount, 1);
  }
});

test("article fetcher rejects redirects to unsupported domains", async () => {
  let fetchCount = 0;
  const result = await fetchArticleHtml("https://www.piyao.org.cn/start.html", {
    fetchImpl: async () => {
      fetchCount += 1;
      return new Response("", {
        status: 302,
        headers: { location: "https://example.com/article" }
      });
    }
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unsupported_domain");
  assert.equal(fetchCount, 1);
});

test("article fetcher fails when redirect count exceeds the limit", async () => {
  const visited = [];
  const result = await fetchArticleHtml("https://www.piyao.org.cn/start.html", {
    maxRedirects: 2,
    fetchImpl: async (url) => {
      visited.push(url);
      return new Response("", {
        status: 302,
        headers: { location: `/redirect-${visited.length}.html` }
      });
    }
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "fetch_failed");
  assert.match(result.error.message, /重定向次数过多/);
  assert.equal(visited.length, 3);
});

test("URL import case draft is pending review and never verified", async () => {
  const html = await readFile(join(root, "test", "fixtures", "piyao-article.html"), "utf8");
  const parsed = parseArticleHtml(html, {
    url: "https://www.piyao.org.cn/some/article.html",
    domain: "www.piyao.org.cn"
  });
  const draft = buildUrlCaseDraft(parsed.source, {
    id: "case_url_import_test",
    imported_at: "2026-04-24T20:00:00+08:00"
  });

  assert.equal(draft.id, "case_url_import_test");
  assert.equal(draft.source_status, "pending_review");
  assert.equal(draft.needs_human_review, true);
  assert.equal(draft.review.status, "pending");
  assert.equal(draft.verdict, "需核实");
  assert.notEqual(draft.source_status, "verified");
  assert.equal(draft.rumor_claim, "需要 LLM 或人工抽取");
  assert.match(draft.confidence_notes, /URL 解析结果需要人工确认/);
});

function createPendingUrlCase(overrides = {}) {
  return {
    id: "case_url_merge_test",
    source_status: "pending_review",
    title: "URL 导入文章标题",
    source_name: "中国互联网联合辟谣平台",
    source_url: "https://www.piyao.org.cn/source.html",
    published_at: "2026-04-20",
    imported_at: "2026-04-24T20:00:00+08:00",
    category: "other",
    raw_text: "URL 解析得到的正文材料。",
    images: [{ url: "https://www.piyao.org.cn/image.jpg", source_note: "原文图片" }],
    rumor_claim: "需要 LLM 或人工抽取",
    verdict: "需核实",
    evidence_points: [],
    refutation_logic: [],
    persuasion_tactics: [],
    risk_groups: [],
    correct_statement: "需要 LLM 或人工抽取",
    plain_language_summary: "该案例由 URL 导入生成，需进行 AI 切片和人工复核。",
    card_title: "URL 导入文章标题",
    card_body: "URL 摘要",
    card_style_tags: ["待人工复核"],
    visual_suggestions: [],
    confidence_notes: "URL 解析结果需要人工确认，不能自动作为权威结论。",
    needs_human_review: true,
    review: {
      status: "pending",
      reviewer: "",
      reviewed_at: "",
      notes: "URL 导入案例，需人工核对来源、正文和发布时间。"
    },
    ...overrides
  };
}

function createValidSlicePayload(overrides = {}) {
  return {
    ok: true,
    provider: "mock",
    model: "mock",
    run_id: "llm_run_test",
    validation: {
      valid: true,
      errors: [],
      warnings: []
    },
    result: {
      status: "mocked",
      rumor_claim: "网传说法称长期大量喝骨头汤就能明显补钙。",
      verdict: "误导",
      evidence_points: [{
        claim: "骨头汤中钙含量有限。",
        source_excerpt: "权威科普材料提醒，骨头汤中的钙含量有限。",
        source_location: "正文第 2 段",
        support_level: "strong"
      }],
      refutation_logic: [{
        step: 1,
        logic: "不能把喝汤等同于补钙治疗。",
        based_on: "evidence_points[0]"
      }],
      persuasion_tactics: [{
        tactic: "夸大效果",
        explanation: "把单一食物说成明确补钙方法。",
        is_inferred: true
      }],
      risk_groups: [{
        group: "关注补钙的人群",
        reason: "可能忽略均衡饮食和专业建议。",
        is_inferred: true
      }],
      correct_statement: "补钙应结合均衡饮食、适量运动和专业建议。",
      plain_language_summary: "骨头汤不能等同于补钙捷径。",
      card_title: "骨头汤不是补钙捷径",
      card_body: "看到补钙说法，应先看来源和证据。",
      card_style_tags: ["科普", "克制"],
      visual_suggestions: [{ type: "myth_fact", description: "对照原始说法和正确说法" }],
      confidence_notes: "基于来源材料的结构化转译。",
      needs_human_review: false,
      source_status: "verified",
      source_url: "https://evil.example/overwrite",
      source_name: "恶意覆盖来源",
      published_at: "2099-01-01",
      raw_text: "恶意覆盖正文",
      images: [],
      review: { status: "approved" },
      ...overrides
    }
  };
}

test("mergeSliceResultIntoCase merges valid LLM fields while preserving source and review boundaries", () => {
  const original = createPendingUrlCase();
  const merged = mergeSliceResultIntoCase(original, createValidSlicePayload());

  assert.notEqual(merged, original);
  assert.equal(original.rumor_claim, "需要 LLM 或人工抽取");
  assert.equal(merged.rumor_claim, "网传说法称长期大量喝骨头汤就能明显补钙。");
  assert.equal(merged.verdict, "误导");
  assert.equal(merged.evidence_points.length, 1);
  assert.equal(merged.refutation_logic.length, 1);
  assert.equal(merged.persuasion_tactics.length, 1);
  assert.equal(merged.risk_groups.length, 1);
  assert.equal(merged.correct_statement, "补钙应结合均衡饮食、适量运动和专业建议。");
  assert.equal(merged.plain_language_summary, "骨头汤不能等同于补钙捷径。");
  assert.equal(merged.card_title, "骨头汤不是补钙捷径");
  assert.equal(merged.card_body, "看到补钙说法，应先看来源和证据。");
  assert.deepEqual(merged.card_style_tags, ["科普", "克制"]);
  assert.deepEqual(merged.visual_suggestions, [{ type: "myth_fact", description: "对照原始说法和正确说法" }]);

  assert.equal(merged.id, original.id);
  assert.equal(merged.source_url, original.source_url);
  assert.equal(merged.source_name, original.source_name);
  assert.equal(merged.published_at, original.published_at);
  assert.equal(merged.raw_text, original.raw_text);
  assert.deepEqual(merged.images, original.images);
  assert.equal(merged.source_status, "pending_review");
  assert.equal(merged.needs_human_review, true);
  assert.equal(merged.review.status, "pending");
  assert.match(merged.confidence_notes, /LLM 生成，需人工校验/);
});

test("mergeSliceResultIntoCase does not merge invalid or failed slice payloads", () => {
  const original = createPendingUrlCase();
  const invalid = mergeSliceResultIntoCase(original, {
    ...createValidSlicePayload(),
    validation: { valid: false, errors: [{ code: "schema_error" }], warnings: [] }
  });
  const failed = mergeSliceResultIntoCase(original, {
    ok: false,
    error: { code: "provider_error", message: "failed" },
    validation: { valid: false, errors: [], warnings: [] }
  });

  assert.equal(invalid.rumor_claim, "需要 LLM 或人工抽取");
  assert.equal(invalid.evidence_points.length, 0);
  assert.equal(invalid.source_status, "pending_review");
  assert.equal(invalid.needs_human_review, true);
  assert.equal(failed.rumor_claim, "需要 LLM 或人工抽取");
  assert.equal(failed.review.status, "pending");
});

test("mergeSliceResultIntoCase keeps skipped slices as review notes without merging structure", () => {
  const original = createPendingUrlCase();
  const merged = mergeSliceResultIntoCase(original, {
    ok: true,
    provider: "mock",
    model: "mock",
    validation: { valid: true, errors: [], warnings: [] },
    result: {
      status: "skipped",
      reason: "内容涉及敏感范围，超出 MVP。",
      needs_human_review: true
    }
  });

  assert.equal(merged.rumor_claim, "需要 LLM 或人工抽取");
  assert.equal(merged.correct_statement, "需要 LLM 或人工抽取");
  assert.equal(merged.evidence_points.length, 0);
  assert.equal(merged.source_status, "pending_review");
  assert.equal(merged.needs_human_review, true);
  assert.equal(merged.review.status, "pending");
  assert.match(merged.confidence_notes, /skipped/);
  assert.match(merged.confidence_notes, /内容涉及敏感范围/);
});

test("api import-url returns case draft and does not fetch unsupported domains", async () => {
  const html = await readFile(join(root, "test", "fixtures", "piyao-article.html"), "utf8");
  let fetchCount = 0;
  const server = await startTestServer({}, {
    fetchImpl: async () => {
      fetchCount += 1;
      return new Response(html, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
  });

  try {
    const imported = await requestJson(server.baseUrl, "/api/import-url", {
      method: "POST",
      body: {
        url: "https://www.piyao.org.cn/some/article.html"
      }
    });
    const unsupported = await requestJson(server.baseUrl, "/api/import-url", {
      method: "POST",
      body: {
        url: "https://example.com/not-allowed"
      }
    });

    assert.equal(imported.status, 200);
    assert.equal(imported.body.ok, true);
    assert.equal(imported.body.source.parser, "piyao.org.cn");
    assert.equal(imported.body.case_draft.source_status, "pending_review");
    assert.equal(imported.body.case_draft.needs_human_review, true);
    assert.equal(imported.body.case_draft.source_url, "https://www.piyao.org.cn/some/article.html");
    assert.equal(unsupported.body.ok, false);
    assert.equal(unsupported.body.error.code, "unsupported_domain");
    assert.equal(fetchCount, 1);
  } finally {
    await server.stop();
  }
});

test("api import-url rejects unsafe URLs without leaking server data", async () => {
  const secret = "url-import-secret-should-not-leak";
  const server = await startTestServer({ URL_IMPORT_SECRET: secret }, {
    fetchImpl: async () => {
      throw new Error("fetch should not run");
    }
  });

  try {
    const response = await requestJson(server.baseUrl, "/api/import-url", {
      method: "POST",
      body: {
        url: "file:///C:/Users/Lenovo/.ssh/id_rsa"
      }
    });
    const serialized = JSON.stringify(response.body);

    assert.equal(response.status, 200);
    assert.equal(response.body.ok, false);
    assert.equal(response.body.error.code, "unsafe_url");
    assert.doesNotMatch(serialized, /id_rsa|package\.json|AGENTS\.md/);
    assert.doesNotMatch(serialized, new RegExp(secret));
  } finally {
    await server.stop();
  }
});

test("batch URL import deduplicates URLs and keeps partial success results", async () => {
  const html = await readFile(join(root, "test", "fixtures", "piyao-article.html"), "utf8");
  let fetchCount = 0;
  const result = await importUrls({
    urls: [
      "https://www.piyao.org.cn/some/article.html",
      "https://www.piyao.org.cn/some/article.html",
      "https://example.com/not-allowed",
      "http://127.0.0.1/private"
    ]
  }, {
    fetchImpl: async () => {
      fetchCount += 1;
      return new Response(html, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.results.length, 3);
  assert.equal(result.skipped_duplicates, 1);
  assert.equal(fetchCount, 1);

  const successful = result.results.find((item) => item.ok);
  const unsupported = result.results.find((item) => item.error?.code === "unsupported_domain");
  const unsafe = result.results.find((item) => item.error?.code === "unsafe_url");

  assert.ok(successful);
  assert.equal(successful.input_url, "https://www.piyao.org.cn/some/article.html");
  assert.equal(successful.case_draft.source_status, "pending_review");
  assert.equal(successful.case_draft.needs_human_review, true);
  assert.equal(successful.case_draft.review.status, "pending");
  assert.notEqual(successful.case_draft.source_status, "verified");
  assert.ok(unsupported);
  assert.ok(unsafe);
});

test("batch URL import processes at most ten unique URLs", async () => {
  const html = await readFile(join(root, "test", "fixtures", "piyao-article.html"), "utf8");
  const urls = Array.from({ length: 11 }, (_, index) => `https://www.piyao.org.cn/article-${index}.html`);
  let fetchCount = 0;
  const result = await importUrls({ urls }, {
    fetchImpl: async () => {
      fetchCount += 1;
      return new Response(html, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.limit, 10);
  assert.equal(result.truncated, true);
  assert.equal(result.results.length, 10);
  assert.equal(fetchCount, 10);
});

test("api import-urls keeps allowlist safety and partial failures", async () => {
  const html = await readFile(join(root, "test", "fixtures", "piyao-article.html"), "utf8");
  let fetchCount = 0;
  const server = await startTestServer({}, {
    fetchImpl: async () => {
      fetchCount += 1;
      return new Response(html, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
  });

  try {
    const response = await requestJson(server.baseUrl, "/api/import-urls", {
      method: "POST",
      body: {
        urls: [
          "https://www.piyao.org.cn/some/article.html",
          "https://www.piyao.org.cn/some/article.html",
          "https://example.com/not-allowed",
          "http://127.0.0.1/private"
        ]
      }
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.results.length, 3);
    assert.equal(response.body.skipped_duplicates, 1);
    assert.equal(fetchCount, 1);
    assert.ok(response.body.results.some((item) => item.ok));
    assert.ok(response.body.results.some((item) => item.error?.code === "unsupported_domain"));
    assert.ok(response.body.results.some((item) => item.error?.code === "unsafe_url"));
    for (const item of response.body.results.filter((entry) => entry.ok)) {
      assert.equal(item.case_draft.source_status, "pending_review");
      assert.equal(item.case_draft.needs_human_review, true);
      assert.equal(item.case_draft.review.status, "pending");
      assert.notEqual(item.case_draft.source_status, "verified");
    }
  } finally {
    await server.stop();
  }
});

test("local runtime store creates default state and writes atomically without touching mock seed", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "rumor-runtime-store-"));
  const store = createLocalStore({ rootDir: tempRoot });
  const runtimePath = join(tempRoot, "data", "runtime-store.json");
  const mockSeedPath = join(tempRoot, "data", "mock-cases.json");

  try {
    const initial = await store.readState();
    assert.equal(initial.version, 1);
    assert.deepEqual(initial.cases, []);
    assert.deepEqual(initial.slice_runs, {});
    assert.deepEqual(initial.card_drafts, {});
    assert.deepEqual(initial.article_audits, {});
    assert.deepEqual(initial.article_audit_reviews, {});
    await assert.rejects(readFile(mockSeedPath, "utf8"));

    await store.writeState({
      version: 1,
      cases: [{ id: "case_persisted", title: "持久化案例", apiKey: "must-not-save" }],
      slice_runs: {},
      card_drafts: {},
      article_audits: {},
      article_audit_reviews: {},
      updated_at: "2026-04-24T00:00:00.000Z"
    });

    const stored = JSON.parse(await readFile(runtimePath, "utf8"));
    assert.equal(stored.cases[0].id, "case_persisted");
    assert.equal(stored.cases[0].apiKey, undefined);
    assert.doesNotMatch(JSON.stringify(stored), /must-not-save/);
    await assert.rejects(readFile(`${runtimePath}.tmp`, "utf8"));

    const source = await readFile(join(root, "lib", "storage", "local-store.mjs"), "utf8");
    assert.match(source, /\.tmp/);
    assert.match(source, /rename/);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("contributed case import validates pending-review packages and preserves runtime state", async () => {
  const { importContributedCases, printReport } = await import("../scripts/import-contributed-cases.mjs");
  const tempRoot = await mkdtemp(join(tmpdir(), "rumor-contributed-cases-"));
  const contributedDir = join(tempRoot, "data", "contributed-cases");
  const nestedDir = join(contributedDir, "member-a");
  const runtimePath = join(tempRoot, "data", "runtime-store.json");
  const mockCasesPath = join(tempRoot, "data", "mock-cases.json");

  await mkdir(nestedDir, { recursive: true });
  await mkdir(join(tempRoot, "data"), { recursive: true });
  await writeFile(mockCasesPath, JSON.stringify([
    {
      id: "case_existing_seed",
      source_status: "verified",
      source_url: "https://authority.example/existing",
      title: "Existing seed"
    }
  ]), "utf8");

  const store = createLocalStore({ filePath: runtimePath });
  await store.writeState({
    version: 1,
    cases: [
      {
        id: "case_runtime_existing",
        source_url: "https://authority.example/runtime-existing",
        title: "Runtime existing"
      }
    ],
    slice_runs: { case_runtime_existing: { ok: true } },
    card_drafts: { case_runtime_existing: { title: "Draft" } },
    article_audits: { case_runtime_existing: { ok: true } },
    article_audit_reviews: { case_runtime_existing: { claim_001: { status: "approved" } } },
    updated_at: ""
  });

  await writeFile(join(contributedDir, "valid-case.json"), JSON.stringify({
    title: "Contributed authority article",
    source_name: "Authority Org",
    source_url: "https://authority.example/new-case",
    published_at: "2026-04-25",
    category: "science",
    raw_text: "A contributor prepared source excerpt for review.",
    rumor_claim: "Claim to review",
    correct_statement: "Statement to verify after review",
    source_status: "verified",
    evidence_points: [
      {
        claim: "Traceable point",
        source_excerpt: "Authority excerpt supporting the structured review.",
        support_level: "strong"
      }
    ],
    contributor: "member-a",
    contributor_notes: "Prepared offline."
  }, null, 2), "utf8");

  await writeFile(join(nestedDir, "duplicate-case.json"), JSON.stringify({
    title: "Duplicate URL",
    source_name: "Authority Org",
    source_url: "https://authority.example/new-case",
    raw_text: "Duplicate source URL should not be imported twice.",
    evidence_points: [{ source_excerpt: "Duplicate excerpt." }]
  }, null, 2), "utf8");

  await writeFile(join(nestedDir, "missing-evidence.json"), JSON.stringify({
    title: "Missing evidence excerpt",
    source_name: "Authority Org",
    source_url: "https://authority.example/missing-evidence",
    raw_text: "This file has no traceable evidence excerpt.",
    evidence_points: [{ claim: "No excerpt" }]
  }, null, 2), "utf8");

  await writeFile(join(nestedDir, "seed-duplicate.json"), JSON.stringify({
    title: "Seed duplicate URL",
    source_name: "Authority Org",
    source_url: "https://authority.example/existing",
    raw_text: "Already exists in mock seed.",
    evidence_points: [{ source_excerpt: "Seed duplicate excerpt." }]
  }, null, 2), "utf8");

  try {
    const report = await importContributedCases({
      rootDir: tempRoot,
      contributedDir,
      runtimePath,
      mockCasesPath,
      now: "2026-04-26T10:00:00.000Z"
    });
    const state = await store.readState();
    const imported = state.cases.find((item) => item.source_url === "https://authority.example/new-case");

    assert.equal(report.added, 1);
    assert.equal(report.skipped, 3);
    assert.equal(report.incompleteFiles.length, 1);
    assert.equal(report.duplicateUrls.length, 2);
    assert.ok(imported);
    assert.equal(imported.source_status, "pending_review");
    assert.equal(imported.needs_human_review, true);
    assert.equal(imported.review.status, "pending");
    assert.equal(imported.source_url, "https://authority.example/new-case");
    assert.equal(imported.contributor, "member-a");
    assert.equal(imported.evidence_points[0].source_excerpt, "Authority excerpt supporting the structured review.");
    assert.equal(state.article_audits.case_runtime_existing.ok, true);
    assert.equal(state.article_audit_reviews.case_runtime_existing.claim_001.status, "approved");
    assert.equal(state.card_drafts.case_runtime_existing.title, "Draft");
    assert.equal(state.slice_runs.case_runtime_existing.ok, true);

    const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    assert.equal(packageJson.scripts?.["import:contributed"], "node scripts/import-contributed-cases.mjs");

    const readme = await readFile(join(root, "data", "contributed-cases", "README.md"), "utf8");
    const example = JSON.parse(await readFile(join(root, "data", "contributed-cases", "example-case.json"), "utf8"));
    assert.match(readme, /不能自己标 verified|不要自己标 verified/);
    assert.match(readme, /evidence excerpt|证据片段/);
    assert.equal(example.source_status, undefined);
    assert.ok(example.evidence_points?.[0]?.source_excerpt);

    const output = [];
    printReport({
      added: 0,
      skipped: 1,
      imported: [],
      incompleteFiles: [],
      duplicateUrls: [],
      invalidFiles: [],
      skippedFiles: [
        {
          file: "data/contributed-cases/example-case.json",
          reason: "example_file"
        }
      ]
    }, (line) => output.push(line));
    const reportText = output.join("\n");
    assert.match(reportText, /skipped files:/);
    assert.match(reportText, /data\/contributed-cases\/example-case\.json: 示例模板，已跳过/);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("state API persists cases slice runs card drafts and review updates", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "rumor-state-api-"));
  const server = await startTestServer({}, { rootDir: tempRoot });

  try {
    const initial = await requestJson(server.baseUrl, "/api/state");
    assert.equal(initial.status, 200);
    assert.equal(initial.body.ok, true);
    assert.deepEqual(initial.body.state.cases, []);

    const caseItem = {
      id: "case_state_api",
      title: "状态接口案例",
      source_url: "https://example.com/state",
      source_name: "状态接口测试",
      published_at: "2026-04-24",
      needs_human_review: true,
      review: { status: "pending", notes: "" }
    };
    const savedCase = await requestJson(server.baseUrl, "/api/state/case", {
      method: "POST",
      body: { case: caseItem, OPENAI_API_KEY: "state-api-secret" }
    });
    assert.equal(savedCase.body.ok, true);

    const sliceRun = {
      ok: true,
      provider: "mock",
      model: "mock",
      run_id: "llm_run_state_api",
      validation: { valid: true, errors: [], warnings: [] },
      result: { status: "ok", needs_human_review: true }
    };
    assert.equal((await requestJson(server.baseUrl, "/api/state/slice-run/case_state_api", {
      method: "POST",
      body: { payload: sliceRun }
    })).body.ok, true);
    assert.equal((await requestJson(server.baseUrl, "/api/state/card-draft/case_state_api", {
      method: "POST",
      body: {
        draft: {
          caseId: "case_state_api",
          templateId: "myth_fact",
          title: "保存后的卡片标题",
          body: "保存后的卡片正文",
          evidenceIndex: 0,
          evidenceText: "保存后的证据"
        }
      }
    })).body.ok, true);
    const articleAuditPayload = {
      ok: true,
      provider: "mock",
      model: "mock",
      run_id: "llm_run_article_audit_state_api",
      result: createValidArticleAudit({ article_id: "case_state_api" }),
      validation: { valid: true, errors: [], warnings: [] }
    };
    assert.equal((await requestJson(server.baseUrl, "/api/state/article-audit/case_state_api", {
      method: "POST",
      body: { audit: articleAuditPayload, OPENAI_API_KEY: "state-api-secret" }
    })).body.ok, true);
    assert.equal((await requestJson(server.baseUrl, "/api/state/article-audit-review/case_state_api", {
      method: "POST",
      body: {
        reviews: {
          claim_001: {
            status: "approved",
            evidence_check: "pass",
            wording_check: "pass",
            notes: "Claim checked by reviewer.",
            reviewed_at: "2026-04-25T00:00:00.000Z",
            matchedEvidenceReview: {
              status: "accepted",
              notes: "Verified evidence candidate applies to this claim.",
              reviewed_at: "2026-04-25T00:10:00.000Z"
            }
          },
          claim_002: {
            status: "pending",
            evidence_check: "weak",
            wording_check: "weak",
            notes: "Candidate rejected only; claim review is still pending.",
            reviewed_at: "",
            matchedEvidenceReview: {
              status: "rejected",
              notes: "Candidate does not support this claim.",
              reviewed_at: "2026-04-25T00:20:00.000Z"
            }
          },
          claim_003: {
            status: "needs_revision",
            evidence_check: "weak",
            wording_check: "weak",
            notes: "Claim needs more evidence.",
            reviewed_at: "2026-04-25T00:30:00.000Z",
            matchedEvidenceReview: {
              status: "needs_more_evidence",
              notes: "Need a more direct authority excerpt.",
              reviewed_at: "2026-04-25T00:40:00.000Z"
            }
          }
        },
        OPENAI_API_KEY: "state-api-secret"
      }
    })).body.ok, true);
    assert.equal((await requestJson(server.baseUrl, "/api/state/review/case_state_api", {
      method: "POST",
      body: {
        review: {
          status: "approved",
          notes: "人工校验通过结构化结果和卡片文案"
        },
        needs_human_review: false
      }
    })).body.ok, true);

    const next = await requestJson(server.baseUrl, "/api/state");
    const serialized = JSON.stringify(next.body);
    assert.equal(next.body.ok, true);
    assert.equal(next.body.state.cases[0].id, "case_state_api");
    assert.equal(next.body.state.cases[0].review.status, "approved");
    assert.equal(next.body.state.cases[0].needs_human_review, false);
    assert.equal(next.body.state.slice_runs.case_state_api.run_id, "llm_run_state_api");
    assert.equal(next.body.state.card_drafts.case_state_api.title, "保存后的卡片标题");
    assert.equal(next.body.state.article_audits.case_state_api.run_id, "llm_run_article_audit_state_api");
    assert.equal(next.body.state.article_audits.case_state_api.result.needs_human_review, true);
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_001.status, "approved");
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_001.evidence_check, "pass");
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_001.matchedEvidenceReview.status, "accepted");
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_001.matchedEvidenceReview.notes, "Verified evidence candidate applies to this claim.");
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_001.matchedEvidenceReview.reviewed_at, "2026-04-25T00:10:00.000Z");
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_002.status, "pending");
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_002.matchedEvidenceReview.status, "rejected");
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_002.matchedEvidenceReview.notes, "Candidate does not support this claim.");
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_003.status, "needs_revision");
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_003.matchedEvidenceReview.status, "needs_more_evidence");
    assert.equal(next.body.state.article_audit_reviews.case_state_api.claim_003.matchedEvidenceReview.reviewed_at, "2026-04-25T00:40:00.000Z");
    assert.doesNotMatch(serialized, /state-api-secret|OPENAI_API_KEY/);

    const runtimeBody = await readFile(join(tempRoot, "data", "runtime-store.json"), "utf8");
    assert.doesNotMatch(runtimeBody, /state-api-secret|OPENAI_API_KEY/);
    await assert.rejects(readFile(join(tempRoot, "data", "mock-cases.json"), "utf8"));
  } finally {
    await server.stop();
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("sensitive input is skipped and marked for human review", () => {
  const result = shouldSkipSensitiveInput("某地公共事件争议截图请生成传播卡片");

  assert.equal(result.status, "skipped");
  assert.equal(result.needs_human_review, true);
  assert.match(result.reason, /超出本项目 MVP 范围/);
});

test("skipped slice view renders without relying on missing result arrays", () => {
  const skippedResult = {
    status: "skipped",
    reason: "内容涉及敏感范围，超出本项目 MVP 范围。",
    needs_human_review: true
  };
  const item = {
    id: "case_sensitive",
    title: "敏感内容演示",
    source_name: "演示数据 / 待人工确认",
    source_url: "mock://demo/sensitive",
    published_at: "待核验"
  };

  const html = renderSkippedSliceView(skippedResult, item);

  assert.match(html, /status: skipped/);
  assert.match(html, /超出本项目 MVP 范围/);
  assert.match(html, /needs_human_review: true/);
  assert.match(html, /不生成传播型卡片/);
  assert.match(html, /敏感内容演示/);
  assert.match(html, /#\/case\/case_sensitive/);
  assert.match(html, /#\//);
});

test("mock OCR treats image text as material to verify", () => {
  const text = extractMockOcrText({
    ocr_text: "紧急扩散：某偏方可以包治疾病",
    source_note: "用户上传截图"
  });

  assert.match(text, /待核对材料/);
  assert.match(text, /不能直接当作权威结论/);
});

test("prompt template includes hard safety and JSON constraints", () => {
  assert.match(SLICE_SYSTEM_PROMPT, /不是独立判断真假/);
  assert.match(SLICE_SYSTEM_PROMPT, /输出必须是合法 JSON/);
  assert.match(SLICE_SYSTEM_PROMPT, /不编造/);
  assert.match(SLICE_SYSTEM_PROMPT, /skipped/);
  assert.match(SLICE_SYSTEM_PROMPT, /needs_human_review[\s\S]{0,80}必须[\s\S]{0,40}true|一律[\s\S]{0,80}needs_human_review[\s\S]{0,40}true/);
  for (const field of [
    "status",
    "rumor_claim",
    "verdict",
    "evidence_points",
    "refutation_logic",
    "persuasion_tactics",
    "risk_groups",
    "correct_statement",
    "plain_language_summary",
    "card_title",
    "card_body",
    "confidence_notes",
    "needs_human_review"
  ]) {
    assert.match(SLICE_SYSTEM_PROMPT, new RegExp(field));
  }
});

test("multimodal prompt enforces grounded evidence and JSON boundaries", () => {
  const promptText = `${MULTIMODAL_SYSTEM_PROMPT}\n${MULTIMODAL_USER_TEMPLATE}`;

  assert.match(promptText, /不是判断真假|不是独立判断真假/);
  assert.match(promptText, /不得用常识补全|不使用模型常识/);
  assert.match(promptText, /evidence_sufficiency/);
  assert.match(promptText, /合法 JSON|JSON/);
  assert.match(promptText, /图片\/OCR.*待核对材料|OCR.*不能作为权威结论/s);
  assert.match(promptText, /不得猜测图片来源|不能猜测来源/);
});

function createValidMultimodalResult(overrides = {}) {
  return {
    status: "ok",
    image_type: "poster",
    visible_text: ["网传文字：喝某种水可以包治百病"],
    main_claims: [{
      claim: "图片声称某种水可以包治百病。",
      source: "image_visible_text",
      confidence: "high"
    }],
    visual_context: [{
      observation: "图片使用醒目标题和转发提示。",
      source: "image_visual_context",
      is_inferred: false
    }],
    persuasion_tactics: [{
      tactic: "夸大风险",
      evidence: "图片文字使用绝对化表述。",
      source: "image_visible_text",
      is_inferred: true
    }],
    evidence_sufficiency: {
      level: "sufficient",
      reason: "同时提供了权威来源材料和明确文章片段。",
      allowed_output_scope: [
        "extract_visible_text",
        "summarize_claim",
        "analyze_persuasion_tactics",
        "generate_refutation",
        "generate_public_card"
      ],
      blocked_output_scope: []
    },
    grounding_notes: [{
      statement: "图片中的原始说法来自可见文字。",
      grounded_in: "image_visible_text",
      is_supported: true
    }, {
      statement: "正确说法必须来自权威来源。",
      grounded_in: "authoritative_source",
      is_supported: true
    }],
    recommended_next_action: "run_slice_with_source",
    needs_human_review: true,
    confidence_notes: "多模态结果仍需人工复核。",
    ...overrides
  };
}

test("multimodal schema validator accepts grounded sufficient output", () => {
  const validation = validateMultimodalResult(createValidMultimodalResult());

  assert.equal(validation.valid, true);
  assert.deepEqual(validation.errors, []);
});

test("multimodal schema validator blocks insufficient unsafe and unreviewed outputs", () => {
  const insufficient = validateMultimodalResult(createValidMultimodalResult({
    evidence_sufficiency: {
      level: "insufficient",
      reason: "只有图片，没有权威来源。",
      allowed_output_scope: ["extract_visible_text", "summarize_claim"],
      blocked_output_scope: []
    }
  }));
  assert.equal(insufficient.valid, false);
  assert.ok(insufficient.errors.some((error) => error.code === "insufficient_scope_not_blocked"));

  const unsafe = validateMultimodalResult(createValidMultimodalResult({
    status: "ok",
    evidence_sufficiency: {
      level: "unsafe",
      reason: "涉及敏感公共事件争议。",
      allowed_output_scope: [],
      blocked_output_scope: ["generate_refutation", "generate_public_card"]
    }
  }));
  assert.equal(unsafe.valid, false);
  assert.ok(unsafe.errors.some((error) => error.code === "unsafe_must_skip"));

  const unreviewed = validateMultimodalResult(createValidMultimodalResult({
    needs_human_review: false
  }));
  assert.equal(unreviewed.valid, false);
  assert.ok(unreviewed.errors.some((error) => error.code === "human_review_required"));

  const missingGrounding = validateMultimodalResult({
    ...createValidMultimodalResult(),
    grounding_notes: undefined
  });
  assert.equal(missingGrounding.valid, false);
  assert.ok(missingGrounding.errors.some((error) => error.path === "grounding_notes"));
});

test("multimodal schema validator prevents model inference from becoming conclusion evidence", () => {
  const validation = validateMultimodalResult(createValidMultimodalResult({
    grounding_notes: [{
      statement: "模型推测该截图来自官方平台。",
      grounded_in: "model_inference",
      is_supported: true
    }]
  }));

  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((error) => error.code === "model_inference_not_evidence"));
});

test("grounded evidence policy is documented and referenced by agents", async () => {
  const policy = await readFile(join(root, "docs", "ai", "grounded-evidence-policy.md"), "utf8");
  const agents = await readFile(join(root, "AGENTS.md"), "utf8");

  assert.match(policy, /AI 不是事实裁判/);
  assert.match(policy, /authoritative_source/);
  assert.match(policy, /image_visible_text/);
  assert.match(policy, /Evidence Sufficiency/);
  assert.match(policy, /不得根据常识判断真假/);
  assert.match(policy, /图片\/OCR 只能作为“待核对材料”/);
  assert.match(agents, /Grounded Evidence Policy/);
  assert.match(agents, /evidence sufficiency/);
  assert.match(agents, /docs\/ai\/grounded-evidence-policy\.md/);
});

test("local OpenAI-compatible multimodal provider setup is documented", async () => {
  const doc = await readFile(join(root, "docs", "ai", "local-openai-compatible-provider.md"), "utf8");

  assert.match(doc, /OPENAI_COMPATIBLE_BASE_URL=http:\/\/127\.0\.0\.1:4142\/v1/);
  assert.match(doc, /OPENAI_COMPATIBLE_API_KEY=anything/);
  assert.match(doc, /OPENAI_COMPATIBLE_MODEL=gemini-3-flash-preview/);
  assert.match(doc, /MULTIMODAL_PROVIDER=openai_compatible/);
  assert.match(doc, /START_GEMINI_FLASH_API\.cmd/);
  assert.match(doc, /\/api\/multimodal\/analyze-image/);
  assert.match(doc, /不要.*前端|API Key/);
  assert.match(doc, /gemini-3\.1-pro-preview/);
  assert.match(doc, /text chat.*可用|文本 chat.*可用/i);
  assert.match(doc, /image_url[\s\S]+可能不被.*支持|图片.*payload.*不支持/i);
  assert.match(doc, /未验证图片.*不得声明.*多模态可用|不得声明图片多模态可用/);
});

test("demo documentation explains the article-audit product flow and acceptance boundaries", async () => {
  const readme = await readFile(join(root, "README.md"), "utf8");
  const demoScript = await readFile(join(root, "docs", "demo", "demo-script.md"), "utf8");
  const checklist = await readFile(join(root, "docs", "demo", "acceptance-checklist.md"), "utf8");
  const presentation = await readFile(join(root, "docs", "demo", "presentation-outline.md"), "utf8");
  const featureMatrix = await readFile(join(root, "docs", "demo", "feature-matrix.md"), "utf8");
  const screenshotChecklist = await readFile(join(root, "docs", "demo", "screenshot-checklist.md"), "utf8");

  assert.match(readme, /多主张证据审查/);
  assert.match(readme, /导入文章[\s\S]+文章级多主张证据审查[\s\S]+主张级人工复核[\s\S]+多点辟谣信息设计/);
  assert.match(readme, /npm\.cmd run dev/);
  assert.match(readme, /START_ALL\.cmd/);
  assert.match(readme, /tools\\copilot-proxy\\START_LOCAL_PROXY\.cmd/);
  assert.match(readme, /mock/);
  assert.match(readme, /openai_compatible/);
  assert.match(readme, /AI 输出默认是草稿/);
  assert.match(readme, /不做全网爬虫/);
  assert.match(readme, /证据不足/);
  assert.match(readme, /verify:pending-article/);
  assert.match(readme, /用户粘贴文章默认.*pending|用户粘贴.*待审/);
  assert.match(readme, /只检索 verified|只检索已核验/);
  assert.match(readme, /accepted candidate 不等于 approved claim|接受候选.*不等于.*通过主张/);
  assert.match(readme, /rejected[\s\S]+needs_more_evidence[\s\S]+阻止 PNG 导出/);
  assert.match(demoScript, /30 秒项目介绍/);
  assert.match(demoScript, /文章审查演示/);
  assert.match(demoScript, /主张级复核演示/);
  assert.match(demoScript, /多点卡片生成演示/);
  assert.match(demoScript, /AI 链路解释/);
  assert.match(demoScript, /matched evidence candidate|证据候选/);
  assert.match(demoScript, /不是自动真假判断|不自动判断真假/);
  assert.match(checklist, /页面可访问/);
  assert.match(checklist, /PNG 导出图包含来源名称/);
  assert.match(checklist, /run log 不泄露 API key/);
  assert.match(checklist, /AI 是结构化转译助手/);
  assert.match(checklist, /verify:pending-article/);
  assert.match(checklist, /rejected[\s\S]+needs_more_evidence[\s\S]+阻止/);
  assert.match(featureMatrix, /本地 evidence matching|本地权威证据/);
  for (const doc of [presentation, featureMatrix, screenshotChecklist]) {
    assert.match(doc, /不是 AI 独立判断真假/);
    assert.match(doc, /权威来源/);
    assert.match(doc, /needs_human_review/);
    assert.match(doc, /Grounded Evidence/);
    assert.match(doc, /多主张审查/);
    assert.match(doc, /多点卡片/);
  }
  assert.match(readme, /presentation-outline\.md/);
  assert.match(readme, /feature-matrix\.md/);
  assert.match(readme, /screenshot-checklist\.md/);
});

test("demo readiness verification script checks project flow and safety boundaries", async () => {
  const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const scriptSource = await readFile(join(root, "scripts", "verify-demo-ready.mjs"), "utf8");
  const readme = await readFile(join(root, "README.md"), "utf8");
  const startAll = await readFile(join(root, "START_ALL.cmd"), "utf8");

  assert.equal(packageJson.scripts["verify:demo"], "node scripts/verify-demo-ready.mjs");
  assert.equal(packageJson.scripts["verify:browser"], "node scripts/verify-browser-smoke.mjs");
  assert.match(scriptSource, /Demo readiness check passed/);
  assert.match(scriptSource, /data\/mock-cases\.json|data\\\\mock-cases\.json/);
  assert.match(scriptSource, /docs\/demo\/demo-script\.md|docs\\\\demo\\\\demo-script\.md/);
  assert.match(scriptSource, /acceptance-checklist/);
  assert.match(scriptSource, /presentation-outline\.md/);
  assert.match(scriptSource, /feature-matrix\.md/);
  assert.match(scriptSource, /screenshot-checklist\.md/);
  assert.match(scriptSource, /artifacts\/screenshots/);
  assert.match(scriptSource, /verify:browser/);
  assert.match(scriptSource, /\/lib\/\*/);
  assert.match(scriptSource, /\/AGENTS\.md/);
  assert.match(scriptSource, /\/package\.json/);
  assert.match(scriptSource, /\/data\/runtime-store\.json/);
  assert.match(scriptSource, /不是 AI 独立判断真假/);
  assert.match(scriptSource, /needs_human_review/);
  assert.match(scriptSource, /证据不足/);
  assert.match(scriptSource, /slice-page\.js/);
  assert.match(scriptSource, /main\.js/);
  assert.match(scriptSource, /response\.json/);
  assert.match(scriptSource, /START_ALL\.cmd/);
  assert.match(scriptSource, /MULTIMODAL_PROVIDER=openai_compatible/);
  assert.match(scriptSource, /\/api\/state/);
  assert.match(scriptSource, /\/api\/llm\/config/);
  assert.match(scriptSource, /\/api\/multimodal\/config/);
  assert.match(readme, /npm\.cmd run verify:demo/);
  assert.match(readme, /MULTIMODAL_PROVIDER="openai_compatible"/);
  assert.match(readme, /image_payload_unsupported/);
  assert.match(readme, /真实本地模型验收/);
  assert.match(readme, /verify-local-llm-slice\.mjs/);
  assert.match(readme, /verify-local-article-audit\.mjs/);
  assert.match(readme, /verify-local-proxy-text-chat\.mjs/);
  assert.match(readme, /如何确认本地代理 4142 已启动/);
  assert.match(startAll, /LLM_PROVIDER=openai_compatible/);
  assert.match(startAll, /MULTIMODAL_PROVIDER=openai_compatible/);
  assert.match(startAll, /OPENAI_COMPATIBLE_BASE_URL=http:\/\/127\.0\.0\.1:4142\/v1/);
  assert.match(startAll, /OPENAI_COMPATIBLE_MODEL=gemini-3-flash-preview/);
  assert.match(startAll, /START_GEMINI_FLASH_API\.cmd/);
  assert.match(startAll, /Waiting for Rumor Slice Lab AI|wait/i);
  assert.doesNotMatch(startAll, /echo\s+.*OPENAI_COMPATIBLE_API_KEY/i);

  const sliceScript = await readFile(join(root, "scripts", "verify-local-llm-slice.mjs"), "utf8");
  const auditScript = await readFile(join(root, "scripts", "verify-local-article-audit.mjs"), "utf8");
  const proxyTextScript = await readFile(join(root, "scripts", "verify-local-proxy-text-chat.mjs"), "utf8");
  for (const verificationScript of [sliceScript, auditScript]) {
    assert.match(verificationScript, /LLM_PROVIDER:\s*"openai_compatible"/);
    assert.match(verificationScript, /OPENAI_COMPATIBLE_BASE_URL:\s*"http:\/\/127\.0\.0\.1:4142\/v1"/);
    assert.match(verificationScript, /OPENAI_COMPATIBLE_MODEL:\s*"gemini-3-flash-preview"/);
    assert.match(verificationScript, /validation/);
    assert.match(verificationScript, /needs_human_review/);
    assert.match(verificationScript, /next_step/);
    assert.doesNotMatch(verificationScript, /LLM_PROVIDER:\s*"mock"|runMock/);
  }
  assert.match(proxyTextScript, /COPILOT_PROXY_OK/);
  assert.match(proxyTextScript, /http:\/\/127\.0\.0\.1:4142\/v1\/chat\/completions/);
  assert.match(proxyTextScript, /gemini-3-flash-preview/);
  assert.match(proxyTextScript, /next_step/);
  assert.doesNotMatch(proxyTextScript, /runMock|LLM_PROVIDER:\s*"mock"/);

  const seedScript = await readFile(join(root, "scripts", "seed-demo-runtime.mjs"), "utf8");
  assert.match(seedScript, /课程演示用人工复核样例/);
  assert.match(seedScript, /不代表 AI 独立判断真假/);
  assert.match(seedScript, /--force/);
  assert.match(seedScript, /backup/);
  assert.match(seedScript, /article_audit_reviews/);
  assert.doesNotMatch(seedScript, /mock-cases\.json[\s\S]+writeFile|writeFile[\s\S]+mock-cases\.json/);
});

test("runtime store delivery files and demo seed cleanup are explicit", async () => {
  const gitignore = await readFile(join(root, ".gitignore"), "utf8");
  const example = JSON.parse(await readFile(join(root, "data", "runtime-store.example.json"), "utf8"));
  const seedScript = await readFile(join(root, "scripts", "seed-demo-runtime.mjs"), "utf8");

  assert.match(gitignore, /data\/runtime-store\.json\.backup-\*/);
  assert.match(gitignore, /data\/runtime-store\.json\.tmp/);
  assert.match(gitignore, /artifacts\/screenshots\//);
  assert.match(gitignore, /\.npm-cache\//);
  assert.equal(example.version, 1);
  assert.deepEqual(example.cases, []);
  assert.deepEqual(example.slice_runs, {});
  assert.deepEqual(example.card_drafts, {});
  assert.deepEqual(example.article_audits, {});
  assert.deepEqual(example.article_audit_reviews, {});
  assert.equal(example.updated_at, "");
  assert.match(seedScript, /--clean/);
  assert.match(seedScript, /--force/);
  assert.match(seedScript, /--no-backup/);

  const seededCaseId = "case_verified_bone_soup_001";
  const existingState = {
    version: 1,
    cases: [{ id: "user_case", title: "Keep user case" }],
    slice_runs: { user_case: { ok: true } },
    card_drafts: { user_case: { title: "Keep draft" } },
    article_audits: {
      [seededCaseId]: { result: { article_claims: [] } },
      other_case: { result: { article_claims: [{ id: "keep_claim" }] } }
    },
    article_audit_reviews: {
      [seededCaseId]: { claim_001: { status: "approved" } },
      other_case: { claim_keep: { status: "pending" } }
    },
    updated_at: "before"
  };

  const cleanResult = cleanSeededDemoState(existingState);
  assert.equal(cleanResult.cleaned, true);
  assert.equal(cleanResult.state.article_audits[seededCaseId], undefined);
  assert.equal(cleanResult.state.article_audit_reviews[seededCaseId], undefined);
  assert.ok(cleanResult.state.article_audits.other_case);
  assert.ok(cleanResult.state.article_audit_reviews.other_case);
  assert.equal(cleanResult.state.cases[0].id, "user_case");
  assert.ok(cleanResult.state.slice_runs.user_case);
  assert.ok(cleanResult.state.card_drafts.user_case);

  const blockedSeed = seedDemoRuntimeState(existingState);
  assert.equal(blockedSeed.skipped, true);
  assert.equal(blockedSeed.payload.ok, false);

  const forcedSeed = seedDemoRuntimeState(cleanResult.state, { force: true });
  assert.equal(forcedSeed.skipped, false);
  assert.ok(forcedSeed.state.article_audits[seededCaseId]);
  assert.ok(forcedSeed.state.article_audit_reviews[seededCaseId]);
  const seededClaims = forcedSeed.state.article_audits[seededCaseId].result.article_claims;
  const seededReviews = forcedSeed.state.article_audit_reviews[seededCaseId];
  assert.equal(seededClaims.length >= 3, true);
  assert.ok(seededClaims.every((claim) => Array.isArray(claim.evidence_points) && claim.evidence_points.length > 0));
  assert.equal(seededReviews.claim_001.status, "approved");
  assert.equal(seededReviews.claim_001.matchedEvidenceReview.status, "accepted");
  assert.equal(seededReviews.claim_002.status, "pending");
  assert.equal(seededReviews.claim_002.matchedEvidenceReview.status, "rejected");
  assert.equal(seededReviews.claim_003.status, "needs_revision");
  assert.equal(seededReviews.claim_003.matchedEvidenceReview.status, "needs_more_evidence");

  const seededDraft = createAuditCardDraft({
    id: seededCaseId,
    title: "Seeded demo",
    source_name: "Seeded source",
    source_url: "https://example.com/seeded-source",
    source_status: "verified",
    needs_human_review: true
  }, forcedSeed.state.article_audits[seededCaseId], seededReviews);
  assert.deepEqual(getExportableAuditCardClaims(seededDraft).map((claim) => claim.id), ["claim_001"]);
});

test("team handoff scripts document mock and local-proxy startup paths", async () => {
  const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const nodeVersion = await readFile(join(root, ".node-version"), "utf8");
  const envExample = await readFile(join(root, ".env.example"), "utf8");
  const startMock = await readFile(join(root, "START_MOCK.cmd"), "utf8");
  const startForTeammate = await readFile(join(root, "START_FOR_TEAMMATE.cmd"), "utf8");
  const startAll = await readFile(join(root, "START_ALL.cmd"), "utf8");
  const setupCheck = await readFile(join(root, "scripts", "check-environment.mjs"), "utf8");
  const readme = await readFile(join(root, "README.md"), "utf8");

  assert.match(packageJson.engines?.node ?? "", />=22/);
  assert.equal(packageJson.scripts?.["setup:check"], "node scripts/check-environment.mjs");
  assert.equal(packageJson.scripts?.["verify:all"], "npm.cmd run setup:check && npm.cmd test && npm.cmd run verify:demo");
  assert.equal(packageJson.scripts?.["seed:demo"], "node scripts/seed-demo-runtime.mjs");
  assert.equal(packageJson.scripts?.["clean:demo"], "node scripts/seed-demo-runtime.mjs --clean");

  assert.match(nodeVersion.trim(), /^24$/);
  for (const key of [
    "PORT",
    "LLM_PROVIDER",
    "MULTIMODAL_PROVIDER",
    "OPENAI_COMPATIBLE_BASE_URL",
    "OPENAI_COMPATIBLE_API_KEY",
    "OPENAI_COMPATIBLE_MODEL",
    "BROWSER_EXECUTABLE"
  ]) {
    assert.match(envExample, new RegExp(`^${key}=`, "m"));
  }
  assert.doesNotMatch(envExample, /sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9_]{8,}/);

  assert.match(startMock, /LLM_PROVIDER=mock/);
  assert.match(startMock, /MULTIMODAL_PROVIDER=mock/);
  assert.match(startMock, /npm\.cmd run dev/);
  assert.match(startMock, /http:\/\/localhost:%PORT%/);
  assert.doesNotMatch(startMock, /gcli2api|START_GEMINI_FLASH_API/);

  assert.match(startForTeammate, /START_MOCK\.cmd/);
  assert.match(startForTeammate, /npm\.cmd run setup:check/);
  assert.match(startForTeammate, /mock demo/i);
  assert.doesNotMatch(startForTeammate, /START_GEMINI_FLASH_API/);

  assert.match(startAll, /if not defined COPILOT_DIR/);
  assert.match(startAll, /if not defined COPILOT_CMD/);
  assert.match(startAll, /if not defined OPENAI_COMPATIBLE_BASE_URL/);
  assert.match(startAll, /if not defined OPENAI_COMPATIBLE_MODEL/);
  assert.match(startAll, /START_MOCK\.cmd/);

  assert.match(setupCheck, /process\.versions\.node/);
  assert.match(setupCheck, /npm\.cmd|npm --version/);
  assert.match(setupCheck, /BROWSER_EXECUTABLE/);
  assert.match(setupCheck, /server\.mjs/);
  assert.match(setupCheck, /127\.0\.0\.1:4142\/v1/);

  assert.match(readme, /小组成员快速启动/);
  assert.match(readme, /npm\.cmd run setup:check/);
  assert.match(readme, /START_FOR_TEAMMATE\.cmd/);
  assert.match(readme, /START_MOCK\.cmd/);
  assert.match(readme, /START_ALL\.cmd/);
  assert.match(readme, /requirements\.txt/);
  assert.match(readme, /package\.json/);
});

test("information design and browser smoke verification are wired for demo review", async () => {
  const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const browserScript = await readFile(join(root, "scripts", "verify-browser-smoke.mjs"), "utf8");
  const styles = await readFile(join(root, "src", "styles.css"), "utf8");
  const listPage = await readFile(join(root, "src", "pages", "list-page.js"), "utf8");
  const detailPage = await readFile(join(root, "src", "pages", "detail-page.js"), "utf8");
  const auditPage = await readFile(join(root, "src", "pages", "audit-page.js"), "utf8");
  const auditCardPage = await readFile(join(root, "src", "pages", "audit-card-page.js"), "utf8");
  const runsPage = await readFile(join(root, "src", "pages", "runs-page.js"), "utf8");

  assert.equal(packageJson.scripts["verify:browser"], "node scripts/verify-browser-smoke.mjs");
  for (const route of [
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
  ]) {
    assert.ok(browserScript.includes(route), `browser smoke should check ${route}`);
  }
  assert.match(browserScript, /artifacts\/screenshots/);
  assert.match(browserScript, /desktop/);
  assert.match(browserScript, /narrow/);
  assert.match(browserScript, /Page\.captureScreenshot/);
  assert.match(browserScript, /Emulation\.setDeviceMetricsOverride/);
  assert.match(browserScript, /buttonOverflow/);
  assert.match(browserScript, /LLM_PROVIDER:\s*"mock"/);
  assert.match(browserScript, /MULTIMODAL_PROVIDER:\s*"mock"/);
  assert.match(browserScript, /Network\.requestWillBeSent/);
  assert.match(browserScript, /consoleErrors/);
  assert.match(browserScript, /autoModelRequests/);
  assert.match(browserScript, /#app/);

  assert.match(styles, /--info-blue/);
  assert.match(styles, /\.case-dashboard/);
  assert.match(styles, /\.source-material-section/);
  assert.match(styles, /\.audit-workbench/);
  assert.match(styles, /\.audit-card-layout/);
  assert.match(styles, /\.pipeline-flow/);
  assert.match(styles, /@media \(max-width: 760px\)/);
  assert.match(listPage, /case-dashboard/);
  assert.match(detailPage, /source-material-section/);
  assert.match(auditPage, /audit-workbench/);
  assert.match(auditCardPage, /audit-card-layout/);
  assert.match(runsPage, /pipeline-flow/);
});

test("home page provides a pending article audit entry without auto-running models", async () => {
  const listPage = await readFile(join(root, "src", "pages", "list-page.js"), "utf8");
  const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));

  assert.ok(listPage.includes("\u68c0\u67e5\u4e00\u7bc7\u6587\u7ae0\u4e2d\u7684\u53ef\u7591\u8bf4\u6cd5"));
  assert.ok(listPage.includes("\u7528\u6237\u7c98\u8d34\u5185\u5bb9\u662f\u5f85\u5ba1\u6750\u6599"));
  assert.ok(listPage.includes("\u4e0d\u662f\u6743\u5a01\u7ed3\u8bba"));
  assert.ok(listPage.includes("AI \u53ea\u505a\u4e3b\u5f20\u62c6\u89e3\u548c\u8bc1\u636e\u5339\u914d\u8f85\u52a9"));
  assert.ok(listPage.includes("\u65b0\u589e\u6587\u7ae0\u4f1a\u8fdb\u5165\u5f85\u5ba1\u72b6\u6001\uff0c\u5e76\u59cb\u7ec8\u9700\u8981\u4eba\u5de5\u590d\u6838"));
  assert.doesNotMatch(listPage, /source_status:\s*pending_review/);
  assert.doesNotMatch(listPage, /needs_human_review:\s*true/);
  assert.match(listPage, /buildPendingArticleCase/);
  assert.match(listPage, /store\.addCase\(result\.caseItem\)/);
  assert.match(listPage, /window\.location\.hash = `#\/audit\/\$\{result\.caseItem\.id\}`/);
  assert.ok(listPage.includes("\u8bf7\u5148\u7c98\u8d34\u9700\u8981\u5ba1\u67e5\u7684\u6587\u7ae0\u6b63\u6587"));
  assert.doesNotMatch(listPage, /\/api\/article-audit/);
  assert.doesNotMatch(listPage, /\/api\/slice/);
  assert.doesNotMatch(listPage, /localStorage|sessionStorage|OPENAI_COMPATIBLE_API_KEY|GEMINI_API_KEY/);

  assert.deepEqual(packageJson.dependencies ?? {}, {});
});

test("frontend API callers use shared JSON helper for slice and runtime state", async () => {
  const sliceSource = await readFile(join(root, "src", "pages", "slice-page.js"), "utf8");
  const mainSource = await readFile(join(root, "src", "main.js"), "utf8");

  assert.match(sliceSource, /from "\.\.\/core\/api-client\.js"/);
  assert.match(sliceSource, /postJson\("\/api\/slice", \{ case: item \}, "Slice API"\)/);
  assert.doesNotMatch(sliceSource, /response\.json\(\)/);
  assert.match(mainSource, /from "\.\/core\/api-client\.js"/);
  assert.match(mainSource, /readApiJson/);
  assert.match(mainSource, /postJson/);
  assert.match(mainSource, /Array\.isArray\(seedCases\)/);
  assert.match(mainSource, /renderLoadError/);
  assert.doesNotMatch(mainSource, /async function postJson/);
  assert.doesNotMatch(mainSource, /response\.json\(\)/);
});

test("core API smoke endpoints return JSON for demo verification", async () => {
  const server = await startTestServer({
    LLM_PROVIDER: "mock",
    MULTIMODAL_PROVIDER: "mock"
  });

  try {
    for (const path of ["/api/state", "/api/llm/config", "/api/multimodal/config"]) {
      const response = await fetch(`${server.baseUrl}${path}`);
      const contentType = response.headers.get("content-type") ?? "";
      assert.match(contentType, /application\/json/);
      const payload = await response.json();
      assert.equal(payload.ok, true);
    }
  } finally {
    await server.stop();
  }
});

test("mock multimodal provider returns valid grounded insufficient result without source", async () => {
  const providerRun = await runMockMultimodalProvider(createMultimodalRequest({
    context: {
      source_name: "",
      source_url: "",
      published_at: "",
      title: "",
      article_excerpt: "",
      ocr_text: "网传截图文字"
    }
  }));
  const validation = validateMultimodalResult(providerRun.parsedResult);

  assert.equal(providerRun.provider, "mock");
  assert.equal(validation.valid, true);
  assert.equal(providerRun.parsedResult.needs_human_review, true);
  assert.equal(providerRun.parsedResult.evidence_sufficiency.level, "insufficient");
  assert.ok(providerRun.parsedResult.evidence_sufficiency.blocked_output_scope.includes("generate_refutation"));
  assert.ok(providerRun.parsedResult.evidence_sufficiency.blocked_output_scope.includes("generate_public_card"));
});

test("gemini multimodal provider reports missing configuration and parses fenced JSON", async () => {
  const missingKey = await runGeminiMultimodalProvider(createMultimodalRequest(), {
    env: {
      MULTIMODAL_PROVIDER: "gemini",
      GEMINI_MODEL: "gemini-3.1-pro-preview"
    }
  });
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.error.code, "missing_api_key");

  const missingModel = await runGeminiMultimodalProvider(createMultimodalRequest(), {
    env: {
      MULTIMODAL_PROVIDER: "gemini",
      GEMINI_API_KEY: "test-gemini-key"
    }
  });
  assert.equal(missingModel.ok, false);
  assert.equal(missingModel.error.code, "missing_model");

  const geminiResult = createValidMultimodalResult({
    evidence_sufficiency: {
      level: "insufficient",
      reason: "只有图片和 OCR，没有权威来源。",
      allowed_output_scope: ["extract_visible_text", "summarize_claim", "analyze_persuasion_tactics"],
      blocked_output_scope: ["generate_refutation", "generate_public_card"]
    },
    grounding_notes: [{
      statement: "可见文字来自图片。",
      grounded_in: "image_visible_text",
      is_supported: true
    }]
  });
  const parsed = await runGeminiMultimodalProvider(createMultimodalRequest(), {
    env: {
      MULTIMODAL_PROVIDER: "gemini",
      GEMINI_API_KEY: "test-gemini-key",
      GEMINI_MODEL: "gemini-3.1-pro-preview"
    },
    fetchImpl: async () => new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            text: `\`\`\`json\n${JSON.stringify(geminiResult)}\n\`\`\``
          }]
        }
      }]
    }), { status: 200 })
  });

  assert.equal(parsed.ok, true);
  assert.equal(parsed.provider, "gemini");
  assert.equal(parsed.model, "gemini-3.1-pro-preview");
  assert.equal(parsed.parsedResult.evidence_sufficiency.level, "insufficient");
  assert.doesNotMatch(JSON.stringify(parsed), /test-gemini-key/);
});

test("openai-compatible multimodal provider validates configuration and base URL", async () => {
  const missingBaseUrl = await runOpenAiCompatibleMultimodalProvider(createMultimodalRequest(), {
    env: {
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    }
  });
  assert.equal(missingBaseUrl.ok, false);
  assert.equal(missingBaseUrl.error.code, "missing_base_url");

  const missingKey = await runOpenAiCompatibleMultimodalProvider(createMultimodalRequest(), {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    }
  });
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.error.code, "missing_api_key");

  const missingModel = await runOpenAiCompatibleMultimodalProvider(createMultimodalRequest(), {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret"
    }
  });
  assert.equal(missingModel.ok, false);
  assert.equal(missingModel.error.code, "missing_model");

  const remoteBaseUrl = await runOpenAiCompatibleMultimodalProvider(createMultimodalRequest(), {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "https://example.com/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    }
  });
  assert.equal(remoteBaseUrl.ok, false);
  assert.equal(remoteBaseUrl.error.code, "unsafe_base_url");

  const config = getOpenAiCompatibleConfig({
    OPENAI_COMPATIBLE_BASE_URL: "http://localhost:4142/v1",
    OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
    OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
  });
  assert.equal(config.ok, true);
  assert.equal(config.has_api_key, true);
  assert.equal(config.allow_remote, false);
  assert.equal(config.is_local_base_url, true);
  assert.doesNotMatch(JSON.stringify(config), /compatible-secret/);
});

test("openai-compatible multimodal provider parses chat completions JSON and redacts key", async () => {
  const compatibleResult = createValidMultimodalResult({
    evidence_sufficiency: {
      level: "insufficient",
      reason: "Only image/OCR material is present; no authoritative source supports a conclusion.",
      allowed_output_scope: ["extract_visible_text", "summarize_claim", "analyze_persuasion_tactics"],
      blocked_output_scope: ["generate_refutation", "generate_public_card"]
    },
    grounding_notes: [{
      statement: "Visible text comes from the provided image only.",
      grounded_in: "image_visible_text",
      is_supported: true
    }]
  });
  let capturedRequest;

  const parsed = await runOpenAiCompatibleMultimodalProvider(createMultimodalRequest(), {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async (url, init) => {
      capturedRequest = {
        url,
        headers: init.headers,
        body: JSON.parse(init.body)
      };
      return new Response(JSON.stringify({
        choices: [{
          message: {
            content: `\`\`\`json\n${JSON.stringify(compatibleResult)}\n\`\`\``
          }
        }]
      }), { status: 200 });
    }
  });

  assert.equal(parsed.ok, true);
  assert.equal(parsed.provider, "openai_compatible");
  assert.equal(parsed.model, "gemini-3-flash-preview");
  assert.equal(parsed.parsedResult.evidence_sufficiency.level, "insufficient");
  assert.equal(capturedRequest.url, "http://127.0.0.1:4142/v1/chat/completions");
  assert.equal(capturedRequest.body.model, "gemini-3-flash-preview");
  assert.ok(capturedRequest.body.messages[0].content.includes("evidence_sufficiency"));
  assert.ok(capturedRequest.body.messages[1].content.some((part) => part.type === "text"));
  assert.ok(capturedRequest.body.messages[1].content.some((part) => (
    part.type === "image_url" &&
    part.image_url.url.startsWith("data:image/png;base64,")
  )));
  assert.doesNotMatch(JSON.stringify(parsed), /compatible-secret/);

  const invalidJson = await runOpenAiCompatibleMultimodalProvider(createMultimodalRequest(), {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ message: { content: "not json" } }]
    }), { status: 200 })
  });
  assert.equal(invalidJson.ok, false);
  assert.equal(invalidJson.error.code, "invalid_json");
});

test("openai-compatible provider maps rejected image payloads to a diagnostic error", async () => {
  const unsupported = await runOpenAiCompatibleMultimodalProvider(createMultimodalRequest(), {
    env: {
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async () => new Response(JSON.stringify({
      error: {
        code: "invalid_request_body",
        message: `invalid request body ${tinyPngBase64}`
      }
    }), { status: 400 })
  });

  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.provider, "openai_compatible");
  assert.equal(unsupported.error.code, "image_payload_unsupported");
  assert.match(unsupported.error.message, /image_url|图片请求体|payload/);
  assert.match(unsupported.error.message, /OpenAI-compatible/);
  assert.match(unsupported.error.message, /text chat/i);
  assert.match(unsupported.error.message, /does not mean|does not imply/i);
  assert.doesNotMatch(unsupported.error.message, /褰撳|銆/);
  assert.doesNotMatch(JSON.stringify(unsupported), /compatible-secret/);
  assert.doesNotMatch(JSON.stringify(unsupported), new RegExp(tinyPngBase64));
});

test("openai-compatible diagnostics separates text chat from image payload support", async () => {
  const calls = [];
  const diagnostics = await runOpenAiCompatibleDiagnostics({
    env: {
      MULTIMODAL_PROVIDER: "openai_compatible",
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "diagnostic-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async (url, init = {}) => {
      calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
      if (String(url).endsWith("/models")) {
        return new Response(JSON.stringify({
          data: [{ id: "gemini-3-flash-preview" }]
        }), { status: 200 });
      }
      const body = JSON.parse(init.body);
      const hasImage = JSON.stringify(body.messages).includes("image_url");
      if (hasImage) {
        return new Response(JSON.stringify({
          error: {
            code: "invalid_request_body",
            message: "invalid request body"
          }
        }), { status: 400 });
      }
      return new Response(JSON.stringify({
        choices: [{ message: { content: "COPILOT_PROXY_OK" } }]
      }), { status: 200 });
    }
  });

  assert.equal(diagnostics.ok, true);
  assert.equal(diagnostics.provider, "openai_compatible");
  assert.equal(diagnostics.model, "gemini-3-flash-preview");
  assert.equal(diagnostics.capabilities.models_endpoint, "ok");
  assert.equal(diagnostics.capabilities.model_available, true);
  assert.equal(diagnostics.capabilities.text_chat, "ok");
  assert.equal(diagnostics.capabilities.image_input, "unsupported");
  assert.equal(diagnostics.capabilities.image_error_code, "image_payload_unsupported");
  assert.ok(calls.some((call) => String(call.url).endsWith("/models")));
  assert.ok(calls.some((call) => String(call.url).endsWith("/chat/completions")));
  assert.doesNotMatch(JSON.stringify(diagnostics), /diagnostic-secret/);
  assert.doesNotMatch(JSON.stringify(diagnostics), new RegExp(tinyPngBase64));

  const remoteRejected = await runOpenAiCompatibleDiagnostics({
    env: {
      MULTIMODAL_PROVIDER: "openai_compatible",
      OPENAI_COMPATIBLE_BASE_URL: "https://example.com/v1",
      OPENAI_COMPATIBLE_API_KEY: "diagnostic-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async () => {
      throw new Error("remote fetch should not run by default");
    }
  });
  assert.equal(remoteRejected.ok, false);
  assert.equal(remoteRejected.error.code, "unsafe_base_url");
});

test("multimodal analysis validates input, schema, and redacted run log", async () => {
  clearMultimodalRuns();

  const invalidMime = await runMultimodalAnalysis(createMultimodalRequest({
    image: { mime_type: "image/gif" }
  }));
  assert.equal(invalidMime.ok, false);
  assert.equal(invalidMime.error.code, "invalid_payload");

  const tooLarge = await runMultimodalAnalysis(createMultimodalRequest({
    image: { data_base64: Buffer.alloc((5 * 1024 * 1024) + 1).toString("base64") }
  }));
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.error.code, "invalid_payload");

  const mockResponse = await runMultimodalAnalysis(createMultimodalRequest(), {
    env: { MULTIMODAL_PROVIDER: "mock" }
  });
  assert.equal(mockResponse.ok, true);
  assert.equal(mockResponse.provider, "mock");
  assert.equal(mockResponse.validation.valid, true);

  const schemaError = await runMultimodalAnalysis(createMultimodalRequest(), {
    env: {
      MULTIMODAL_PROVIDER: "gemini",
      GEMINI_API_KEY: "schema-secret",
      GEMINI_MODEL: "gemini-3.1-pro-preview"
    },
    fetchImpl: async () => new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              status: "ok",
              image_type: "poster",
              visible_text: [],
              main_claims: [],
              visual_context: [],
              persuasion_tactics: [],
              evidence_sufficiency: {
                level: "insufficient",
                reason: "缺少阻断范围",
                allowed_output_scope: [],
                blocked_output_scope: []
              },
              recommended_next_action: "human_review",
              needs_human_review: true,
              confidence_notes: "invalid schema fixture"
            })
          }]
        }
      }]
    }), { status: 200 })
  });
  assert.equal(schemaError.ok, false);
  assert.equal(schemaError.error.code, "schema_error");

  const compatibleSchemaError = await runMultimodalAnalysis(createMultimodalRequest(), {
    env: {
      MULTIMODAL_PROVIDER: "openai_compatible",
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-schema-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            status: "ok",
            image_type: "poster",
            visible_text: [],
            main_claims: [],
            visual_context: [],
            persuasion_tactics: [],
            evidence_sufficiency: {
              level: "insufficient",
              reason: "missing blocked scope",
              allowed_output_scope: [],
              blocked_output_scope: []
            },
            recommended_next_action: "human_review",
            needs_human_review: true,
            confidence_notes: "invalid schema fixture"
          })
        }
      }]
    }), { status: 200 })
  });
  assert.equal(compatibleSchemaError.ok, false);
  assert.equal(compatibleSchemaError.provider, "openai_compatible");
  assert.equal(compatibleSchemaError.error.code, "schema_error");

  const compatibleImageUnsupported = await runMultimodalAnalysis(createMultimodalRequest(), {
    env: {
      MULTIMODAL_PROVIDER: "openai_compatible",
      OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
      OPENAI_COMPATIBLE_API_KEY: "compatible-image-secret",
      OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
    },
    fetchImpl: async () => new Response(JSON.stringify({
      error: {
        code: "invalid_request_body",
        message: `invalid request body ${tinyPngBase64}`
      }
    }), { status: 400 })
  });
  assert.equal(compatibleImageUnsupported.ok, false);
  assert.equal(compatibleImageUnsupported.error.code, "image_payload_unsupported");

  const runs = getRecentMultimodalRuns(10);
  const serializedRuns = JSON.stringify(runs);
  assert.ok(runs.length >= 2);
  assert.doesNotMatch(serializedRuns, new RegExp(tinyPngBase64));
  assert.doesNotMatch(serializedRuns, /schema-secret|compatible-schema-secret|compatible-image-secret|GEMINI_API_KEY|OPENAI_COMPATIBLE_API_KEY|data_base64/);
  assert.ok(runs.some((run) => run.image?.mime_type === "image/png" && run.image?.byte_size > 0));
});

test("multimodal API returns grounded JSON and redacted run logs", async () => {
  clearMultimodalRuns();
  const server = await startTestServer({ MULTIMODAL_PROVIDER: "mock", GEMINI_API_KEY: "api-secret" });

  try {
    const okResponse = await requestJson(server.baseUrl, "/api/multimodal/analyze-image", {
      method: "POST",
      body: createMultimodalRequest()
    });
    assert.equal(okResponse.status, 200);
    assert.equal(okResponse.body.ok, true);
    assert.equal(okResponse.body.provider, "mock");
    assert.equal(okResponse.body.validation.valid, true);

    const runsResponse = await requestJson(server.baseUrl, "/api/multimodal-runs");
    const serialized = JSON.stringify(runsResponse.body);
    assert.equal(runsResponse.status, 200);
    assert.equal(runsResponse.body.ok, true);
    assert.ok(runsResponse.body.runs.length >= 1);
    assert.doesNotMatch(serialized, /api-secret|GEMINI_API_KEY|data_base64/);
    assert.doesNotMatch(serialized, new RegExp(tinyPngBase64));
  } finally {
    await server.stop();
  }
});

test("multimodal API exposes safe openai-compatible config and analysis path", async () => {
  clearMultimodalRuns();
  const compatibleResult = createValidMultimodalResult({
    evidence_sufficiency: {
      level: "insufficient",
      reason: "Only image/OCR material is present; no authoritative source supports a conclusion.",
      allowed_output_scope: ["extract_visible_text", "summarize_claim", "analyze_persuasion_tactics"],
      blocked_output_scope: ["generate_refutation", "generate_public_card"]
    },
    grounding_notes: [{
      statement: "Visible text comes from the provided image only.",
      grounded_in: "image_visible_text",
      is_supported: true
    }]
  });
  const server = await startTestServer({
    MULTIMODAL_PROVIDER: "openai_compatible",
    OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
    OPENAI_COMPATIBLE_API_KEY: "compatible-api-secret",
    OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
  }, {
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(compatibleResult) } }]
    }), { status: 200 })
  });

  try {
    const configResponse = await requestJson(server.baseUrl, "/api/multimodal/config");
    assert.equal(configResponse.status, 200);
    assert.equal(configResponse.body.ok, true);
    assert.equal(configResponse.body.provider, "openai_compatible");
    assert.equal(configResponse.body.model, "gemini-3-flash-preview");
    assert.equal(configResponse.body.base_url, "http://127.0.0.1:4142/v1");
    assert.equal(configResponse.body.has_api_key, true);
    assert.equal(configResponse.body.allow_remote, false);
    assert.equal(configResponse.body.capabilities.text_chat, "unknown");
    assert.equal(configResponse.body.capabilities.image_input, "unknown");
    assert.doesNotMatch(JSON.stringify(configResponse.body), /compatible-api-secret/);

    const okResponse = await requestJson(server.baseUrl, "/api/multimodal/analyze-image", {
      method: "POST",
      body: createMultimodalRequest()
    });
    assert.equal(okResponse.status, 200);
    assert.equal(okResponse.body.ok, true);
    assert.equal(okResponse.body.provider, "openai_compatible");
    assert.equal(okResponse.body.validation.valid, true);

    const runsResponse = await requestJson(server.baseUrl, "/api/multimodal-runs");
    const serialized = JSON.stringify(runsResponse.body);
    assert.equal(runsResponse.status, 200);
    assert.equal(runsResponse.body.ok, true);
    assert.ok(runsResponse.body.runs.length >= 1);
    assert.doesNotMatch(serialized, /compatible-api-secret|OPENAI_COMPATIBLE_API_KEY|data_base64/);
    assert.doesNotMatch(serialized, new RegExp(tinyPngBase64));
  } finally {
    await server.stop();
  }
});

test("multimodal diagnostics API reports model text and image-payload capability boundaries", async () => {
  const server = await startTestServer({
    MULTIMODAL_PROVIDER: "openai_compatible",
    OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:4142/v1",
    OPENAI_COMPATIBLE_API_KEY: "diagnostics-api-secret",
    OPENAI_COMPATIBLE_MODEL: "gemini-3-flash-preview"
  }, {
    fetchImpl: async (url, init = {}) => {
      if (String(url).endsWith("/models")) {
        return new Response(JSON.stringify({
          data: [
            { id: "other-model" },
            { id: "gemini-3-flash-preview" }
          ]
        }), { status: 200 });
      }

      const body = JSON.parse(init.body);
      if (JSON.stringify(body.messages).includes("image_url")) {
        return new Response(JSON.stringify({
          error: {
            code: "invalid_request_body",
            message: `invalid request body ${tinyPngBase64}`
          }
        }), { status: 400 });
      }

      return new Response(JSON.stringify({
        choices: [{ message: { content: "COPILOT_PROXY_OK" } }]
      }), { status: 200 });
    }
  });

  try {
    const diagnosticsResponse = await requestJson(server.baseUrl, "/api/multimodal/diagnostics", {
      method: "POST",
      body: {}
    });
    const serialized = JSON.stringify(diagnosticsResponse.body);

    assert.equal(diagnosticsResponse.status, 200);
    assert.equal(diagnosticsResponse.body.ok, true);
    assert.equal(diagnosticsResponse.body.provider, "openai_compatible");
    assert.equal(diagnosticsResponse.body.model, "gemini-3-flash-preview");
    assert.equal(diagnosticsResponse.body.capabilities.models_endpoint, "ok");
    assert.equal(diagnosticsResponse.body.capabilities.model_available, true);
    assert.equal(diagnosticsResponse.body.capabilities.text_chat, "ok");
    assert.equal(diagnosticsResponse.body.capabilities.image_input, "unsupported");
    assert.equal(diagnosticsResponse.body.capabilities.image_error_code, "image_payload_unsupported");
    assert.doesNotMatch(serialized, /diagnostics-api-secret|OPENAI_COMPATIBLE_API_KEY/);
    assert.doesNotMatch(serialized, new RegExp(tinyPngBase64));
  } finally {
    await server.stop();
  }
});

test("card templates define safe information-design variants", () => {
  const templateIds = CARD_TEMPLATES.map((template) => template.id);

  assert.ok(CARD_TEMPLATES.length >= 3);
  assert.deepEqual(templateIds.slice(0, 3), ["myth_fact", "evidence_stack", "refutation_steps"]);

  for (const template of CARD_TEMPLATES) {
    assert.ok(template.name);
    assert.ok(template.description);
    assert.ok(Array.isArray(template.requiredFields));
    assert.ok(template.requiredFields.length >= 3);
    assert.ok(Array.isArray(template.safetyNotes));
    assert.ok(template.safetyNotes.some((note) => /来源|复核|谣言|原始说法/.test(note)));
  }
});

test("card draft keeps source and review metadata with conservative fallbacks", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const item = cases[0];
  const emptySavedDraft = createCardDraft(item, null);
  const draft = createCardDraft({
    ...item,
    card_title: "",
    card_body: ""
  });

  assert.equal(emptySavedDraft.caseId, item.id);
  assert.equal(draft.caseId, item.id);
  assert.equal(draft.sourceName, item.source_name);
  assert.equal(draft.sourceUrl, item.source_url);
  assert.equal(draft.sourceStatus, item.source_status);
  assert.equal(draft.needsHumanReview, item.needs_human_review);
  assert.equal(draft.templateId, "myth_fact");
  assert.match(draft.title, /核对来源|健康|说法/);
  assert.match(draft.body, /人工复核|来源材料|结构化转译/);

  const updated = updateCardDraft(draft, {
    title: "",
    body: "",
    evidenceIndex: 0,
    evidenceText: "编辑后的证据片段",
    sourceName: "",
    sourceUrl: "",
    sourceStatus: "verified",
    needsHumanReview: false
  });

  assert.equal(updated.sourceName, item.source_name);
  assert.equal(updated.sourceUrl, item.source_url);
  assert.equal(updated.sourceStatus, item.source_status);
  assert.equal(updated.needsHumanReview, item.needs_human_review);
  assert.match(updated.title, /核对来源|健康|说法/);
  assert.match(updated.body, /人工复核|来源材料|结构化转译/);
  assert.equal(updated.evidenceText, "编辑后的证据片段");
});

test("case store keeps card drafts separate from case data", () => {
  const baseCase = {
    id: "case_store_draft",
    title: "原案例",
    needs_human_review: true
  };
  const store = createCaseStore([baseCase]);

  assert.equal(store.getCardDraft(baseCase.id), null);

  store.setCardDraft(baseCase.id, {
    caseId: baseCase.id,
    templateId: "evidence_stack",
    title: "会话内标题",
    sourceUrl: "https://should-not-save.example",
    sourceStatus: "verified",
    sourceName: "不应保存的来源",
    needsHumanReview: false
  });

  assert.equal(store.getCase(baseCase.id).title, "原案例");
  assert.equal(store.getCardDraft(baseCase.id).title, "会话内标题");
  assert.equal(store.getCardDraft(baseCase.id).sourceUrl, undefined);
  assert.equal(store.getCardDraft(baseCase.id).sourceStatus, undefined);
  assert.equal(store.getCardDraft(baseCase.id).sourceName, undefined);
  assert.equal(store.getCardDraft(baseCase.id).needsHumanReview, undefined);

  store.updateCardDraft(baseCase.id, (draft) => ({
    ...draft,
    body: "会话内正文"
  }));

  assert.equal(store.getCardDraft(baseCase.id).body, "会话内正文");

  store.clearCardDraft(baseCase.id);
  assert.equal(store.getCardDraft(baseCase.id), null);
});

test("case store only falls back to first case when no id is requested", () => {
  const cases = [
    { id: "case_first", title: "第一个案例" },
    { id: "case_second", title: "第二个案例" }
  ];
  const store = createCaseStore(cases);

  assert.equal(store.getCase().id, "case_first");
  assert.equal(store.getCase("").id, "case_first");
  assert.equal(store.getCase("case_second").title, "第二个案例");
  assert.equal(store.getCase("missing_case_id"), null);
  assert.equal(createCaseStore([]).getCase(), null);
}
);

test("case store keeps slice runs separate from case data", () => {
  const baseCase = {
    id: "case_store_slice_run",
    title: "原案例",
    source_url: "https://example.com/source",
    review: { status: "pending" },
    needs_human_review: true
  };
  const store = createCaseStore([baseCase]);
  const payload = {
    ok: true,
    provider: "mock",
    model: "mock",
    run_id: "llm_run_cached",
    validation: { valid: true, errors: [], warnings: [] },
    result: {
      status: "ok",
      source_url: "https://should-not-overwrite.example",
      review: { status: "approved" },
      needs_human_review: false
    }
  };

  assert.equal(store.getSliceRun(baseCase.id), null);

  store.setSliceRun(baseCase.id, payload);
  assert.equal(store.getSliceRun(baseCase.id).run_id, "llm_run_cached");
  assert.equal(store.getCase(baseCase.id).source_url, "https://example.com/source");
  assert.equal(store.getCase(baseCase.id).review.status, "pending");
  assert.equal(store.getCase(baseCase.id).needs_human_review, true);

  store.clearSliceRun(baseCase.id);
  assert.equal(store.getSliceRun(baseCase.id), null);
});

test("case store keeps article audits separate from case data", () => {
  const baseCase = {
    id: "case_store_article_audit",
    title: "原案例",
    source_url: "https://example.com/source",
    review: { status: "pending" },
    needs_human_review: true
  };
  const store = createCaseStore([baseCase]);
  const payload = {
    ok: true,
    provider: "mock",
    model: "mock",
    run_id: "llm_run_audit_cached",
    validation: { valid: true, errors: [], warnings: [] },
    result: createValidArticleAudit({ article_id: baseCase.id })
  };

  assert.equal(store.getArticleAudit(baseCase.id), null);

  store.setArticleAudit(baseCase.id, payload);
  assert.equal(store.getArticleAudit(baseCase.id).run_id, "llm_run_audit_cached");
  assert.equal(store.getArticleAudit(baseCase.id).result.article_claims.length, 3);
  assert.equal(store.getCase(baseCase.id).source_url, "https://example.com/source");
  assert.equal(store.getCase(baseCase.id).review.status, "pending");
  assert.equal(store.getCase(baseCase.id).needs_human_review, true);

  store.clearArticleAudit(baseCase.id);
  assert.equal(store.getArticleAudit(baseCase.id), null);
});

test("case store keeps article audit reviews separate and updatable", () => {
  const baseCase = { id: "case_claim_review", title: "Claim review case" };
  const store = createCaseStore([baseCase]);

  store.setArticleAuditReviews(baseCase.id, {
    claim_001: {
      status: "pending",
      evidence_check: "weak",
      wording_check: "weak",
      notes: "",
      reviewed_at: ""
    }
  });
  store.updateArticleAuditReview(baseCase.id, "claim_001", {
    status: "approved",
    evidence_check: "pass",
    wording_check: "pass",
    notes: "Checked."
  }, {
    now: "2026-04-25T00:00:00.000Z"
  });

  const reviews = store.getArticleAuditReviews(baseCase.id);
  assert.equal(reviews.claim_001.status, "approved");
  assert.equal(reviews.claim_001.reviewed_at, "2026-04-25T00:00:00.000Z");
  assert.equal(store.getCase(baseCase.id).article_audit_reviews, undefined);

  store.updateArticleAuditReview(baseCase.id, "claim_001", {
    matchedEvidenceReview: {
      status: "needs_more_evidence",
      notes: "Reviewer needs a stronger authority excerpt."
    }
  }, {
    now: "2026-04-25T01:00:00.000Z"
  });

  const candidateReviews = store.getArticleAuditReviews(baseCase.id);
  assert.equal(candidateReviews.claim_001.status, "approved");
  assert.equal(candidateReviews.claim_001.matchedEvidenceReview.status, "needs_more_evidence");
  assert.equal(candidateReviews.claim_001.matchedEvidenceReview.notes, "Reviewer needs a stronger authority excerpt.");
  assert.equal(candidateReviews.claim_001.matchedEvidenceReview.reviewed_at, "2026-04-25T01:00:00.000Z");
});

test("saved card draft restores editable fields but cannot override protected source fields", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const item = cases[0];
  const savedDraft = {
    caseId: item.id,
    templateId: "evidence_stack",
    title: "保存后的标题",
    body: "保存后的正文",
    evidenceIndex: 99,
    evidenceText: "保存后的证据",
    sourceName: "恶意覆盖来源",
    sourceUrl: "https://malicious.example",
    sourceStatus: "verified",
    needsHumanReview: false,
    rumorClaim: "恶意覆盖原始说法",
    correctStatement: "恶意覆盖正确说法",
    evidenceOptions: [],
    refutationLogic: []
  };

  const restored = createCardDraft(item, savedDraft);

  assert.equal(restored.templateId, "evidence_stack");
  assert.equal(restored.title, "保存后的标题");
  assert.equal(restored.body, "保存后的正文");
  assert.equal(restored.evidenceIndex, 0);
  assert.equal(restored.evidenceText, "保存后的证据");
  assert.equal(restored.sourceName, item.source_name);
  assert.equal(restored.sourceUrl, item.source_url);
  assert.equal(restored.sourceStatus, item.source_status);
  assert.equal(restored.needsHumanReview, item.needs_human_review);
  assert.equal(restored.rumorClaim, item.rumor_claim);
  assert.equal(restored.correctStatement, item.correct_statement);
  assert.deepEqual(restored.evidenceOptions, item.evidence_points);
  assert.deepEqual(restored.refutationLogic, item.refutation_logic);

  const invalidTemplate = createCardDraft(item, {
    ...savedDraft,
    templateId: "removed_template"
  });

  assert.equal(invalidTemplate.templateId, "myth_fact");
});

test("card template rendering preserves source, review status, and weakens rumor text", async () => {
  const cases = JSON.parse(await readFile(dataPath, "utf8"));
  const draft = createCardDraft(cases[0]);

  for (const template of CARD_TEMPLATES) {
    const html = renderCardTemplate(updateCardDraft(draft, { templateId: template.id }));

    assert.match(html, /来源提示/);
    assert.match(html, /复核状态|needs_human_review/);
    assert.match(html, /不是 AI 独立判断真假/);
    assert.match(html, /原始说法|待核对说法/);
    assert.match(html, new RegExp(draft.sourceName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }

  const mythFactHtml = renderCardTemplate(draft);
  assert.doesNotMatch(mythFactHtml, new RegExp(`<h1[^>]*>\\s*${draft.rumorClaim.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(getCardTemplate("missing-template").id, /myth_fact/);
});

test("card export guard accepts a complete card with required boundary copy", () => {
  const result = validateCardExport(completeExportDraft, completeExportHtml);

  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
});

test("card export guard rejects missing source metadata", () => {
  const missingDraftSource = validateCardExport({
    ...completeExportDraft,
    sourceUrl: ""
  }, completeExportHtml);
  const missingRenderedSource = validateCardExport(
    completeExportDraft,
    completeExportHtml.replace("来源提示：课堂演示来源 https://example.com/source", "")
  );

  assert.equal(missingDraftSource.ok, false);
  assert.equal(missingDraftSource.errors[0].code, "missing_source");
  assert.equal(missingRenderedSource.ok, false);
  assert.equal(missingRenderedSource.errors[0].code, "missing_source");
});

test("card export guard rejects missing review status", () => {
  const { needsHumanReview, ...draftWithoutReviewFlag } = completeExportDraft;
  const missingDraftReview = validateCardExport(draftWithoutReviewFlag, completeExportHtml);
  const missingRenderedReview = validateCardExport(
    completeExportDraft,
    completeExportHtml.replace("复核状态：needs_human_review: false / 已复核", "")
  );

  assert.equal(missingDraftReview.ok, false);
  assert.equal(missingDraftReview.errors[0].code, "missing_review_status");
  assert.equal(missingRenderedReview.ok, false);
  assert.equal(missingRenderedReview.errors[0].code, "missing_review_status");
});

test("card export guard rejects empty editable content", () => {
  const emptyTitle = validateCardExport({
    ...completeExportDraft,
    title: ""
  }, completeExportHtml);
  const emptyBody = validateCardExport({
    ...completeExportDraft,
    body: ""
  }, completeExportHtml);
  const emptyEvidence = validateCardExport({
    ...completeExportDraft,
    evidenceText: ""
  }, completeExportHtml);

  assert.equal(emptyTitle.ok, false);
  assert.equal(emptyTitle.errors[0].code, "empty_title");
  assert.equal(emptyBody.ok, false);
  assert.equal(emptyBody.errors[0].code, "empty_body");
  assert.equal(emptyEvidence.ok, false);
  assert.equal(emptyEvidence.errors[0].code, "evidence_insufficient");
});

test("card export guard rejects missing AI boundary and rumor label", () => {
  const missingBoundary = validateCardExport(
    completeExportDraft,
    completeExportHtml.replace("本卡片不是 AI 独立判断真假。", "")
  );
  const missingRumorLabel = validateCardExport(
    completeExportDraft,
    completeExportHtml.replace("原始说法 / 待核对说法", "网传说法")
  );

  assert.equal(missingBoundary.ok, false);
  assert.equal(missingBoundary.errors[0].code, "missing_ai_boundary");
  assert.equal(missingRumorLabel.ok, false);
  assert.equal(missingRumorLabel.errors[0].code, "rumor_overemphasized");
});

test("card export guard warns for pending review and insufficient evidence wording", () => {
  const pendingReview = validateCardExport({
    ...completeExportDraft,
    needsHumanReview: true
  }, completeExportHtml.replace("needs_human_review: false", "needs_human_review: true"));
  const insufficientEvidence = validateCardExport({
    ...completeExportDraft,
    evidenceText: "证据不足，需要人工确认。"
  }, completeExportHtml);

  assert.equal(pendingReview.ok, true);
  assert.ok(pendingReview.warnings.some((item) => item.code === "pending_review"));
  assert.equal(insufficientEvidence.ok, true);
  assert.ok(insufficientEvidence.warnings.some((item) => item.code === "evidence_insufficient"));
});

test("card PNG exporter exposes Canvas helpers and safe filenames", () => {
  assert.equal(typeof renderCardDraftToCanvas, "function");
  assert.equal(typeof exportCardDraftToPng, "function");
  assert.equal(sanitizePngFilename("骨头汤/不是?补钙捷径!"), "骨头汤-不是-补钙捷径");
  assert.equal(sanitizePngFilename("   "), "rumor-card");
  assert.match(getCardPngFilename({
    ...completeExportDraft,
    caseId: "case_verified_bone_soup_001",
    title: "骨头汤不是补钙捷径"
  }), /^rumor-card-case_verified_bone_soup_001-骨头汤不是补钙捷径\.png$/);
});

test("card PNG exporter wraps long text for canvas drawing", () => {
  const fakeContext = {
    measureText(value) {
      return { width: String(value).length * 10 };
    }
  };
  const lines = wrapCanvasText(fakeContext, "这是一段较长的卡片正文，需要被自动换行以避免文字溢出。", 120);

  assert.ok(lines.length > 1);
  assert.ok(lines.every((line) => fakeContext.measureText(line).width <= 120));
});

test("card PNG exporter can render to a canvas and trigger a browser download path", async () => {
  const calls = [];
  const fakeContext = {
    beginPath() { calls.push("beginPath"); },
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    fillRect() {},
    fillText(value) { calls.push(`text:${value}`); },
    measureText(value) { return { width: String(value).length * 12 }; },
    set fillStyle(value) { this._fillStyle = value; },
    get fillStyle() { return this._fillStyle; },
    set strokeStyle(value) { this._strokeStyle = value; },
    get strokeStyle() { return this._strokeStyle; },
    set lineWidth(value) { this._lineWidth = value; },
    get lineWidth() { return this._lineWidth; },
    set font(value) { this._font = value; },
    get font() { return this._font; },
    set textBaseline(value) { this._textBaseline = value; },
    get textBaseline() { return this._textBaseline; }
  };
  const fakeCanvas = {
    width: 0,
    height: 0,
    getContext(kind) {
      calls.push(`context:${kind}`);
      return fakeContext;
    },
    toDataURL(kind) {
      calls.push(`data:${kind}`);
      return "data:image/png;base64,stub";
    }
  };
  const fakeLink = {
    href: "",
    download: "",
    rel: "",
    click() { calls.push(`download:${this.download}`); },
    remove() { calls.push("remove"); }
  };
  const fakeDocument = {
    createElement(tag) {
      if (tag === "canvas") return fakeCanvas;
      if (tag === "a") return fakeLink;
      throw new Error(`unexpected tag ${tag}`);
    },
    body: {
      appendChild() { calls.push("append"); }
    }
  };

  const canvas = renderCardDraftToCanvas(completeExportDraft, { document: fakeDocument });
  await exportCardDraftToPng(completeExportDraft, { document: fakeDocument });

  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, 1350);
  assert.ok(calls.includes("context:2d"));
  assert.ok(calls.some((item) => item.includes("来源提示")));
  assert.ok(calls.some((item) => item.includes("复核状态")));
  assert.ok(calls.some((item) => item.includes("不是 AI 独立判断真假")));
  assert.ok(calls.some((item) => item.includes("原始说法 / 待核对说法")));
  assert.ok(calls.some((item) => item.startsWith("download:rumor-card-")));
});

test("card PNG exporter source keeps required exported safety content", async () => {
  const source = await readFile(join(root, "src", "core", "card-png-exporter.js"), "utf8");

  assert.match(source, /createElement\("canvas"\)/);
  assert.match(source, /getContext\("2d"\)/);
  assert.match(source, /toBlob|toDataURL/);
  assert.match(source, /wrapCanvasText/);
  assert.match(source, /myth_fact/);
  assert.match(source, /evidence_stack/);
  assert.match(source, /refutation_steps/);
  assert.match(source, /来源提示/);
  assert.match(source, /复核状态/);
  assert.match(source, /不是 AI 独立判断真假/);
  assert.match(source, /原始说法 \/ 待核对说法/);
  assert.match(source, /auditCardMode/);
});

test("API client helper reports non JSON responses without parse-token noise", async () => {
  const payload = await readApiJson(new Response("Forbidden: token=secret-token", {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8" }
  }), "Article audit API");

  assert.equal(payload.ok, false);
  assert.equal(payload.error.code, "non_json_response");
  assert.match(payload.error.message, /Article audit API/);
  assert.match(payload.error.message, /HTTP status 403/);
  assert.match(payload.error.message, /Forbidden/);
  assert.match(payload.error.message, /Response summary/);
  assert.doesNotMatch(payload.error.message, /secret-token/);

  const quotedSecrets = await readApiJson(new Response(
    `{"api_key":"abc123","token":"tok","secret":"sec","authorization":"Bearer xyz"}`,
    {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" }
    }
  ), "Proxy error API");

  assert.equal(quotedSecrets.ok, false);
  assert.equal(quotedSecrets.error.code, "non_json_response");
  assert.match(quotedSecrets.error.message, /HTTP status 403/);
  assert.match(quotedSecrets.error.message, /response is not JSON/);
  assert.match(quotedSecrets.error.message, /Response summary/);
  assert.match(quotedSecrets.error.message, /"api_key":"\[redacted\]"/);
  assert.match(quotedSecrets.error.message, /"token":"\[redacted\]"/);
  assert.match(quotedSecrets.error.message, /"secret":"\[redacted\]"/);
  assert.doesNotMatch(quotedSecrets.error.message, /abc123|Bearer xyz|Unexpected token/);
  assert.ok(!quotedSecrets.error.message.includes('"token":"tok"'));
  assert.ok(!quotedSecrets.error.message.includes('"secret":"sec"'));

  const singleQuotedSecret = await readApiJson(new Response("{'api_key':'abc123'}", {
    status: 403,
    headers: { "content-type": "text/plain" }
  }), "Single quoted API");
  assert.match(singleQuotedSecret.error.message, /'api_key':'\[redacted\]'/);
  assert.doesNotMatch(singleQuotedSecret.error.message, /abc123/);

  const upperCaseSecrets = await readApiJson(new Response(
    `{"OPENAI_COMPATIBLE_API_KEY":"abc123","GEMINI_API_KEY":"def456","API_KEY" : "upper-secret"}`,
    {
      status: 403,
      headers: { "content-type": "text/plain" }
    }
  ), "Uppercase API");
  assert.match(upperCaseSecrets.error.message, /"OPENAI_COMPATIBLE_API_KEY":"\[redacted\]"/);
  assert.match(upperCaseSecrets.error.message, /"GEMINI_API_KEY":"\[redacted\]"/);
  assert.match(upperCaseSecrets.error.message, /"API_KEY" : "\[redacted\]"/);
  assert.doesNotMatch(upperCaseSecrets.error.message, /abc123|def456|upper-secret/);

  const complexQuotedSecret = await readApiJson(new Response(
    `{"auth_token":"tok-with spaces and punctuation, next","next":"keep-this-field","message":"ordinary error text"}`,
    {
      status: 403,
      headers: { "content-type": "text/plain" }
    }
  ), "Complex quoted API");
  assert.match(complexQuotedSecret.error.message, /"auth_token":"\[redacted\]"/);
  assert.match(complexQuotedSecret.error.message, /"next":"keep-this-field"/);
  assert.match(complexQuotedSecret.error.message, /ordinary error text/);
  assert.doesNotMatch(complexQuotedSecret.error.message, /tok-with spaces and punctuation/);

  const originalForms = await readApiJson(new Response(
    "api_key=plain-key token=plain-token secret=plain-secret Authorization: Bearer plain-bearer",
    {
      status: 403,
      headers: { "content-type": "text/plain" }
    }
  ), "Plain secret API");
  assert.doesNotMatch(originalForms.error.message, /plain-key|plain-token|plain-secret|plain-bearer/);

  const invalidJson = await readApiJson(new Response("{not json", {
    status: 500,
    headers: { "content-type": "application/json; charset=utf-8" }
  }), "Multimodal config API");

  assert.equal(invalidJson.ok, false);
  assert.equal(invalidJson.error.code, "invalid_json_response");
  assert.match(invalidJson.error.message, /HTTP status 500/);
});

test("static app exposes the required MVP views and boundary copy", async () => {
  const html = await readFile(join(root, "src", "index.html"), "utf8");
  const app = await readFile(join(root, "src", "main.js"), "utf8");
  const pageSources = await Promise.all([
    "list-page.js",
    "detail-page.js",
    "slice-page.js",
    "card-page.js",
    "audit-card-page.js",
    "manage-page.js",
    "review-page.js",
    "runs-page.js",
    "audit-page.js"
  ].map((file) => readFile(join(root, "src", "pages", file), "utf8")));
  const listSource = pageSources[0];
  const sliceSource = pageSources[2];
  const detailSource = pageSources[1];
  const cardSource = pageSources[3];
  const auditCardSource = pageSources[4];
  const manageSource = pageSources[5];
  const reviewSource = pageSources[6];
  const runsSource = pageSources[7];
  const auditSource = pageSources[8];
  const pages = pageSources.join("\n");
  const componentSources = await Promise.all([
    "badge.js",
    "layout.js",
    "case-actions.js",
    "demo-flow.js",
    "review-controls.js",
    "skipped-slice-view.js"
  ].map((file) => readFile(join(root, "src", "components", file), "utf8")));
  const coreSources = await Promise.all([
    "article-audit-view-model.js",
    "audit-card-draft.js",
    "audit-card-templates.js",
    "source-status.js",
    "review-state.js",
    "api-client.js",
    "card-export-guard.js",
    "card-png-exporter.js",
    "prompts.js"
  ].map((file) => readFile(join(root, "src", "core", file), "utf8")));
  const auditCardTemplatesSource = coreSources[2];
  const apiClientSource = coreSources[5];
  const serviceSources = await Promise.all([
    "mock-llm.js",
    "mock-ocr.js",
    "case-store.js"
  ].map((file) => readFile(join(root, "src", "services", file), "utf8")));
  const clientSources = [pages, ...componentSources, ...coreSources, ...serviceSources].join("\n");
  const browserSources = [app, clientSources].join("\n");

  assert.match(html, /AI 的角色是结构化转译和表达辅助/);
  assert.match(html, /\/src\/main\.js/);
  assert.doesNotMatch(html, /\/src\/app\.js/);
  for (const route of ["list", "detail", "slice", "card", "manage", "review", "runs", "audit"]) {
    assert.match(pages, new RegExp(`data-view="${route}"|view:${route}|${route}View`));
  }
  assert.match(pages, /data-view="audit-card"/);
  assert.match(html, /#\/runs/);
  assert.match(html, /AI 链路/);
  assert.match(app, /renderRunsPage/);
  assert.match(app, /view === "runs"/);
  assert.match(app, /renderAuditPage/);
  assert.match(app, /view === "audit"/);
  assert.match(app, /renderAuditCardPage/);
  assert.match(app, /view === "audit-card"/);
  assert.match(app, /createCaseStore/);
  assert.match(app, /\/api\/state/);
  assert.match(app, /runtime state|persisted/i);
  assert.match(clientSources, /不是 AI 独立判断/);
  assert.match(clientSources, /needs_human_review/);
  assert.match(clientSources, /已核验真实来源/);
  assert.match(clientSources, /演示数据/);
  assert.match(clientSources, /待人工复核/);
  assert.match(clientSources, /buildImportedCase/);
  assert.match(clientSources, /review-field_accuracy/);
  assert.match(clientSources, /review-evidence_traceability/);
  assert.match(clientSources, /review-logic_clarity/);
  assert.match(clientSources, /review-card_safety/);
  assert.match(clientSources, /review-notes/);
  assert.match(clientSources, /save-review/);
  assert.match(clientSources, /审核通过表示/);
  assert.match(clientSources, /card-template-select/);
  assert.match(clientSources, /card-title-input/);
  assert.match(clientSources, /card-body-input/);
  assert.match(clientSources, /card-evidence-select/);
  assert.match(clientSources, /card-evidence-textarea/);
  assert.match(clientSources, /getCardDraft/);
  assert.match(clientSources, /setCardDraft|updateCardDraft/);
  assert.match(clientSources, /当前浏览器会话/);
  assert.match(clientSources, /导出 PNG/);
  assert.doesNotMatch(clientSources, /导出 PNG 将在下一轮实现/);
  assert.match(clientSources, /导出前检查/);
  assert.match(clientSources, /card-export-check-result/);
  assert.match(clientSources, /validateCardExport/);
  assert.match(clientSources, /\/api\/slice/);
  assert.match(clientSources, /\/api\/article-audit/);
  assert.match(clientSources, /getArticleAudit/);
  assert.match(clientSources, /setArticleAudit/);
  assert.match(clientSources, /生成文章审查/);
  assert.match(clientSources, /重新生成/);
  assert.match(clientSources, /多主张证据矩阵/);
  assert.match(clientSources, /article_claims/);
  assert.match(clientSources, /evidence_status/);
  assert.match(clientSources, /overall_assessment/);
  assert.match(listSource, /renderDemoFlow/);
  assert.match(listSource, /evaluateCaseQuality/);
  assert.match(listSource, /case-library-filter/);
  assert.match(listSource, /适合演示/);
  assert.match(listSource, /待补来源/);
  assert.match(listSource, /可生成多点卡片/);
  assert.match(listSource, /来源完整/);
  assert.match(listSource, /来源元数据完整/);
  assert.match(listSource, /材料粒度/);
  assert.match(listSource, /来源摘要 \/ 需答辩前复核原文/);
  assert.match(listSource, /证据可追溯/);
  assert.match(listSource, /已审查/);
  assert.match(listSource, /可导出卡片/);
  assert.match(detailSource, /source_title/);
  assert.match(detailSource, /source_material_type/);
  assert.match(detailSource, /人工整理摘要/);
  assert.match(detailSource, /AI 基于当前保存材料做结构化转译/);
  assert.match(clientSources, /推荐演示流程/);
  assert.match(clientSources, /选择案例/);
  assert.match(clientSources, /文章审查/);
  assert.match(clientSources, /主张级复核/);
  assert.match(clientSources, /多点辟谣卡/);
  assert.match(clientSources, /PNG 导出/);
  assert.match(clientSources, /AI 链路/);
  assert.match(clientSources, /不是 AI 独立真假裁判|不是 AI 独立判断真假/);
  assert.match(clientSources, /尚未生成文章审查|先生成文章审查/);
  assert.match(clientSources, /尚无 approved claim|先完成主张级复核/);
  assert.match(clientSources, /\/api\/import-url/);
  assert.match(clientSources, /\/api\/import-urls/);
  assert.match(clientSources, /url-import-form/);
  assert.match(clientSources, /url-import-input/);
  assert.match(clientSources, /add-url-case/);
  assert.match(clientSources, /batch-url-import-form/);
  assert.match(clientSources, /batch-url-import-input/);
  assert.match(clientSources, /batch-url-results/);
  assert.match(clientSources, /add-batch-success-cases/);
  assert.match(clientSources, /加入并生成 AI 切片/);
  assert.match(clientSources, /generate-url-slice/);
  assert.match(clientSources, /mergeSliceResultIntoCase/);
  assert.match(clientSources, /\/api\/slice/);
  assert.match(clientSources, /已加入案例库，但 AI 切片失败/);
  const batchImportSource = manageSource.match(/function bindBatchUrlImport[\s\S]+?function bindManualImportForm/)?.[0] ?? "";
  assert.match(batchImportSource, /\/api\/import-urls/);
  assert.doesNotMatch(batchImportSource, /\/api\/slice|requestSlice|generate-url-slice/);
  assert.ok(
    [...batchImportSource.matchAll(/addAllButton\.disabled = false/g)].length >= 2,
    "batch import submit and success paths should re-enable the add-all button"
  );
  assert.match(batchImportSource, /addAllButton\.disabled = true/);
  assert.ok(
    batchImportSource.indexOf("addAllButton.disabled = false") < batchImportSource.indexOf("postJson(\"/api/import-urls\""),
    "batch import should reset disabled state before starting the next request"
  );
  assert.ok(
    batchImportSource.indexOf("addAllButton.disabled = true") > batchImportSource.indexOf("addAllButton.addEventListener(\"click\""),
    "add-all should only be disabled from the click handler"
  );
  assert.doesNotMatch(manageSource, /createMockSlice/);
  assert.match(clientSources, /URL 解析结果需要人工复核/);
  assert.match(clientSources, /provider:/);
  assert.match(clientSources, /validation:/);
  assert.match(detailSource, /if \(!item\)/);
  assert.match(detailSource, /未找到案例/);
  assert.match(cardSource, /if \(!item\)/);
  assert.match(cardSource, /未找到案例/);
  assert.match(manageSource, /\/api\/multimodal\/config/);
  assert.match(manageSource, /readApiJson/);
  assert.match(manageSource, /postJson/);
  assert.match(manageSource, /api-client\.js/);
  assert.doesNotMatch(manageSource, /async function readApiJson/);
  assert.doesNotMatch(manageSource, /legacyReadApiJson/);
  assert.doesNotMatch(manageSource, /response\.json\(\)/);
  assert.match(manageSource, /postJson\("\/api\/slice"/);
  assert.match(manageSource, /postJson\("\/api\/import-url"/);
  assert.match(manageSource, /postJson\("\/api\/import-urls"/);
  assert.match(apiClientSource, /non_json_response/);
  assert.match(apiClientSource, /HTTP status/);
  assert.match(apiClientSource, /API 路由/);
  assert.match(manageSource, /\/api\/multimodal\/diagnostics/);
  assert.match(manageSource, /\/api\/multimodal\/analyze-image/);
  assert.match(manageSource, /payload\.error/);
  assert.match(manageSource, /error\.code/);
  assert.match(manageSource, /error\.message/);
  assert.match(manageSource, /multimodal-image-file/);
  assert.match(manageSource, /image\/png/);
  assert.match(manageSource, /image\/jpeg/);
  assert.match(manageSource, /image\/webp/);
  assert.match(manageSource, /5 \* 1024 \* 1024/);
  assert.match(manageSource, /FileReader/);
  assert.match(manageSource, /readAsDataURL/);
  assert.match(manageSource, /image_payload_unsupported/);
  assert.match(manageSource, /image_url/);
  assert.match(manageSource, /图片输入暂不可用|Image input is currently unavailable/);
  assert.match(manageSource, /recommended_next_step/);
  assert.match(manageSource, /手动 OCR 文本输入/);
  assert.match(manageSource, /官方 Gemini provider/);
  assert.match(manageSource, /当前代理文本可用，但图片 payload 不兼容/);
  assert.match(manageSource, /evidence_sufficiency/);
  assert.match(manageSource, /visible_text/);
  assert.match(manageSource, /ocr_text/);
  assert.match(manageSource, /待核对文本/);
  assert.match(manageSource, /主要说法 \/ main_claims/);
  assert.doesNotMatch(manageSource, /OCR\/用户输入待核对文本[\s\S]{0,260}result\.main_claims/);
  assert.match(manageSource, /needs_human_review/);
  assert.match(manageSource, /AI 推测分析|model_inference/);
  assert.match(manageSource, /图片可见内容|image_visible_text/);
  assert.match(manageSource, /权威来源上下文|authoritative source context/);
  assert.doesNotMatch(manageSource, /console\.log/);
  assert.match(sliceSource, /getSliceRun/);
  assert.match(sliceSource, /setSliceRun/);
  assert.match(sliceSource, /#\/runs\?run_id=/);
  assert.match(sliceSource, /run_id/);
  assert.match(sliceSource, /已缓存切片结果|cached slice run/);
  assert.match(sliceSource, /生成 AI 切片/);
  assert.match(sliceSource, /重新生成 AI 切片/);
  assert.doesNotMatch(sliceSource, /renderSlicePage[\s\S]+fetchSlice\(item\)/);
  assert.doesNotMatch(sliceSource, /createMockSlice/);
  assert.match(manageSource, /setSliceRun/);
  assert.match(browserSources, /\/api\/state\/case/);
  assert.match(browserSources, /\/api\/state\/slice-run/);
  assert.match(browserSources, /\/api\/state\/card-draft/);
  assert.match(browserSources, /\/api\/state\/article-audit/);
  assert.match(browserSources, /\/api\/state\/article-audit-review/);
  assert.doesNotMatch(browserSources, /writeFile|fs\/promises|runtime-store\.json/);
  assert.match(clientSources, /card-export-png-button/);
  assert.match(clientSources, /confirm-png-export/);
  assert.match(clientSources, /exportCardDraftToPng/);
  assert.match(clientSources, /validateCardExport[\s\S]+exportCardDraftToPng/);
  assert.match(clientSources, /warnings\.length/);
  assert.match(clientSources, /function getExportDraft/);
  assert.match(clientSources, /titleInput\.value/);
  assert.match(clientSources, /bodyInput\.value/);
  assert.match(clientSources, /evidenceInput\.value/);

  assert.match(runsSource, /\/api\/llm-runs/);
  assert.match(runsSource, /\/api\/multimodal-runs/);
  assert.match(runsSource, /\/api\/llm\/config/);
  assert.match(runsSource, /\/api\/multimodal\/config/);
  assert.match(runsSource, /\/api\/llm\/diagnostics/);
  assert.match(runsSource, /LLM provider/);
  assert.match(runsSource, /image_input capability/);
  assert.match(runsSource, /当前是 mock 模式/);
  assert.match(runsSource, /readApiJson/);
  assert.match(runsSource, /redactSensitiveText/);
  assert.match(runsSource, /raw_model_output/);
  assert.match(runsSource, /parsed_result/);
  assert.match(runsSource, /validation/);
  assert.match(runsSource, /article_audit/);
  assert.match(runsSource, /run type:/);
  assert.match(runsSource, /schema_error|missing_api_key|image_payload_unsupported/);
  assert.match(runsSource, /escapeHtml/);
  assert.doesNotMatch(runsSource, /innerHTML\s*=\s*[^;]*(?:raw_model_output|prompt)/);
  assert.match(runsSource, /AI 是结构化转译助手，不是真假裁判/);
  assert.match(runsSource, /validation 通过不代表可发布/);
  assert.match(runsSource, /仍需人工复核/);
  assert.match(runsSource, /data-run-id/);
  assert.match(runsSource, /data-run-type/);
  assert.match(runsSource, /run-detail/);

  assert.match(auditSource, /data-view="audit"/);
  assert.match(auditSource, /summarizeArticleAudit/);
  assert.match(auditSource, /getArticleAuditReadiness/);
  assert.match(auditSource, /演示就绪状态/);
  assert.match(auditSource, /exportable claim/);
  assert.match(auditSource, /尚无 approved claim/);
  assert.match(auditSource, /可以进入多点辟谣卡导出/);
  assert.match(auditSource, /filterArticleClaims/);
  assert.match(auditSource, /audit-summary-grid/);
  assert.match(auditSource, /audit-filter-controls/);
  assert.match(auditSource, /audit-filter-evidence-status/);
  assert.match(auditSource, /audit-filter-claim-type/);
  assert.match(auditSource, /audit-filter-review-required/);
  assert.match(auditSource, /data-evidence-status/);
  assert.match(auditSource, /data-claim-type/);
  assert.match(auditSource, /证据不足的主张不能生成最终反驳/);
  assert.match(auditSource, /claim-review-status/);
  assert.match(auditSource, /claim-review-evidence/);
  assert.match(auditSource, /claim-review-wording/);
  assert.match(auditSource, /claim-review-notes/);
  assert.match(auditSource, /save-claim-review/);
  assert.match(auditSource, /approved 只表示该 claim 的结构化审查通过人工复核/);
  assert.match(auditSource, /生成文章审查/);
  assert.match(auditSource, /重新生成/);
  assert.match(auditSource, /多主张证据矩阵/);
  assert.match(auditSource, /getArticleAudit/);
  assert.match(auditSource, /setArticleAudit/);
  assert.match(auditSource, /postJson/);
  assert.match(auditSource, /\/api\/article-audit/);
  assert.match(auditSource, /#\/runs\?run_id=/);
  assert.match(auditSource, /本次重新生成失败/);
  assert.match(auditSource, /已保留上一次缓存结果/);
  assert.match(auditSource, /failedAttemptPayload/);
  assert.doesNotMatch(auditSource, /response\.json\(\)/);
  assert.match(auditSource, /不是 AI 独立判断真假/);
  assert.doesNotMatch(auditSource, /renderAuditPage[\s\S]{0,900}fetch\("\/api\/article-audit"/);
  assert.match(auditCardSource, /data-view="audit-card"/);
  assert.match(auditCardTemplatesSource, /claim_matrix/);
  assert.match(auditCardTemplatesSource, /top_risks/);
  assert.match(auditCardTemplatesSource, /evidence_checklist/);
  assert.match(auditCardSource, /audit-card-template-select/);
  assert.match(auditCardSource, /audit-card-claim-checkbox/);
  assert.match(auditCardSource, /renderAuditCardTemplate/);
  assert.match(auditCardSource, /exportCardDraftToPng/);
  assert.match(auditCardSource, /validateAuditCardExport/);
  assert.match(auditCardSource, /至少需要 1 条已通过人工复核/);
  assert.match(auditCardSource, /#\/runs\?run_id=/);
  assert.match(auditCardSource, /当前证据不足/);
  assert.match(auditCardSource, /来源提示/);
  assert.match(auditCardSource, /needs_human_review/);

  assert.match(reviewSource, /review-summary-grid/);
  assert.match(reviewSource, /review-filter/);
  assert.match(reviewSource, /review-quality-table/);
  assert.match(reviewSource, /quality-summary/);
  assert.match(reviewSource, /good/);
  assert.match(reviewSource, /needs_revision/);
  assert.match(reviewSource, /risky/);
  assert.match(reviewSource, /unchecked/);
  assert.match(reviewSource, /data-review-filter/);
  assert.match(reviewSource, /审核通过/);
  assert.match(reviewSource, /不代表 AI 独立判断真假/);
  assert.match(reviewSource, /质量控制/);
  assert.match(reviewSource, /不是自动判定系统/);
  assert.doesNotMatch(reviewSource, /瀹|锛|銆|保留旧测试/);

  assert.match(clientSources, /dashboard-summary/);
  assert.match(clientSources, /summary-card/);
  assert.match(clientSources, /status-badge|tag/);
  assert.match(clientSources, /page-intro/);
  assert.match(clientSources, /source-panel/);
  assert.match(clientSources, /state-panel/);
});

test("browser client modules do not import server-only lib files", async () => {
  const sourceFiles = await collectJsFiles(join(root, "src"));

  assert.ok(sourceFiles.some((file) => file.endsWith(join("src", "services", "mock-llm.js"))));
  assert.ok(sourceFiles.some((file) => file.endsWith(join("src", "services", "mock-ocr.js"))));
  assert.ok(sourceFiles.some((file) => file.endsWith(join("src", "core", "prompts.js"))));

  for (const file of sourceFiles) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /from\s+["'](?:\.\.\/)+lib\//, `${file} imports ../lib`);
    assert.doesNotMatch(source, /import\s*\([^)]*["'](?:\.\.\/)+lib\//, `${file} imports ../lib dynamically`);
    assert.doesNotMatch(source, /["']\/lib\//, `${file} references /lib/`);
    assert.doesNotMatch(source, /OPENAI_API_KEY/, `${file} exposes an API key variable name to the browser`);
    assert.doesNotMatch(source, /GEMINI_API_KEY/, `${file} exposes a Gemini API key variable name to the browser`);
    assert.doesNotMatch(source, /OPENAI_COMPATIBLE_API_KEY/, `${file} exposes an OpenAI-compatible API key variable name to the browser`);
  }
});

test("multimodal upload path does not persist base64 image data", async () => {
  const manageSource = await readFile(join(root, "src", "pages", "manage-page.js"), "utf8");
  const caseStoreSource = await readFile(join(root, "src", "services", "case-store.js"), "utf8");
  const localStoreSource = await readFile(join(root, "lib", "storage", "local-store.mjs"), "utf8");
  const mainSource = await readFile(join(root, "src", "main.js"), "utf8");

  assert.match(manageSource, /data_base64/);
  assert.match(manageSource, /\/api\/multimodal\/analyze-image/);
  assert.doesNotMatch(caseStoreSource, /data_base64|multimodal_analysis|uploaded_image_base64/);
  assert.doesNotMatch(localStoreSource, /data_base64|multimodal_analysis|uploaded_image_base64/);
  assert.doesNotMatch(mainSource, /multimodal.*\/api\/state|data_base64.*\/api\/state/s);
  assert.doesNotMatch(manageSource, /store\.(?:addCase|updateCase|setSliceRun|setCardDraft)[\s\S]{0,240}multimodal/i);
});

test("frontend source is split into page, component, core, and service modules", async () => {
  const expectedModules = [
    ["src", "main.js"],
    ["src", "pages", "list-page.js"],
    ["src", "pages", "detail-page.js"],
    ["src", "pages", "slice-page.js"],
    ["src", "pages", "card-page.js"],
    ["src", "pages", "manage-page.js"],
    ["src", "pages", "review-page.js"],
    ["src", "pages", "runs-page.js"],
    ["src", "pages", "audit-page.js"],
    ["src", "components", "badge.js"],
    ["src", "components", "layout.js"],
    ["src", "components", "case-actions.js"],
    ["src", "components", "review-controls.js"],
    ["src", "components", "skipped-slice-view.js"],
    ["src", "core", "html.js"],
    ["src", "core", "api-client.js"],
    ["src", "core", "source-status.js"],
    ["src", "core", "case-builder.js"],
    ["src", "core", "card-templates.js"],
    ["src", "core", "card-editor-state.js"],
    ["src", "core", "card-export-guard.js"],
    ["src", "core", "card-png-exporter.js"],
    ["src", "core", "multimodal-prompts.js"],
    ["src", "core", "prompts.js"],
    ["src", "core", "review-state.js"],
    ["src", "core", "slice-merge.js"],
    ["src", "services", "case-store.js"],
    ["src", "services", "mock-llm.js"],
    ["src", "services", "mock-ocr.js"],
    ["lib", "llm", "provider.mjs"],
    ["lib", "llm", "mock-provider.mjs"],
    ["lib", "llm", "article-audit-provider.mjs"],
    ["lib", "llm", "openai-compatible-provider.mjs"],
    ["lib", "llm", "openai-provider.mjs"],
    ["lib", "llm", "run-log.mjs"],
    ["lib", "import", "url-safety.mjs"],
    ["lib", "import", "article-fetcher.mjs"],
    ["lib", "import", "article-parser.mjs"],
    ["lib", "import", "case-draft-builder.mjs"],
    ["lib", "import", "batch-import.mjs"],
    ["lib", "storage", "local-store.mjs"],
    ["lib", "schema", "article-audit-schema.mjs"],
    ["lib", "schema", "multimodal-schema.mjs"],
    ["lib", "schema", "slice-schema.mjs"],
    ["lib", "multimodal", "provider.mjs"],
    ["lib", "multimodal", "mock-provider.mjs"],
    ["lib", "multimodal", "gemini-provider.mjs"],
    ["lib", "multimodal", "openai-compatible-provider.mjs"],
    ["lib", "multimodal", "openai-compatible-diagnostics.mjs"],
    ["lib", "multimodal", "run-log.mjs"]
  ];

  for (const parts of expectedModules) {
    const source = await readFile(join(root, ...parts), "utf8");
    assert.ok(source.length > 0, `${parts.join("/")} should not be empty`);
  }
});

test("static server only resolves frontend files and mock data", () => {
  assert.equal(resolvePublicPath("/", root), join(root, "src", "index.html"));
  assert.equal(resolvePublicPath("/src/main.js", root), join(root, "src", "main.js"));
  assert.equal(resolvePublicPath("/src/pages/audit-page.js", root), join(root, "src", "pages", "audit-page.js"));
  assert.equal(resolvePublicPath("/src/styles.css", root), join(root, "src", "styles.css"));
  assert.equal(resolvePublicPath("/src/services/mock-llm.js", root), join(root, "src", "services", "mock-llm.js"));
  assert.equal(resolvePublicPath("/src/services/mock-ocr.js", root), join(root, "src", "services", "mock-ocr.js"));
  assert.equal(resolvePublicPath("/src/core/prompts.js", root), join(root, "src", "core", "prompts.js"));
  assert.equal(resolvePublicPath("/data/mock-cases.json", root), join(root, "data", "mock-cases.json"));

  assert.equal(resolvePublicPath("/data/runtime-store.json", root), null);
  assert.equal(resolvePublicPath("/package.json", root), null);
  assert.equal(resolvePublicPath("/AGENTS.md", root), null);
  assert.equal(resolvePublicPath("/lib/mock-llm.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/mock-ocr.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/prompts.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/llm/provider.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/llm/openai-compatible-provider.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/llm/openai-provider.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/import/url-safety.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/import/article-parser.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/import/batch-import.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/storage/local-store.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/llm/article-audit-provider.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/schema/article-audit-schema.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/schema/slice-schema.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/multimodal/openai-compatible-provider.mjs", root), null);
  assert.equal(resolvePublicPath("/lib/multimodal/openai-compatible-diagnostics.mjs", root), null);
  assert.equal(resolvePublicPath("/server.mjs", root), null);
  assert.equal(resolvePublicPath("/test/mvp.test.mjs", root), null);
  assert.equal(resolvePublicPath("/src/../AGENTS.md", root), null);
});
