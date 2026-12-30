import { useEffect, useState } from "react";
import { Loader2, Pencil, Plus, Send } from "lucide-react";
import { api } from "../../services/api.js";

const defaultForm = {
  title: "People Analytics Manager",
  department_id: "",
  location_id: "",
  hiring_manager_id: "",
  sales_approver_id: "",
  recruiter_id: "",
  grade: "G7",
  band: "Professional",
  openings: 1,
  target_start_date: "2026-07-20",
  budget_min: 30000,
  budget_max: 42000,
  currency: "AED",
  employment_type: "Permanent",
  work_mode: "Hybrid",
  sla_days: 35,
  required_skills: "People analytics, SQL, Power BI, HR reporting",
  nice_to_have: "Arabic, GCC HR metrics",
  jd_summary: "Lead people analytics reporting, workforce dashboards, and HR decision support."
};

function buildFormSeed(masterData, initialData) {
  if (initialData) {
    return {
      sales_approver_id: "",
      title: initialData.title || defaultForm.title,
      department_id: initialData.department_id || masterData?.departments?.[0]?.id || "",
      location_id: initialData.location_id || masterData?.locations?.[0]?.id || "",
      hiring_manager_id: initialData.hiring_manager_id || masterData?.users?.[0]?.id || "",
      recruiter_id: initialData.recruiter_id || masterData?.users?.[1]?.id || masterData?.users?.[0]?.id || "",
      grade: initialData.grade || defaultForm.grade,
      band: initialData.band || defaultForm.band,
      openings: initialData.openings ?? defaultForm.openings,
      target_start_date: (initialData.target_start_date || defaultForm.target_start_date).slice(0, 10),
      budget_min: initialData.budget_min ?? defaultForm.budget_min,
      budget_max: initialData.budget_max ?? defaultForm.budget_max,
      currency: initialData.currency || defaultForm.currency,
      employment_type: initialData.employment_type || defaultForm.employment_type,
      work_mode: initialData.work_mode || defaultForm.work_mode,
      sla_days: initialData.sla_days ?? defaultForm.sla_days,
      required_skills: (initialData.required_skills || []).join(", ") || defaultForm.required_skills,
      nice_to_have: (initialData.nice_to_have || []).join(", ") || defaultForm.nice_to_have,
      jd_summary: initialData.jd_summary || defaultForm.jd_summary
    };
  }

  return {
    ...defaultForm,
    department_id: masterData?.departments?.[0]?.id || "",
    location_id: masterData?.locations?.[0]?.id || "",
    hiring_manager_id: masterData?.users?.[0]?.id || "",
    recruiter_id: masterData?.users?.[1]?.id || masterData?.users?.[0]?.id || ""
  };
}

export default function CreateRequisitionDialog({ open, onClose, masterData, role, onCreated, onSaved, mode = "create", initialData = null }) {
  const [form, setForm] = useState(defaultForm);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    if (!open) return;
    setForm(buildFormSeed(masterData, initialData));
    setFormError("");
    setFieldErrors({});
  }, [open, masterData, initialData]);

  if (!open) return null;

  async function submit(event) {
    event.preventDefault();
    const nextErrors = {};
    if (form.title.trim().length < 3) nextErrors.title = "Enter a role title.";
    if (!form.department_id) nextErrors.department_id = "Select a department.";
    if (!form.location_id) nextErrors.location_id = "Select a location.";
    if (!form.hiring_manager_id) nextErrors.hiring_manager_id = "Select a hiring manager.";
    if (!form.recruiter_id) nextErrors.recruiter_id = "Select a recruiter.";
    if (Number(form.openings) < 1) nextErrors.openings = "Openings must be at least 1.";
    if (Number(form.budget_max) < Number(form.budget_min)) nextErrors.budget_max = "Maximum budget must be greater than minimum budget.";
    if (form.required_skills.split(",").map((item) => item.trim()).filter(Boolean).length < 1) nextErrors.required_skills = "Add at least one required skill.";
    if (form.jd_summary.trim().length < 40) nextErrors.jd_summary = "Add a job description summary of at least 40 characters.";
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setFormError("Check the highlighted fields before routing this requisition.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      const payload = {
        ...form,
        sales_approver_id: form.sales_approver_id || undefined,
        required_skills: form.required_skills.split(",").map((item) => item.trim()).filter(Boolean),
        nice_to_have: form.nice_to_have.split(",").map((item) => item.trim()).filter(Boolean)
      };
      const response = mode === "edit" && initialData?.id
        ? await api(`/api/requisitions/${initialData.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload)
        })
        : await api(`/api/requisitions`, {
          method: "POST",
          headers: { "Idempotency-Key": crypto.randomUUID() },
          body: JSON.stringify(payload)
        });

      if (mode === "edit") onSaved?.(response);
      else onCreated(response);
      onClose();
    } catch (err) {
      setFormError(err.message || `Could not ${mode === "edit" ? "save changes" : "create requisition"}`);
    } finally {
      setBusy(false);
    }
  }

  const set = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value });
    setFieldErrors((current) => ({ ...current, [key]: "" }));
  };

  function FieldError({ name }) {
    return fieldErrors[name] ? <small className="field-error">{fieldErrors[name]}</small> : null;
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="modal requisition-dialog" role="dialog" aria-modal="true" aria-labelledby="create-requisition-title" onSubmit={submit}>
        <div className="modal-heading requisition-dialog__header">
          <div>
            <span>{mode === "edit" ? "Requisition maintenance" : "Approval-routed demand"}</span>
            <h2 id="create-requisition-title">{mode === "edit" ? "Edit requisition" : "Create requisition"}</h2>
          </div>
          <button type="button" aria-label={`Close ${mode === "edit" ? "edit" : "create"} requisition dialog`} onClick={onClose}>Close</button>
        </div>
        <div className="requisition-dialog__body">
          {formError && <div className="form-error-summary">{formError}</div>}
          <div className="form-grid">
            <label>Role title<input value={form.title} onChange={set("title")} aria-invalid={Boolean(fieldErrors.title)} /><FieldError name="title" /></label>
            <label>Department<select value={form.department_id} onChange={set("department_id")} aria-invalid={Boolean(fieldErrors.department_id)}>{masterData?.departments?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><FieldError name="department_id" /></label>
            <label>Location<select value={form.location_id} onChange={set("location_id")} aria-invalid={Boolean(fieldErrors.location_id)}>{masterData?.locations?.map((item) => <option key={item.id} value={item.id}>{item.city}, {item.country}</option>)}</select><FieldError name="location_id" /></label>
            <label>Hiring manager<select value={form.hiring_manager_id} onChange={set("hiring_manager_id")} aria-invalid={Boolean(fieldErrors.hiring_manager_id)}>{masterData?.users?.map((item) => <option key={item.id} value={item.id}>{item.full_name}</option>)}</select><FieldError name="hiring_manager_id" /></label>
            {["Admin", "Divisional Manager", "DM (Divisional Manager)"].includes(role) && (
              <label>Sales approver
                <select value={form.sales_approver_id} onChange={set("sales_approver_id")}>
                  <option value="">Use existing assignment</option>
                  {masterData?.users?.filter((user) => ["Sales", "Sales - Business Development Manager"].includes(user.role) && user.status === "active" && user.full_name.trim().toLowerCase() !== "sudhir kakkat")
                    .map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
                </select>
              </label>
            )}
            <label>Recruiter<select value={form.recruiter_id} onChange={set("recruiter_id")} aria-invalid={Boolean(fieldErrors.recruiter_id)}>{masterData?.users?.map((item) => <option key={item.id} value={item.id}>{item.full_name}</option>)}</select><FieldError name="recruiter_id" /></label>
            <label>Grade<input value={form.grade} onChange={set("grade")} /></label>
            <label>Band<input value={form.band} onChange={set("band")} /></label>
            <label>Openings<input type="number" value={form.openings} onChange={set("openings")} aria-invalid={Boolean(fieldErrors.openings)} /><FieldError name="openings" /></label>
            <label>Target start<input type="date" value={form.target_start_date} onChange={set("target_start_date")} /></label>
            <label>Budget min<input type="number" value={form.budget_min} onChange={set("budget_min")} /></label>
            <label>Budget max<input type="number" value={form.budget_max} onChange={set("budget_max")} aria-invalid={Boolean(fieldErrors.budget_max)} /><FieldError name="budget_max" /></label>
            <label>Currency<input value={form.currency} onChange={set("currency")} maxLength={3} /></label>
            <label>Employment<select value={form.employment_type} onChange={set("employment_type")}><option>Permanent</option><option>Contract</option><option>Temporary</option></select></label>
            <label>Work mode<select value={form.work_mode} onChange={set("work_mode")}><option>Hybrid</option><option>Onsite</option><option>Remote</option></select></label>
            <label>SLA days<input type="number" value={form.sla_days} onChange={set("sla_days")} /></label>
            <label className="wide">Required skills<input value={form.required_skills} onChange={set("required_skills")} aria-invalid={Boolean(fieldErrors.required_skills)} /><FieldError name="required_skills" /></label>
            <label className="wide">Nice to have<input value={form.nice_to_have} onChange={set("nice_to_have")} /></label>
            <label className="wide">JD summary<textarea value={form.jd_summary} onChange={set("jd_summary")} aria-invalid={Boolean(fieldErrors.jd_summary)} /><FieldError name="jd_summary" /></label>
          </div>
        </div>
        <div className="modal-actions requisition-dialog__footer">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit" disabled={busy}>
            {busy ? <Loader2 className="spin" size={16} /> : mode === "edit" ? <Pencil size={16} /> : <Plus size={16} />}
            {mode === "edit" ? "Save changes" : "Route for approval"}
          </button>
          {mode === "edit" && (
            <div className="requisition-dialog__hint">
              <Send size={14} />
              Save the revision here, then use <strong>Repost for approval</strong> from the requisition or posting workspace when the update is ready to re-enter approval flow.
            </div>
          )}
        </div>
      </form>
    </div>
  );
}

