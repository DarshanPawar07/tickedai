import "../setup";
import test from "node:test";
import assert from "node:assert/strict";
import { gemini } from "../../src/ai/client";
import { mapAnswersToQuestions } from "../../src/ai/answer-mapper";
import { normalizeQuestionReference as normalize } from "../../src/utils/question-reference";
test("label variants including numeric subparts", () => {
  assert.equal(normalize("Question 01 (A)"), normalize("Q.01-a"));
  assert.notEqual(normalize("1(2)"), normalize("12"));
});
test("repeated section numbers cannot silently resolve to the last question", async (t) => {
  t.mock.method(gemini.models, "generateContent", async () => ({
    text: JSON.stringify({
      mappings: [{ questionNumber: "1", answerId: "a", status: "matched" }],
    }),
  }));
  const result = await mapAnswersToQuestions({
    questions: ["first", "second"].map((id, order) => ({
      id,
      order,
      number: "1",
      page: 1,
      text: id,
      isSubPart: false,
      bbox: { x: 0, y: 0, width: 10, height: 10 },
    })),
    answers: [{ id: "a", text: "example", order: 0, regions: [] }],
  });
  assert.equal(result.mappings.filter((m) => m.status === "matched").length, 0);
  assert.equal(
    result.mappings.filter((m) => m.status === "unanswered").length,
    2,
  );
});

test("conflicting canonical ID and number require teacher review", async (t) => {
  t.mock.method(gemini.models, "generateContent", async () => ({
    text: JSON.stringify({
      mappings: [
        {
          questionId: "q1",
          questionNumber: "2",
          answerId: "a",
          status: "matched",
        },
      ],
    }),
  }));
  const { mappings } = await mapAnswersToQuestions({
    questions: [
      {
        id: "q1",
        number: "1",
        text: "Question",
        order: 0,
        page: 1,
        isSubPart: false,
        bbox: { x: 0, y: 0, width: 10, height: 10 },
      },
    ],
    answers: [{ id: "a", text: "example", order: 0, regions: [] }],
  });
  assert.equal(mappings[0].status, "ambiguous");
});
