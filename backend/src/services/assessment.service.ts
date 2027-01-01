import { deleteDirectory, deleteFile } from "../storage/file.store";
import crypto from "crypto";

import {
  Assessment,
  AssessmentStatus,
} from "../types/assessment";

import {
  extractAllQuestions,
} from "./extraction.service";



import {
  assessmentStore,
} from "../storage/assessment.store";

import {
  processDocumentFile,
} from "../document/process-document";

/**
 * ============================================================
 * HELPERS
 * ============================================================
 */

/**
 * Create a processing progress object.
 */
function createProgress(
  currentStep: AssessmentStatus,
  progress: number,
  message: string
) {
  return {
    currentStep,
    progress,
    message,
  };
}

/**
 * Update assessment timestamps whenever an
 * assessment is changed.
 */
function updateAssessment(
  assessmentId: string,
  updates: Partial<Assessment>
): Assessment | undefined {
  return assessmentStore.update(
    assessmentId,
    {
      ...updates,

      updatedAt:
        new Date().toISOString(),
    }
  );
}

/**
 * ============================================================
 * CREATE ASSESSMENT
 * ============================================================
 */

/**
 * Creates the assessment and preprocesses both
 * uploaded documents.
 */
export async function createAssessment(
  questionPaper: Express.Multer.File,
  answerSheet: Express.Multer.File,
  ownerId: string
): Promise<Assessment> {
  const now =
    new Date().toISOString();

  const questionDocumentId =
    crypto.randomUUID();

  const answerDocumentId =
    crypto.randomUUID();

  /**
   * Convert question paper into processed
   * page images and metadata.
   */
  try {
    const questionPaperDocument =
      await processDocumentFile(
        questionPaper,
        questionDocumentId
      );

    /**
     * Convert answer sheet into processed
     * page images and metadata.
     */
    const answerSheetDocument =
      await processDocumentFile(
        answerSheet,
        answerDocumentId
      );

    const assessment: Assessment = {
      ownerId,
      id: crypto.randomUUID(),

      status: "created",

      progress:
        createProgress(
          "created",
          0,
          "Assessment created successfully."
        ),

      questionPaper:
        questionPaperDocument,

      answerSheet:
        answerSheetDocument,

      questions: [],

      answers: [],

      mappings: [],
      evaluations: [],

      createdAt: now,

      updatedAt: now,
    };

    assessmentStore.create(
      assessment
    );

    return assessment;
  } catch (error) {
    await Promise.allSettled([
      deleteFile(questionPaper.path), deleteFile(answerSheet.path),
      deleteDirectory("uploads/processed/" + questionDocumentId),
      deleteDirectory("uploads/processed/" + answerDocumentId),
    ]);
    throw error;
  }
}

/**
 * ============================================================
 * GET ASSESSMENT
 * ============================================================
 */

export function getAssessmentById(
  assessmentId: string
): Assessment | undefined {
  return assessmentStore.getById(
    assessmentId
  );
}

/**
 * ============================================================
 * UPDATE STATUS
 * ============================================================
 */

export function updateAssessmentStatus(
  assessmentId: string,
  status: AssessmentStatus,
  progress: number,
  message: string
): Assessment | undefined {
  return updateAssessment(
    assessmentId,
    {
      status,

      progress:
        createProgress(
          status,
          progress,
          message
        ),
    }
  );
}

/**
 * ============================================================
 * MARK FAILED
 * ============================================================
 */

export function markAssessmentFailed(
  assessmentId: string,
  error: string
): Assessment | undefined {
  return updateAssessment(
    assessmentId,
    {
      status: "failed",

      progress:
        createProgress(
          "failed",
          100,
          "Assessment processing failed."
        ),

      error,
    }
  );
}

/**
 * ============================================================
 * QUESTION EXTRACTION
 * ============================================================
 */

export async function extractQuestionsForAssessment(
  assessmentId: string
): Promise<Assessment> {
  const assessment =
    assessmentStore.getById(
      assessmentId
    );

  if (!assessment) {
    throw new Error(
      "Assessment not found."
    );
  }

  updateAssessment(
    assessmentId,
    {
      status:
        "extracting_questions",

      progress:
        createProgress(
          "extracting_questions",
          20,
          "Extracting questions from the question paper."
        ),
    }
  );

  try {
    const questions =
      await extractAllQuestions(
        assessment
      );

    const updatedAssessment =
      updateAssessment(
        assessmentId,
        {
          status: "processing",

          progress:
            createProgress(
              "processing",
              30,
              `Extracted ${questions.length} questions successfully.`
            ),

          questions, answers: [], answerBlocks: [], answerExtraction: undefined,
          mappings: [], evaluations: [], evaluationSummary: undefined,
        }
      );

    if (!updatedAssessment) {
      throw new Error(
        "Failed to update assessment after question extraction."
      );
    }

    return updatedAssessment;
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Question extraction failed.";

    markAssessmentFailed(
      assessmentId,
      message
    );

    throw error;
  }
}

export { extractAnswerPagesForAssessment, resumeAnswerExtraction as extractAnswersForAssessment } from "./extraction.service";
