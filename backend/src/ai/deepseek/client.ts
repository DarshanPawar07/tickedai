import OpenAI from "openai";
import { deepSeekConfig } from "./config";

export const deepseek = new OpenAI({
  timeout: 120000,
  maxRetries: 1,
  apiKey: deepSeekConfig.apiKey,
  baseURL: deepSeekConfig.baseURL,
});

export const DEEPSEEK_VISION_MODEL =
  deepSeekConfig.model;