const sourceStatusLabels = {
  verified: "已核验真实来源",
  demo: "演示数据",
  pending_review: "待人工复核"
};

const sourceStatusTones = {
  verified: "",
  demo: "amber",
  pending_review: "coral"
};

export function getSourceStatusLabel(status) {
  return sourceStatusLabels[status] ?? "待人工复核";
}

export function getSourceStatusTone(status) {
  return sourceStatusTones[status] ?? "coral";
}
