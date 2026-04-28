const categoryLabels = {
  health: "健康伪科学",
  food_safety: "食品安全",
  disaster_prevention: "防灾避险",
  science: "科学常识",
  consumer_scam: "消费骗局",
  other: "其他"
};

export function getCategoryLabel(category) {
  return categoryLabels[category] ?? category;
}
