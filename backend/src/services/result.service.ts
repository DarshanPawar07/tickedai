import { buildEvaluationSummary } from "./summary";
import {
  Assessment,
} from "../types/assessment";

import {
  EvaluationResult,
  AssessmentEvaluationSummary,
} from "../types/evaluation";

import {
  assessmentStore,
} from "../storage/assessment.store";

/**
 * ============================================================
 * FRONTEND RESULT TYPES
 * ============================================================
 */

export interface QuestionResult {
  excluded: boolean;
  questionId: string;

  questionNumber: string;

  questionText: string;

  maxMarks: number;

  answerId: string | null;

  answerText: string | null;

  mappingStatus: string | null;

  mappingConfidence: number | null;

  score: number;

  percentage: number;

  evaluation: string;

  strengths: string[];

  weaknesses: string[];

  evaluationConfidence: number | null;
}

export interface AssessmentResult {
  reviewAnswers: { id: string; text: string; pages: number[] }[];
  assessmentId: string;

  status: string;

  progress: {
    currentStep: string;

    progress: number;

    message: string;
  };

  summary: AssessmentEvaluationSummary;

  questions: QuestionResult[];

  createdAt: string;

  updatedAt: string;
}

/**
 * ============================================================
 * HELPERS
 * ============================================================
 */

function getMaxMarks(
  value: number | undefined,
  questionNumber: string
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value <= 0
  ) {
    throw new Error(
      `Invalid maximum marks for question ${questionNumber}.`
    );
  }

  return value;
}

export function getAssessmentResult(
  assessmentId: string
): AssessmentResult {
  const assessment =
    assessmentStore.getById(
      assessmentId
    );

  if (!assessment) {
    throw new Error(
      "Assessment not found."
    );
  }

  const evaluations =
    assessment.evaluations ??
    [];

  /**
   * Index evaluations by question.
   */
  const evaluationsByQuestionId =
    new Map(
      evaluations.map(
        (
          evaluation
        ) => [
          evaluation.questionId,
          evaluation,
        ]
      )
    );

  /**
   * Index mappings by question.
   */
  const mappingsByQuestionId = new Map<string, Assessment["mappings"][number]>();
  for (const mapping of assessment.mappings) {
    if (!mapping.questionId) continue;
    const previous = mappingsByQuestionId.get(mapping.questionId);
    if (!previous || mapping.status === "matched" ||
        (mapping.status === "ambiguous" && previous.status !== "matched")) {
      mappingsByQuestionId.set(mapping.questionId, mapping);
    }
  }

  /**
   * Index answers by ID.
   */
  const answersById =
    new Map(
      assessment.answers.map(
        (
          answer
        ) => [
          answer.id,
          answer,
        ]
      )
    );

  /**
   * Keep questions in canonical order.
   */
  const orderedQuestions =
    [
      ...assessment.questions,
    ].sort(
      (
        a,
        b
      ) =>
        a.order -
        b.order
    );

  const questions:
    QuestionResult[] =
    orderedQuestions.map(
      (
        question
      ) => {
        const mapping =
          mappingsByQuestionId.get(
            question.id
          );

        const evaluation =
          evaluationsByQuestionId.get(
            question.id
          );

        const answer =
          mapping?.answerId
            ? answersById.get(
                mapping.answerId
              )
            : undefined;

        const maxMarks =
          getMaxMarks(
            question.maxMarks,
            question.number
          );

        return {
          excluded: assessment.evaluationSummary?.excludedQuestionIds?.includes(question.id) ?? false,
          questionId:
            question.id,

          questionNumber:
            question.number,

          questionText:
            question.text,

          maxMarks,

          answerId:
            answer?.id ??
            mapping?.answerId ??
            null,

          answerText:
            answer?.text ??
            null,

          mappingStatus:
            mapping?.status ??
            null,

          mappingConfidence:
            typeof mapping?.confidence ===
            "number"
              ? mapping.confidence
              : null,

          score:
            evaluation?.score ??
            0,

          percentage:
            evaluation?.percentage ??
            0,

          evaluation:
            evaluation?.evaluation ??
            (
              mapping?.status ===
              "unanswered"
                ? "No answer was provided for this question."
                : "This question has not been evaluated yet."
            ),

          strengths:
            evaluation?.strengths ??
            [],

          weaknesses:
            evaluation?.weaknesses ??
            (
              mapping?.status ===
              "unanswered"
                ? [
                    "No answer provided.",
                  ]
                : []
            ),

          evaluationConfidence:
            typeof evaluation?.confidence ===
            "number"
              ? evaluation.confidence
              : null,
        };
      }
    );

  const summary =
    assessment.evaluationSummary ??
    buildEvaluationSummary(
      assessment,
      evaluations
    );

  const graded = new Set(evaluations.map(e => e.answerId));
  const reviewAnswers = assessment.answers.filter(a => !graded.has(a.id)).map(a => ({
    id: a.id, text: a.text, pages: [...new Set(a.regions.map(r => r.page))],
  }));
  return {
    assessmentId,
    reviewAnswers,

    status:
      assessment.status,

    progress: {
      currentStep:
        assessment.progress.currentStep,

      progress:
        assessment.progress.progress,

      message:
        assessment.progress.message,
    },

    summary,

    questions,

    createdAt:
      assessment.createdAt,

    updatedAt:
      assessment.updatedAt,
  };
}