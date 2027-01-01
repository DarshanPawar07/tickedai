import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { Assessment } from "../types/assessment";

export class AssessmentStore {
  readonly db: DatabaseSync;

  constructor(filename: string) {
    this.db = new DatabaseSync(filename);
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS assessments (id TEXT PRIMARY KEY, data TEXT NOT NULL)",
    );
    this.db.exec(
      "CREATE INDEX IF NOT EXISTS assessments_owner ON assessments(json_extract(data,'$.ownerId'))",
    );
  }

  owns(id: string, owner: string) {
    return !!this.db
      .prepare(
        "SELECT 1 FROM assessments WHERE id=? AND json_extract(data,'$.ownerId')=?",
      )
      .get(id, owner);
  }

  list(owner: string) {
    return this.db
      .prepare(
        `SELECT id, json_extract(data,'$.questionPaper.originalName') AS title,
      json_extract(data,'$.answerSheet.originalName') AS student,
      json_extract(data,'$.createdAt') AS createdAt, json_extract(data,'$.status') AS status,
      json_extract(data,'$.evaluationSummary.percentage') AS percentage,
      json_array_length(data,'$.questions') AS questions
      FROM assessments WHERE json_extract(data,'$.ownerId')=? ORDER BY createdAt DESC`,
      )
      .all(owner);
  }

  // Only the worker that successfully bound the API port may recover jobs.
  recoverInterruptedJobs() {
    const interrupted = this.db
      .prepare(
        "SELECT id FROM assessments WHERE json_extract(data, '$.status') NOT IN ('created','completed','failed','rate_limited')",
      )
      .all();
    for (const row of interrupted) {
      this.update(String(row.id), {
        status: "failed",
        progress: {
          currentStep: "failed",
          progress: 0,
          message: "Processing interrupted. Resume to continue.",
        },
      });
    }
  }

  create(assessment: Assessment) {
    this.db
      .prepare("INSERT INTO assessments VALUES (?, ?)")
      .run(assessment.id, JSON.stringify(assessment));
    return assessment;
  }

  getById(id: string): Assessment | undefined {
    const row = this.db
      .prepare("SELECT data FROM assessments WHERE id = ?")
      .get(id);
    return row && JSON.parse(String(row.data));
  }

  update(id: string, changes: Partial<Assessment>): Assessment | undefined {
    const current = this.getById(id);
    if (!current) return undefined;
    const updated = {
      ...current,
      ...changes,
      id,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .prepare("UPDATE assessments SET data = ? WHERE id = ?")
      .run(JSON.stringify(updated), id);
    return updated;
  }

  delete(id: string) {
    return (
      this.db.prepare("DELETE FROM assessments WHERE id = ?").run(id)
        .changes === 1
    );
  }

  close() {
    this.db.close();
  }
}

mkdirSync("uploads", { recursive: true });
export const assessmentStore = new AssessmentStore(
  process.env.NODE_ENV === "test" ? ":memory:" : "uploads/tickedai.sqlite",
);
