import { useEffect, useRef, useState } from "react";
import { ChevronRight, Loader2, RefreshCcw } from "lucide-react";
import { api } from "../../services/api.js";
import "./audit.css";

const emptyFilters = { actor: "", action: "", entity: "", search: "", source: "", from: "", to: "" };
const pageSize = 40;
const streams = { authentication: "Sign-in and access", record_change: "Record change", workflow: "Workflow event" };
const actionNames = {
  "login.success": "Signed in",
  "login.failed": "Sign-in failed",
  "login.failure": "Sign-in failed",
  logout: "Signed out",
  "admin.impersonation.started": "Started maintenance view",
  "admin.impersonation.ended": "Ended maintenance view"
};

function humanize(value = "") {
  return String(value).replace(/[_\-.]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim().replace(/^./, (letter) => letter.toUpperCase());
}

function eventTime(value) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return "Time unavailable";
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    second: "2-digit", timeZoneName: "short"
  }).format(date);
}

function eventTitle(row) {
  const action = actionNames[row.action] || humanize(row.action);
  return row.source === "authentication" ? action : `${action} · ${humanize(row.entity)}`;
}

function employee(row) {
  return row.actor?.full_name || row.actor_name || (row.source === "authentication" ? "Unidentified account" : "System");
}

function fieldsFor(record) {
  return [...new Set([...Object.keys(record.before || {}), ...Object.keys(record.after || {})])];
}

function valueText(value) {
  if (value == null || value === "") return "—";
  return typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
}

function queryFor(filters, offset) {
  const query = new URLSearchParams({ limit: String(pageSize), offset: String(offset) });
  for (const [key, value] of Object.entries(filters)) {
    if (!value.trim()) continue;
    if (key === "from" || key === "to") {
      const local = new Date(`${value}T${key === "from" ? "00:00:00.000" : "23:59:59.999"}`);
      if (Number.isFinite(local.getTime())) query.set(key, local.toISOString());
    } else query.set(key, value.trim());
  }
  return query;
}

function AuditRecord({ record, loading, error, onBack }) {
  const fields = record ? fieldsFor(record) : [];
  const backButton = useRef(null);
  useEffect(() => { backButton.current?.focus(); }, []);
  return (
    <section className="panel audit-ledger-detail" aria-label="Audit event details">
      <button className="small-action" type="button" ref={backButton} onClick={onBack}>Back to audit</button>
      {loading && <p role="status">Loading audit entry…</p>}
      {error && <p className="error-banner" role="alert">{error}</p>}
      {record && !loading && <>
        <header>
          <h2>{eventTitle(record)}</h2>
          <p>{employee(record)} · {eventTime(record.created_at)}</p>
        </header>
        <dl className="audit-ledger-facts">
          <div><dt>Event type</dt><dd>{streams[record.source] || "Workflow event"}</dd></div>
          {record.entity_id > 0 && <div><dt>Record</dt><dd>{humanize(record.entity)} #{record.entity_id}</dd></div>}
          {record.actor_role && <div><dt>Recorded role</dt><dd>{record.actor_role === "Admin" ? "Super Admin" : record.actor_role}</dd></div>}
          {record.details?.acting_as_user_id && <div><dt>Maintenance view</dt><dd>{record.details.acting_as_name || `Employee #${record.details.acting_as_user_id}`}</dd></div>}
          {record.details?.previous_target_user_id && <div><dt>Previous maintenance account</dt><dd>Employee #{record.details.previous_target_user_id}</dd></div>}
          {record.details?.provider && <div><dt>Provider</dt><dd>{record.details.provider}</dd></div>}
          {record.details?.result && <div><dt>Result</dt><dd>{humanize(record.details.result)}</dd></div>}
          {record.details?.method && <div><dt>Request method</dt><dd>{record.details.method}</dd></div>}
          {record.correlation_id && <div><dt>Request ID</dt><dd>{record.correlation_id}</dd></div>}
        </dl>
        {fields.length ? (
          <div className="audit-ledger-changes">
            <h3>Recorded fields</h3>
            {fields.map((field) => (
              <section className="audit-ledger-field" key={field}>
                <h4>{humanize(field)}</h4>
                <dl>
                  {record.before && <div><dt>Before</dt><dd><pre>{valueText(record.before[field])}</pre></dd></div>}
                  {record.after && <div><dt>After</dt><dd><pre>{valueText(record.after[field])}</pre></dd></div>}
                </dl>
              </section>
            ))}
          </div>
        ) : <p>No field changes were recorded for this event.</p>}
      </>}
    </section>
  );
}

export default function AuditPanel({ detailId = null, onNavigate }) {
  const [draftFilters, setDraftFilters] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [offset, setOffset] = useState(0);
  const [version, setVersion] = useState(0);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filterError, setFilterError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    if (detailId) setRecord(null);
    const path = detailId ? `/api/audit/${detailId}` : `/api/audit?${queryFor(filters, offset)}`;
    api(path, { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (detailId) setRecord(response);
        else {
          setRows(response.audit || []);
          setTotal(Number(response.pagination?.total || 0));
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [detailId, filters, offset, version]);

  function apply(event) {
    event.preventDefault();
    if (draftFilters.from && draftFilters.to && draftFilters.from > draftFilters.to) {
      setFilterError("The end date must be on or after the start date.");
      return;
    }
    setFilterError("");
    setOffset(0);
    setFilters({ ...draftFilters });
  }
  function reset() {
    setFilterError("");
    setOffset(0);
    setDraftFilters(emptyFilters);
    setFilters(emptyFilters);
  }
  const update = (key) => (event) => {
    const value = event.target.value;
    setDraftFilters((current) => ({ ...current, [key]: value }));
  };

  if (detailId) {
    return <AuditRecord record={record} loading={loading} error={error} onBack={() => onNavigate("audit")} />;
  }

  return (
    <section className="panel audit-panel">
      <div className="panel-heading">
        <div>
          <h2>Employee activity</h2>
          <p className="panel-subcopy">Sign-ins, record changes, and workflow events. Times are shown in your local time zone.</p>
        </div>
        <button className="small-action" type="button" disabled={loading} onClick={() => setVersion((current) => current + 1)}>
          {loading ? <Loader2 className="spin" size={15} /> : <RefreshCcw size={15} />} Refresh
        </button>
      </div>
      <form onSubmit={apply} className="audit-ledger-filters" aria-label="Audit filters">
        <div className="audit-filter-grid">
          <label>Employee<input value={draftFilters.actor} onChange={update("actor")} placeholder="Name or email" /></label>
          <label>Action<input value={draftFilters.action} onChange={update("action")} placeholder="Login, created, updated" /></label>
          <label>Record type<input value={draftFilters.entity} onChange={update("entity")} placeholder="Requisition, interview, user" /></label>
          <label>Event type<select value={draftFilters.source} onChange={update("source")}>
            <option value="">All events</option>
            {Object.entries(streams).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label>From date<input type="date" value={draftFilters.from} onChange={update("from")} /></label>
          <label>Through date<input type="date" value={draftFilters.to} onChange={update("to")} /></label>
          <label>Search<input value={draftFilters.search} onChange={update("search")} placeholder="Record ID, action, or request ID" /></label>
        </div>
        {filterError && <p className="error-banner" role="alert">{filterError}</p>}
        <div className="audit-ledger-actions">
          <button className="small-action" data-action-tone="navigate" type="submit">Apply filters</button>
          <button className="small-action" type="button" onClick={reset}>Clear filters</button>
        </div>
      </form>
      {error && <p className="error-banner" role="alert">{error}</p>}
      <div className="audit-ledger-results" aria-busy={loading}>
        <p role="status">{loading ? "Loading audit events…" : `${total.toLocaleString()} matching events`}</p>
        {!loading && !error && rows.length > 0 && (
          <ul className="audit-ledger-list" aria-label="Audit events">
            {rows.map((row) => {
              const href = `/app/audit/${row.id}`;
              return (
                <li key={row.id}>
                  <a className="audit-ledger-row" href={href} onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    onNavigate(href);
                  }}>
                    <span className="audit-ledger-row-copy">
                      <strong>{eventTitle(row)}</strong>
                      <span className="audit-ledger-row-meta">
                        <span>{employee(row)}</span>
                        <time dateTime={row.created_at}>{eventTime(row.created_at)}</time>
                      </span>
                    </span>
                    <ChevronRight size={18} aria-hidden="true" />
                  </a>
                </li>
              );
            })}
          </ul>
        )}
        {!loading && !error && !rows.length && <p>No events match these filters.</p>}
        <nav className="audit-ledger-actions" aria-label="Audit pages">
          <button className="small-action" type="button" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Previous</button>
          {total > 0 && <span>{offset + 1}–{Math.min(offset + rows.length, total)} of {total.toLocaleString()}</span>}
          <button className="small-action" type="button" disabled={loading || offset + pageSize >= total} onClick={() => setOffset(offset + pageSize)}>Next</button>
        </nav>
      </div>
    </section>
  );
}
