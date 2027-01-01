import "../setup";
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/app";
import { mail } from "../../src/auth";
import { assessmentStore } from "../../src/storage/assessment.store";

const identity = {
  email: "teacher@example.org",
  name: "Teacher",
  password: "student work stays private",
};

test("registration, private profile, wrong password, logout and session expiry", async () => {
  const agent = request.agent(app);
  await request(app).post("/api/assessment").expect(401);
  await request(app)
    .post("/api/auth/register")
    .send({ ...identity, password: "short" })
    .expect(400);
  const signup = await agent
    .post("/api/auth/register")
    .send(identity)
    .expect(200);
  assert.match(String(signup.headers["set-cookie"]), /HttpOnly.*SameSite=Lax/);
  await agent
    .post("/api/auth/profile")
    .send({ name: "Teacher One" })
    .expect(200);
  const user = (await agent.get("/api/auth/session")).body.user;
  assert.equal(user.name, "Teacher One");
  assert.equal(user.password, undefined);
  await agent.post("/api/auth/logout").expect(200);
  await agent.get("/api/assessment").expect(401);
  await agent
    .post("/api/auth/login")
    .send({ ...identity, password: "wrong" })
    .expect(401);
  await agent
    .post("/api/auth/login")
    .send({ ...identity, email: identity.email.toUpperCase() })
    .expect(200);
  assessmentStore.db.exec("UPDATE sessions SET expires=0");
  await agent.get("/api/assessment").expect(401);
});

test("reset links expire, are single-use and revoke all sessions", async (t) => {
  const teacher = { ...identity, email: "reset@example.org" };
  const agent = request.agent(app),
    second = request.agent(app);
  await agent.post("/api/auth/register").send(teacher).expect(200);
  await second.post("/api/auth/login").send(teacher).expect(200);
  let code = "";
  t.mock.method(
    mail,
    "send",
    async (_to: string, _purpose: string, url: string) => {
      code = url.split("/").at(-1)!;
    },
  );
  const forgot = (email: string) =>
    request(app).post("/api/auth/forgot").send({ email }).expect(200);
  const unknown = await forgot("unknown@example.org");
  assert.equal(code, "");
  assert.deepEqual((await forgot(teacher.email)).body, unknown.body);
  const password = "new passphrase for teacher";
  const reset = () =>
    request(app).post("/api/auth/reset").send({ code, password });
  assessmentStore.db.exec("UPDATE links SET expires=0");
  await reset().expect(400);
  await forgot(teacher.email);
  await reset().expect(200);
  await reset().expect(400);
  await agent.get("/api/assessment").expect(401);
  await second.get("/api/assessment").expect(401);
  await agent.post("/api/auth/login").send(teacher).expect(401);
  await agent
    .post("/api/auth/login")
    .send({ ...teacher, password })
    .expect(200);
});
