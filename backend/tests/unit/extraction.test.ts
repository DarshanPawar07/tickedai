import "../setup";
import test from "node:test";
import assert from "node:assert/strict";
import { aggregateLogicalAnswers } from "../../src/services/extraction.service";
import type { Answer } from "../../src/types/answer";
const block = (
  page: number,
  order: number,
  label?: string,
  continuationOf?: string,
): Answer => ({
  id: page + "-" + order,
  order,
  text: "page " + page,
  explicitQuestionNumber: label,
  continuationOf,
  regions: [{ page, bbox: { x: 0, y: 10, width: 50, height: 30 } }],
});
test("explicit continuation beats adjacency and preserves all regions", () => {
  const result = aggregateLogicalAnswers([
    block(1, 0, "1"),
    block(1, 1, "Q.2(a)"),
    block(2, 0, undefined, "2-A"),
  ]);
  assert.deepEqual(
    result.map((a) => a.regions.length),
    [1, 2],
  );
  assert.deepEqual(aggregateLogicalAnswers(result), result);
});
test("unlabelled blocks stay independent", () => {
  assert.equal(
    aggregateLogicalAnswers([block(1, 0, "1"), block(2, 0)]).length,
    2,
  );
});

import { deepseek } from "../../src/ai/deepseek/client";
import { extractAnswersFromPages } from "../../src/ai/deepseek/answer-extractor";

test("vision response must cover every requested page exactly once", async (t) => {
  const page = {
    imagePath: __filename,
    pageNumber: 1,
    imageWidth: 400,
    imageHeight: 200,
  };
  const options = {
    pages: [page, { ...page, pageNumber: 2 }],
    validQuestionNumbers: ["1(a)"],
  };
  const pages = [{ page: 1, answers: [] }];
  t.mock.method(deepseek.chat.completions, "create", async () => ({
    choices: [{ message: { content: JSON.stringify({ pages }) } }],
  }));
  await assert.rejects(extractAnswersFromPages(options), /omitted/);
  pages.push({ page: 1, answers: [] });
  await assert.rejects(extractAnswersFromPages(options), /duplicate/);
  pages[1].page = 2;
  assert.deepEqual(await extractAnswersFromPages(options), []);
});

test("one combined numeric block becomes two out-of-order responses", () => {
  const merged = { ...block(1, 0), text: "2) 23\n1) 12" };
  const questions = ["1", "2", "3"].map((number, order) => ({
    id: number,
    number,
    order,
    text: "Calculate",
    page: 1,
    isSubPart: false,
    bbox: { x: 0, y: 0, width: 40, height: 30 },
    maxMarks: 2,
  }));
  const answers = aggregateLogicalAnswers([merged], questions);
  assert.deepEqual(
    answers.map((a) => [a.explicitQuestionNumber, a.text]),
    [
      ["2", "23"],
      ["1", "12"],
    ],
  );
  for (const text of ["1) 12\n1) 23", "1) 2\n4) 3", "1) define\n2) explain"])
    assert.equal(
      aggregateLogicalAnswers([{ ...merged, text }], questions).length,
      1,
    );
});
