import type { Assessment } from "../types/assessment";
import type { EvaluationResult } from "../types/evaluation";
import type { Question } from "../types/question";

const round = (value: number) => Number(value.toFixed(2));

export function buildEvaluationSummary(
  assessment: Pick<Assessment, "questions">,
  evaluations: EvaluationResult[],
) {
  const results = new Map(evaluations.map((e) => [e.questionId, e]));
  const groups = new Map<string, Map<string, Question[]>>();
  const excludedQuestionIds: string[] = [];
  const choiceNotes: string[] = [];
  for (const q of assessment.questions) {
    if (!q.maxMarks || q.maxMarks <= 0 || !Number.isFinite(q.maxMarks))
      throw new Error("Invalid maximum marks.");
    if (!q.alternativeGroup) continue;
    const root = q.number.match(/^\d+/)?.[0];
    if (!root) continue;
    const group =
      groups.get(q.alternativeGroup) ?? new Map<string, Question[]>();
    group.set(root, [...(group.get(root) ?? []), q]);
    groups.set(q.alternativeGroup, group);
  }

  const max = (items: Question[]) =>
    round(items.reduce((sum, q) => sum + q.maxMarks!, 0));
  const points = (items: Question[]) =>
    round(items.reduce((sum, q) => sum + (results.get(q.id)?.score ?? 0), 0));
  const attempted = (items: Question[]) =>
    items.filter((q) => results.get(q.id)?.answerId).length;

  for (const group of groups.values()) {
    const options = [...group.entries()];
    if (options.length !== 2 || max(options[0][1]) !== max(options[1][1])) {
      choiceNotes.push(
        "Check the unequal or incomplete alternatives for Q" +
          [...group.keys()].join(" and Q") +
          ". Both are included.",
      );
      continue;
    }
    // Choose one complete branch, never the best individual subparts from both.
    options.sort(
      ([, a], [, b]) => points(b) - points(a) || attempted(b) - attempted(a),
    );
    const [[chosen, included], [other, omitted]] = options;
    excludedQuestionIds.push(...omitted.map((q) => q.id));
    const note = attempted(omitted)
      ? "Both attempted. The higher score counts provisionally. Check the marking rules."
      : attempted(included)
        ? "Only the attempted option counts."
        : "Neither attempted. The first option counts once.";
    choiceNotes.push(
      "Q" + chosen + " counts instead of Q" + other + ". " + note,
    );
  }
  const excluded = new Set(excludedQuestionIds);
  const counted = assessment.questions.filter((q) => !excluded.has(q.id));
  const totalMarks = max(counted);
  const obtainedMarks = points(counted);
  return {
    totalQuestions: counted.length,
    evaluatedQuestions: attempted(counted),
    unansweredQuestions: counted.filter(
      (q) => results.has(q.id) && !results.get(q.id)?.answerId,
    ).length,
    totalMarks,
    obtainedMarks,
    percentage: totalMarks ? round((100 * obtainedMarks) / totalMarks) : 0,
    choiceNotes,
    excludedQuestionIds,
  };
}
