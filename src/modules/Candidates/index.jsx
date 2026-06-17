import { useEffect, useState } from "react";
import { ArrowRightLeft, Database, Link2, Loader2, ShieldCheck, Users } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { api } from "../../services/api.js";

const pipelineStageOrder = ["Applied", "Screening", "HM Review", "Interview", "Offer", "Pre-boarding", "Hired"];

function formatMoney(value, currency = "AED") {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(value || 0);
}

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function CandidateMoveMenu({ candidate, onApplicationTransition }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [details, setDetails] = useState([]);
  const [selectedTargets, setSelectedTargets] = useState({});

  useEffect(() => {
    setOpen(false);
    setBusy(false);
    setError("");
    setDetails([]);
    setSelectedTargets({});
  }, [candidate.id, (candidate.applications || []).map((app) => `${app.id}:${app.stage}:${app.status}`).join("|")]);

  async function toggleOpen() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setError("");
    if (details.length || !candidate.applications?.length) return;
    setBusy(true);
    try {
      const rows = await Promise.all(
        (candidate.applications || []).map((app) => api(`/api/applications/${app.id}`))
      );
      setDetails(rows);
      setSelectedTargets(Object.fromEntries(rows.map((row) => [row.id, ""])));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function requestMove(applicationId) {
    const detail = details.find((item) => Number(item.id) === Number(applicationId));
    const selectedTarget = selectedTargets[applicationId];
    if (!detail || !selectedTarget) return;
    const [mode, targetStage] = String(selectedTarget).split(":");
    if (!targetStage) return;
    onApplicationTransition?.(detail, targetStage, mode === "manual" ? "manual" : "workflow");
    setOpen(false);
  }

  if (!candidate.applications?.length) {
    return (
      <button className="small-action ghost-action" type="button" disabled>
        No application
      </button>
    );
  }

  return (
    <div className="candidate-move-control">
      <button className="small-action ghost-action" type="button" onClick={toggleOpen}>
        {busy ? <Loader2 className="spin" size={14} /> : <ArrowRightLeft size={14} />}
        Move stage
      </button>
      {open && (
        <div className="candidate-move-menu">
          <div className="candidate-move-menu-head">
            <strong>Push candidate into pipeline</strong>
            <small>Select the destination for each live application.</small>
          </div>
          {error && <div className="candidate-move-error">{error}</div>}
          {busy && !details.length ? (
            <div className="candidate-move-loading">
              <Loader2 className="spin" size={14} />
              <span>Loading available moves...</span>
            </div>
          ) : (
            <div className="candidate-move-list">
              {details.map((app) => (
                (() => {
                  const workflowTransitions = app.allowed_transitions || [];
                  const manualDestinations = pipelineStageOrder.filter((stage) => stage !== app.stage && !workflowTransitions.some((transition) => transition.target_stage === stage));
                  return (
                    <div className="candidate-move-row" key={app.id}>
                      <div className="candidate-move-copy">
                        <strong>{app.requisition.req_code} - {app.requisition.title}</strong>
                        <small>{app.stage} - {workflowTransitions.length} workflow move{workflowTransitions.length === 1 ? "" : "s"} available</small>
                      </div>
                      <div className="candidate-move-actions">
                        <select
                          value={selectedTargets[app.id] || ""}
                          onChange={(event) => setSelectedTargets((current) => ({ ...current, [app.id]: event.target.value }))}
                        >
                          <option value="">Choose destination</option>
                          {workflowTransitions.length ? (
                            <optgroup label="Workflow destinations">
                              {workflowTransitions.map((transition) => (
                                <option key={`${app.id}-workflow-${transition.target_stage}`} value={`workflow:${transition.target_stage}`}>
                                  {transition.target_stage} - {transition.label}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                          {manualDestinations.length ? (
                            <optgroup label="Manual pipeline routing">
                              {manualDestinations.map((stage) => (
                                <option key={`${app.id}-manual-${stage}`} value={`manual:${stage}`}>
                                  {stage}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                        </select>
                        <button
                          className="small-action"
                          type="button"
                          disabled={!selectedTargets[app.id]}
                          onClick={() => requestMove(app.id)}
                        >
                          Move
                        </button>
                      </div>
                      {!workflowTransitions.length && manualDestinations.length ? <small className="candidate-move-empty">No standard next move exists from {app.stage}. Use manual routing to place the candidate back into the pipeline.</small> : null}
                    </div>
                  );
                })()
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CandidateDirectoryCard({ candidate, selected, onSelect, onNavigate, onApplicationTransition }) {
  const primaryApp = candidate.applications?.[0];
  return (
    <article className={`candidate-directory-card${selected ? " selected" : ""}`}>
      <button className="candidate-directory-main" type="button" onClick={() => onSelect(candidate.id)}>
        <div className="candidate-card-head">
          <div>
            <span>Candidate</span>
            <strong>{candidate.full_name}</strong>
            <small>{candidate.location} - {candidate.work_auth}</small>
          </div>
          <StatusPill value={candidate.consent_flag ? "Active" : "Pending"} />
        </div>
        <div className="candidate-card-meta">
          <div>
            <span>Source</span>
            <strong>{candidate.source || "Direct"}</strong>
            <small>{candidate.email ? "Email in profile" : "No email on profile"}</small>
          </div>
          <div>
            <span>Applications</span>
            <strong>{candidate.applications.length}</strong>
            <small>{primaryApp?.req_code || "No active application"}</small>
          </div>
          <div>
            <span>Last activity</span>
            <strong>{formatDate(candidate.last_activity_at)}</strong>
            <small>Open for context</small>
          </div>
        </div>
        <div className="tag-row candidate-card-tags">
          {(candidate.skills || []).slice(0, 3).map((skill) => <em key={skill}>{skill}</em>)}
        </div>
      </button>
      <div className="candidate-card-actions">
        <CandidateMoveMenu candidate={candidate} onApplicationTransition={onApplicationTransition} />
        <button className="small-action ghost-action" type="button" onClick={() => onNavigate?.(`/app/candidates/${candidate.id}`)}>Details</button>
      </div>
    </article>
  );
}

function DuplicateChecker({ role, selectedCandidate }) {
  const blankForm = { candidate_id: "", full_name: "", email: "", phone: "" };
  const formFromCandidate = (candidate) => ({
    candidate_id: candidate?.id || "",
    full_name: candidate?.full_name || "",
    email: candidate?.email && !candidate.email.includes("***") ? candidate.email : "",
    phone: candidate?.phone && !candidate.phone.includes("***") ? candidate.phone : ""
  });
  const [form, setForm] = useState(() => formFromCandidate(selectedCandidate));
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm(formFromCandidate(selectedCandidate));
    setResult(null);
  }, [selectedCandidate?.id]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      setResult(await api(`/api/candidates/detect-duplicates`, {
        method: "POST",
        body: JSON.stringify({ ...form, candidate_id: form.candidate_id || undefined })
      }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel duplicate-panel">
      <div className="panel-heading">
        <div>
          <span>Candidate intake</span>
          <h2>Duplicate detection</h2>
          <p className="panel-subcopy">Uses the selected profile by default. Edit values to check a new applicant before creation.</p>
        </div>
        {selectedCandidate && <StatusPill value="Selected profile" />}
      </div>
      <form onSubmit={submit} className="duplicate-form">
        <input value={form.full_name} onChange={(event) => setForm({ ...form, full_name: event.target.value })} placeholder="Full name" />
        <input value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="Email" />
        <input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="Phone" />
        <button type="submit" className="primary-button" disabled={busy}>
          {busy ? <Loader2 className="spin" size={16} /> : <ShieldCheck size={16} />}
          Check
        </button>
        <button type="button" className="secondary-button" onClick={() => {
          setForm(selectedCandidate ? formFromCandidate(selectedCandidate) : blankForm);
          setResult(null);
        }}>
          {selectedCandidate ? "Use selected" : "Clear"}
        </button>
      </form>
      {result && (
        <div className="duplicate-result">
          <StatusPill value={result.policy.includes("Block") ? "At Risk" : result.matches.length ? "Pending" : "Healthy"} />
          <strong>{result.policy}</strong>
          {!result.matches.length && <p className="muted-copy">No likely duplicate was found after excluding the selected record.</p>}
          {result.matches.map((match) => (
            <div key={match.candidate.id}>
              <span>{match.candidate.full_name}</span>
              <small>{match.reasons.join(", ")} - confidence {match.confidence}%</small>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}


function CandidatesModule({ data, loading, role, search }) {
  const candidates = (data?.candidates || []).filter((candidate) => {
    const haystack = `${candidate.full_name} ${candidate.email || ""} ${candidate.location || ""} ${candidate.source || ""} ${candidate.skills?.join(" ") || ""} ${candidate.applications?.map((app) => app.requisition_title).join(" ") || ""}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  return (
    <>
      <ModuleHeader
        eyebrow="Talent intake"
        title="Candidate Management"
        description="Review candidate profiles, protect PII by role, run duplicate checks, and track every application tied to a person."
      />
      <div className="module-grid">
        <DuplicateChecker role={role} />
        <section className="panel policy-panel">
          <div className="panel-heading">
            <div>
              <span>Data quality</span>
              <h2>Intake policy</h2>
            </div>
          </div>
          <div className="health-list">
            <div><ShieldCheck size={15} /><span>Email or phone duplicate</span><strong>{data?.duplicate_policy?.exact_email_or_phone || "Block and review"}</strong></div>
            <div><ShieldCheck size={15} /><span>Name similarity</span><strong>{data?.duplicate_policy?.probable_name_match || "Manual review"}</strong></div>
            <div><ShieldCheck size={15} /><span>Protected fields</span><strong>Excluded from ranking</strong></div>
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span>Talent pool</span>
            <h2>Candidate directory</h2>
          </div>
          <StatusPill value={loading ? "Pending" : `${candidates.length} profiles`} />
        </div>
        {candidates.length === 0 ? (
          <EmptyModule
            icon={Users}
            title="No candidate records"
            copy="Candidates will appear here after your real career site, agency submissions, referrals, or import pipeline begins writing to the database."
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Candidate</th><th>Source</th><th>Applications</th><th>Skills</th><th>Last activity</th></tr>
              </thead>
              <tbody>
                {candidates.map((candidate) => (
                  <tr key={candidate.id}>
                    <td><strong>{candidate.full_name}</strong><span>{candidate.location} - {candidate.work_auth}</span></td>
                    <td>{candidate.source || "Direct"}<span>{candidate.email}</span></td>
                    <td>{candidate.applications.length}<span>{candidate.applications[0]?.requisition_title || "No active application"}</span></td>
                    <td><div className="tag-row">{candidate.skills.slice(0, 4).map((skill) => <em key={skill}>{skill}</em>)}</div></td>
                    <td>{formatDate(candidate.last_activity_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

export default function CandidatesModuleInteractive({ data, loading, role, search, onNavigate, onApplicationTransition }) {
  const [selectedCandidateId, setSelectedCandidateId] = useState(null);
  const candidates = (data?.candidates || []).filter((candidate) => {
    const haystack = `${candidate.full_name} ${candidate.email || ""} ${candidate.location || ""} ${candidate.source || ""} ${candidate.skills?.join(" ") || ""} ${candidate.applications?.map((app) => app.requisition_title).join(" ") || ""}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  const selectedCandidate = candidates.find((candidate) => candidate.id === selectedCandidateId) || candidates[0] || null;
  return (
    <>
      <ModuleHeader
        eyebrow="Talent intake"
        title="Candidate Management"
        description="Click any candidate to open a detailed HR profile with applications, skills, source, consent, and AI next-step guidance."
      />
      <div className="module-grid">
        <DuplicateChecker role={role} selectedCandidate={selectedCandidate} />
        <section className="panel policy-panel">
          <div className="panel-heading">
            <div>
              <span>Data quality</span>
              <h2>Intake policy</h2>
            </div>
          </div>
          <div className="health-list">
            <div><ShieldCheck size={15} /><span>Email or phone duplicate</span><strong>{data?.duplicate_policy?.exact_email_or_phone || "Block and review"}</strong></div>
            <div><ShieldCheck size={15} /><span>Name similarity</span><strong>{data?.duplicate_policy?.probable_name_match || "Manual review"}</strong></div>
            <div><ShieldCheck size={15} /><span>Protected fields</span><strong>Excluded from ranking</strong></div>
          </div>
        </section>
      </div>
      <div className="candidate-workspace">
        <section className="panel candidate-directory-panel" id="candidate-directory" data-action-target="candidate-directory" tabIndex={-1}>
          <div className="panel-heading">
            <div>
              <span>Talent pool</span>
              <h2>Candidate directory</h2>
            </div>
            <StatusPill value={loading ? "Pending" : `${candidates.length} profiles`} />
          </div>
          {candidates.length === 0 ? (
            <EmptyModule
              icon={Users}
              title="No candidate records"
              copy="Candidates will appear here after your real career site, agency submissions, referrals, or import pipeline begins writing to the database."
            />
          ) : (
            <div className="candidate-directory-list">
              {candidates.map((candidate) => (
                <CandidateDirectoryCard
                  key={candidate.id}
                  candidate={candidate}
                  selected={selectedCandidate?.id === candidate.id}
                  onSelect={setSelectedCandidateId}
                  onNavigate={onNavigate}
                  onApplicationTransition={onApplicationTransition}
                />
              ))}
            </div>
          )}
        </section>
        <CandidateProfilePanel candidate={selectedCandidate} role={role} />
      </div>
    </>
  );
}

function CandidateProfilePanel({ candidate, role }) {
  if (!candidate) {
    return (
      <aside className="candidate-profile-panel panel">
        <EmptyModule icon={Users} title="Select a candidate" copy="Click a candidate row to open the detailed candidate workspace." />
      </aside>
    );
  }
  const primaryApp = candidate.applications?.[0];
  const profile = candidate.profile || {};
  const aiRecommendation = primaryApp
    ? primaryApp.score >= 75
      ? "Strong match. Prioritize recruiter review and shortlist if role requirements are confirmed."
      : primaryApp.score >= 55
        ? "Moderate match. Review missing skills, notice period, and compensation before progressing."
        : "Needs review. Check missing skills and role fit before action."
    : "No active application found for this candidate.";
  return (
    <aside className="candidate-profile-panel candidate-detail-panel panel">
      <div className="detail-title">
        <div>
          <span>Candidate profile</span>
          <h2>{candidate.full_name}</h2>
          <p>{candidate.location} - {candidate.work_auth} - {candidate.source || "Direct"}</p>
        </div>
        <StatusPill value={candidate.consent_flag ? "Active" : "Pending"} />
      </div>
      <div className="detail-grid candidate-detail-grid">
        <div><span>Email</span><strong>{candidate.email || "Not available"}</strong></div>
        <div><span>Phone</span><strong>{candidate.phone || "Not available"}</strong></div>
        <div><span>Notice</span><strong>{candidate.notice_period_days ?? 0} days</strong></div>
        <div><span>Expected CTC</span><strong>{candidate.expected_ctc ? formatMoney(candidate.expected_ctc, candidate.currency) : role === "Recruiter" ? "Role protected" : "Not set"}</strong></div>
      </div>
      <section className="mini-section">
        <div className="mini-heading">
          <h3>AI candidate readout</h3>
          <StatusPill value={primaryApp ? `${primaryApp.score} score` : "No app"} />
        </div>
        <p className="muted-copy">{aiRecommendation}</p>
      </section>
      <section className="mini-section">
        <div className="mini-heading">
          <h3>Applications</h3>
          <span>{candidate.applications?.length || 0}</span>
        </div>
        <div className="candidate-application-list">
          {(candidate.applications || []).map((app) => (
            <div className="compact-row candidate-application-row" key={app.id}>
              <div className="candidate-score">{app.score}</div>
              <div>
                <strong>{app.req_code} - {app.requisition_title}</strong>
                <span>{app.stage} - {app.status} - submitted {formatDate(app.submitted_at)}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="mini-section">
        <div className="mini-heading">
          <h3>Skills and languages</h3>
          <span>{candidate.skills?.length || 0} skills</span>
        </div>
        <div className="tag-row">{(candidate.skills || []).map((skill) => <em key={skill}>{skill}</em>)}</div>
        <div className="tag-row language-row">{(candidate.languages || []).map((language) => <em key={language}>{language}</em>)}</div>
      </section>
      <section className="mini-section">
        <div className="mini-heading">
          <h3>Profile data</h3>
          <span>Source and consent</span>
        </div>
        <div className="health-list candidate-profile-facts">
          <div><ShieldCheck size={15} /><span>Consent</span><strong>{candidate.consent_flag ? "Granted" : "Missing"}</strong></div>
          <div><Database size={15} /><span>Experience</span><strong>{profile.experience_years ?? "Not set"}</strong></div>
          <div><Database size={15} /><span>Source ref</span><strong>{candidate.source_ref || "No source ref"}</strong></div>
          <div><Link2 size={15} /><span>LinkedIn</span><strong>{profile.linkedin_url || "Not provided"}</strong></div>
        </div>
      </section>
    </aside>
  );
}

