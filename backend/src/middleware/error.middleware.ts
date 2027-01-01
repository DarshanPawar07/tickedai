import { Request, Response, NextFunction } from "express";
import multer from "multer";

export function errorMiddleware(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {

  if (error instanceof SyntaxError && "status" in error && error.status === 400) {
    res.status(400).json({message:"Invalid JSON."});
    return;
  }
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      res.status(400).json({
        success: false,
        message: "File size exceeds the 20 MB limit.",
      });

      return;
    }

    res.status(400).json({
      success: false,
      message: `Upload error: ${error.message}`,
    });

    return;
  }

  const message = error instanceof Error ? error.message : "";
  if (/^Assessment not found/i.test(message)) {
    res.status(404).json({ success: false, message: "Assessment not found." });
    return;
  }
  if (_req.method === "POST" && _req.path.replace(/\/$/, "") === "/api/assessment") {
    const unavailable = (error as NodeJS.ErrnoException)?.code === "ENOENT";
    res.status(unavailable ? 503 : 400).json({
      success: false,
      message: unavailable ? "Document renderer unavailable. Check Ghostscript installation." :
        "Use readable, unencrypted PDFs (up to 100 pages each) or supported images.",
    });
    return;
  }
  const invalid = /^(Invalid page range|Extract questions first|Questions must|Answers must)/.test(message);
  res.status(invalid ? 400 : 500).json({
    success: false, message: invalid ? message : "Unable to complete this request.",
  });
}
