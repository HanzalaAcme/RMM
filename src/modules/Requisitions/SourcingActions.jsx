import { useState } from "react";
import { Copy, FileUp } from "lucide-react";
import { applicationSources, sourcingResumeLimits } from "../../../shared/sourcing-channels.js";
import { api, apiForm } from "../../services/api.js";

const layout = { display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "end", marginBlock: "0.75rem" };
const columns = ["full_name", "email", "phone", "location", "skills"];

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

export function SourcingImport({ detail, onImported, busy }) {
  const [source, setSource] = useState("Recruiter upload");
  const [format, setFormat] = useState("csv");
  const [rows, setRows] = useState([]);
  const [resumes, setResumes] = useState([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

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

  function selectResumes(event) {
    const files = Array.from(event.target.files || []);
    setError("");
    setResult(null);
    if (files.length > sourcingResumeLimits.count) {
      setResumes([]);
      setError(`Choose up to ${sourcingResumeLimits.count} CVs at a time.`);
      return;
    }
    setResumes(files);
  }

  async function importResumes() {
    const results = [];
    setResult({ results, imported: 0, updated: 0, total: resumes.length });
    for (const [index, file] of resumes.entries()) {
      let outcome;
      if (file.size > sourcingResumeLimits.fileBytes) {
        outcome = { status: "skipped", reason: "This file exceeds the 4 MB limit." };
      } else {
        const form = new FormData();
        form.set("source", source);
        form.set("resume", file);
        try {
          outcome = await apiForm(`/api/requisitions/${detail.id}/sourcing-resumes`, form);
        } catch (error) {
          outcome = { status: "failed", reason: error.message || "Could not upload this CV. Try again." };
        }
      }
      results.push({ ...outcome, row: index + 1, file: file.name });
      setResult({
        results: [...results],
        imported: results.filter((item) => item.status === "imported").length,
        updated: results.filter((item) => item.status === "updated").length,
        total: resumes.length
      });
    }
    if (results.some((item) => ["imported", "updated"].includes(item.status))) onImported();
    setResumes([]);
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

  const count = format === "resumes" ? resumes.length : rows.length;
  const skipped = result?.results.filter((item) => item.status === "skipped").length || 0;
  const failed = result?.results.filter((item) => item.status === "failed").length || 0;
  return (
    <form onSubmit={submit}>
      <div style={layout}>
        <label><span>Import format</span>
          <select value={format} disabled={pending} onChange={(event) => {
            setFormat(event.target.value);
            setRows([]);
            setResumes([]);
            setResult(null);
            setError("");
          }}>
            <option value="csv">Candidate CSV</option>
            <option value="resumes">Bulk CV upload</option>
          </select>
        </label>
        <label><span>Import source</span>
          <select value={source} disabled={pending} onChange={(event) => setSource(event.target.value)}>
            {applicationSources.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        {format === "resumes"
          ? <label key="resumes"><span>CV files</span><input type="file" multiple accept=".pdf,.doc,.docx" onChange={selectResumes} disabled={pending} required /></label>
          : <label key="csv"><span>Candidate CSV</span><input type="file" accept=".csv,text/csv" onChange={readFile} disabled={pending} required /></label>}
        <button type="submit" className="small-action primary-button" disabled={!count || pending || busy}>
          <FileUp size={15} /> {pending ? "Importing…" : count ? `Import ${count} ${format === "resumes" ? (count === 1 ? "CV" : "CVs") : (count === 1 ? "candidate" : "candidates")}` : "Import Candidates"}
        </button>
      </div>
      {format === "resumes"
        ? <p className="muted-copy">Select up to {sourcingResumeLimits.count} PDF, DOC or DOCX files, up to 4 MB each. New profiles need a readable name and email.</p>
        : <>
          <p className="muted-copy">Required columns: full_name and email. Optional: phone, location, skills. Use semicolons between skills.</p>
          <a download="raas360-candidate-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(columns.join(",") + "\n")}`}>Download CSV template</a>
        </>}
      {error && <p role="alert">{error}</p>}
      {result && <div role="status">
        {pending && result.total && <p>Processed {result.results.length} of {result.total} CVs.</p>}
        <p>{result.imported} imported. {result.updated > 0 && `${result.updated} ${result.updated === 1 ? "CV" : "CVs"} added to existing applications. `}{skipped} skipped.{failed > 0 && ` ${failed} failed.`}</p>
        {result.total
          ? <ul>{result.results.map((row) => <li key={row.row}>{row.file} · {row.reason || row.candidate_name}</li>)}</ul>
          : skipped > 0 && <ul>{result.results.filter((row) => row.status === "skipped").map((row) => <li key={row.row}>Row {row.row}: {row.reason}</li>)}</ul>}
      </div>}
    </form>
  );
}
