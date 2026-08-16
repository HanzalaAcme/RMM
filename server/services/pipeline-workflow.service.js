export const STAGE_ORDER = ["Applied", "Screening", "HM Review", "Interview", "Offer", "Pre-boarding", "Hired"];

export const STAGE_LABELS = {
  Applied: "Applied",
  Screening: "AI Screening Test",
  "HM Review": "HR Review",
  Interview: "L1 Interview",
  Offer: "Offer",
  "Pre-boarding": "Pre-boarding",
  Hired: "Hired"
};

const TRANSITIONS = {
  Applied: [
    { target_stage: "Screening", label: "Move to AI Screening Test", required_permission: "pipeline:advance", confirmation_required: false, reason_required: false },
    { target_stage: "HM Review", label: "Move to HR Review", required_permission: "pipeline:advance", confirmation_required: false, reason_required: false },
    { target_stage: "Applied", label: "Hold application", required_permission: "pipeline:hold", confirmation_required: true, reason_required: true, status: "On Hold" }
  ],
  Screening: [
    { target_stage: "HM Review", label: "Send to HR Review", required_permission: "pipeline:advance", confirmation_required: false, reason_required: false },
    { target_stage: "Interview", label: "Move to L1 Interview", required_permission: "pipeline:advance", confirmation_required: false, reason_required: false },
    { target_stage: "Screening", label: "Hold candidate", required_permission: "pipeline:hold", confirmation_required: true, reason_required: true, status: "On Hold" }
  ],
  "HM Review": [
    { target_stage: "Interview", label: "Move to L1 Interview", required_permission: "pipeline:advance", confirmation_required: false, reason_required: false },
    { target_stage: "Screening", label: "Return to AI Screening Test", required_permission: "pipeline:return", confirmation_required: true, reason_required: true }
  ],
  Interview: [
    { target_stage: "Offer", label: "Prepare offer", required_permission: "offer:create", confirmation_required: true, reason_required: false },
    { target_stage: "HM Review", label: "Return to HR Review", required_permission: "pipeline:return", confirmation_required: true, reason_required: true }
  ],
  Offer: [
    { target_stage: "Pre-boarding", label: "Start pre-boarding", required_permission: "offer:issue", confirmation_required: true, reason_required: false },
    { target_stage: "Interview", label: "Return to L1 Interview", required_permission: "pipeline:return", confirmation_required: true, reason_required: true }
  ],
  "Pre-boarding": [
    { target_stage: "Hired", label: "Mark hired", required_permission: "hire:complete", confirmation_required: true, reason_required: false },
    { target_stage: "Offer", label: "Return to offer", required_permission: "pipeline:return", confirmation_required: true, reason_required: true }
  ],
  Hired: []
};

export function allowedTransitionsFor(application = {}) {
  const stage = application.stage || "Applied";
  if (stage === "Hired" || ["Rejected", "Withdrawn", "Closed"].includes(application.status)) return [];
  const transitions = TRANSITIONS[stage] || [];
  return transitions.map((transition) => ({
    target_stage: transition.target_stage,
    label: transition.label,
    required_permission: transition.required_permission,
    confirmation_required: transition.confirmation_required,
    reason_required: transition.reason_required,
    status: transition.status || "Active"
  }));
}

export function validateTransition(application, requested) {
  const allowed = allowedTransitionsFor(application);
  const match = allowed.find((transition) => transition.target_stage === requested.stage && (!requested.status || requested.status === transition.status));
  if (!match) {
    return {
      ok: false,
      code: "INVALID_STAGE_TRANSITION",
      message: `Cannot move application from ${application.stage} to ${requested.stage}`
    };
  }
  if (match.reason_required && !String(requested.reason || requested.notes || "").trim()) {
    return {
      ok: false,
      code: "TRANSITION_REASON_REQUIRED",
      message: `${match.label} requires a reason`
    };
  }
  if (match.confirmation_required && requested.confirmed !== true) {
    return {
      ok: false,
      code: "TRANSITION_CONFIRMATION_REQUIRED",
      message: `${match.label} requires explicit confirmation`
    };
  }
  return { ok: true, transition: match };
}
