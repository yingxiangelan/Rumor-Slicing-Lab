import { fileURLToPath, pathToFileURL } from "node:url";

import { createLocalStore } from "../lib/storage/local-store.mjs";
import { markCaseSourceVerified } from "../src/core/source-review.js";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const usage = "Usage: node scripts\\verify-contributed-case.mjs --id case_contributed_xxx --reviewer \"审核人姓名\"";

function parseArgs(argv = process.argv.slice(2)) {
  const output = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--id") output.id = argv[index + 1] ?? "";
    if (arg === "--reviewer") output.reviewer = argv[index + 1] ?? "";
    if (arg === "--notes") output.notes = argv[index + 1] ?? "";
  }
  return output;
}

export async function verifyContributedCase(options = {}) {
  const args = options.args ?? parseArgs();
  const store = options.store ?? createLocalStore({ rootDir: options.rootDir ?? rootDir });
  const caseId = String(args.id ?? "").trim();
  const reviewer = String(args.reviewer ?? "").trim();

  if (!caseId) {
    return {
      ok: false,
      error: {
        code: "missing_case_id",
        message: usage
      }
    };
  }

  if (!reviewer) {
    return {
      ok: false,
      error: {
        code: "missing_reviewer",
        message: usage
      }
    };
  }

  const state = await store.readState();
  const index = state.cases.findIndex((item) => item.id === caseId);
  if (index < 0) {
    return {
      ok: false,
      error: {
        code: "case_not_found",
        message: `Case not found in runtime store: ${caseId}`
      }
    };
  }

  const result = markCaseSourceVerified(state.cases[index], {
    reviewer,
    notes: args.notes || "项目负责人已人工核对来源 URL、发布机构和证据片段。",
    reviewed_at: options.reviewed_at
  });

  if (!result.ok) {
    return {
      ok: false,
      case_id: caseId,
      errors: result.errors
    };
  }

  const cases = [...state.cases];
  cases[index] = result.caseItem;
  const nextState = await store.writeState({
    ...state,
    cases
  });

  return {
    ok: true,
    case_id: caseId,
    source_status: result.caseItem.source_status,
    review_status: result.caseItem.review?.status,
    reviewer: result.caseItem.review?.reviewer ?? "",
    state: nextState
  };
}

function printResult(result) {
  if (!result.ok) {
    console.error("verify contributed case failed");
    if (result.error) {
      console.error(`${result.error.code}: ${result.error.message}`);
    }
    if (result.errors) {
      console.error(`errors: ${result.errors.join(", ")}`);
    }
    return;
  }

  console.log("verify contributed case ok");
  console.log(`case_id: ${result.case_id}`);
  console.log(`source_status: ${result.source_status}`);
  console.log(`review_status: ${result.review_status}`);
  console.log(`reviewer: ${result.reviewer}`);
  console.log("boundary: 来源 verified 只代表来源人工核验通过，不代表 AI 独立判断真假，也不代表 claim-level 自动 approved。");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await verifyContributedCase();
  printResult(result);
  if (!result.ok) process.exitCode = 1;
}
