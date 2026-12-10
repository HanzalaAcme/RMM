import { useEffect, useState } from "react";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import CandidateMaintenanceDialog from "./CandidateMaintenanceDialog.jsx";
import { api } from "../../services/api.js";

export default function ArchivedCandidates({ onBack, onNavigate, onRestored }) {
  const [input, setInput] = useState("");
  const [filters, setFilters] = useState({ q: "", offset: 0 });
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(filters);
    async function load() {
      setLoading(true);
      setError("");
      try {
        const data = await api(`/api/candidates/archived?${params}`);
        if (!cancelled) setResults(data);
      } catch (error) {
        if (!cancelled) setError(error.message || "Could not load archived candidates.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [filters]);

  function search(event) {
    event.preventDefault();
    setFilters({ q: input.trim(), offset: 0 });
  }

  function afterRestore(message) {
    setSelected(null);
    setNotice(message);
    setFilters({ ...filters, offset: results.candidates.length === 1 && filters.offset > 0
      ? Math.max(0, filters.offset - results.pagination.limit)
      : filters.offset });
    Promise.resolve(onRestored?.()).catch(() => {});
  }

  return (
    <>
      <ModuleHeader
        title="Archived candidates"
        description="Open an archived profile to review its history, or restore it to active recruiting views."
        action={<button className="small-action ghost-action" type="button" onClick={onBack}>Back to candidate directory</button>}
      />
      <section className="panel archived-candidates-panel" aria-label="Archived candidate list">
        <form className="archived-candidates-search" onSubmit={search}>
          <label>Search archived candidates
            <input type="search" value={input} maxLength={150} placeholder="Name or email" onChange={(event) => setInput(event.target.value)} />
          </label>
          <button className="small-action" type="submit">Search</button>
        </form>
        {notice && <div className="success-banner" role="status">{notice}</div>}
        {error && <div className="error-banner" role="alert">
          {error} <button className="small-action" type="button" onClick={() => setFilters({ ...filters })}>Retry</button>
        </div>}
        {loading && <p className="muted-copy" role="status">Loading archived candidates…</p>}
        {!loading && !error && results && (
          results.candidates.length ? <ul className="archived-candidates-list">
            {results.candidates.map((candidate) => (
              <li key={candidate.id}>
                <div>
                  <strong>{candidate.full_name}</strong>
                  <p className="muted-copy">{[candidate.location, candidate.source].filter(Boolean).join(" · ")}</p>
                </div>
                <span className="muted-copy">Archived {new Date(candidate.directory_archived_at).toLocaleDateString("en-GB")}</span>
                <div className="archived-candidate-actions">
                  <button type="button" className="small-action ghost-action" onClick={() => onNavigate(`/app/candidates/${candidate.id}`)}>View profile</button>
                  <button type="button" className="small-action primary-button" onClick={() => setSelected(candidate)}>Restore to directory</button>
                </div>
              </li>
            ))}
          </ul> : <p className="muted-copy">{filters.q ? "No archived candidates match your search." : "No archived candidates."}</p>
        )}
        {!loading && !error && results && (filters.offset > 0 || results.pagination.has_more) && (
          <nav className="archived-candidate-actions" aria-label="Archived candidate pages">
            <button type="button" className="small-action ghost-action" disabled={!filters.offset}
              onClick={() => setFilters({ ...filters, offset: Math.max(0, filters.offset - results.pagination.limit) })}>Previous</button>
            <button type="button" className="small-action ghost-action" disabled={!results.pagination.has_more}
              onClick={() => setFilters({ ...filters, offset: filters.offset + results.pagination.limit })}>Next</button>
          </nav>
        )}
      </section>
      {selected && <CandidateMaintenanceDialog candidate={selected} action="restore" onClose={() => setSelected(null)} onSaved={afterRestore} />}
    </>
  );
}
