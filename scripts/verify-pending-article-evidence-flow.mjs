import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { runMockArticleAuditProvider } from "../lib/llm/article-audit-provider.mjs";
import { validateArticleAuditResult } from "../lib/schema/article-audit-schema.mjs";
import { applyArticleClaimReviewUpdate } from "../src/core/article-claim-review.js";
import { buildPendingArticleCase } from "../src/core/case-builder.js";
import { isExportableAuditClaim } from "../src/core/audit-card-draft.js";

const defaultDataPath = fileURLToPath(new URL("../data/mock-cases.json", import.meta.url));

function clean(value = "") {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

async function loadCases(dataPath = defaultDataPath) {
  const text = await readFile(dataPath, "utf8");
  const parsed = JSON.parse(text);
  return Array.isArray(parsed) ? parsed : [];
}

function pickVerifiedEvidenceCase(cases = []) {
  return cases.find((item) => (
    item?.source_status === "verified" &&
    clean(item.source_name) &&
    clean(item.source_url) &&
    Array.isArray(item.evidence_points) &&
    item.evidence_points.some((point) => clean(point?.source_excerpt))
  ));
}

function createPendingCaseFromVerifiedCue(verifiedCase = {}) {
  const evidencePoint = verifiedCase.evidence_points?.find((point) => clean(point?.source_excerpt)) ?? {};
  const built = buildPendingArticleCase({
    title: `待审文章：${verifiedCase.title ?? "本地证据匹配演示"}`,
    source_name: "用户导入待审文章",
    source_url: "https://user.example/pending-local-evidence-demo",
    raw_text: [
      verifiedCase.title,
      verifiedCase.rumor_claim,
      evidencePoint.claim,
      evidencePoint.source_excerpt
    ].map(clean).filter(Boolean).join("。")
  }, {
    id: "case_pending_article_evidence_flow",
    imported_at: "2026-04-25T00:00:00.000Z"
  });

  if (!built.ok) {
    throw new Error(`Failed to build pending article case: ${built.errors.join("; ")}`);
  }

  return built.caseItem;
}

function firstMatchedEvidencePoint(audit = {}) {
  return (audit.article_claims ?? [])
    .flatMap((claim) => claim.evidence_points ?? [])
    .find((point) => clean(point?.source_name) && clean(point?.source_url) && clean(point?.source_excerpt)) ?? null;
}

function createExportProbeClaim(evidencePoint, matchedEvidenceReviewStatus) {
  return {
    id: `claim_export_probe_${matchedEvidenceReviewStatus}`,
    reviewStatus: "approved",
    evidenceStatus: "supported",
    evidencePoints: [evidencePoint],
    matchedEvidenceReview: { status: matchedEvidenceReviewStatus }
  };
}

export async function verifyPendingArticleEvidenceFlow(options = {}) {
  const cases = Array.isArray(options.cases) ? options.cases : await loadCases(options.dataPath);
  const verifiedCase = pickVerifiedEvidenceCase(cases);
  if (!verifiedCase) {
    throw new Error("No verified case with traceable evidence_points was found in local data.");
  }

  const pendingCase = createPendingCaseFromVerifiedCue(verifiedCase);
  if (pendingCase.source_status !== "pending_review" || pendingCase.needs_human_review !== true) {
    throw new Error("Pending article case was not created with the required review boundary.");
  }

  const providerRun = await runMockArticleAuditProvider(pendingCase, {
    evidenceCases: [pendingCase, verifiedCase]
  });
  const validation = validateArticleAuditResult(providerRun.parsedResult);
  if (!validation.valid) {
    throw new Error(`Mock article audit did not validate: ${validation.errors.map((error) => error.message).join("; ")}`);
  }

  const auditClaims = providerRun.parsedResult.article_claims ?? [];
  const matchedPoint = firstMatchedEvidencePoint(providerRun.parsedResult);
  if (!auditClaims.length) {
    throw new Error("Mock article audit returned no claims.");
  }
  if (!matchedPoint) {
    throw new Error("No verified evidence candidate was matched for the pending article.");
  }

  const acceptedReviews = applyArticleClaimReviewUpdate({}, auditClaims[0].id, {
    matchedEvidenceReview: {
      status: "accepted",
      notes: "Verifier accepted this evidence candidate for demonstration."
    }
  }, {
    now: "2026-04-25T00:00:00.000Z"
  });
  const acceptedCandidateReview = {
    claimStatus: acceptedReviews[auditClaims[0].id].status,
    candidateStatus: acceptedReviews[auditClaims[0].id].matchedEvidenceReview.status
  };

  const rejectedCandidateExportable = isExportableAuditClaim(createExportProbeClaim(matchedPoint, "rejected"));
  const needsMoreEvidenceCandidateExportable = isExportableAuditClaim(createExportProbeClaim(matchedPoint, "needs_more_evidence"));

  const result = {
    ok: true,
    pendingCase,
    auditClaims,
    matchedCandidate: {
      hasCandidate: true,
      source_name: matchedPoint.source_name,
      source_url: matchedPoint.source_url,
      source_excerpt: matchedPoint.source_excerpt
    },
    acceptedCandidateReview,
    rejectedCandidateExportable,
    needsMoreEvidenceCandidateExportable
  };

  if (!options.silent) {
    console.log("pending case created:", pendingCase.id);
    console.log("verified evidence candidate matched:", `${matchedPoint.source_name} ${matchedPoint.source_url}`);
    console.log("no auto approved:", acceptedCandidateReview.claimStatus === "pending" ? "yes" : "no");
    console.log("export blocked for rejected:", rejectedCandidateExportable === false ? "yes" : "no");
    console.log("export blocked for needs_more_evidence:", needsMoreEvidenceCandidateExportable === false ? "yes" : "no");
    console.log("flow passed");
  }

  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  verifyPendingArticleEvidenceFlow().catch((error) => {
    console.error("pending article evidence flow failed:", error?.message ?? error);
    process.exitCode = 1;
  });
}
