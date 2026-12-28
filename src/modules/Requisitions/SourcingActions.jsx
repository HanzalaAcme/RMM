import { useState } from "react";
import { Copy, FileUp } from "lucide-react";
import { applicationSources } from "../../../shared/sourcing-channels.js";
import { api } from "../../services/api.js";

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
  const [rows, setRows] = useState([]);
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

  async function submit(event) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await api(`/api/requisitions/${detail.id}/sourcing-import`, {
        method: "POST",
        body: JSON.stringify({ source, rows })
      });
      setResult(response);
      if (response.imported) onImported();
      setRows([]);
      event.target.reset();
    } catch (importError) {
      setError(importError.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <div style={layout}>
        <label><span>Import source</span>
          <select value={source} disabled={pending} onChange={(event) => setSource(event.target.value)}>
            {applicationSources.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label><span>Candidate CSV</span><input type="file" accept=".csv,text/csv" onChange={readFile} disabled={pending} required /></label>
        <button type="submit" className="small-action primary-button" disabled={!rows.length || pending || busy}>
          <FileUp size={15} /> {pending ? "Importing…" : rows.length ? `Import ${rows.length} ${rows.length === 1 ? "candidate" : "candidates"}` : "Import Candidates"}
        </button>
      </div>
      <p className="muted-copy">Required columns: full_name and email. Optional: phone, location, skills. Use semicolons between skills. Add CV files through New candidate or the candidate profile.</p>
      <a download="raas360-candidate-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(columns.join(",") + "\n")}`}>Download CSV template</a>
      {error && <p role="alert">{error}</p>}
      {result && <div role="status">
        <p>{result.imported} imported. {result.results.length - result.imported} skipped.</p>
        {result.results.some((row) => row.status === "skipped") && <ul>
          {result.results.filter((row) => row.status === "skipped").map((row) => <li key={row.row}>Row {row.row}: {row.reason}</li>)}
        </ul>}
      </div>}
    </form>
  );
}
