import { lockStage } from "../middleware/assessment-lock";
import { Router } from "express";

import {
  extractQuestionsController,
  extractAnswersController,
  extractAnswerPagesController,
} from "../controllers/extraction.controller";
import {
  resumeAnswerExtractionController,
} from "../controllers/answer-extraction.controller";

import {
  debugAnswerAggregation,
} from "../controllers/extraction-debug.controller";
const router = Router();

import {
  evaluateSingleQuestionController,
} from "../controllers/evaluation.controller";

router.post(
  "/questions/:assessmentId",
  lockStage(extractQuestionsController)
);

router.post(
  "/answers/:assessmentId",
  lockStage(extractAnswersController)
);

router.post(
  "/answers/:assessmentId/resume",
  lockStage(resumeAnswerExtractionController)
);
/**
 * Development/test endpoint.
 *
 * Example:
 * POST /api/extraction/answers/:id/pages?startPage=1&endPage=7
 */
router.post(
  "/answers/:assessmentId/pages",
  lockStage(extractAnswerPagesController)
);
if (process.env.NODE_ENV === "development") router.get(
  "/debug/answers/:assessmentId",
  debugAnswerAggregation
);

router.post(
  "/evaluation/:assessmentId/:questionId",
  lockStage(evaluateSingleQuestionController)
);

export default router;