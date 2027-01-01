import { assessmentStore } from "../storage/assessment.store";
import { deleteDirectory, deleteFile } from "../storage/file.store";
import { lockStage } from "../middleware/assessment-lock";
import path from "node:path";
import { Router } from "express";

import {
  createAssessmentController,
  getAssessmentController,
} from "../controllers/assessment.controller";

import { assessmentUpload } from "../middleware/upload.middleware";

const router = Router();

router.post("/", assessmentUpload, createAssessmentController);

router.get("/:assessmentId", getAssessmentController);

router.delete(
  "/:assessmentId",
  lockStage(async (req, res) => {
    const id = String(req.params.assessmentId);
    const record = assessmentStore.getById(id)!;
    const docs = [record.questionPaper, record.answerSheet];
    const roots = ["questions", "answers"];
    for (const [i, doc] of docs.entries()) {
      if (
        !/^[0-9a-f-]{36}$/i.test(doc.id) ||
        path.dirname(path.resolve(doc.path)) !==
          path.resolve("uploads", roots[i])
      ) {
        res
          .status(409)
          .json({
            message: "Storage location changed. Contact the administrator.",
          });
        return;
      }
    }
    for (const doc of docs) {
      await deleteFile(doc.path);
      await deleteDirectory(path.resolve("uploads", "processed", doc.id));
    }
    assessmentStore.delete(id);
    res.json({ success: true });
  }),
);

export default router;
