import multer from "multer";
import { z } from "zod";

export function apiError(req, code, message, extra = {}) {
  return { success: false, error: { code, message, ...extra }, correlation_id: req.correlationId };
}

export function errorHandler(error, req, res, _next) {
  if (error instanceof z.ZodError) {
    return res.status(400).json(apiError(req, "VALIDATION_FAILED", "Validation failed", { issues: error.issues }));
  }
  if (error instanceof multer.MulterError) {
    return res.status(400).json(apiError(req, "UPLOAD_REJECTED", error.message));
  }
  console.error(error);
  return res.status(500).json(apiError(req, "UNEXPECTED_SERVER_ERROR", "Unexpected server error"));
}
