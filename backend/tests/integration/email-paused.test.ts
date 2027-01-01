import "../setup";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { OAuth2Client } from "google-auth-library";

const cwd = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "tickedai-paused-"));
process.chdir(dir);
Object.assign(process.env, {
  NODE_ENV: "production",
  FRONTEND_URL: "https://tickedai.vercel.app",
  API_URL: "https://tickedai.vercel.app",
  EMAIL_PAUSED: "true",
  SMTP_URL: "",
  MAIL_FROM: "",
  GOOGLE_CLIENT_ID: "test-id",
  GOOGLE_CLIENT_SECRET: "test-secret",
});
const app = require("../../src/app").default;
const { assessmentStore } = require("../../src/storage/assessment.store");
after(() => {
  assessmentStore.close();
  process.chdir(cwd);
  rmSync(dir, { recursive: true, force: true });
});

test("production can pause SMTP without accepting unverified signups", async t => {
  const api = request(app);
  const session = await api.get("/api/auth/session").expect(200);
  assert.equal(session.body.emailPaused, true);
  assert.equal(session.body.google, true);
  const email = "teacher@example.org";
  await api.post("/api/auth/register").send({
    name: "Teacher", email, password: "private teaching account",
  }).expect(503);
  await api.post("/api/auth/forgot").send({ email }).expect(503);
  assert.equal(assessmentStore.db.prepare("SELECT count(*) AS n FROM users").get().n, 0);
  assert.equal(assessmentStore.db.prepare("SELECT count(*) AS n FROM links").get().n, 0);
  const start = await api.get("/api/auth/google").expect(302);
  const state = new URL(start.headers.location).searchParams.get("state");
  t.mock.method(OAuth2Client.prototype, "getToken", async () => ({tokens:{id_token:"test"}}));
  t.mock.method(OAuth2Client.prototype, "verifyIdToken", async () => ({
    getPayload: () => ({sub:"test-sub",email,email_verified:true}),
  }));
  const result = await api.get("/api/auth/google/callback")
    .set("Cookie", start.headers["set-cookie"][0].split(";")[0])
    .query({state,code:"test"}).expect(302);
  assert.equal(result.headers.location, "https://tickedai.vercel.app/#dashboard");
  await api.get("/api/assessment")
    .set("Cookie", result.headers["set-cookie"].at(-1)!.split(";")[0]).expect(200);
});
