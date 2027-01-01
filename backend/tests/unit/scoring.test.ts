import "../setup";
import test from "node:test";
import assert from "node:assert/strict";
import { buildEvaluationSummary } from "../../src/services/summary";
import { gemini } from "../../src/ai/client";
import { extractQuestionsFromPage } from "../../src/ai/question-extractor";
import type { Question } from "../../src/types/question";
import type { EvaluationResult } from "../../src/types/evaluation";

function question(number: string, maxMarks: number): Question {
  return {
    id: number,
    number,
    maxMarks,
    text: "Define the following:",
    order: 0,
    isSubPart: true,
    page: 1,
    alternativeGroup: "1:1:2",
    bbox: { x: 10, y: 10, width: 150, height: 20 },
  };
}

function grade(questionId: string, score: number): EvaluationResult {
  return {
    questionId,
    score,
    answerId: questionId,
    maxMarks: 6,
    id: questionId,
    assessmentId: "test",
    questionNumber: questionId,
    percentage: 100,
    evaluation: "ok",
    strengths: [],
    weaknesses: [],
    confidence: 1,
    createdAt: "test",
  };
}

test("alternative questions count one entire branch, even with different subpart counts", () => {
  const questions = [
    question("1(a)", 6),
    question("1(b)", 6),
    question("1(c)", 6),
    question("2(a)", 9),
    question("2(b)", 9),
  ];
  const summary = buildEvaluationSummary({ questions }, [
    grade("1(a)", 5),
    grade("1(b)", 6),
    grade("2(a)", 8),
  ]);
  assert.equal(summary.totalMarks, 18);
  assert.equal(summary.obtainedMarks, 11);
  assert.deepEqual(summary.excludedQuestionIds, ["2(a)", "2(b)"]);
  assert.match(summary.choiceNotes[0], /provisionally/);
  const blank = buildEvaluationSummary({ questions }, []);
  assert.equal(blank.totalMarks, 18);
  const zero = buildEvaluationSummary({ questions }, [grade("2(a)", 0)]);
  assert.equal(zero.evaluatedQuestions, 1);
  assert.equal(zero.totalQuestions, 2);
});

test("unequal alternatives are flagged for review", () => {
  const result = buildEvaluationSummary(
    { questions: [question("1", 6), question("2", 9)] },
    [],
  );
  assert.match(result.choiceNotes[0], /unequal/);
  assert.deepEqual(result.excludedQuestionIds, []);
});

test("missing list triggers a second reading and null parent labels are accepted", async (t) => {
  let calls = 0;
  t.mock.method(gemini.models, "generateContent", async () => {
    const text = ++calls === 1 ? "Explain:" : "Explain: i) X ii) Y";
    return {
      text: JSON.stringify({
        questions: [{ ...question("1", 6), parentNumber: null, text }],
      }),
    };
  });
  const [item] = await extractQuestionsFromPage({
    imagePath: __filename,
    pageNumber: 1,
    imageHeight: 500,
    imageWidth: 500,
  });
  assert.equal(calls, 2);
  assert.equal(item.text, "Explain: i) X ii) Y");
});
