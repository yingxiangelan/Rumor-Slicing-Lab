import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const runtimePath = process.env.RUNTIME_STORE_PATH || join(rootDir, "data", "runtime-store.json");
const caseId = "case_verified_bone_soup_001";
const args = new Set(process.argv.slice(2));
const force = args.has("--force");
const clean = args.has("--clean");
const noBackup = args.has("--no-backup");

const reviewNote = "课程演示用人工复核样例；不代表 AI 独立判断真假。";

// Course demo human-review sample; it does not mean AI independently judged truth.

const demoAuditPayload = {
  ok: true,
  provider: "mock",
  model: "demo-seed",
  run_id: "demo_seed_article_audit_case_verified_bone_soup_001",
  result: {
    status: "completed",
    article_id: caseId,
    audit_id: "audit_demo_seed_bone_soup_001",
    provider: "mock",
    model: "demo-seed",
    evidence_sufficiency: "partial",
    article_claims: [
      {
        id: "claim_001",
        original_quote: "来源摘要显示骨头汤中溶解的钙含量有限。",
        normalized_claim: "骨头汤不应被作为高效补钙途径。",
        location: "来源摘要 / 证据原文",
        claim_type: "health_advice",
        evidence_status: "supported",
        issue_types: ["wording scope needs human review"],
        evidence_points: [
          {
            source_name: "中国互联网联合辟谣平台 / 健康中国",
            source_url: "https://www.piyao.org.cn/20240419/c9a39d6c5bcb4015924e26802e7eb9f1/c.html",
            source_excerpt: "权威来源指出骨头汤中溶出的钙含量极低，不应被作为主要补钙方式。",
            support_level: "strong"
          }
        ],
        reasoning: "Matched verified case case_verified_bone_soup_001 匹配到本地已核验案例，该窄口径主张有可追溯来源摘要；不提供个人诊断或治疗建议。",
        confidence_notes: "演示证据候选：已在主张级复核中人工确认通过；答辩前仍需核对来源 URL。",
        needs_human_review: true
      },
      {
        id: "claim_002",
        original_quote: "喝骨头汤能让骨骼更健康。",
        normalized_claim: "将骨头汤等同于增强骨骼健康需要更多条件和证据。",
        location: "标题 / 来源摘要",
        claim_type: "causality",
        evidence_status: "insufficient",
        issue_types: ["conditions need confirmation", "evidence needs tracing"],
        evidence_points: [
          {
            source_name: "中国互联网联合辟谣平台 / 健康中国",
            source_url: "https://www.piyao.org.cn/20240419/c9a39d6c5bcb4015924e26802e7eb9f1/c.html",
            source_excerpt: "匹配到的来源摘要仅讨论骨头汤中溶出的钙含量，不能单独证明更宽泛的骨骼健康主张。",
            support_level: "weak"
          }
        ],
        reasoning: "Matched verified case case_verified_bone_soup_001 匹配到本地已核验案例，但这条更宽泛的因果性主张仍缺少足够直接证据。",
        confidence_notes: "演示证据候选：已在主张级复核中拒绝，用于展示候选被拒绝会阻止 PNG 导出。",
        needs_human_review: true
      },
      {
        id: "claim_003",
        original_quote: "补钙建议应核实来源、成分和适用人群。",
        normalized_claim: "健康建议应以权威来源和个人情况为依据，不能替代医生建议。",
        location: "人工复核备注",
        claim_type: "health_advice",
        evidence_status: "out_of_scope",
        issue_types: ["wording scope needs human review"],
        evidence_points: [
          {
            source_name: "中国互联网联合辟谣平台 / 健康中国",
            source_url: "https://www.piyao.org.cn/20240419/c9a39d6c5bcb4015924e26802e7eb9f1/c.html",
            source_excerpt: "该来源可以作为骨头汤话题的参考，但此安全边界措辞在发布前需要更多直接证据支撑。",
            support_level: "weak"
          }
        ],
        reasoning: "Matched verified case case_verified_bone_soup_001 仅为该边界备注的候选参考，仍在来源支撑范围之外。",
        confidence_notes: "演示证据候选：在主张级复核中标记为需要补充证据，用于展示请求更多证据会阻止 PNG 导出。",
        needs_human_review: true
      }
    ],
    overall_assessment: {
      risk_level: "unknown",
      summary: "该演示审查展示多主张矩阵、主张级人工复核和多点卡片导出门槛；不代表 AI 独立判断真假。",
      main_issue_types: ["evidence needs tracing", "wording scope needs human review"],
      cannot_determine: ["本地只保存了演示摘要，答辩前应核对来源 URL 与原文。"]
    },
    needs_human_review: true
  },
  validation: {
    valid: true,
    errors: [],
    warnings: [{
      code: "demo_seed",
      message: reviewNote
    }]
  }
};

function createDemoClaimReviews() {
  return {
    claim_001: {
      status: "approved",
      evidence_check: "pass",
      wording_check: "pass",
      notes: reviewNote,
      reviewed_at: new Date().toISOString(),
      matchedEvidenceReview: {
        status: "accepted",
        reviewed_at: new Date().toISOString(),
        notes: "演示复核：审查人确认该本地已核验证据候选可参考；不代表 AI 独立判断真假。"
      }
    },
    claim_002: {
      status: "pending",
      evidence_check: "weak",
      wording_check: "weak",
      notes: "课程演示中的待复核主张；证据不足时不能进入 PNG 主结论。",
      reviewed_at: "",
      matchedEvidenceReview: {
        status: "rejected",
        reviewed_at: new Date().toISOString(),
        notes: "演示复核：审查人拒绝了该候选，因为它不能直接支撑更宽泛的因果主张。"
      }
    },
    claim_003: {
      status: "needs_revision",
      evidence_check: "fail",
      wording_check: "weak",
      notes: "课程演示中的边界主张；不代表 AI 已独立判断真假。",
      reviewed_at: "",
      matchedEvidenceReview: {
        status: "needs_more_evidence",
        reviewed_at: new Date().toISOString(),
        notes: "演示复核：审查人要求补充更多直接证据，该候选才能支撑卡片导出。"
      }
    }
  };
}

function defaultState() {
  return {
    version: 1,
    cases: [],
    slice_runs: {},
    card_drafts: {},
    article_audits: {},
    article_audit_reviews: {},
    updated_at: ""
  };
}

function normalizeState(state = {}) {
  return {
    ...defaultState(),
    ...state,
    cases: Array.isArray(state.cases) ? state.cases : [],
    slice_runs: state.slice_runs && typeof state.slice_runs === "object" && !Array.isArray(state.slice_runs) ? state.slice_runs : {},
    card_drafts: state.card_drafts && typeof state.card_drafts === "object" && !Array.isArray(state.card_drafts) ? state.card_drafts : {},
    article_audits: state.article_audits && typeof state.article_audits === "object" && !Array.isArray(state.article_audits) ? state.article_audits : {},
    article_audit_reviews: state.article_audit_reviews && typeof state.article_audit_reviews === "object" && !Array.isArray(state.article_audit_reviews) ? state.article_audit_reviews : {}
  };
}

export function cleanSeededDemoState(stateInput = {}) {
  const state = normalizeState(stateInput);
  const hadAudit = Boolean(state.article_audits?.[caseId]);
  const hadReview = Boolean(state.article_audit_reviews?.[caseId]);

  state.article_audits = { ...(state.article_audits ?? {}) };
  state.article_audit_reviews = { ...(state.article_audit_reviews ?? {}) };
  delete state.article_audits[caseId];
  delete state.article_audit_reviews[caseId];

  return {
    state,
    cleaned: hadAudit || hadReview
  };
}

export function seedDemoRuntimeState(stateInput = {}, options = {}) {
  const state = normalizeState(stateInput);
  const hasExistingAudit = Boolean(state.article_audits?.[caseId]);
  const hasExistingReview = Boolean(state.article_audit_reviews?.[caseId]);

  if ((hasExistingAudit || hasExistingReview) && !options.force) {
    return {
      state,
      skipped: true,
      payload: {
        ok: false,
        skipped: true,
        case_id: caseId,
        message: "runtime store already has demo article audit or claim review. Re-run with --force to overwrite seeded fields.",
        next_step: "Keep user runtime data by default. Use --clean to remove only seeded demo fields, or --force to overwrite them."
      }
    };
  }

  state.article_audits = {
    ...(state.article_audits ?? {}),
    [caseId]: demoAuditPayload
  };
  state.article_audit_reviews = {
    ...(state.article_audit_reviews ?? {}),
    [caseId]: createDemoClaimReviews()
  };

  return {
    state,
    skipped: false
  };
}

async function readState() {
  try {
    return normalizeState(JSON.parse(await readFile(runtimePath, "utf8")));
  } catch (error) {
    if (error?.code === "ENOENT") return defaultState();
    throw error;
  }
}

async function writeRuntimeState(state) {
  await mkdir(dirname(runtimePath), { recursive: true });
  const tmpPath = `${runtimePath}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify({
    ...normalizeState(state),
    updated_at: new Date().toISOString()
  }, null, 2)}\n`, "utf8");
  await rename(tmpPath, runtimePath);
}

async function backupRuntimeStore() {
  if (noBackup) return "";
  try {
    const backupPath = `${runtimePath}.backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    await writeFile(backupPath, await readFile(runtimePath, "utf8"), "utf8");
    return backupPath;
  } catch (error) {
    if (error?.code === "ENOENT") return "";
    throw error;
  }
}

async function cleanSeededDemo() {
  const state = await readState();
  const backup = await backupRuntimeStore();
  const result = cleanSeededDemoState(state);
  await writeRuntimeState(result.state);
  return {
    ok: true,
    case_id: caseId,
    cleaned: result.cleaned,
    backup,
    next_step: "Seeded demo article audit and claim reviews were removed. User cases, slice runs, card drafts, and other runtime data were kept."
  };
}

async function seedDemoRuntime() {
  const state = await readState();
  const result = seedDemoRuntimeState(state, { force });
  if (result.skipped) return result.payload;

  const backup = await backupRuntimeStore();
  await writeRuntimeState(result.state);
  return {
    ok: true,
    case_id: caseId,
    seeded: ["article_audits", "article_audit_reviews"],
    backup,
    note: reviewNote,
    next_step: `Open #/audit/${caseId} and #/audit-card/${caseId} to demonstrate claim-level review and audit-card export checks.`
  };
}

async function main() {
  const payload = clean ? await cleanSeededDemo() : await seedDemoRuntime();
  console.log(JSON.stringify(payload, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(JSON.stringify({
      ok: false,
      error: {
        code: clean ? "clean_failed" : "seed_failed",
        message: error?.message ?? "Failed to update demo runtime."
      }
    }, null, 2));
    process.exitCode = 1;
  });
}
