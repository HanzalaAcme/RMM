export class CandidateDuplicateDetectionService {
  analyze({ candidate, existingCandidates = [] }) {
    const email = candidate?.email_normalized;
    const phone = candidate?.phone_normalized;
    const resumeFingerprint = candidate?.resume_fingerprint;
    const reviews = existingCandidates.map((existing) => {
      const reasons = [];
      if (email && existing.email_normalized === email) reasons.push("email");
      if (phone && existing.phone_normalized === phone) reasons.push("phone");
      if (resumeFingerprint && existing.resume_fingerprint === resumeFingerprint) reasons.push("resume_fingerprint");
      const riskScore = Math.min(100, reasons.length * 40);
      return { candidate_id: candidate?.id, match_candidate_id: existing.id, riskScore, reasons, status: riskScore >= 80 ? "block_and_review" : "manual_review" };
    }).filter((item) => item.reasons.length);
    return { reviews, automaticBlock: reviews.some((item) => item.status === "block_and_review") };
  }
}
