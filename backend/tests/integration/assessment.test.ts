import "../setup";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, degrees } from "pdf-lib";
import request from "supertest";
import { setTimeout as delay } from "node:timers/promises";

const cwd = process.cwd();
const sandbox = mkdtempSync(join(tmpdir(), "tickedai-"));
process.chdir(sandbox);
const app = require("../../src/app").default;
const {
  AssessmentStore,
  assessmentStore,
} = require("../../src/storage/assessment.store");
const api = request.agent(app);
before(async () => {
  await api
    .post("/api/auth/register")
    .send({
      name: "Teacher",
      email: "test@example.org",
      password: "correct horse password",
    })
    .expect(200);
});
after(() => {
  assessmentStore.close();
  process.chdir(cwd);
  rmSync(sandbox, { recursive: true, force: true });
});

async function pdf(count: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < count; i++) {
    const page = doc.addPage([144, 216]);
    page.drawText("Sample " + i, { x: 10, y: 90, size: 12 });
    if (i % 2) page.setRotation(degrees(90));
  }
  return Buffer.from(await doc.save());
}

test("reject uploads from an unconfigured browser origin", async () => {
  await api
    .post("/api/assessment")
    .set("Origin", "https://example.invalid")
    .expect(403);
});

test("missing and malformed files leave no originals or rendered pages", async () => {
  await api
    .post("/api/assessment")
    .attach("answerSheet", await pdf(1), "a.pdf")
    .expect(400);
  await api
    .post("/api/assessment")
    .attach("questionPaper", await pdf(1), "q.pdf")
    .attach("answerSheet", Buffer.from("invalid"), "a.pdf")
    .expect(400);
  for (const folder of ["questions", "answers", "processed"]) {
    assert.deepEqual(readdirSync("uploads/" + folder), []);
  }
  await api.get("/api/assessment/unknown/process-status").expect(404);
});

test("rotated pages, failed worker, overlapping retries and grading through HTTP", async (t) => {
  const response = await api
    .post("/api/assessment")
    .attach("questionPaper", await pdf(1), "q.pdf")
    .attach("answerSheet", await pdf(3), "a.pdf")
    .expect(201);
  const { id, answerSheet } = response.body.assessment;
  assert.deepEqual(
    answerSheet.pages.map((p: any) => [p.width, p.height]),
    [
      [300, 450],
      [450, 300],
      [300, 450],
    ],
  );
  assert.ok(!response.text.includes("imagePath"));
  const base = "/api/assessment/" + id;
  await request(app).get(base).expect(401);
  const other = request.agent(app);
  await other
    .post("/api/auth/register")
    .send({
      name: "Other",
      email: "second@example.org",
      password: "another teacher password",
    })
    .expect(200);
  assert.equal((await other.get("/api/assessment")).body.assessments.length, 0);
  assert.equal((await api.get("/api/assessment")).body.assessments[0].id, id);
  await other.get(base).expect(404);
  await other.delete(base).expect(404);
  await other.get(base + "/process-status").expect(404);
  await other.post(base + "/process").expect(404);
  await other.post("/api/extraction/questions/" + id).expect(404);
  await other.post("/api/extraction/mapping/" + id).expect(404);
  await other.get("/api/evaluation/" + id + "/result").expect(404);
  await other.post("/api/evaluation/" + id + "/q").expect(404);
  const bbox = { x: 10, y: 10, width: 50, height: 50 };
  let calls = 0;
  t.mock.method(
    require("../../src/ai/question-extractor"),
    "extractQuestionsFromPage",
    async () => {
      if (++calls === 1) throw new Error("provider offline");
      return [
        {
          id: "q",
          number: "1(a)",
          text: "Explain",
          page: 1,
          bbox,
          order: 0,
          isSubPart: true,
          maxMarks: 5,
        },
      ];
    },
  );
  const batches: number[][] = [];
  t.mock.method(
    require("../../src/ai/deepseek/answer-extractor"),
    "extractAnswersFromPages",
    async ({ pages }: any) => {
      batches.push(pages.map((p: any) => p.pageNumber));
      return pages.map(({ pageNumber: page }: any) => ({
        id: "a" + page,
        text: "part " + page,
        order: 0,
        explicitQuestionNumber: "1a",
        regions: [{ page, bbox }],
      }));
    },
  );
  t.mock.method(
    require("../../src/ai/answer-mapper"),
    "mapAnswersToQuestions",
    async ({ answers }: any) => ({
      mappings: [
        {
          questionId: "q",
          answerId: answers[0].id,
          status: "matched",
          confidence: 1,
        },
        { questionId: "q", answerId: null, status: "ambiguous" },
      ],
    }),
  );
  let score = 4;
  t.mock.method(
    require("../../src/ai/groq/evaluator"),
    "evaluateAnswer",
    async () => ({
      score,
      confidence: 1,
      evaluation: "Good",
      strengths: [],
      weaknesses: [],
    }),
  );
  await api.post(base + "/process").expect(202);
  assert.equal(
    (await api.get(base + "/process-status")).body.status.status,
    "failed",
  );
  await api.post("/api/extraction/questions/" + id).expect(200);
  const range = "/api/extraction/answers/" + id + "/pages?startPage=1&endPage=";
  await api.post(range + "1").expect(200);
  await api.post(range + "2").expect(200);
  await api.post(base + "/process").expect(202);
  for (
    let i = 0;
    i < 50 && assessmentStore.getById(id).status !== "completed";
    i++
  )
    await delay(20);
  assert.equal(assessmentStore.getById(id).status, "completed");
  assert.deepEqual(batches, [[1], [2], [3]]);
  const {
    body: { result },
  } = await api.get("/api/evaluation/" + id + "/result").expect(200);
  assert.equal(result.summary.obtainedMarks, 4);
  assert.equal(result.questions[0].answerText, "part 1\n\npart 2\n\npart 3");
  await api.post(base + "/process").expect(200);
  score = 2;
  await api.post("/api/evaluation/" + id + "/q").expect(200);
  const regraded = await api
    .get("/api/evaluation/" + id + "/result")
    .expect(200);
  assert.equal(regraded.body.result.summary.obtainedMarks, 2);
  assert.deepEqual(regraded.body.result.reviewAnswers, []);
  const db = new AssessmentStore("restart.sqlite");
  db.create({ ...assessmentStore.getById(id), status: "evaluating" });
  db.close();
  const reopened = new AssessmentStore("restart.sqlite");
  assert.equal(reopened.getById(id).status, "evaluating");
  reopened.recoverInterruptedJobs();
  assert.equal(reopened.getById(id).status, "failed");
  assert.equal(reopened.getById(id).evaluations.length, 1);
  reopened.close();
  await api.delete(base).expect(200);
  await api.get(base).expect(404);
  for (const directory of ["questions", "answers", "processed"])
    assert.deepEqual(readdirSync("uploads/" + directory), []);
});
