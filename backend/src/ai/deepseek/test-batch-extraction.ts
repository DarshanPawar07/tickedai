import fs from "fs/promises";
import path from "path";
import sharp from "sharp";

import {
  extractAnswersFromPages,
  DeepSeekAnswerPageInput,
} from "./answer-extractor";

import {
  aggregateLogicalAnswers,
} from "../../services/extraction.service";

if (!process.argv[2]) throw new Error("Pass the processed fixture folder as an argument.");
const PROCESSED_FOLDER = path.resolve(process.argv[2]);

async function main() {
  console.log(
    "\n========================================"
  );

  console.log(
    "DEEPSEEK BATCH ANSWER EXTRACTION TEST"
  );

  console.log(
    "========================================\n"
  );

  const files =
    await fs.readdir(
      PROCESSED_FOLDER
    );

  /**
   * Find page PNGs and sort them numerically.
   *
   * The filenames look like:
   *
   * ...-page.1.png
   * ...-page.2.png
   * ...-page.10.png
   */
  const pageFiles =
    files
      .filter(
        (file) =>
          file.endsWith(".png") &&
          /(?:^|-)page[.-]\d+\.png$/i.test(
            file
          )
      )
      .sort(
        (a, b) => {
          const pageA =
            Number(
              a.match(
                /(?:^|-)page[.-](\d+)\.png$/i
              )?.[1]
            );

          const pageB =
            Number(
              b.match(
                /(?:^|-)page[.-](\d+)\.png$/i
              )?.[1]
            );

          return pageA - pageB;
        }
      );

  if (
    pageFiles.length <
    5
  ) {
    throw new Error(
      `Expected at least 5 page images, found ${pageFiles.length}.`
    );
  }

  /**
   * We intentionally test pages 2–5.
   *
   * Based on the answer paper:
   *
   * Page 2 → starts Q1(a)
   * Page 3 → continuation
   * Page 4 → continuation
   * Page 5 → Q1(b)
   *
   * Page 3 may contain one or multiple
   * physical answer blocks.
   *
   * The aggregation test therefore checks
   * that logical 1a contains pages 2, 3 and 4,
   * rather than requiring an exact number
   * of physical blocks.
   */
  const selectedPageNumbers = [
    2,
    3,
    4,
    5,
  ];

  const pages:
    DeepSeekAnswerPageInput[] =
    [];

  for (
    const pageNumber of
      selectedPageNumbers
  ) {
    const file =
      pageFiles[
        pageNumber - 1
      ];

    if (!file) {
      throw new Error(
        `Could not find image for page ${pageNumber}.`
      );
    }

    const imagePath =
      path.join(
        PROCESSED_FOLDER,
        file
      );

    const metadata =
      await sharp(
        imagePath
      ).metadata();

    if (
      !metadata.width ||
      !metadata.height
    ) {
      throw new Error(
        `Could not determine dimensions for page ${pageNumber}.`
      );
    }

    pages.push({
      imagePath,
      pageNumber,
      imageWidth:
        metadata.width,
      imageHeight:
        metadata.height,
    });

    console.log(
      `Page ${pageNumber}: ${file}`
    );

    console.log(
      `  Dimensions: ${metadata.width} x ${metadata.height}`
    );
  }

  console.log(
    "\nSending 4 pages in ONE DeepSeek request...\n"
  );

  const startTime =
    Date.now();

  const answers =
    await extractAnswersFromPages({
      pages,

      validQuestionNumbers: [
        "1a",
        "1b",
        "1c",
      ],

      previousActiveQuestionNumber:
        undefined,
    });

  const elapsed =
    Date.now() -
    startTime;

  console.log(
    "\n========================================"
  );

  console.log(
    `DeepSeek request completed in ${elapsed} ms`
  );

  console.log(
    "========================================\n"
  );

  /**
   * ============================================================
   * PHYSICAL ANSWER BLOCKS
   * ============================================================
   */

  console.log(
    "========== PHYSICAL ANSWER BLOCKS =========="
  );

  console.log(
    `Total physical answer blocks: ${answers.length}`
  );

  for (
    const answer of answers
  ) {
    console.log(
      "\n----------------------------------------"
    );

    console.log(
      `ID: ${answer.id}`
    );

    console.log(
      `Page: ${answer.regions[0]?.page}`
    );

    console.log(
      `Student question: ${
        answer.studentQuestionNumber ??
        "NONE"
      }`
    );

    console.log(
      `Explicit question: ${
        answer.explicitQuestionNumber ??
        "NONE"
      }`
    );

    console.log(
      `Continuation of: ${
        answer.continuationOf ??
        "NONE"
      }`
    );

    console.log(
      `Order: ${answer.order}`
    );

    console.log(
      `Confidence: ${
        answer.extractionConfidence ??
        "NONE"
      }`
    );

    console.log(
      `Bounding box: ${JSON.stringify(
        answer.regions[0]?.bbox
      )}`
    );

    console.log(
      "\nTEXT:"
    );

    console.log(
      answer.text
    );
  }

  /**
   * ============================================================
   * LOGICAL ANSWER AGGREGATION TEST
   * ============================================================
   *
   * DeepSeek extracts physical page blocks.
   * The backend then combines blocks belonging
   * to the same logical exam question.
   */

  console.log(
    "\n\n========================================"
  );

  console.log(
    "LOGICAL ANSWER AGGREGATION TEST"
  );

  console.log(
    "========================================\n"
  );

  const logicalAnswers =
    aggregateLogicalAnswers(
      answers
    );

  console.log(
    `Physical blocks: ${answers.length}`
  );

  console.log(
    `Logical answers: ${logicalAnswers.length}`
  );

  console.log(
    "\n========== LOGICAL ANSWERS =========="
  );

  for (
    const answer of logicalAnswers
  ) {
    console.log(
      "\n----------------------------------------"
    );

    console.log(
      `ID: ${answer.id}`
    );

    console.log(
      `Question: ${
        answer.explicitQuestionNumber ??
        "UNMATCHED"
      }`
    );

    console.log(
      `Student question: ${
        answer.studentQuestionNumber ??
        "NONE"
      }`
    );

    console.log(
      `Pages: ${
        answer.regions
          .map(
            (region) =>
              region.page
          )
          .join(", ")
      }`
    );

    console.log(
      `Region count: ${answer.regions.length}`
    );

    console.log(
      `Confidence: ${
        answer.extractionConfidence ??
        "NONE"
      }`
    );

    console.log(
      "\nTEXT PREVIEW:"
    );

    console.log(
      answer.text.slice(
        0,
        500
      )
    );
  }

  /**
   * ============================================================
   * EXPECTED RESULT
   * ============================================================
   *
   * For our current test pages:
   *
   * Physical:
   *
   *   Page 2 → 1a
   *   Page 3 → 1a
   *   Page 4 → 1a
   *   Page 5 → 1b
   *
   * Page 3 may produce multiple physical
   * answer blocks. Therefore we do NOT require
   * an exact physical block count.
   *
   * Logical:
   *
   *   1a → pages 2, 3 and 4
   *   1b → page 5
   */

  const logical1a =
    logicalAnswers.find(
      (answer) =>
        answer.explicitQuestionNumber ===
        "1a"
    );

  const logical1b =
    logicalAnswers.find(
      (answer) =>
        answer.explicitQuestionNumber ===
        "1b"
    );

  console.log(
    "\n\n========================================"
  );

  console.log(
    "AGGREGATION VERIFICATION"
  );

  console.log(
    "========================================\n"
  );

  /**
   * Verify logical 1a exists.
   */
  if (
    !logical1a
  ) {
    throw new Error(
      "Aggregation test failed: logical answer 1a was not created."
    );
  }

  /**
   * Get all physical pages represented
   * inside logical answer 1a.
   */
  const pagesFor1a =
    logical1a.regions
      .map(
        (region) =>
          region.page
      )
      .sort(
        (a, b) =>
          a - b
      );

  /**
   * We only care that logical 1a spans
   * pages 2, 3 and 4.
   *
   * Page 3 can contain one or multiple
   * physical answer blocks.
   *
   * Example:
   *
   *   2, 3, 4
   *
   * OR:
   *
   *   2, 3, 3, 4
   *
   * OR:
   *
   *   2, 3, 3, 3, 4
   *
   * All are valid.
   */
  const uniquePagesFor1a = [
    ...new Set(
      pagesFor1a
    ),
  ].sort(
    (a, b) =>
      a - b
  );

  const expectedUniquePagesFor1a = [
    2,
    3,
    4,
  ];

  if (
    JSON.stringify(
      uniquePagesFor1a
    ) !==
    JSON.stringify(
      expectedUniquePagesFor1a
    )
  ) {
    throw new Error(
      `Aggregation test failed: expected 1a to contain pages ${expectedUniquePagesFor1a.join(",")} but got ${pagesFor1a.join(",")}.`
    );
  }

  console.log(
    `✓ Logical answer 1a contains physical blocks from pages ${pagesFor1a.join(", ")}`
  );

  /**
   * Verify logical 1b exists.
   */
  if (
    !logical1b
  ) {
    throw new Error(
      "Aggregation test failed: logical answer 1b was not created."
    );
  }

  /**
   * Get all physical pages represented
   * inside logical answer 1b.
   */
  const pagesFor1b =
    logical1b.regions
      .map(
        (region) =>
          region.page
      )
      .sort(
        (a, b) =>
          a - b
      );

  const expectedPagesFor1b = [
    5,
  ];

  if (
    JSON.stringify(
      pagesFor1b
    ) !==
    JSON.stringify(
      expectedPagesFor1b
    )
  ) {
    throw new Error(
      `Aggregation test failed: expected 1b to contain page ${expectedPagesFor1b.join(",")} but got ${pagesFor1b.join(",")}.`
    );
  }

  console.log(
    "✓ Logical answer 1b contains physical block from page 5"
  );

  console.log(
    "✓ Physical-to-logical aggregation is working"
  );

  console.log(
    "\n========================================"
  );

  console.log(
    "TEST COMPLETE"
  );

  console.log(
    "========================================\n"
  );
}

main().catch(
  (error) => {
    console.error(
      "\nTEST FAILED:\n"
    );

    console.error(
      error
    );

    process.exit(
      1
    );
  }
);