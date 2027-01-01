// Accept common handwritten variants without conflating 1(2) and 12.
export function normalizeQuestionReference(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const label = value.trim().toLowerCase().replace(/^(?:question|q)\s*\.?\s*(?=\d)/, "");
  return label.replace(/\((\d+)\)/g, ".$1").replace(/[\s()]/g, "")
    .replace(/[.-](?=[a-z])/g, "").replace(/[.:-]$/, "") || undefined;
}
