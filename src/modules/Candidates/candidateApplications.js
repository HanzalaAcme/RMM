const closedApplicationStatuses = new Set(["Rejected", "Closed", "Withdrawn", "Client Rejected", "Removed"]);

export function liveCandidateApplications(candidate) {
  return (candidate?.applications || []).filter((application) => !closedApplicationStatuses.has(application.status));
}

export function removableCandidateApplications(candidate) {
  return liveCandidateApplications(candidate).filter((app) =>
    app.can_act !== false && app.stage !== "Hired" && !["Hired", "Joined", "Client Submitted", "Submitted to Client", "Client Review"].includes(app.status)
  );
}
