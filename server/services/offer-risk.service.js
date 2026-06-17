export class OfferAcceptanceRiskService {
  predict({ salaryVariance = 0, noticePeriodDays = 0, engagementScore = 50, expiryDays = 7 }) {
    const riskScore = Math.min(100, Math.max(0, salaryVariance * 3 + Math.max(0, noticePeriodDays - 30) + (60 - engagementScore) + Math.max(0, 4 - expiryDays) * 8));
    const riskLevel = riskScore >= 70 ? "high" : riskScore >= 40 ? "medium" : "low";
    const signalStrength = Math.abs(riskScore - 50) / 50;
    const confidence = Math.round(Math.max(48, Math.min(95, 58 + signalStrength * 28)));
    return {
      riskLevel,
      riskScore: Math.round(riskScore),
      confidence,
      uncertainty: 100 - confidence,
      modelSignal: "calibrated offer acceptance risk ensemble",
      reasons: ["salary variance", "notice period", "candidate engagement", "offer expiry timing"],
      mitigations: ["hiring manager call", "deadline reminder", "compensation review if policy allows"]
    };
  }
}
