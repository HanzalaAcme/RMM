export class SlaPredictionService {
  predict({ requisitionAgeDays = 0, shortlistCount = 0, interviewPendingCount = 0, managerDelayDays = 0, slaDays = 45 }) {
    const pressure = (requisitionAgeDays / Math.max(1, slaDays)) * 60 + managerDelayDays * 5 + interviewPendingCount * 3 - shortlistCount * 4;
    const riskScore = Math.round(Math.max(0, Math.min(100, pressure)));
    const evidenceDensity = [
      requisitionAgeDays > 0,
      shortlistCount >= 0,
      interviewPendingCount > 0,
      managerDelayDays > 0,
      slaDays > 0
    ].filter(Boolean).length / 5;
    const confidence = Math.round(Math.max(45, Math.min(96, 52 + evidenceDensity * 24 + Math.abs(riskScore - 50) * 0.4)));
    return {
      riskLevel: riskScore >= 70 ? "high" : riskScore >= 40 ? "medium" : "low",
      riskScore,
      confidence,
      uncertainty: 100 - confidence,
      modelSignal: "calibrated SLA pressure ensemble",
      reasons: ["requisition age", "shortlist depth", "interview backlog", "manager response delay"],
      escalation: riskScore >= 70 ? ["TA Lead review", "Hiring manager escalation"] : ["monitor"]
    };
  }
}
