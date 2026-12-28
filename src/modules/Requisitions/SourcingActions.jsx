import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Copy, FileText, FileUp, Globe2, Plus, X } from "lucide-react";
import { applicationSources, sourcingResumeLimits } from "../../../shared/sourcing-channels.js";
import { api, apiForm } from "../../services/api.js";

const layout = { display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "end", marginBlock: "0.75rem" };
const columns = ["full_name", "email", "phone", "location", "skills"];
const evidenceLayout = { display: "flex", flexWrap: "wrap", gap: "0.45rem 0.9rem", marginBlock: "0.65rem 0.25rem" };
const fileList = { listStyle: "none", padding: 0, marginBlock: "0.75rem", display: "grid", gap: "0.5rem" };
const fileRow = {
  display: "flex", alignItems: "center", flexWrap: "wrap", gap: "0.6rem",
  padding: "0.65rem 0.75rem", border: "1px solid #d7e3f0", borderRadius: "0.65rem"
};
const fileTitle = { flex: "1 1 13rem", minWidth: 0, overflowWrap: "anywhere" };
const fileLabels = { queued: "Ready", processing: "Importing", imported: "Added", updated: "CV attached", skipped: "Skipped", failed: "Failed" };
const fileTone = { queued: "#3e5470", processing: "#1f56b4", imported: "#126344", updated: "#126344", skipped: "#815018", failed: "#a8292d" };

const externalChannels = [
  { label: "LinkedIn Recruiter", source: "LinkedIn", url: "https://www.linkedin.com/talent/home" },
  { label: "Naukri", source: "Naukri", url: "https://enterprise.naukri.com/recruit/login" },
  { label: "Naukri AI REX", source: "Naukri", url: "https://recruit.naukri.com/recruit/airex" },
  { label: "NaukriGulf", source: "NaukriGulf", url: "https://www.naukrigulf.com/employer-recruitment-solutions" },
  { label: "Bayt", source: "Bayt", url: "https://www.bayt.com/en/employers/" },
  { label: "GulfTalent", source: "GulfTalent", url: "https://www.gulftalent.com/employers/login" }
];

export function ExternalSourcing({ detail, onAdd, onImport, busy }) {
  const [index, setIndex] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const channel = externalChannels[index];
  const keywords = [detail.title, ...(detail.required_skills || [])].filter(Boolean).join(", ");
  return (
    <section className="candidate-drawer-section" aria-label="External sourcing workspace">
      <div className="candidate-section-title">
        <h3>Find candidates on job boards</h3>
        <span>Search in your provider account, then add a profile or import its CV into this requisition.</span>
      </div>
      <div className="candidate-form-grid">
        <label>Recruiting channel
          <select value={index} onChange={(event) => { setIndex(Number(event.target.value)); setCopyStatus(""); }}>
            {externalChannels.map((item, option) => <option key={item.label} value={option}>{item.label}</option>)}
          </select>
        </label>
        <label>JD search keywords
          <input readOnly value={keywords} onFocus={(event) => event.currentTarget.select()} />
        </label>
      </div>
      <div style={layout}>
        <a className="small-action secondary-action" href={channel.url} target="_blank" rel="noopener noreferrer"><Globe2 size={15} /> Open {channel.label}<ArrowUpRight size={14} aria-hidden="true" /></a>
        <button type="button" className="small-action secondary-action" disabled={!keywords} onClick={async () => {
          try {
            await navigator.clipboard.writeText(keywords);
            setCopyStatus("Search keywords copied.");
          } catch {
            setCopyStatus("Select and copy the search keywords above.");
          }
        }}><Copy size={15} /> Copy keywords</button>
        <button type="button" className="small-action secondary-action" disabled={busy} onClick={() => onImport(channel.source)}><FileUp size={15} /> Import CVs</button>
        <button type="button" className="small-action primary-button" disabled={busy} onClick={() => onAdd(channel.source)}><Plus size={15} /> Add sourced candidate</button>
      </div>
      {copyStatus && <p role="status">{copyStatus}</p>}
    </section>
  );
}

export function CvBankEvidence({ candidate, basis }) {
  if (!basis || basis === "none") return null;
  const required = candidate.required_match;
  const preferred = candidate.preferred_match;
  const groups = [
    { label: basis === "description" ? "Matched JD skills" : "Matched skills", skills: required?.matched, preferred: preferred?.matched, tone: "#166344" },
    { label: basis === "description" ? "Missing JD skills" : "Missing skills", skills: required?.missing, preferred: preferred?.missing, tone: "#864b15" }
  ];
  return <div style={evidenceLayout}>{groups.map(({ label, skills, preferred: optional, tone }) => (
    <div key={label} style={{ flex: "1 1 12rem", minWidth: 0, overflowWrap: "anywhere" }}>
      <strong style={{ color: tone, fontSize: "0.82rem" }}>{label}</strong>
      {basis === "description"
        ? <p>{optional?.join(", ") || "None"}</p>
        : <>
          <p>{skills?.length ? `Required · ${skills.join(", ")}` : "Required · None"}</p>
          {!!optional?.length && <p>Preferred · {optional.join(", ")}</p>}
        </>}
    </div>
  ))}</div>;
}

export function readCandidateCsv(text) {
  const records = [];
  let row = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  const csv = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let index = 0; index <= csv.length; index += 1) {
    const char = csv[index] ?? "\n";
    if (quoted) {
      if (char === '"' && csv[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
      } else field += char;
      continue;
    }
    if (char === "," || char === "\n") {
      row.push(field.trim());
      field = "";
      closedQuote = false;
      if (char === "\n") {
        records.push(row);
        row = [];
      }
    } else if (char === '"' && !field && !closedQuote) {
      quoted = true;
    } else {
      if (char === '"' || closedQuote) throw new Error("The CSV has an incorrectly quoted field.");
      field += char;
    }
  }
  if (quoted) throw new Error("The CSV has an unclosed quoted field.");
  const headerIndex = records.findIndex((record) => record.some(Boolean));
  const headers = (records[headerIndex] || []).map((header) => header.toLowerCase().replace(/\s+/g, "_"));
  if (!headers.includes("full_name") || !headers.includes("email") || new Set(headers).size !== headers.length) {
    throw new Error("Use unique CSV headers including full_name and email.");
  }
  const candidates = records.slice(headerIndex + 1).flatMap((record, index) => {
    if (!record.some(Boolean)) return [];
    if (record.length !== headers.length) throw new Error(`CSV row ${headerIndex + index + 2} has the wrong number of columns.`);
    return [{
      row: headerIndex + index + 2,
      ...Object.fromEntries(columns.map((column) => [column, record[headers.indexOf(column)] || ""]))
    }];
  });
  if (!candidates.length || candidates.length > 100) throw new Error("Choose a CSV with 1 to 100 candidates.");
  return candidates;
}

export function TrackedApplyLink({ detail, onOpenJobPostings }) {
  const [source, setSource] = useState("Career Site");
  const [message, setMessage] = useState("");
  const posting = (detail.postings || []).find((item) => item.channel === "Career Site" && item.status === "Published"
    && (!item.expires_at || new Date(item.expires_at).getTime() > Date.now()));
  if (!posting || ["Closed", "Cancelled"].includes(detail.status)) {
    return <p className="muted-copy">Publish this role on the Career Site to copy an apply link.{" "}
      {onOpenJobPostings && <button type="button" className="small-action ghost-action" onClick={onOpenJobPostings}>Open Job Postings</button>}
    </p>;
  }
  const url = new URL("/", window.location.origin);
  url.searchParams.set("source", source);
  url.hash = `careers/${posting.id}`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url.href);
      setMessage("Apply link copied.");
    } catch {
      setMessage("Select the apply link and copy it.");
    }
  }

  return (
    <div>
      <div style={layout}>
        <label><span>Apply link source</span>
          <select value={source} onChange={(event) => { setSource(event.target.value); setMessage(""); }}>
            {applicationSources.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label style={{ flex: "1 1 16rem", minWidth: 0 }}><span>Apply link</span>
          <input style={{ width: "100%" }} readOnly value={url.href} onFocus={(event) => event.currentTarget.select()} />
        </label>
        <button type="button" className="small-action secondary-action" onClick={copyLink}><Copy size={15} /> Copy Apply Link</button>
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

export function SourcingImport({ detail, onImported, busy, sourcePreset }) {
  const [sourceSelection, setSourceSelection] = useState(null);
  const source = sourceSelection?.preset === sourcePreset && sourceSelection
    ? sourceSelection.value : sourcePreset?.source || "Recruiter upload";
  const [format, setFormat] = useState("resumes");
  const [rows, setRows] = useState([]);
  const [resumes, setResumes] = useState([]);
  const nextFileId = useRef(0);
  const resumeInput = useRef(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (sourcePreset) setFormat("resumes");
  }, [sourcePreset]);

  async function readFile(event) {
    const file = event.target.files?.[0];
    setError("");
    setRows([]);
    setResult(null);
    if (!file) return;
    try {
      if (file.size > 200_000) throw new Error("The CSV must be under 200 KB.");
      setRows(readCandidateCsv(await file.text()));
    } catch (fileError) {
      setError(fileError.message);
    }
  }

  function selectResumes(fileList) {
    if (pending || busy) return;
    const files = Array.from(fileList || []);
    setError("");
    if (files.length + queued.length > sourcingResumeLimits.count) {
      setError(`You can queue up to ${sourcingResumeLimits.count} CVs. Remove a file or import the current selection first.`);
      return;
    }
    const selection = files.map((file) => ({
      id: nextFileId.current++, file, status: "queued",
      problem: file.size === 0 ? "This file is empty."
        : file.size > sourcingResumeLimits.fileBytes ? "This file exceeds 4 MB."
        : /\.(pdf|docx?)$/i.test(file.name) ? "" : "Choose a PDF, DOC or DOCX file."
    }));
    setResumes((current) => [...current, ...selection]);
  }

  async function importResumes() {
    let changed = false;
    for (const { id, file } of ready) {
      setResumes((current) => current.map((entry) => entry.id === id ? { ...entry, status: "processing" } : entry));
      let outcome;
      const form = new FormData();
      form.set("source", source);
      form.set("resume", file);
      try {
        outcome = await apiForm(`/api/requisitions/${detail.id}/sourcing-resumes`, form);
      } catch (error) {
        outcome = { status: "failed", reason: error.message || "Could not upload this CV. Try again." };
      }
      changed ||= outcome.status === "imported" || outcome.status === "updated";
      setResumes((current) => current.map((entry) => entry.id === id ? { ...entry, ...outcome, source } : entry));
    }
    if (changed) onImported();
  }

  async function submit(event) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      if (format === "resumes") {
        await importResumes();
      } else {
        const response = await api(`/api/requisitions/${detail.id}/sourcing-import`, {
          method: "POST",
          body: JSON.stringify({ source, rows })
        });
        setResult(response);
        if (response.imported) onImported();
        setRows([]);
      }
      event.target.reset();
    } catch (importError) {
      setError(importError.message);
    } finally {
      setPending(false);
    }
  }

  const queued = resumes.filter((item) => item.status === "queued");
  const ready = queued.filter((item) => !item.problem);
  const count = format === "resumes" ? ready.length : rows.length;
  const outcomes = resumes.reduce((totals, item) => {
    totals[item.status] = (totals[item.status] || 0) + 1;
    return totals;
  }, {});
  const uploadSummary = [
    [ready.length, "ready"], [outcomes.processing, "importing"], [outcomes.imported, "added"],
    [outcomes.updated, "attached"], [outcomes.skipped, "skipped"], [outcomes.failed, "failed"],
    [queued.length - ready.length, "need attention"]
  ].filter(([total]) => total > 0).map(([total, label]) => `${total} ${label}`).join(" · ");
  const skipped = result?.results.filter((item) => item.status === "skipped").length || 0;
  return (
    <form className="candidate-drawer-section" onSubmit={submit}>
      <div className="candidate-section-title">
        <h3>Import Candidates</h3>
        <span>{detail.req_code ? `Add profiles to ${detail.req_code}.` : "Add profiles to this requisition."} Review your selection before importing.</span>
      </div>
      <div className="candidate-form-grid">
        <label><span>Import format</span>
          <select value={format} disabled={pending} onChange={(event) => {
            setFormat(event.target.value);
            if (event.target.value === "resumes") setRows([]);
            setError("");
          }}>
            <option value="resumes">Bulk CV upload</option>
            <option value="csv">Candidate CSV</option>
          </select>
        </label>
        <label><span>Import source</span>
          <select value={source} disabled={pending} onChange={(event) => setSourceSelection({ preset: sourcePreset, value: event.target.value })}>
            {applicationSources.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
      </div>
      {format === "resumes"
        ? <>
          <div className="candidate-upload-zone" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
            event.preventDefault();
            selectResumes(event.dataTransfer.files);
          }}>
            <FileUp size={26} aria-hidden="true" />
            <strong>Drop CVs here</strong>
            <span>PDF, DOC or DOCX · up to {sourcingResumeLimits.count} files · 4 MB each</span>
            <button type="button" className="small-action secondary-action" disabled={pending || busy} onClick={() => resumeInput.current.click()}>Browse files</button>
            <input ref={resumeInput} type="file" aria-label="Add CV files" multiple accept=".pdf,.doc,.docx" disabled={pending || busy} onChange={(event) => {
              selectResumes(event.target.files);
              event.target.value = "";
            }} />
          </div>
          <p className="muted-copy">New candidate profiles need a readable name and email.</p>
          {resumes.length > 0 && <section aria-label="CV upload list">
            <div style={evidenceLayout}>
              <p role="status">{uploadSummary}</p>
              {!!queued.length && <button className="small-action ghost-action" type="button" disabled={pending}
                onClick={() => { setError(""); setResumes((current) => current.filter((item) => item.status !== "queued")); }}>Clear selection</button>}
            </div>
            <ul style={fileList}>
              {resumes.map(({ id, file, status, problem, reason, candidate_name: candidateName, source: appliedSource }) => (
                <li key={id} style={{ ...fileRow, background: problem ? "#fff7ed" : "#f7faff" }}>
                  <FileText size={18} aria-hidden="true" />
                  <div style={fileTitle}>
                    <strong>{file.name}</strong>
                    <p className="muted-copy" style={{ margin: 0 }}>
                      {reason || problem || [candidateName, appliedSource, `${Math.max(1, Math.round(file.size / 1024))} KB`].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <strong style={{ color: problem ? fileTone.skipped : fileTone[status], fontSize: "0.82rem" }}>{problem ? "File needs attention" : fileLabels[status]}</strong>
                  {status === "queued" && <button type="button" className="small-action secondary-action" disabled={pending}
                    aria-label={`Remove ${file.name} from upload selection`}
                    onClick={() => { setError(""); setResumes((current) => current.filter((item) => item.id !== id)); }}><X size={14} /> Remove</button>}
                  {status === "failed" && <button type="button" className="small-action secondary-action" disabled={pending || queued.length >= sourcingResumeLimits.count}
                    aria-label={`Retry ${file.name}`}
                    onClick={() => setResumes((current) => current.map((item) => item.id === id ? { ...item, status: "queued", reason: "" } : item))}>Retry</button>}
                </li>
              ))}
            </ul>
          </section>}
        </>
        : <>
          <label key="csv">Candidate CSV <input type="file" accept=".csv,text/csv" onChange={readFile} disabled={pending} required /></label>
          <p className="muted-copy">Required columns: full_name and email. Optional: phone, location, skills. Use semicolons between skills.</p>
          <a download="raas360-candidate-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(columns.join(",") + "\n")}`}>Download CSV template</a>
        </>}
      {error && <p role="alert">{error}</p>}
      {format === "csv" && result && <div role="status">
        <p>{result.imported} imported. {skipped} skipped.</p>
        {skipped > 0 && <ul>{result.results.filter((row) => row.status === "skipped").map((row) => <li key={row.row}>Row {row.row}: {row.reason}</li>)}</ul>}
      </div>}
      <div style={{ ...layout, justifyContent: "flex-end", marginBottom: 0 }}>
        <button type="submit" className="small-action primary-button" disabled={!count || pending || busy}>
          <FileUp size={15} /> {pending ? "Importing…" : count ? `Import ${count} ${format === "resumes" ? (count === 1 ? "CV" : "CVs") : (count === 1 ? "candidate" : "candidates")}` : "Import Candidates"}
        </button>
      </div>
    </form>
  );
}
