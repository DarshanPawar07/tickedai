import { GoogleGenAI } from "@google/genai";

import { aiConfig } from "./config";

export const gemini = new GoogleGenAI({
  httpOptions: { timeout: 60000, retryOptions: { attempts: 1 } },
  apiKey: aiConfig.geminiApiKey,
});

export const GEMINI_MODEL = aiConfig.model;

export const GEMINI_FALLBACK_MODEL =
  process.env.GEMINI_FALLBACK_MODEL ??
  "gemini-3.5-flash";