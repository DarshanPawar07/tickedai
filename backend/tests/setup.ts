Object.assign(process.env, {
  EMAIL_PAUSED: "false",
  NODE_ENV: "test", SMTP_URL:"", GOOGLE_CLIENT_ID:"", GOOGLE_CLIENT_SECRET:"", FRONTEND_URL:"http://localhost:3000", GEMINI_API_KEY: "test", GROQ_API_KEY: "test", DEEPSEEK_API_KEY: "test",
});
globalThis.fetch = async () => { throw new Error("Network disabled for test"); };
