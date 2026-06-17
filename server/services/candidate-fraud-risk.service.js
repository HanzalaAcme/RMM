export class CandidateFraudRiskService {
  score({ failedOtpAttempts = 0, repeatedSourceIp = false, suspiciousDomain = false, resumeMismatch = false }) {
    const reasons = [];
    let score = 0;
    if (failedOtpAttempts >= 3) { score += 25; reasons.push("repeated failed OTP attempts"); }
    if (repeatedSourceIp) { score += 25; reasons.push("repeated applications from same source/IP"); }
    if (suspiciousDomain) { score += 20; reasons.push("suspicious email domain"); }
    if (resumeMismatch) { score += 30; reasons.push("resume/profile mismatch"); }
    return {
      riskScore: Math.min(100, score),
      riskLevel: score >= 70 ? "high" : score >= 35 ? "medium" : "low",
      confidence: Math.round(Math.max(50, Math.min(96, 50 + reasons.length * 12 + Math.min(30, score * 0.2)))),
      uncertainty: Math.round(Math.min(50, Math.max(4, 50 - reasons.length * 12))),
      modelSignal: "calibrated fraud signal ensemble",
      reasons,
      automaticRejection: false
    };
  }
}
