import "dotenv/config";
import express from "express";
import app from "./app";
import { assessmentStore } from "./storage/assessment.store";

if (process.env.NODE_ENV === "production") {
  if (!process.env.GROQ_API_KEY) throw new Error("Missing GROQ_API_KEY");
  app.use(express.static(process.env.STATIC_DIR || "public"));
}
const PORT = Number(process.env.PORT) || 5000;

app.listen(PORT, process.env.HOST || "127.0.0.1", () => {
  assessmentStore.recoverInterruptedJobs();
  console.log(`Backend server running on port ${PORT}`);
});

app.get("/", (req, res) => {
  res.status(200).send("tickedai is running");
});
