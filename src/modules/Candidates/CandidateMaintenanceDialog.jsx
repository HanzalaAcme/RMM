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

export default function CandidateMaintenanceDialog({ candidate, action, applications, onClose, onSaved }) {
  const editing = action === "edit";
  const profile = candidate.profile || {};
  const [initial] = useState(() => ({
    email: candidate.email || "",
    phone: candidate.phone || "",
    current_company: profileField(profile, ["current_company", "currentCompany", "company", "employer"]),
    current_designation: profileField(profile, ["current_designation", "currentDesignation", "designation", "job_title", "title"])
  }));
  const [draft, setDraft] = useState(initial);
  const [applicationId, setApplicationId] = useState(String(applications[0]?.id ?? ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selected = applications.find((application) => String(application.id) === applicationId);
  const patch = Object.fromEntries(fields
    .map(([key]) => [key, String(draft[key]).trim()])
    .filter(([key, value]) => value !== String(initial[key]).trim()));
  const canSave = editing ? Object.keys(patch).length > 0 : Boolean(selected);

  async function submit(event) {
    event.preventDefault();
    if (!canSave || busy) return;
    setBusy(true);
    setError("");
    try {
      if (editing) {
        await api("/api/candidates/" + candidate.id + "/profile", { method: "PATCH", body: JSON.stringify(patch) });
      } else {
        await api("/api/requisitions/" + selected.requisition_id + "/applications/" + selected.id, { method: "DELETE" });
      }
    } catch (error) {
      setError(error.message || "The change could not be saved.");
      setBusy(false);
      return;
    }
    onSaved(editing ? "Candidate profile updated." : "Candidate removed from " + (selected.req_code || "the requisition") + ".");
  }

  return (
    <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
      <form className="modal candidate-maintenance-dialog" role="dialog" aria-modal="true" aria-labelledby="candidate-maintenance-title"
        onSubmit={submit} onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Escape" && !busy) onClose(); }}>
        <div className="candidate-add-head">
          <div>
            <h2 id="candidate-maintenance-title">{editing ? "Edit candidate profile" : "Remove from requisition"}</h2>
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
        ) : (
          <div className="candidate-add-grid candidate-maintenance-fields">
            <label className="candidate-add-wide"><span>Requisition</span>
              <select autoFocus value={applicationId} disabled={busy} onChange={(event) => setApplicationId(event.target.value)}>
                {applications.map((app) => <option key={app.id} value={app.id}>{app.req_code || "Requisition " + app.requisition_id}{app.requisition_title ? " — " + app.requisition_title : ""}</option>)}
              </select>
            </label>
            <p className="muted-copy candidate-add-wide">The candidate will stay in the talent pool with their application history.</p>
          </div>
        )}
        <div className="candidate-add-actions">
          <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="primary-button" type="submit" disabled={busy || !canSave}>
            {busy ? "Saving…" : editing ? "Save profile" : "Remove candidate"}
          </button>
        </div>
      </form>
    </div>
  );
}
