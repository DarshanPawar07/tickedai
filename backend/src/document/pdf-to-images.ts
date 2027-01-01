import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import sharp from "sharp";

const render = promisify(execFile);

export async function convertPdfToImages(pdfPath: string, outputDirectory: string, pageCount: number) {
  const command = process.env.GS_BIN || (process.platform === "win32" ? "gswin64c.exe" : "gs");
  // Render in one process, preserving individual page sizes and PDF rotation.
  await render(command, [
    "-dSAFER", "-dBATCH", "-dNOPAUSE", "-dPDFSTOPONERROR", "-dAutoRotatePages=/None",
    "-sDEVICE=png16m", "-r150", "-dTextAlphaBits=4", "-dGraphicsAlphaBits=4",
    "-dLastPage=" + pageCount, "-sOutputFile=page-%d.png", "-f", path.resolve(pdfPath),
  ], { cwd: outputDirectory, timeout: 120000, windowsHide: true });

  const pages = [];
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    const imagePath = path.join(outputDirectory, "page-" + pageNumber + ".png");
    const { width, height } = await sharp(imagePath).metadata();
    if (!width || !height) throw new Error("Missing rendered page dimensions.");
    pages.push({ pageNumber, imagePath, width, height });
  }
  return pages;
}
