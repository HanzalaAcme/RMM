import { useEffect, useState } from "react";
import { AlertTriangle, Building2, CheckCircle2, Eye, FileCheck2, FileUp, Globe2, Inbox, Loader2, Plus, ShieldCheck, Users, X, XCircle } from "lucide-react";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { CandidateIntakeForm } from "../Candidates/index.jsx";
import { api } from "../../services/api.js";

function profileType(candidate) {
  return candidate?.profile?.profile_type || "Candidate";
}

function SourceBrand({ source, provider, compact = true }) {
  const suppliedName = String(source || provider || "External source").trim();
  const sourceKey = `${source || ""} ${provider || ""}`.toLowerCase();
  let brand = { key: "external", label: suppliedName, mark: <Globe2 size={15} /> };

  if (sourceKey.includes("linkedin")) brand = { key: "linkedin", label: "LinkedIn", mark: <span>in</span> };
  else if (sourceKey.includes("indeed")) brand = { key: "indeed", label: "Indeed", mark: <span>i</span> };
  else if (sourceKey.includes("bayt")) brand = { key: "bayt", label: "Bayt", mark: <span>b</span> };
  else if (sourceKey.includes("naukri")) brand = { key: "naukri", label: "Naukri", mark: <span>N</span> };
  else if (sourceKey.includes("agency") || sourceKey.includes("consult")) brand = { key: "agency", label: suppliedName, mark: <Building2 size={15} /> };

  return (
    <span className={`source-brand source-brand-${brand.key}${compact ? " is-compact" : ""}`} aria-label={`Source: ${brand.label}`}>
      <span className="source-brand-mark" aria-hidden="true">{brand.mark}</span>
      <span className="source-brand-label">{brand.label}</span>
    </span>
  );
}

export default function AddProfilesModule({ data, loading, onCreated }) {
  const [intakeOpen, setIntakeOpen] = useState(() => new URLSearchParams(window.location.search).get("view") === "new");
  const [lastStored, setLastStored] = useState(null);
  const [externalProfiles, setExternalProfiles] = useState([]);
  const [externalLoading, setExternalLoading] = useState(true);
  const [externalError, setExternalError] = useState("");
  const [selectedExternal, setSelectedExternal] = useState(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const directoryProfiles = data?.candidates || [];
  const recentProfiles = [
    ...(lastStored ? [lastStored] : []),
    ...directoryProfiles.filter((candidate) => !lastStored || Number(candidate.id) !== Number(lastStored.id))
  ].slice(0, 6);
  const profileCount = directoryProfiles.some((candidate) => Number(candidate.id) === Number(lastStored?.id))
    ? directoryProfiles.length
    : directoryProfiles.length + (lastStored ? 1 : 0);

  useEffect(() => {
    let active = true;
    setExternalLoading(true);
    api("/api/candidate-intake/external")
      .then((result) => { if (active) setExternalProfiles(result.profiles || []); })
      .catch((error) => { if (active) setExternalError(error.message || "External profiles could not be loaded."); })
      .finally(() => { if (active) setExternalLoading(false); });
    return () => { active = false; };
  }, []);

  async function handleCreated(candidate) {
    setLastStored(candidate);
    await onCreated?.(candidate);
  }

  async function decideExternalProfile(decision) {
    if (!selectedExternal || reviewBusy) return;
    const reason = decision === "accept"
      ? "Profile details, source, resume evidence, and requisition fit reviewed by recruiter."
      : window.prompt("Why should this externally sourced profile be rejected?");
    if (!reason?.trim()) return;
    setReviewBusy(true);
    setExternalError("");
    try {
      const result = await api(`/api/candidate-intake/external/${selectedExternal.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, reason: reason.trim() })
      });
      setExternalProfiles((current) => current.filter((profile) => Number(profile.id) !== Number(selectedExternal.id)));
      setSelectedExternal(null);
      if (decision === "accept" && result.candidate) {
        setLastStored(result.candidate);
        await onCreated?.(result.candidate);
      }
    } catch (error) {
      setExternalError(error.message || "The recruiter decision could not be saved.");
    } finally {
      setReviewBusy(false);
    }
  }

  if (intakeOpen) {
    return <CandidateIntakeForm onClose={() => setIntakeOpen(false)} onCreated={handleCreated} profileMode />;
  }

  return (
    <>
      <ModuleHeader
        eyebrow="Shared profile intake"
        title="Add Profiles"
        description="Upload candidate profiles from this device, complete the profile details, and store the CV and record in the shared talent directory."
      />

      <section className="panel add-profiles-workspace">
        <a className="add-profile-tile" href="/app/add-profiles?view=new">
          <span className="add-profile-plus" aria-hidden="true"><Plus size={42} strokeWidth={1.8} /></span>
          <strong>Add profiles</strong>
          <small>Select a PDF, DOC, or DOCX from your device, review the extracted information, and choose the profile type.</small>
        </a>

        <div className="add-profile-guidance" aria-label="Profile intake process">
          <article><FileUp size={20} /><div><strong>1. Select the file</strong><span>Choose a CV directly from the local device.</span></div></article>
          <article><FileCheck2 size={20} /><div><strong>2. Review the form</strong><span>Confirm the profile type and the extracted candidate details.</span></div></article>
          <article><ShieldCheck size={20} /><div><strong>3. Store in Candidates</strong><span>The document and profile are saved in the Candidates directory.</span></div></article>
        </div>

        {lastStored && (
          <div className="success-banner add-profile-success">
            {lastStored.full_name} has been stored and is now available in the shared candidate directory.
          </div>
        )}
      </section>

      <section className="panel external-profile-inbox" id="external-intake">
        <div className="panel-heading">
          <div><span>External source governance</span><h2>Profiles awaiting recruiter review</h2></div>
          <StatusPill value={externalLoading ? "Loading" : `${externalProfiles.length} pending`} />
        </div>
        <p className="external-profile-intro">Profiles received from LinkedIn and other connected sources remain outside the Candidates directory until a recruiter opens and accepts them.</p>
        {externalError && <div className="error-banner">{externalError}</div>}
        {externalLoading ? (
          <div className="external-profile-empty"><Loader2 className="spin" size={22} /><span>Loading external profiles...</span></div>
        ) : externalProfiles.length ? (
          <div className="external-profile-list">
            {externalProfiles.map((profile) => (
              <button type="button" key={profile.id} onClick={() => setSelectedExternal(profile)}>
                <SourceBrand source={profile.source} provider={profile.provider} />
                <span className="external-profile-identity"><strong>{profile.candidate_name}</strong><small>{profile.candidate_email || "Email requires review"}</small></span>
                <span className="external-profile-role"><strong>{profile.req_code || "Requisition"}</strong><small>{profile.requisition_title || "Role details pending"}</small></span>
                <span className="external-profile-flags">{profile.review_flags?.length ? <><AlertTriangle size={15} />{profile.review_flags.length} check{profile.review_flags.length === 1 ? "" : "s"}</> : "Ready to review"}</span>
                <span className="external-profile-open"><Eye size={17} />Open profile</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="external-profile-empty"><Inbox size={24} /><strong>No external profiles awaiting review</strong><span>New LinkedIn and provider applications will appear here before entering Candidates.</span></div>
        )}
      </section>

      <section className="panel add-profiles-recent">
        <div className="panel-heading">
          <div><span>Shared directory</span><h2>Recently stored profiles</h2></div>
          <StatusPill value={loading && !recentProfiles.length ? "Loading" : `${profileCount} profiles`} />
        </div>
        {recentProfiles.length ? (
          <div className="add-profile-recent-grid">
            {recentProfiles.map((candidate) => (
              <article key={candidate.id} className={Number(candidate.id) === Number(lastStored?.id) ? "just-stored" : undefined}>
                <span className="add-profile-avatar"><Users size={18} /></span>
                <div>
                  <strong>{candidate.full_name}</strong>
                  <span>{profileType(candidate)} · {candidate.location || "Location not set"}</span>
                  {Number(candidate.id) === Number(lastStored?.id) && <em>Just stored</em>}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="muted-copy">No profiles have been stored yet. Use the Add Profiles box to create the first record.</p>
        )}
      </section>

      {selectedExternal && (
        <div className="modal-backdrop external-review-backdrop" role="presentation" onClick={() => !reviewBusy && setSelectedExternal(null)}>
          <section className="modal external-review-dialog" role="dialog" aria-modal="true" aria-labelledby="external-review-title" onClick={(event) => event.stopPropagation()}>
            <header>
              <div><span>{selectedExternal.source || selectedExternal.provider} profile review</span><h2 id="external-review-title">{selectedExternal.candidate_name}</h2><p>{selectedExternal.req_code} · {selectedExternal.requisition_title}</p></div>
              <button className="icon-button" type="button" aria-label="Close external profile review" onClick={() => setSelectedExternal(null)} disabled={reviewBusy}><X size={18} /></button>
            </header>
            <div className="external-review-body">
              {selectedExternal.review_flags?.length > 0 && <div className="external-review-warning"><AlertTriangle size={18} /><div><strong>Recruiter checks required</strong>{selectedExternal.review_flags.map((flag) => <span key={flag}>{flag}</span>)}</div></div>}
              <div className="external-review-facts">
                <div><span>Email</span><strong>{selectedExternal.candidate_email || "Not reliably extracted"}</strong></div>
                <div><span>Phone</span><strong>{selectedExternal.candidate_phone || "Not provided"}</strong></div>
                <div><span>Location</span><strong>{selectedExternal.location || "Not provided"}</strong></div>
                <div><span>Work authorization</span><strong>{selectedExternal.work_auth || "Not provided"}</strong></div>
                <div><span>Current company</span><strong>{selectedExternal.current_company || "Not extracted"}</strong></div>
                <div><span>Designation</span><strong>{selectedExternal.current_designation || "Not extracted"}</strong></div>
                <div><span>Experience</span><strong>{selectedExternal.experience_years ?? "Not extracted"}{selectedExternal.experience_years != null ? " years" : ""}</strong></div>
                <div><span>Notice period</span><strong>{selectedExternal.notice_period_days ?? "Not provided"}{selectedExternal.notice_period_days != null ? " days" : ""}</strong></div>
                <div><span>Expected CTC</span><strong>{selectedExternal.expected_ctc ? `${selectedExternal.currency} ${selectedExternal.expected_ctc}` : "Not provided"}</strong></div>
                <div><span>Parse confidence</span><strong>{Math.round(Number(selectedExternal.parse_confidence || 0) * 100)}%</strong></div>
                <div><span>Resume</span><strong>{selectedExternal.resume_file_name || "Provider reference"}</strong></div>
                <div><span>Source</span><SourceBrand source={selectedExternal.source} provider={selectedExternal.provider} compact={false} /></div>
              </div>
              <div className="external-review-section"><span>Skills</span><div className="tag-row">{selectedExternal.skills?.length ? selectedExternal.skills.map((skill) => <em key={skill}>{skill}</em>) : <small>No skills extracted</small>}</div></div>
              <div className="external-review-section"><span>Profile summary</span><p>{selectedExternal.summary || "No reliable summary was extracted. Review the source document before accepting."}</p></div>
              {selectedExternal.fit && <div className="external-review-section"><span>Requisition comparison</span><p>Match score: <strong>{selectedExternal.fit.score ?? 0}</strong>. Matched skills: {selectedExternal.fit.matched_skills?.join(", ") || "None"}. Missing skills: {selectedExternal.fit.missing_skills?.join(", ") || "None"}.</p></div>}
            </div>
            <footer>
              <button data-action-tone="reject" className="secondary-button external-reject" type="button" onClick={() => decideExternalProfile("reject")} disabled={reviewBusy || !selectedExternal.can_review}><XCircle size={17} />Reject profile</button>
              <button className="primary-button" type="button" onClick={() => decideExternalProfile("accept")} disabled={reviewBusy || !selectedExternal.can_review}>{reviewBusy ? <Loader2 className="spin" size={17} /> : <CheckCircle2 size={17} />}Accept into Candidates</button>
              {!selectedExternal.can_review && <small>Recruiter access is required to make this decision.</small>}
            </footer>
          </section>
        </div>
      )}
    </>
  );
}
