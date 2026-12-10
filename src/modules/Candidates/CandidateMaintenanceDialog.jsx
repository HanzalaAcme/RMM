import { useState } from "react";
import { X } from "lucide-react";
import { api } from "../../services/api.js";

const fields = [
  ["email", "Email", "email", 254],
  ["phone", "Phone", "tel", 40],
  ["current_company", "Current company", "text", 120],
  ["current_designation", "Current designation", "text", 120]
];

function profileField(profile, keys) {
  return keys.map((key) => profile[key]).find((value) => value != null && String(value).trim()) || "";
}

export default function CandidateMaintenanceDialog({ candidate, action, application, onClose, onSaved }) {
  const editing = action === "edit";
  const detaching = action === "detach";
  const archiving = action === "archive";
  const title = editing ? "Edit candidate profile" : detaching ? "Remove from requisition" : archiving ? "Archive candidate profile" : "Restore candidate profile";
  const submitLabel = editing ? "Save profile" : detaching ? "Confirm removal" : archiving ? "Archive profile" : "Restore profile";
  const profile = candidate.profile || {};
  const [initial] = useState(() => ({
    email: candidate.email || "",
    phone: candidate.phone || "",
    current_company: profileField(profile, ["current_company", "currentCompany", "company", "employer"]),
    current_designation: profileField(profile, ["current_designation", "currentDesignation", "designation", "job_title", "title"])
  }));
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const patch = Object.fromEntries(fields
    .map(([key]) => [key, String(draft[key]).trim()])
    .filter(([key, value]) => value !== String(initial[key]).trim()));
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
      <form className="modal candidate-maintenance-dialog" role="dialog" aria-modal="true" aria-labelledby="candidate-maintenance-title"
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
          <div className="candidate-add-grid candidate-maintenance-fields">
            {fields.map(([key, label, type, max], index) => (
              <label key={key}><span>{label}</span>
                <input autoFocus={index === 0} type={type} maxLength={max} disabled={busy} value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
              </label>
            ))}
          </div>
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
