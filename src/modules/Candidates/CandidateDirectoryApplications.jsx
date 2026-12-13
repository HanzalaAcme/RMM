import { useState } from "react";
import { createPortal } from "react-dom";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { CandidateApplicationActions, CandidateRequisitionAttach } from "./CandidateApplicationActions.jsx";
import CandidateMaintenanceDialog from "./CandidateMaintenanceDialog.jsx";
import { liveCandidateApplications, removableCandidateApplications } from "./candidateApplications.js";

export default function CandidateDirectoryApplications({
  id, candidate, requisitions, onClose, onNavigate, onAttach, onChanged, onApplicationTransition
}) {
  const [detaching, setDetaching] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const applications = candidate.applications || [];
  const activeIds = new Set(liveCandidateApplications(candidate).map((application) => application.id));
  const removableIds = new Set(removableCandidateApplications(candidate).map((application) => application.id));
  const workflowLocked = candidate.workflow_control?.can_act === false;
  const canAttach = !workflowLocked && activeIds.size === 0 && requisitions.length > 0;

  async function refresh(update) {
    setFeedback(update);
    try {
      await onChanged(candidate.id, update.path);
    } catch {
      setFeedback({ ...update, message: update.message + " Refresh the directory to see the changes." });
    }
  }

  return (
    <section id={id} className="candidate-directory-applications" aria-label={`Applications for ${candidate.full_name}`}>
      <div className="candidate-card-applications-heading">
        <h3>Applications</h3>
        <span>{activeIds.size} active</span>
      </div>
      {feedback && (
        <div className="success-banner" role="status">
          {feedback.message} {feedback.path && <button className="small-action ghost-action" type="button" onClick={() => onNavigate(feedback.path)}>{feedback.label}</button>}
        </div>
      )}
      {applications.length > 0 && (
        <ul className="candidate-card-application-list">
          {applications.map((application) => (
            <li key={application.id}>
              <div className="candidate-card-application-title">
                <strong>{[application.req_code, application.requisition_title].filter(Boolean).join(" · ")}</strong>
                <StatusPill value={application.stage || application.status} />
              </div>
              <p className="muted-copy">{[
                application.status !== application.stage ? application.status : null,
                application.score == null ? null : `${application.score}% match`
              ].filter(Boolean).join(" · ") || "Match score pending"}</p>
              <CandidateApplicationActions
                key={`${application.stage}:${application.status}`}
                application={application}
                canAdvance={!workflowLocked && activeIds.has(application.id) && application.can_act !== false}
                onApplicationTransition={onApplicationTransition}
                onRemove={removableIds.has(application.id) ? () => setDetaching(application) : undefined}
                onQueued={refresh}
              />
            </li>
          ))}
        </ul>
      )}
      {canAttach ? (
        <CandidateRequisitionAttach requisitions={requisitions} onCancel={onClose} onAttach={async (requisitionId) => {
          await onAttach(candidate, requisitionId);
          await refresh({ message: "Candidate attached to the requisition." });
        }} />
      ) : applications.length === 0 && <p className="muted-copy">No applications are tied to this candidate yet.</p>}
      {detaching && createPortal(
        <CandidateMaintenanceDialog candidate={candidate} action="detach" application={detaching}
          onClose={() => setDetaching(null)} onSaved={(message) => {
            setDetaching(null);
            refresh({ message });
          }} />, document.body
      )}
    </section>
  );
}
