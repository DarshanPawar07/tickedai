import { normalizeQuestionReference } from "../../utils/question-reference";
import fs from "fs/promises";

import {
  deepseek,
  DEEPSEEK_VISION_MODEL,
} from "./client";

import { Answer } from "../../types/answer";
import {
  answerExtractionResultSchema,
} from "../../schemas/answer.schema";
import {
  clampBoundingBox,
} from "../../document/coordinate-utils";

/**
 * Number of physical answer-sheet pages sent to DeepSeek
 * in a single vision request.
 *
 * We start conservatively with 4 pages because the answer
 * sheets contain handwritten content.
 */
export const DEEPSEEK_ANSWER_BATCH_SIZE = 4;

export interface DeepSeekAnswerPageInput {
  imagePath: string;
  pageNumber: number;
  imageWidth: number;
  imageHeight: number;
}

export interface DeepSeekAnswerExtractionOptions {
  pages: DeepSeekAnswerPageInput[];
  validQuestionNumbers: string[];
  previousActiveQuestionNumber?: string;
}

interface DeepSeekBatchPageResult {
  page: number;
  answers: unknown[];
}

interface DeepSeekBatchExtractionResult {
  pages: DeepSeekBatchPageResult[];
}

function normalizeValidQuestionNumbers(
  questionNumbers: string[]
): Set<string> {
  return new Set(
    questionNumbers
      .map(
        normalizeQuestionReference
      )
      .filter(
        (
          value
        ): value is string =>
          Boolean(value)
      )
  );
}

/**
 * Preserve student content, including names and numbers in answers.
 *
 * This is only a cleanup layer. The main protection against
 * question-text contamination is the extraction prompt itself.
 */
function cleanAnswerText(
  value: string
): string {
  return value.trim();
}

function createAnswerId(
  pageNumber: number,
  index: number
): string {
  return `answer-p${pageNumber}-${index}`;
}

function parseJsonResponse(
  value: string
): unknown {
  const cleaned =
    value
      .trim()
      .replace(
        /^```json\s*/i,
        ""
      )
      .replace(
        /^```\s*/i,
        ""
      )
      .replace(
        /\s*```$/i,
        ""
      )
      .trim();

  return JSON.parse(
    cleaned
  );
}

function extractJsonContent(
  content: unknown
): string {
  if (
    typeof content !== "string"
  ) {
    throw new Error(
      "DeepSeek returned empty or non-text content."
    );
  }

  return content;
}

function buildPrompt(
  pages: DeepSeekAnswerPageInput[],
  validQuestionNumbers: string[],
  previousActiveQuestionNumber?: string
): string {
  const pageMetadata =
    pages
      .map(
        (
          page
        ) =>
          `- PDF page ${page.pageNumber}: ${page.imageWidth}x${page.imageHeight}px`
      )
      .join("\n");

  const validQuestions =
    validQuestionNumbers.length > 0
      ? validQuestionNumbers.join(
          ", "
        )
      : "(none)";

  return `
You are an expert exam-answer-sheet document understanding system.

Your task is to analyze MULTIPLE PHYSICAL ANSWER-SHEET PAGES in one request.

The images are provided in the exact order described below.

IMPORTANT:
- Each image represents one physical PDF page.
- Do NOT merge physically separate answer blocks merely because they belong to the same logical question.
- Return separate answer objects for distinct physical answer blocks.
- The backend will perform cross-page logical aggregation later.
- Every answer region MUST contain the actual PDF page number on which that answer block appears.
- Do not invent page numbers.
- Do not invent question numbers.
- Preserve the student's handwritten answer faithfully.
- Do not summarize or rewrite the student's answer.

MOST IMPORTANT TEXT RULE:

The "text" field must contain ONLY the student's actual answer.

Do NOT include the printed question-paper text.

Do NOT include the question statement.

Do NOT include:
- the printed question wording;
- printed sub-question wording;
- university/exam name;
- semester or examination session;
- printed marks such as "[6 Marks]";
- printed question numbers;
- printed instructions;
- printed headers or footers;
- seat number or student metadata;
- page numbers;
- examiner comments;
- signatures.

If the page visually contains:

    Q-1
    a) Explain design concepts:
    i) Abstraction
    ii) Modularity
    (ENDSEM May-June 2023)
    [6 Marks]

followed by the student's handwriting:

    A) Abstraction:
    Abstraction is the process of hiding unnecessary details...

then the "text" field MUST begin with:

    A) Abstraction:
    Abstraction is the process...

and MUST NOT begin with:

    Q-1
    a) Explain design concepts
    i) Abstraction
    ii) Modularity

The printed question is context for identifying the answer, but it is NOT part of the student's answer.

If the student writes a heading that is visibly handwritten, such as:

    A) Abstraction:
    B) Modularity:

that handwritten heading IS part of the student's answer and must be preserved.

If the student writes numbered points such as:

    1. ...
    2. ...
    3. ...

those numbered points ARE part of the student's answer and must be preserved.

If the student repeats the question in their own handwriting, include it only when it is clearly handwritten and appears intentionally written by the student. Do not include printed question text merely because it is near the handwritten answer.

CURRENT PAGES:

${pageMetadata}

VALID CANONICAL QUESTION NUMBERS FROM THE QUESTION PAPER:

${validQuestions}

PREVIOUS ACTIVE QUESTION BEFORE THIS BATCH:

${
  previousActiveQuestionNumber ??
  "NONE"
}

============================================================
QUESTION NUMBER RULES
============================================================

There are three different concepts:

1. studentQuestionNumber

This is the question number visibly written by the student.

Examples:
- "1(a)"
- "Q1(a)"
- "2(b)"
- "3"

Preserve what the student actually appears to have written.

Do NOT assume that every number appearing inside an answer is a question number.

For example, if the student writes:

"1) Data abstraction
2) Modularity
3) Encapsulation"

those numbers may simply be internal points of the answer.

Do not automatically treat them as top-level question numbers.

2. explicitQuestionNumber

This is the canonical question number from the question paper.

Only set this when the visible answer content clearly corresponds to one of the valid canonical question numbers.

The valid canonical question numbers are:

${validQuestions}

Never invent a canonical question number that is not in this list.

3. continuationOf

Use this when the current answer block clearly continues a previously started answer.

For continuation:
- Prefer the previous active question when the continuation is clear.
- Only use a canonical question number from the valid list.
- Do not use internal numbering from the student's answer as continuation information.

============================================================
NEW ANSWER DETECTION
============================================================

Create a separate answer object whenever a distinct answer block begins.

Examples:
- A new visible question label.
- A clearly separated answer to another question.
- A new answer section after a previous answer has ended.

Do NOT create separate answer objects merely because:
- the student used numbered points;
- the answer contains headings;
- the answer contains examples;
- the handwriting changes slightly;
- the answer continues on the next physical page.

Multiple physical blocks belonging to the same logical question are allowed.

============================================================
CONTINUATION HANDLING
============================================================

If a physical page continues an answer from an earlier page:

- create an answer object for the content physically present on the current page;
- set continuationOf to the appropriate canonical question when it is clear;
- preserve the actual page number in the region;
- do not repeat text from the previous page;
- do not copy the printed question text from the previous page.

If the current page begins a clearly new question, do not incorrectly attach it to the previous question.

If the current page contains only the continuation of a previous handwritten answer and there is no new question label, use the previous active question when appropriate.

============================================================
TEXT EXTRACTION — CRITICAL
============================================================

The answer "text" field represents STUDENT-WRITTEN CONTENT ONLY.

Read the visual page and distinguish between:

1. PRINTED QUESTION PAPER CONTENT
2. HANDWRITTEN STUDENT ANSWER

The printed question paper may be located directly above the handwriting. It is useful for understanding which question is being answered, but it must not be copied into "text".

For every answer block:

START the extracted text at the first actual student-written answer content.

STOP before unrelated printed material, marks, headers, footers, or metadata.

Preserve:
- student's wording;
- student's spelling;
- important punctuation;
- mathematical expressions where readable;
- handwritten headings;
- handwritten numbered points;
- handwritten diagrams or diagram descriptions when they are part of the answer.

Do not:
- improve grammar;
- summarize;
- rewrite;
- correct spelling;
- add missing content;
- copy the printed question into the answer;
- copy printed marks into the answer;
- copy examination metadata into the answer.

If something is genuinely unreadable, preserve the readable portion rather than hallucinating.

============================================================
PRINTED VS HANDWRITTEN DISAMBIGUATION
============================================================

When deciding whether text belongs in the answer:

- Text printed in the question paper → EXCLUDE from "text".
- Text handwritten by the student → INCLUDE in "text".
- Printed question labels used only to identify the answer → EXCLUDE from "text".
- Handwritten question labels written by the student → preserve in studentQuestionNumber and/or answer text only if they are clearly part of the student's written response.
- Printed marks such as "[6 Marks]" → EXCLUDE.
- Printed exam/session information such as "(ENDSEM May-June 2023)" → EXCLUDE.
- Handwritten answer headings → INCLUDE.
- Handwritten examples → INCLUDE.
- Handwritten numbered answer points → INCLUDE.

When uncertain whether text is printed question content or student answer content, prefer excluding the printed question rather than contaminating the answer text with question-paper content.

============================================================
NON-ANSWER CONTENT
============================================================

Do not extract:
- university headers;
- student metadata;
- seat numbers;
- page numbers printed by the university;
- marks;
- examiner comments;
- signatures;
- blank areas;
- printed question statements;
- printed question labels when they are only used for identification.

============================================================
BOUNDING BOX
============================================================

Every answer must contain exactly one region for the physical page where that answer block appears.

The bounding box must be in PIXELS relative to that page image.

The bounding box should cover the student's answer content.

IMPORTANT:
- Do not include large areas containing only the printed question.
- Prefer a bounding box beginning at the first handwritten answer line.
- Include all handwritten content belonging to that physical answer block.
- Include handwritten diagrams when they are part of the answer.

Use:

{
  "x": number,
  "y": number,
  "width": number,
  "height": number
}

============================================================
ORDER
============================================================

Each separately numbered short answer must be a distinct answer block, even if the answers are out of order or just numbers.
For each physical page:
- answers must be returned top-to-bottom;
- use order 0, 1, 2, ... within that page.

============================================================
CONFIDENCE
============================================================

Return extractionConfidence between 0 and 1.

Higher confidence:
- clearly readable handwriting;
- clearly identifiable answer boundaries;
- clear question label;
- clear distinction between printed question and handwritten answer.

Lower confidence:
- difficult handwriting;
- ambiguous question label;
- partially unreadable content;
- unclear printed-versus-handwritten boundary.

============================================================
OUTPUT FORMAT
============================================================

Return ONLY valid JSON.

Use exactly this structure:

{
  "pages": [
    {
      "page": 1,
      "answers": [
        {
          "text": "student handwritten answer only",
          "explicitQuestionNumber": "1a",
          "studentQuestionNumber": "1(a)",
          "continuationOf": null,
          "regions": [
            {
              "page": 1,
              "bbox": {
                "x": 100,
                "y": 200,
                "width": 900,
                "height": 500
              }
            }
          ],
          "order": 0,
          "extractionConfidence": 0.95
        }
      ]
    },
    {
      "page": 2,
      "answers": []
    }
  ]
}

CRITICAL:
- Return EVERY requested PDF page in the "pages" array.
- If a page contains no answer blocks, return an empty "answers" array.
- The page number must exactly match the physical PDF page supplied.
- Never omit a requested page.
- Never add a page that was not supplied.
- Do not include answer IDs; the backend generates them.
- Do not include markdown.
- Do not return explanatory text outside the JSON.
`;
}

/**
 * DeepSeek batch answer extraction.
 *
 * Multiple physical pages are sent in ONE vision request.
 */
export async function extractAnswersFromPages(
  options: DeepSeekAnswerExtractionOptions
): Promise<Answer[]> {
  const {
    pages,
    validQuestionNumbers,
    previousActiveQuestionNumber,
  } = options;

  if (
    pages.length === 0
  ) {
    return [];
  }

  if (
    pages.length >
    DEEPSEEK_ANSWER_BATCH_SIZE
  ) {
    throw new Error(
      `DeepSeek batch contains ${pages.length} pages. Maximum configured batch size is ${DEEPSEEK_ANSWER_BATCH_SIZE}.`
    );
  }

  const validQuestionSet =
    normalizeValidQuestionNumbers(
      validQuestionNumbers
    );

  const pageNumbers =
    pages.map(
      (
        page
      ) =>
        page.pageNumber
    );

  const imageParts =
    [];

  for (
    const page of pages
  ) {
    const imageBuffer =
      await fs.readFile(
        page.imagePath
      );

    const base64Image =
      imageBuffer.toString(
        "base64"
      );

    imageParts.push({
      type: "image_url" as const,

      image_url: {
        url:
          `data:image/png;base64,${base64Image}`,
      },
    });
  }

  const prompt =
    buildPrompt(
      pages,
      validQuestionNumbers,
      previousActiveQuestionNumber
    );

  console.log(
    `[DeepSeek Answer Extraction] Sending ${pages.length} pages in one request: ${pageNumbers.join(", ")}`
  );

  let response;

  try {
    response =
      await deepseek.chat.completions.create(
        {
          model:
            DEEPSEEK_VISION_MODEL,

          messages: [
            {
              role: "user",

              content: [
                {
                  type: "text",
                  text: prompt,
                },

                ...imageParts,
              ],
            },
          ],

          temperature: 0.1,

          max_tokens: 12000,

          response_format: {
            type: "json_object",
          },
        }
      );
  } catch (
    error
  ) {
    const message =
      error instanceof Error
        ? error.message
        : String(error);

    throw new Error(
      `DeepSeek answer extraction request failed: ${message}`
    );
  }

  const content =
    extractJsonContent(
      response
        .choices[0]
        ?.message
        ?.content
    );

  let parsed: unknown;

  try {
    parsed =
      parseJsonResponse(
        content
      );
  } catch (error) {
    throw new Error(
      `DeepSeek returned invalid JSON: ${
        error instanceof Error
          ? error.message
          : String(error)
      }`
    );
  }

  if (
    !parsed ||
    typeof parsed !==
      "object"
  ) {
    throw new Error(
      "DeepSeek returned an invalid batch response."
    );
  }

  const batchResult =
    parsed as DeepSeekBatchExtractionResult;

  if (
    !Array.isArray(
      batchResult.pages
    )
  ) {
    throw new Error(
      "DeepSeek batch response is missing the 'pages' array."
    );
  }

  /**
   * Make sure DeepSeek represented EVERY physical page
   * that we sent.
   */
  const returnedPages =
    new Set<number>();

  for (
    const pageResult of
      batchResult.pages
  ) {
    if (
      typeof pageResult?.page !==
      "number"
    ) {
      throw new Error(
        "DeepSeek returned a page entry without a valid page number."
      );
    }

    if (
      returnedPages.has(
        pageResult.page
      )
    ) {
      throw new Error(
        `DeepSeek returned duplicate page ${pageResult.page}.`
      );
    }

    returnedPages.add(
      pageResult.page
    );
  }

  const missingPages =
    pageNumbers.filter(
      (
        pageNumber
      ) =>
        !returnedPages.has(
          pageNumber
        )
    );

  if (
    missingPages.length > 0
  ) {
    throw new Error(
      `DeepSeek omitted requested page(s): ${missingPages.join(", ")}. No pages from this batch will be checkpointed.`
    );
  }

  const unexpectedPages =
    [...returnedPages].filter(
      (
        pageNumber
      ) =>
        !pageNumbers.includes(
          pageNumber
        )
    );

  if (
    unexpectedPages.length > 0
  ) {
    throw new Error(
      `DeepSeek returned unexpected page(s): ${unexpectedPages.join(", ")}.`
    );
  }

  const answers: Answer[] =
    [];

  /**
   * Process pages in the SAME physical order
   * in which they were sent.
   */
  for (
    const page of pages
  ) {
    const pageResult =
      batchResult.pages.find(
        (
          result
        ) =>
          result.page ===
          page.pageNumber
      );

    if (
      !pageResult
    ) {
      throw new Error(
        `DeepSeek result for page ${page.pageNumber} was not found.`
      );
    }

    if (
      !Array.isArray(
        pageResult.answers
      )
    ) {
      throw new Error(
        `DeepSeek returned an invalid answers array for page ${page.pageNumber}.`
      );
    }

    const rawAnswers =
      pageResult.answers;

    for (
      let index = 0;
      index <
      rawAnswers.length;
      index += 1
    ) {
      const raw =
        rawAnswers[index];

      if (
        !raw ||
        typeof raw !==
          "object"
      ) {
        throw new Error("Malformed answer block. Retry extraction.");
      }

      const candidate =
        raw as Record<
          string,
          unknown
        >;

      const text =
        typeof candidate.text ===
          "string"
          ? cleanAnswerText(
              candidate.text
            )
          : "";

      if (
        !text
      ) {
        throw new Error("Malformed answer block. Retry extraction.");
      }

      const studentQuestionNumber = typeof candidate.studentQuestionNumber === "string" ? candidate.studentQuestionNumber.trim() || undefined : undefined;

      // Strip a repeated handwritten label only when followed by a delimiter
      // and actual content. Preserve numeric answers such as "1" or "1.5".
      const prefix = text.match(/^(?:q\.?\s*)?\d+(?:\([a-z]\))?[).:]\s+(?=\S)/i)?.[0];
      const answerText = prefix && normalizeQuestionReference(prefix) === normalizeQuestionReference(studentQuestionNumber)
        ? text.slice(prefix.length) : text;

      const explicitQuestionNumber =
        normalizeQuestionReference(
          candidate.explicitQuestionNumber
        );

      const continuationOf =
        normalizeQuestionReference(
          candidate.continuationOf
        );

      /**
       * Only accept canonical question references
       * that actually exist in the question paper.
       */
      const safeExplicit =
        explicitQuestionNumber &&
        validQuestionSet.has(
          explicitQuestionNumber
        )
          ? explicitQuestionNumber
          : undefined;

      const safeContinuation =
        continuationOf &&
        validQuestionSet.has(
          continuationOf
        )
          ? continuationOf
          : undefined;

      /**
       * If DeepSeek identified a valid explicit question,
       * it takes precedence over continuationOf.
       */
      const finalContinuation =
        safeExplicit
          ? undefined
          : safeContinuation;

      /**
       * Validate the returned region.
       *
       * We intentionally force the page to be the physical
       * page being processed. This prevents a hallucinated
       * region page number from corrupting aggregation.
       */
      const regions =
        Array.isArray(
          candidate.regions
        )
          ? candidate.regions
          : [];

      const firstRegion =
        regions[0];

      if (
        !firstRegion ||
        typeof firstRegion !==
          "object"
      ) {
        throw new Error("Malformed answer block. Retry extraction.");
      }

      const regionObject =
        firstRegion as Record<
          string,
          unknown
        >;

      const bbox =
        regionObject.bbox;

      if (
        !bbox ||
        typeof bbox !==
          "object"
      ) {
        throw new Error("Malformed answer block. Retry extraction.");
      }

      const bboxObject =
        bbox as Record<
          string,
          unknown
        >;

      const x =
        Number(
          bboxObject.x
        );

      const y =
        Number(
          bboxObject.y
        );

      const width =
        Number(
          bboxObject.width
        );

      const height =
        Number(
          bboxObject.height
        );

      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
      ) {
        throw new Error("Malformed answer block. Retry extraction.");
      }

      const clamped =
        clampBoundingBox(
          {
            x,
            y,
            width,
            height,
          },
          page.imageWidth,
          page.imageHeight
        );

      if (!clamped.width || !clamped.height) throw new Error("Answer outside page bounds.");
      const confidence =
        Number(
          candidate.extractionConfidence
        );

      const extractionConfidence =
        Number.isFinite(
          confidence
        )
          ? Math.max(
              0,
              Math.min(
                1,
                confidence
              )
            )
          : undefined;

      answers.push({
        id:
          createAnswerId(
            page.pageNumber,
            index
          ),

        text: answerText,

        explicitQuestionNumber:
          safeExplicit,

        studentQuestionNumber:
          studentQuestionNumber,

        continuationOf:
          finalContinuation,

        regions: [
          {
            page:
              page.pageNumber,

            bbox:
              clamped,
          },
        ],

        order:
          index,

        extractionConfidence,
      });
    }
  }

  /**
   * Validate the final Answer[] against the same schema
   * used by the existing Groq extractor.
   */
  const validated =
    answerExtractionResultSchema.safeParse(
      {
        answers,
      }
    );

  if (
    !validated.success
  ) {
    throw new Error(
      `DeepSeek answer extraction schema validation failed: ${validated.error.message}`
    );
  }

  console.log(
    `[DeepSeek Answer Extraction] Successfully extracted ${answers.length} physical answer block(s) from pages ${pageNumbers.join(", ")}.`
  );

  return answers;
}