import { Router, RequestHandler, Response } from "express";
import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { writeFile } from "node:fs/promises";
import { OAuth2Client } from "google-auth-library";
import nodemailer from "nodemailer";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { assessmentStore } from "./storage/assessment.store";

const db = assessmentStore.db;
db.exec(`
  CREATE TABLE IF NOT EXISTS users(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
    password TEXT, google TEXT UNIQUE, verified INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions(
    hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS user_sessions ON sessions(user);
  CREATE TABLE IF NOT EXISTS links(
    hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id), purpose TEXT NOT NULL, expires INTEGER NOT NULL
  );
`);
const prod = process.env.NODE_ENV === "production";
const origin = (process.env.FRONTEND_URL || "http://localhost:3000")
  .split(",")[0]
  .trim();
const api = process.env.API_URL || (prod ? origin : "http://localhost:5000");
const emailPaused = process.env.EMAIL_PAUSED === "true";
const smtp = emailPaused ? undefined : process.env.SMTP_URL;
if (
  Boolean(process.env.GOOGLE_CLIENT_ID) !==
  Boolean(process.env.GOOGLE_CLIENT_SECRET)
)
  throw new Error("Supply both Google OAuth credentials.");
const google =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? new OAuth2Client(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET,
        api + "/api/auth/google/callback",
      )
    : null;
if (
  prod &&
  (!origin.startsWith("https://") ||
    !api.startsWith("https://") ||
    (!emailPaused && (!smtp || !process.env.MAIL_FROM)))
) {
  throw new Error(
    "Configure HTTPS FRONTEND_URL, SMTP_URL and MAIL_FROM for production.",
  );
}
if (prod && (origin !== new URL(origin).origin || api !== origin))
  throw new Error(
    "Production requires matching FRONTEND_URL and API_URL origins without a trailing slash.",
  );
const transport = smtp ? nodemailer.createTransport(smtp) : null;
const cookie = prod ? "__Host-tickedai" : "tickedai";
const options = {
  httpOnly: true,
  secure: prod,
  sameSite: "lax" as const,
  path: "/",
};
const token = () => randomBytes(32).toString("hex");
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const address = z.string().trim().toLowerCase().email().max(254);
const password = z.string().min(12).max(128);
const name = z.string().trim().min(1).max(70);
const userByEmail = (email: string) =>
  db.prepare("SELECT * FROM users WHERE email=?").get(email);
const fail = (res: Response, message: string, status = 400) => {
  res.status(status).json({ message });
};

async function derive(value: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      value,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, out) => (err ? reject(err) : resolve(out)),
    ),
  );
}
async function encode(value: string) {
  const salt = token();
  return salt + ":" + (await derive(value, salt)).toString("hex");
}
async function matches(value: string, stored: string | null) {
  const [salt, hash] = (stored || token() + ":" + "0".repeat(128)).split(":");
  return (
    timingSafeEqual(await derive(value, salt), Buffer.from(hash, "hex")) &&
    !!stored
  );
}

function signIn(res: Response, id: string) {
  const key = token(),
    ttl = 7 * 86400000;
  db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
  db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(
    digest(key),
    id,
    Date.now() + ttl,
  );
  res.cookie(cookie, key, { ...options, maxAge: ttl });
}
const current: RequestHandler = (req, res, next) => {
  const hash = digest(req.cookies[cookie] || "");
  res.locals.user = db
    .prepare(
      `SELECT u.id,u.email,u.name, u.password IS NOT NULL AS hasPassword
    FROM users u JOIN sessions s ON s.user=u.id WHERE s.hash=? AND s.expires>?`,
    )
    .get(hash, Date.now());
  next();
};
export const requireUser: RequestHandler[] = [
  current,
  (_req, res, next) => {
    if (!res.locals.user) return fail(res, "Sign in to continue.", 401);
    next();
  },
];
export const owned: RequestHandler = (req, res, next) => {
  if (
    !assessmentStore.owns(String(req.params.assessmentId), res.locals.user.id)
  )
    return fail(res, "Assessment not found.", 404);
  next();
};

export const mail = {
  async send(to: string, purpose: string, url: string) {
    const subject =
      purpose === "activate"
        ? "Finish setting up tickedai"
        : "Reset your tickedai password";
    if (transport) {
      await transport.sendMail({
        from: process.env.MAIL_FROM,
        to,
        subject,
        text:
          subject +
          "\n\n" +
          url +
          "\n\nThis link expires in 20 minutes. Ignore this email if you didn't request it.",
      });
    } else if (!prod) {
      await writeFile("uploads/local-mail.txt", subject + "\n" + url, {
        mode: 0o600,
      });
    }
  },
};
async function sendLink(id: string, email: string, purpose: string) {
  const code = token();
  db.prepare("DELETE FROM links WHERE expires<=?").run(Date.now());
  db.prepare("INSERT INTO links VALUES (?,?,?,?)").run(
    digest(code),
    id,
    purpose,
    Date.now() + 1200000,
  );
  try {
    await mail.send(email, purpose, origin + "/#" + purpose + "/" + code);
  } catch {
    db.prepare("DELETE FROM links WHERE hash=?").run(digest(code));
    console.error(
      "Account email delivery failed. Check the SMTP configuration.",
    );
  }
}

export const auth = Router();
auth.get("/session", current, (_req, res) => {
  res.json({
    user: res.locals.user || null,
    google: !!google,
    verify: !!transport,
    emailPaused,
  });
});
auth.post("/logout", (req, res) => {
  db.prepare("DELETE FROM sessions WHERE hash=?").run(
    digest(req.cookies[cookie] || ""),
  );
  res.clearCookie(cookie, options).json({ success: true });
});
auth.use(
  rateLimit({
    windowMs: 900000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many attempts. Try again in 15 minutes." },
  }),
);

auth.post("/register", async (req, res) => {
  // Never fall through to the development-only auto-verified signup.
  if (emailPaused)
    return fail(res, "Email registration is temporarily paused.", 503);
  const input = z
    .object({
      email: address,
      name,
      password: transport ? z.string().optional() : password,
    })
    .safeParse(req.body);
  if (!input.success)
    return fail(
      res,
      "Enter a valid name, email and password of 12–128 characters.",
    );
  const { email, name: display, password: secret } = input.data;
  const id = randomUUID();
  if (transport) {
    db.prepare("INSERT OR IGNORE INTO users(id,name,email) VALUES (?,?,?)").run(
      id,
      display,
      email,
    );
    const user = userByEmail(email)!;
    if (!user.verified) void sendLink(String(user.id), email, "activate");
    res.json({ sent: true });
    return;
  }
  const hash = await encode(secret!);
  const added = db
    .prepare(
      "INSERT OR IGNORE INTO users(id,name,email,password,verified) VALUES (?,?,?,?,1)",
    )
    .run(id, display, email, hash);
  if (!added.changes)
    return fail(
      res,
      "Account already exists. Sign in or reset your password.",
      409,
    );
  signIn(res, id);
  res.json({ success: true });
});

auth.post("/login", async (req, res) => {
  const input = z
    .object({ email: address, password: z.string().min(1).max(128) })
    .safeParse(req.body);
  if (!input.success) return fail(res, "Enter your email and password.");
  const user = userByEmail(input.data.email);
  const valid = await matches(
    input.data.password,
    user?.password as string | null,
  );
  if (
    !valid ||
    !user?.verified ||
    userByEmail(input.data.email)?.password !== user.password
  )
    return fail(res, "Email or password is incorrect.", 401);
  signIn(res, String(user.id));
  res.json({ success: true });
});

auth.post("/forgot", (req, res) => {
  if (emailPaused)
    return fail(res, "Password reset emails are temporarily paused.", 503);
  const email = address.safeParse(req.body?.email);
  if (!email.success) return fail(res, "Enter a valid email address.");
  const user = userByEmail(email.data);
  if (user?.verified) void sendLink(String(user.id), email.data, "reset");
  res.json({ sent: true });
});
auth.post("/reset", async (req, res) => {
  const input = z
    .object({ code: z.string().regex(/^[a-f0-9]{64}$/), password })
    .safeParse(req.body);
  if (!input.success)
    return fail(
      res,
      "Check your link and enter a password of 12–128 characters.",
    );
  const hash = digest(input.data.code);
  const invalid = "This link is invalid or expired. Request a new one.";
  if (
    !db
      .prepare("SELECT 1 FROM links WHERE hash=? AND expires>?")
      .get(hash, Date.now())
  )
    return fail(res, invalid);
  const encoded = await encode(input.data.password);
  db.exec("BEGIN IMMEDIATE");
  try {
    const link = db
      .prepare("SELECT user FROM links WHERE hash=? AND expires>?")
      .get(hash, Date.now());
    if (!link) {
      db.exec("ROLLBACK");
      return fail(res, invalid);
    }
    db.prepare("UPDATE users SET password=?,verified=1 WHERE id=?").run(
      encoded,
      link.user,
    );
    db.prepare("DELETE FROM links WHERE user=?").run(link.user);
    db.prepare("DELETE FROM sessions WHERE user=?").run(link.user);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  res.clearCookie(cookie, options).json({ success: true });
});
auth.post("/profile", ...requireUser, (req, res) => {
  const value = name.safeParse(req.body?.name);
  if (!value.success) return fail(res, "Enter your name.");
  db.prepare("UPDATE users SET name=? WHERE id=?").run(
    value.data,
    res.locals.user.id,
  );
  res.json({ success: true });
});

auth.get("/google", (_req, res) => {
  if (!google) return fail(res, "Google sign-in is unavailable.", 503);
  const state = token();
  res.cookie(cookie + "-state", state, { ...options, maxAge: 600000 });
  res.redirect(
    google.generateAuthUrl({
      scope: ["openid", "email", "profile"],
      state,
      prompt: "select_account",
    }),
  );
});
auth.get("/google/callback", async (req, res) => {
  const { state, code } = req.query;
  const expected = req.cookies[cookie + "-state"];
  res.clearCookie(cookie + "-state", options);
  const denied = origin + "/#login/google-error";
  if (!google || !expected || state !== expected || typeof code !== "string")
    return res.redirect(denied);
  try {
    const { tokens } = await google.getToken(code);
    if (!tokens.id_token) return res.redirect(denied);
    const ticket = await google.verifyIdToken({
      idToken: tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const profile = ticket.getPayload();
    if (!profile?.email_verified || !profile.sub) return res.redirect(denied);
    const email = address.parse(profile.email);
    let user = db
      .prepare("SELECT * FROM users WHERE google=?")
      .get(profile.sub);
    if (!user) {
      const existing = userByEmail(email);
      if (existing?.verified)
        return res.redirect(origin + "/#login/password-account");
      const id = existing ? String(existing.id) : randomUUID();
      db.prepare(
        "INSERT INTO users(id,name,email,google,verified) VALUES (?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET google=excluded.google,name=excluded.name,verified=1",
      ).run(id, (profile.name || email).slice(0, 70), email, profile.sub);
      db.prepare("DELETE FROM links WHERE user=?").run(id);
      user = userByEmail(email)!;
    }
    signIn(res, String(user.id));
    res.redirect(origin + "/#dashboard");
  } catch {
    res.redirect(denied);
  }
});
