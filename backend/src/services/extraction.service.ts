import { normalizeQuestionReference } from "../utils/question-reference";
import { Assessment } from "../types/assessment";
import { Answer } from "../types/answer";
import { Question } from "../types/question";

import { extractQuestionsFromPage } from "../ai/question-extractor";

import {
  extractAnswersFromPages as extractDeepSeekAnswersFromPages,
  DeepSeekAnswerPageInput,
  DEEPSEEK_ANSWER_BATCH_SIZE,
} from "../ai/deepseek/answer-extractor";

import { assessmentStore } from "../storage/assessment.store";

/**
 * ============================================================
 * INTERNAL HELPERS
 * ============================================================
 */

function updateAssessment(
  assessmentId: string,
  updates: Partial<Assessment>
): Assessment | undefined {
  return assessmentStore.update(assessmentId, {
    ...updates,
    updatedAt: new Date().toISOString(),
  });
}

function createProgress(
  currentStep: string,
  progress: number,
  message: string
) {
  return {
    currentStep,
    progress: Math.max(
      0,
      Math.min(
        100,
        progress
      )
    ),
    message,
  };
}

function createAnswerExtractionState(
  assessment: Assessment,
  nextPage: number,
  completedPages: number[],
  lastError?: string
) {
  const totalPages =
    assessment.answerSheet.pageCount;

  const sortedPages = [
    ...new Set(
      completedPages
    ),
  ]
    .filter(
      (page) =>
        page >= 1 &&
        page <= totalPages
    )
    .sort(
      (a, b) =>
        a - b
    );

  return {
    completedPages:
      sortedPages,

    nextPage,

    totalPages,

    lastCompletedPage:
      sortedPages.length > 0
        ? sortedPages[
            sortedPages.length - 1
          ]
        : undefined,

    lastError,

    updatedAt:
      new Date().toISOString(),
  };
}

function getCompletedAnswerPages(
  assessment: Assessment
): number[] {
  const totalPages =
    assessment.answerSheet.pageCount;

  return [
    ...new Set(
      assessment.answerExtraction
        ?.completedPages ??
        []
    ),
  ]
    .filter(
      (page) =>
        page >= 1 &&
        page <= totalPages
    )
    .sort(
      (a, b) =>
        a - b
    );
}

/**
 * ============================================================
 * QUESTION EXTRACTION
 * ============================================================
 */

function deduplicateQuestions(
  questions: Question[]
): Question[] {
  const seen =
    new Set<string>();

  const result:
    Question[] = [];

  for (
    const question of
      questions
  ) {
    const key = [
      question.number
        .trim()
        .toLowerCase(),

      question.text
        .trim()
        .toLowerCase(),
    ].join("|");

    if (
      seen.has(key)
    ) {
      continue;
    }

    seen.add(key);
    result.push(
      question
    );
  }

  return result;
}

function sortQuestions(
  questions: Question[]
): Question[] {
  return [
    ...questions,
  ].sort(
    (a, b) => {
      if (
        a.page !==
        b.page
      ) {
        return (
          a.page -
          b.page
        );
      }

      if (
        a.bbox.y !==
        b.bbox.y
      ) {
        return (
          a.bbox.y -
          b.bbox.y
        );
      }

      return (
        a.bbox.x -
        b.bbox.x
      );
    }
  );
}

function ensureUniqueQuestionIds(
  questions: Question[]
): Question[] {
  const usedIds =
    new Set<string>();

  return questions.map(
    (question) => {
      const baseId =
        question.id;

      let id =
        baseId;

      let counter = 2;

      while (
        usedIds.has(id)
      ) {
        id =
          `${baseId}-${counter}`;

        counter += 1;
      }

      usedIds.add(id);

      return {
        ...question,
        id,
      };
    }
  );
}

function normalizeQuestionOrder(
  questions: Question[]
): Question[] {
  return questions.map(
    (
      question,
      index
    ) => ({
      ...question,
      order: index,
    })
  );
}

export async function extractAllQuestions(
  assessment: Assessment
): Promise<Question[]> {
  const pages =
    assessment.questionPaper
      .pages;

  if (
    pages.length === 0
  ) {
    throw new Error(
      "Question paper contains no processed pages."
    );
  }

  const extractedQuestions:
    Question[] = [];

  for (
    const page of pages
  ) {
    if (
      !page.imagePath
    ) {
      throw new Error(
        `Question paper page ${page.pageNumber} has no image path.`
      );
    }

    const pageQuestions =
      await extractQuestionsFromPage({
        imagePath:
          page.imagePath,

        pageNumber:
          page.pageNumber,

        imageWidth:
          page.width,

        imageHeight:
          page.height,
      });

    extractedQuestions.push(
      ...pageQuestions
    );
  }

  const deduplicated =
    deduplicateQuestions(
      extractedQuestions
    );

  const sorted =
    sortQuestions(
      deduplicated
    );

  const unique =
    ensureUniqueQuestionIds(
      sorted
    );

  return normalizeQuestionOrder(
    unique
  );
}

/**
 * ============================================================
 * ACTIVE QUESTION STATE
 * ============================================================
 */

function createLogicalAnswer(
  answer: Answer,
  questionNumber: string
): Answer {
  const safeId =
    questionNumber
      .replace(
        /[^a-zA-Z0-9]+/g,
        "-"
      )
      .replace(
        /^-|-$/g,
        ""
      )
      .toLowerCase();

  return {
    id:
      `logical-${safeId}`,

    text:
      answer.text.trim(),

    studentQuestionNumber:
      answer.studentQuestionNumber,

    explicitQuestionNumber:
      questionNumber,

    continuationOf:
      undefined,

    regions:
      [...answer.regions],

    order:
      answer.order,

    extractionConfidence:
      answer.extractionConfidence,
  };
}

function appendToLogicalAnswer(
  group: Answer,
  answer: Answer
): void {
  const text =
    answer.text.trim();

  if (
    text
  ) {
    group.text =
      `${group.text}\n\n${text}`.trim();
  }

  group.regions.push(
    ...answer.regions
  );

  if (
    !group.studentQuestionNumber &&
    answer.studentQuestionNumber
  ) {
    group.studentQuestionNumber =
      answer.studentQuestionNumber;
  }

  if (
    typeof answer.extractionConfidence ===
    "number"
  ) {
    group.extractionConfidence =
      Math.max(
        group.extractionConfidence ??
          0,
        answer.extractionConfidence
      );
  }
}

// Some vision responses combine several standalone calculations in one box.
// Split only an unlabelled, strictly numeric list with distinct known labels.
// Keep the original region as evidence rather than inventing coordinates.
function separateNumericAnswers(block: Answer, canonical: Map<string,string|null>): Answer[] {
  if (block.explicitQuestionNumber || block.studentQuestionNumber || block.continuationOf) return [block];
  const lines = block.text.trim().split(/\r?\n/).filter(line=>line.trim());
  if (lines.length < 2) return [block];
  const seen = new Set<string>();
  const parts: Answer[] = [];
  for (const line of lines) {
    const match = line.match(/^\s*(?:Q\.?\s*)?(\d+)[):]\s*([-+]?\d+(?:\.\d+)?%?)\s*$/i);
    const label = match && canonical.get(match[1]);
    if (!match || !label || seen.has(label)) return [block];
    seen.add(label);
    parts.push({...block,id:block.id+"-"+label,text:match[2],explicitQuestionNumber:label,studentQuestionNumber:match[1]});
  }
  return parts;
}

export function aggregateLogicalAnswers(blocks: Answer[], questions: Question[] = []): Answer[] {
  const canonical = new Map<string, string | null>();
  for (const question of questions) {
    const key = normalizeQuestionReference(question.number);
    if (key) canonical.set(key, canonical.has(key) ? null : question.number);
  }

  const groups = new Map<string, Answer>();
  const ordered = [...blocks].sort((a, b) =>
    (a.regions[0]?.page ?? 0) - (b.regions[0]?.page ?? 0) || a.order - b.order
  );
  // Page adjacency alone is not evidence of continuation. Keep uncertain
  // blocks separate for semantic mapping, including repeated section labels.
  for (const block of ordered.flatMap(answer => separateNumericAnswers(answer, canonical))) {
    const label = block.explicitQuestionNumber || block.continuationOf;
    const key = normalizeQuestionReference(label);
    const number = key && (questions.length ? canonical.get(key) : label);
    if (!key || !number) {
      groups.set("block:" + groups.size, {
        ...block, explicitQuestionNumber: undefined, continuationOf: undefined,
        studentQuestionNumber: block.studentQuestionNumber || label,
      });
      continue;
    }
    const group = groups.get(key);
    if (group) appendToLogicalAnswer(group, block);
    else groups.set(key, createLogicalAnswer(block, number));
  }
  const ids = new Set<string>();
  return Array.from(groups.values(), (answer, order) => {
    let id = answer.id;
    while (ids.has(id)) id += "-" + order;
    ids.add(id);
    return { ...answer, id, order };
  });
}

function createDeepSeekPageInput(
  page: Assessment["answerSheet"]["pages"][number]
): DeepSeekAnswerPageInput {
  if (
    !page.imagePath
  ) {
    throw new Error(
      `Answer sheet page ${page.pageNumber} has no image path.`
    );
  }

  return {
    imagePath:
      page.imagePath,

    pageNumber:
      page.pageNumber,

    imageWidth:
      page.width,

    imageHeight:
      page.height,
  };
}

/**
 * Extract one batch of physical answer pages.
 *
 * This function deliberately does not modify checkpoints.
 * The caller decides when the entire batch is safe to mark
 * as completed.
 */
async function extractDeepSeekBatch(
  pages: Assessment["answerSheet"]["pages"],
  validQuestionNumbers: string[],
  previousActiveQuestionNumber?: string
): Promise<Answer[]> {
  const batchInputs =
    pages.map(
      createDeepSeekPageInput
    );

  return extractDeepSeekAnswersFromPages({
    pages:
      batchInputs,

    validQuestionNumbers,

    previousActiveQuestionNumber,
  });
}

export async function extractAnswerPagesForAssessment(id: string, start: number, end: number): Promise<Assessment> {
  let assessment = assessmentStore.getById(id);
  if (!assessment) throw new Error("Assessment not found.");
  if (!assessment.questions.length) throw new Error("Extract questions first.");
  const { pages, pageCount } = assessment.answerSheet;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > pageCount || start > end) {
    throw new Error("Invalid page range.");
  }
  const done = new Set(getCompletedAnswerPages(assessment));
  const pending = pages.filter(p => p.pageNumber >= start && p.pageNumber <= end && !done.has(p.pageNumber));
  const labels = assessment.questions.map(q => q.number);
  const blocks = [...(assessment.answerBlocks ?? assessment.answers)];
  const progress = () => 30 + Math.round(35 * done.size / pageCount);

  while (pending.length) {
    const batch = [pending.shift()!];
    while (pending.length && batch.length < DEEPSEEK_ANSWER_BATCH_SIZE &&
      pending[0].pageNumber === batch[batch.length - 1].pageNumber + 1) {
      batch.push(pending.shift()!);
    }
    const first = batch[0].pageNumber;
    const previous = blocks.filter(a => a.regions.at(-1)?.page === first - 1)
      .sort((a, b) => a.order - b.order).at(-1);
    updateAssessment(id, {
      status: "extracting_answers", error: undefined,
      progress: createProgress("extracting_answers", progress(), "Reading answer sheet from page " + first),
    });
    try {
      const extracted = await extractDeepSeekBatch(batch, labels,
        previous?.explicitQuestionNumber || previous?.continuationOf);
      blocks.push(...extracted);
      for (const page of batch) done.add(page.pageNumber);
      const next = pages.find(p => !done.has(p.pageNumber))?.pageNumber ?? pageCount + 1;
      const saved: Assessment | undefined = updateAssessment(id, {
        status: "processing",
        answerBlocks: blocks,
        answers: aggregateLogicalAnswers(blocks, assessment.questions),
        mappings: [], evaluations: [], evaluationSummary: undefined,
        answerExtraction: createAnswerExtractionState(assessment, next, [...done]),
        progress: createProgress("extracting_answers", progress(), "Read " + done.size + "/" + pageCount + " pages."),
      });
      if (!saved) throw new Error("Could not save extraction.");
      assessment = saved;
    } catch (error) {
      updateAssessment(id, {
        status: "failed", progress: createProgress("failed", progress(), "Could not read batch starting at page " + first),
      });
      throw error;
    }
  }
  return assessment;
}

export async function resumeAnswerExtraction(id: string) {
  const assessment = assessmentStore.getById(id);
  if (!assessment) throw new Error("Assessment not found.");
  return extractAnswerPagesForAssessment(id, 1, assessment.answerSheet.pageCount);
}

export async function extractAllAnswers(assessment: Assessment) {
  return (await resumeAnswerExtraction(assessment.id)).answers;
}

export const extractAndAggregateAnswers = extractAllAnswers;

export function hasQuestions(
  assessment: Assessment
): boolean {
  return (
    assessment.questions.length >
    0
  );
}

export function hasAnswers(
  assessment: Assessment
): boolean {
  return (
    assessment.answers.length >
    0
  );
}