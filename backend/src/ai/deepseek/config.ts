import dotenv from "dotenv";

dotenv.config();

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;

if (!DEEPSEEK_API_KEY) {
  throw new Error(
    "DEEPSEEK_API_KEY is missing. Add it to backend/.env."
  );
}

export const deepSeekConfig = {
  apiKey: DEEPSEEK_API_KEY,

  baseURL:
    process.env.DEEPSEEK_BASE_URL ??
    "https://api.deepseek.com",

  model:
    process.env.DEEPSEEK_VISION_MODEL ??
    "deepseek-v4-flash-vision-exp",
};