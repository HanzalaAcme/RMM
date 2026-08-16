import { useState } from "react";
import { Check, Loader2 } from "lucide-react";

export default function PipelineTransitionDialog({ request, onCancel, onConfirm }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const transition = request?.transition;
  const card = request?.card;
  if (!request || !transition || !card) return null;

  async function submit(event) {
    event.preventDefault();
    if (transition.reason_required && !reason.trim()) return;
    setBusy(true);
    try {
      await onConfirm({ reason: reason.trim(), confirmed: Boolean(transition.confirmation_required) });
      setReason("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop transition-modal-backdrop" role="presentation">
      <form className="modal transition-modal" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="transition-title">
        <div className="modal-heading">
          <div>
            <span>Pipeline transition review</span>
            <h2 id="transition-title">{transition.label}</h2>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close transition review">Close</button>
        </div>
        <div className="transition-summary-grid">
          <div><span>Candidate</span><strong>{card.candidate.full_name}</strong></div>
          <div><span>Requisition</span><strong>{card.requisition.req_code}</strong></div>
          <div><span>Current stage</span><strong>{card.stage}</strong></div>
          <div><span>Next stage</span><strong>{transition.target_stage}</strong></div>
        </div>
        <p className="muted-copy">
          {transition.manual_override
            ? "This is a recruiter-directed manual routing action from the candidate workspace. A reason is required and the override is stored in the audit trail."
            : "This transition is checked by the backend state machine. Recruiter notes are stored with the application event for audit and later review."}
        </p>
        <label className="transition-reason-field">
          Reason {transition.reason_required ? <em>required</em> : <span>optional</span>}
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Add recruiter context, manager decision, candidate request, or exception rationale."
            rows={4}
          />
        </label>
        <div className="modal-actions">
          <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="primary-button" type="submit" disabled={busy || (transition.reason_required && !reason.trim())}>
            {busy ? <Loader2 className="spin" size={16} /> : <Check size={16} />}
            Confirm transition
          </button>
        </div>
      </form>
    </div>
  );
}
