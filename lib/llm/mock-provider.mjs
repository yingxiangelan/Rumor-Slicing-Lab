import { buildMockPromptInput, createMockSlice } from "../../src/services/mock-llm.js";

export async function runMockSliceProvider(caseItem) {
  const prompt = buildMockPromptInput(caseItem);
  const parsedResult = createMockSlice(caseItem);

  return {
    provider: "mock",
    model: "mock",
    prompt,
    rawModelOutput: JSON.stringify(parsedResult, null, 2),
    parsedResult
  };
}
