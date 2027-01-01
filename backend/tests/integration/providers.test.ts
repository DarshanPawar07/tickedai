import "../setup";
import test from "node:test";
import assert from "node:assert/strict";
import { OAuth2Client } from "google-auth-library";
import request from "supertest";

Object.assign(process.env, {
  GOOGLE_CLIENT_ID: "test-client",
  GOOGLE_CLIENT_SECRET: "test-secret",
  SMTP_URL: "smtp://127.0.0.1:1",
  MAIL_FROM: "test@example.org",
});
const app = require("../../src/app").default;
const { mail } = require("../../src/auth");

test("SMTP mode requires activation before password login", async (t) => {
  const agent = request.agent(app);
  const email = "new@example.org";
  let code = "";
  t.mock.method(
    mail,
    "send",
    async (to: string, purpose: string, url: string) => {
      assert.equal(to, email);
      assert.equal(purpose, "activate");
      code = url.split("/").at(-1)!;
    },
  );
  await agent
    .post("/api/auth/register")
    .send({ name: "New teacher", email })
    .expect(200);
  await agent.get("/api/assessment").expect(401);
  assert.equal(code.length, 64);
  const password = "new account password";
  await agent.post("/api/auth/reset").send({ password, code }).expect(200);
  await agent.post("/api/auth/login").send({ password, email }).expect(200);
});

test("Google OAuth checks state and verified identity before opening a session", async (t) => {
  const agent = request.agent(app);
  const start = async () => {
    const redirect = await agent.get("/api/auth/google").expect(302);
    const url = new URL(redirect.headers.location);
    assert.equal(url.hostname, "accounts.google.com");
    return url.searchParams.get("state")!;
  };
  const callback = (state: string) =>
    agent
      .get("/api/auth/google/callback")
      .query({ state, code: "test-code" })
      .expect(302);
  const exchange = t.mock.method(
    OAuth2Client.prototype,
    "getToken",
    async () => ({ tokens: { id_token: "mock-token" } }),
  );
  let verified = false;
  t.mock.method(OAuth2Client.prototype, "verifyIdToken", async () => ({
    getPayload: () => ({
      sub: "google-subject",
      email: "google@example.org",
      email_verified: verified,
      name: "Google Teacher",
    }),
  }));
  await start();
  await callback("wrong");
  assert.equal(exchange.mock.callCount(), 0);
  await callback(await start());
  await agent.get("/api/assessment").expect(401);
  verified = true;
  const state = await start();
  const result = await callback(state);
  assert.match(result.headers.location, /#dashboard$/);
  assert.equal(
    (await agent.get("/api/auth/session")).body.user.email,
    "google@example.org",
  );
  await agent.post("/api/auth/logout").expect(200);
  await callback(state);
  await agent.get("/api/assessment").expect(401);
});
