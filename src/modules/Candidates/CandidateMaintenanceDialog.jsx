import { useState } from "react";
import { X } from "lucide-react";
import { api } from "../../services/api.js";
import CandidateProfileFields, { candidateProfilePatch, candidateProfileValues } from "./CandidateProfileFields.jsx";

export default function CandidateMaintenanceDialog({ candidate, action, application, onClose, onSaved }) {
  const editing = action === "edit";
  const detaching = action === "detach";
  const archiving = action === "archive";
  const title = editing ? "Edit candidate profile" : detaching ? "Remove from requisition" : archiving ? "Archive candidate profile" : "Restore candidate profile";
  const submitLabel = editing ? "Save profile" : detaching ? "Confirm removal" : archiving ? "Archive profile" : "Restore profile";
  const [initial] = useState(() => editing ? candidateProfileValues(candidate) : {});
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const patch = editing ? candidateProfilePatch(initial, draft) : {};
  const canSave = editing ? Object.keys(patch).length > 0 : !detaching || Boolean(application);

  async function submit(event) {
    event.preventDefault();
    if (!canSave || busy) return;
    setBusy(true);
    setError("");
    try {
      if (editing) {
        await api("/api/candidates/" + candidate.id + "/profile", { method: "PATCH", body: JSON.stringify(patch) });
      } else if (detaching) {
        await api("/api/requisitions/" + application.requisition_id + "/applications/" + application.id, { method: "DELETE" });
      } else {
        await api("/api/candidates/" + candidate.id + "/directory-status", {
          method: "PATCH", body: JSON.stringify({ archived: archiving })
        });
      }
    } catch (error) {
      setError(error.message || "The change could not be saved.");
      setBusy(false);
      return;
    }
    onSaved(editing ? "Candidate profile updated."
      : detaching ? "Candidate removed from " + (application.req_code || "the requisition") + "."
      : archiving ? "Candidate archived from the directory." : "Candidate restored to the directory.");
  }

  return (
    <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
      <form className={`modal candidate-maintenance-dialog${editing ? " candidate-profile-edit-dialog" : ""}`} role="dialog" aria-modal="true" aria-labelledby="candidate-maintenance-title"
        onSubmit={submit} onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Escape" && !busy) onClose(); }}>
        <div className="candidate-add-head">
          <div>
            <h2 id="candidate-maintenance-title">{title}</h2>
            <p>{candidate.full_name}</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close dialog" onClick={onClose} disabled={busy}><X size={18} /></button>
        </div>
        {error && <p className="form-error-summary" role="alert">{error}</p>}
        {editing ? (
          <CandidateProfileFields initial={initial} draft={draft} disabled={busy}
            onChange={(key, value) => setDraft((current) => ({ ...current, [key]: value }))} />
        ) : detaching ? (
          <div className="candidate-add-grid candidate-maintenance-fields">
            <p className="candidate-add-wide"><strong>{application.req_code || "Requisition " + application.requisition_id}</strong>
              {application.requisition_title && " — " + application.requisition_title}
            </p>
            <p className="muted-copy candidate-add-wide">The candidate will stay in the talent pool with their application history.</p>
          </div>
        ) : (
          <p className="muted-copy candidate-maintenance-fields">{archiving
            ? "This profile will be hidden from the directory and requisition picker. Existing applications and history will stay available."
            : "This profile will appear in the directory and can be added to a requisition when eligible."}</p>
        )}
        <div className="candidate-add-actions">
          <button className="secondary-button" type="button" autoFocus={!editing} onClick={onClose} disabled={busy}>Cancel</button>
          <button className="primary-button" type="submit" disabled={busy || !canSave}>
            {busy ? "Saving…" : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
