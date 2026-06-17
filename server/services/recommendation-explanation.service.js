export class CandidateRecommendationExplanationService {
  explain({ matchedSkills = [], missingSkills = [], score = 0, riskFactors = [], aiText = null }) {
    return {
      matched_skills: matchedSkills,
      missing_skills: missingSkills,
      experience_fit: score >= 75 ? "Strong" : score >= 55 ? "Moderate" : "Needs review",
      education_fit: "Review documented education against requisition policy",
      assessment_interview_impact: "Assessment and interview signals are advisory and require recruiter review",
      risk_factors: riskFactors,
      recommended_next_step: score >= 75 ? "Shortlist for recruiter review" : "Request manual review before progression",
      natural_language_summary: aiText || "Rule-based explanation generated because the AI provider was unavailable or not configured."
    };
  }
}
