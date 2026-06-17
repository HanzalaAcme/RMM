import express from "express";
import { z } from "zod";

export function createCandidatesRouter({
  all,
  audit,
  candidateRows,
  roleFromReq,
  tenantId,
  requireStaff,
  requireRole,
  normalizeText,
  candidateDto
}) {
  const router = express.Router();

  router.get("/candidates", requireStaff, requireRole("Admin", "TA Lead", "Recruiter", "Hiring Manager"), (req, res) => {
    res.json({
      candidates: candidateRows(roleFromReq(req)),
      duplicate_policy: {
        exact_email_or_phone: "Block and review merge",
        probable_name_match: "Manual review",
        protected_fields_excluded: ["age", "gender", "religion", "marital_status", "photo"]
      }
    });
  });

  router.post("/candidates/detect-duplicates", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
    const body = z.object({
      candidate_id: z.coerce.number().optional(),
      full_name: z.string().min(2),
      email: z.string().email().optional().or(z.literal("")),
      phone: z.string().optional().or(z.literal(""))
    }).parse(req.body);
    const normalizedEmail = body.email ? body.email.toLowerCase() : null;
    const normalizedPhone = body.phone ? body.phone.replace(/\D/g, "") : null;
    const stopTokens = new Set(["al", "bin", "bint", "ibn", "the", "mr", "mrs", "ms"]);
    const nameTokens = normalizeText(body.full_name)
      .split(/\s+/)
      .filter((token) => token.length > 1 && !stopTokens.has(token));
    const tokens = new Set(nameTokens);
    const queryNumericTokens = nameTokens.filter((token) => /^\d+$/.test(token));
    const candidates = all("SELECT * FROM candidates WHERE tenant_id = ?", tenantId())
      .filter((candidate) => Number(candidate.id) !== Number(body.candidate_id || 0));
    const matches = candidates.map((candidate) => {
      const candidateNameTokens = normalizeText(candidate.full_name)
        .split(/\s+/)
        .filter((token) => token.length > 1 && !stopTokens.has(token));
      const candidateTokens = new Set(candidateNameTokens);
      const candidateNumericTokens = candidateNameTokens.filter((token) => /^\d+$/.test(token));
      const conflictingNumericName = queryNumericTokens.length
        && candidateNumericTokens.length
        && !queryNumericTokens.some((token) => candidateNumericTokens.includes(token));
      const overlap = [...tokens].filter((token) => candidateTokens.has(token)).length;
      const overlapRatio = overlap / Math.max(1, Math.min(tokens.size, candidateTokens.size));
      const reasons = [];
      let score = 0;
      if (normalizedEmail && candidate.email_normalized === normalizedEmail) reasons.push("email");
      if (normalizedPhone && candidate.phone_normalized === normalizedPhone) reasons.push("phone");
      if (reasons.includes("email")) score += 98;
      if (reasons.includes("phone")) score += 95;
      if (!conflictingNumericName && overlap >= 2 && overlapRatio >= 0.8) {
        reasons.push("strong name similarity");
        score += Math.round(overlapRatio * 70);
      } else if (!conflictingNumericName && overlap >= 2 && overlapRatio >= 0.6) {
        reasons.push("possible name similarity");
        score += Math.round(overlapRatio * 55);
      }
      return { candidate, reasons, score };
    }).filter((item) => item.reasons.length > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((item) => ({
        candidate: candidateDto(item.candidate, roleFromReq(req)),
        reasons: item.reasons,
        confidence: Math.min(99, Math.max(35, item.score))
      }));
    audit(req, "Candidate", 0, "duplicate.checked", null, { full_name: body.full_name, matches: matches.length });
    res.json({
      matches,
      policy: matches.some((match) => match.reasons.includes("email") || match.reasons.includes("phone"))
        ? "Block and review merge"
        : matches.length
          ? "Manual review"
          : "Clear to create"
    });
  });

  return router;
}
