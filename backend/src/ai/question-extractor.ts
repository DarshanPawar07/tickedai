import fs from "fs/promises";

import {
  gemini,
  GEMINI_MODEL,
  GEMINI_FALLBACK_MODEL,
} from "./client";

import { QUESTION_EXTRACTION_PROMPT } from "./prompts/question-extraction.prompt";

import { Question } from "../types/question";

import { questionExtractionResultSchema } from "../schemas/question.schema";

import { clampBoundingBox } from "../document/coordinate-utils";

interface ExtractQuestionsOptions {
  imagePath: string;
  pageNumber: number;
  imageWidth: number;
  imageHeight: number;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanQuestionText(
  text: string,
  questionNumber: string
): string {
  let cleaned = text.trim();

  const numberParts = questionNumber.match(
    /^(\d+)(?:\(([a-zA-Z0-9]+)\))?(?:\(([a-zA-Z0-9]+)\))?$/
  );

  if (!numberParts) {
    return cleaned;
  }

  const topLevelNumber = numberParts[1];
  const firstPart = numberParts[2];
  const secondPart = numberParts[3];

  const patterns: string[] = [];

  if (firstPart && secondPart) {
    patterns.push(
      `Q${topLevelNumber}\\)\\s*${escapeRegExp(
        firstPart
      )}\\)\\s*${escapeRegExp(secondPart)}\\)`,

      `${topLevelNumber}\\)\\s*${escapeRegExp(
        firstPart
      )}\\)\\s*${escapeRegExp(secondPart)}\\)`,

      `${topLevelNumber}\\s*\\(\\s*${escapeRegExp(
        firstPart
      )}\\s*\\)\\s*\\(\\s*${escapeRegExp(
        secondPart
      )}\\s*\\)`,

      `${topLevelNumber}\\s*${escapeRegExp(
        firstPart
      )}\\s*\\)\\s*${escapeRegExp(
        secondPart
      )}\\s*\\)`
    );
  } else if (firstPart) {
    patterns.push(
      `Q${topLevelNumber}\\)\\s*${escapeRegExp(
        firstPart
      )}\\)`,

      `${topLevelNumber}\\)\\s*${escapeRegExp(
        firstPart
      )}\\)`,

      `${topLevelNumber}\\s*\\(\\s*${escapeRegExp(
        firstPart
      )}\\s*\\)`,

      `${topLevelNumber}\\s*${escapeRegExp(
        firstPart
      )}\\s*\\)`
    );
  } else {
    patterns.push(
      `Q${topLevelNumber}\\)`,

      `${topLevelNumber}\\.`,

      `${topLevelNumber}\\)`
    );
  }

  for (const pattern of patterns) {
    const regex = new RegExp(
      `^\\s*${pattern}\\s*`,
      "i"
    );

    if (regex.test(cleaned)) {
      cleaned = cleaned
        .replace(regex, "")
        .trim();

      break;
    }
  }

  return cleaned;
}

/**
 * Calls Gemini with retry + exponential backoff.
 *
 * Retries transient errors such as:
 * - 503 UNAVAILABLE
 * - 429 RESOURCE_EXHAUSTED
 * - temporary service unavailability
 */
async function generateGeminiQuestionContentWithRetry(
  request: Parameters<
    typeof gemini.models.generateContent
  >[0],
  pageNumber: number,
  model: string,
  maxAttempts = 2
) {
  let lastError: unknown;

  for (
    let attempt = 1;
    attempt <= maxAttempts;
    attempt++
  ) {
    try {
      return await gemini.models.generateContent({
        ...request,
        model,
      });
    } catch (error) {
      lastError = error;

      const message =
        error instanceof Error
          ? error.message
          : String(error);

      const isTransientError =
        message.includes("503") ||
        message.includes("UNAVAILABLE") ||
        message.includes("429") ||
        message.includes("RESOURCE_EXHAUSTED") ||
        message.includes("high demand") ||
        message.includes("temporarily unavailable");

      // Do not retry permanent errors.
      if (
        !isTransientError ||
        attempt === maxAttempts
      ) {
        throw error;
      }

      const delayMs =
        2000 * Math.pow(2, attempt - 1);

      console.warn(
        `[Gemini Question Extraction] ` +
          `Temporary error using ${model} on page ${pageNumber}. ` +
          `Retrying in ${delayMs / 1000}s ` +
          `(attempt ${attempt}/${maxAttempts})...`
      );

      await new Promise((resolve) =>
        setTimeout(resolve, delayMs)
      );
    }
  }

  throw lastError;
}

/**
 * Uses the primary Gemini model first.
 *
 * If the primary model continues to fail with a transient
 * error after all retries, the fallback Gemini model is used.
 */
async function generateGeminiQuestionContent(
  request: Parameters<
    typeof gemini.models.generateContent
  >[0],
  pageNumber: number,
  useFallback: boolean
) {
  if (useFallback) return generateGeminiQuestionContentWithRetry(request, pageNumber, GEMINI_FALLBACK_MODEL);
  try {
    return await generateGeminiQuestionContentWithRetry(
      request,
      pageNumber,
      GEMINI_MODEL
    );
  } catch (primaryError) {
    console.warn(
      `[Gemini Question Extraction] ` +
        `Primary model ${GEMINI_MODEL} failed for page ${pageNumber}. ` +
        `Switching to fallback model ${GEMINI_FALLBACK_MODEL}.`
    );

    try {
      return await generateGeminiQuestionContentWithRetry(
        request,
        pageNumber,
        GEMINI_FALLBACK_MODEL
      );
    } catch (fallbackError) {
      console.error(
        `[Gemini Question Extraction] ` +
          `Fallback model ${GEMINI_FALLBACK_MODEL} also failed ` +
          `for page ${pageNumber}.`
      );

      // Preserve the original primary error if both models fail.
      throw new Error(
        `Gemini question extraction failed for page ${pageNumber}. ` +
          `Primary model: ${GEMINI_MODEL}. ` +
          `Fallback model: ${GEMINI_FALLBACK_MODEL}. ` +
          `Primary error: ${
            primaryError instanceof Error
              ? primaryError.message
              : String(primaryError)
          }. ` +
          `Fallback error: ${
            fallbackError instanceof Error
              ? fallbackError.message
              : String(fallbackError)
          }.`
      );
    }
  }
}

export async function extractQuestionsFromPage(
  options: ExtractQuestionsOptions,
  useFallback = false
): Promise<Question[]> {
  const imageBuffer = await fs.readFile(
    options.imagePath
  );

  const base64Image =
    imageBuffer.toString("base64");

  const prompt = `
${QUESTION_EXTRACTION_PROMPT}

PAGE INFORMATION:

Page number: ${options.pageNumber}

Image width: ${options.imageWidth}

Image height: ${options.imageHeight}

Identify explicit OR choices between whole numbered questions visible on THIS page.
Return alternativePairs as pairs of top-level number strings without Q or subparts.
For example, if Q5 OR Q6 and Q7 OR Q8 are printed on this page, use [["5","6"],["7","8"]].
Never infer choices from numbering or marks. Ignore OR inside question text.
Return [] if none. Include every subpart of BOTH alternatives.

Return this JSON structure:

{
  "alternativePairs": [],
  "questions": [
    {
      "id": "q1-a",
      "number": "1(a)",
      "text": "Complete question text WITHOUT the question label",
      "page": ${options.pageNumber},
      "bbox": {
        "x": 100,
        "y": 200,
        "width": 500,
        "height": 50
      },
      "parentNumber": "1",
      "isSubPart": true,
      "order": 0,
      "maxMarks": 5
    }
  ]
}

IMPORTANT TEXT RULE: Keep all enumerated items, diagram labels and list content in the text. A question ending in a colon is incomplete. Read below it.

The "number" field contains the question label.

Therefore the "text" field MUST NOT begin with:

Q1)

Q2)

1)

2)

a)

b)

c)

1(a)

1(b)

2(a)

etc.

Return only the actual question wording in the "text" field.

IMPORTANT BOUNDING BOX RULE:

All bounding boxes MUST remain completely inside:

x: 0 to ${options.imageWidth}

y: 0 to ${options.imageHeight}

Do not return a box extending beyond the image boundaries.
`;

  const response =
    await generateGeminiQuestionContent(
      {
        model: GEMINI_MODEL,

        contents: [
          {
            role: "user",

            parts: [
              {
                text: prompt,
              },

              {
                inlineData: {
                  mimeType: "image/png",
                  data: base64Image,
                },
              },
            ],
          },
        ],

        config: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      },

      options.pageNumber,
      useFallback
    );

  const responseText = response.text;

  if (!responseText) {
    throw new Error(
      `Gemini returned an empty response for question-paper page ${options.pageNumber}.`
    );
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(responseText);
  } catch {

    throw new Error(
      `Gemini returned invalid JSON for question-paper page ${options.pageNumber}.`
    );
  }

  const validationResult =
    questionExtractionResultSchema.safeParse(
      parsed
    );

  if (!validationResult.success) {
    console.error(
      `Invalid question extraction response for page ${options.pageNumber}:`,
      validationResult.error.flatten()
    );

    throw new Error(
      `Gemini response failed question schema validation on page ${options.pageNumber}.`
    );
  }

  const incomplete = validationResult.data.questions.some(q => /[:：]\s*$/.test(q.text));
  if (incomplete) {
    if (!useFallback) return extractQuestionsFromPage(options, true);
    throw new Error("Question appears truncated on page " + options.pageNumber + ". Check the list following the colon.");
  }
  const alternatives = new Map<string, string>();
  const roots = new Set(validationResult.data.questions.map(q => q.number.match(/^\d+/)?.[0]));
  for (const [left, right] of validationResult.data.alternativePairs ?? []) {
    if (left === right || !roots.has(left) || !roots.has(right) ||
        alternatives.has(left) || alternatives.has(right)) continue;
    const group = [options.pageNumber, left, right].join(":");
    alternatives.set(left, group);
    alternatives.set(right, group);
  }
  return validationResult.data.questions.map(
    (question) => {
      const cleanedText =
        cleanQuestionText(
          question.text,
          question.number
        );

      const clampedBBox =
        clampBoundingBox(
          question.bbox,
          options.imageWidth,
          options.imageHeight
        );

      if (!cleanedText.trim() || !question.maxMarks || !clampedBBox.width || !clampedBBox.height) {
        throw new Error("Question text, marks or location missing on page " + options.pageNumber);
      }
      return {
        ...question,
        alternativeGroup: alternatives.get(question.number.match(/^\d+/)?.[0] ?? ""),
        page: options.pageNumber,
        text: cleanedText,
        bbox: clampedBBox,
      };
    }
  );
}
