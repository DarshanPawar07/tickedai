import { RequestHandler } from "express";

// Hold the lock until the operation settles, even if the client disconnects.
export const running = new Set<string>();

export function lockStage(handler: RequestHandler): RequestHandler {
  return async (req, res, next) => {
    const id = String(req.params.assessmentId);
    if (running.has(id)) {
      res.status(409).json({ success: false, message: "Assessment processing is already in progress." });
      return;
    }
    running.add(id);
    try {
      await handler(req, res, next);
    } finally {
      running.delete(id);
    }
  };
}
