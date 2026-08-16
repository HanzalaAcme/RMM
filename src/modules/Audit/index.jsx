import { useEffect, useMemo, useState } from "react";
import { Bot, Loader2, PlugZap, RefreshCcw, ShieldCheck, Workflow } from "lucide-react";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { api } from "../../services/api.js";

function formatDateTime(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

function humanizeToken(value = "") {
  return String(value)
    .replace(/[_-]+/g, " ")
    .replace(/\./g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function entityLabel(entity) {
  return humanizeToken(entity || "Workflow event");
}

function actionLabel(action) {
  return humanizeToken(action || "updated");
}

function auditEventKind(row) {
  const text = `${row.entity || ""} ${row.action || ""}`.toLowerCase();
  if (text.includes("auth") || text.includes("session") || text.includes("login") || text.includes("webhook")) return "security";
  if (text.includes("ai") || text.includes("recommendation") || text.includes("priority") || text.includes("model")) return "ai";
  if (text.includes("provider") || text.includes("integration") || text.includes("jobposting") || text.includes("docusign") || text.includes("twilio")) return "integration";
  return "workflow";
}

function eventKindLabel(kind) {
  if (kind === "security") return "Security";
  if (kind === "ai") return "AI";
  if (kind === "integration") return "Integration";
  return "Workflow";
}

function eventKindIcon(kind) {
  if (kind === "security") return ShieldCheck;
  if (kind === "ai") return Bot;
  if (kind === "integration") return PlugZap;
  return Workflow;
}

function summarizeValue(value) {
  if (value === null || value === undefined || value === "") return "Not set";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? `${value.length} items` : "0 items";
  if (typeof value === "object") return `${Object.keys(value).length} fields`;
  return String(value);
}

function compactDetails(row) {
  const source = row.after || row.details || row.before || null;
  if (!source || typeof source !== "object" || Array.isArray(source)) return [];
  return Object.entries(source)
    .filter(([key]) => !["notes", "message", "description", "body", "content", "html", "text"].includes(String(key).toLowerCase()))
    .slice(0, 4)
    .map(([key, value]) => ({
      key: humanizeToken(key),
      value: summarizeValue(value)
    }));
}

function actorLabel(row) {
  return row.actor?.full_name || row.actor_name || "System";
}

function buildNarrative(row) {
  const entity = entityLabel(row.entity);
  const action = actionLabel(row.action).toLowerCase();
  const preview = compactDetails(row);
  if (preview.length) {
    const detail = preview.slice(0, 2).map((item) => `${item.key}: ${item.value}`).join(" - ");
    return `${entity} was ${action}. ${detail}.`;
  }
  return `${entity} was ${action} and written to the enterprise audit trail with actor attribution and timestamp evidence.`;
}

function auditRecordTitle(row) {
  const entity = entityLabel(row.entity);
  const action = actionLabel(row.action);
  const id = row.entity_id ? `#${row.entity_id}` : "";
  return [entity, id, action].filter(Boolean).join(" · ");
}

function buildSummary(rows, summary) {
  const kinds = rows.reduce((accumulator, row) => {
    const kind = auditEventKind(row);
    accumulator[kind] = (accumulator[kind] || 0) + 1;
    return accumulator;
  }, {});
  const actorCount = new Set(rows.map((row) => actorLabel(row))).size;
  const topEntity = summary?.by_entity?.[0]?.entity || rows[0]?.entity || "Workflow";
  return [
    { label: "Visible events", value: rows.length, helper: "Loaded from live audit evidence" },
    { label: "Today", value: summary?.events_today ?? rows.filter((row) => String(row.created_at || "").slice(0, 10) === new Date().toISOString().slice(0, 10)).length, helper: "Actions recorded today" },
    { label: "Actors", value: actorCount, helper: "Distinct system or staff actors" },
    { label: "Primary stream", value: entityLabel(topEntity), helper: `${kinds.workflow || 0} workflow - ${kinds.ai || 0} AI - ${kinds.integration || 0} integration` }
  ];
}

export default function AuditPanel({ audit, onNavigate }) {
  const [filters, setFilters] = useState({
    actor: "",
    action: "",
    entity: "",
    date: "",
    kind: "all"
  });
  const [records, setRecords] = useState(audit || []);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadAudit() {
    setLoading(true);
    setError("");
    try {
      const response = await api("/api/audit?limit=200");
      setRecords(response.audit || []);
      setSummary(response.summary || null);
    } catch (err) {
      setError(err.message || "Audit evidence could not be refreshed.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAudit();
  }, []);

  const rows = useMemo(() => (records || []).filter((row) => {
    const actor = actorLabel(row);
    const createdDate = row.created_at ? new Date(row.created_at).toISOString().slice(0, 10) : "";
    return actor.toLowerCase().includes(filters.actor.toLowerCase())
      && String(row.action || "").toLowerCase().includes(filters.action.toLowerCase())
      && String(row.entity || "").toLowerCase().includes(filters.entity.toLowerCase())
      && (!filters.date || createdDate === filters.date)
      && (filters.kind === "all" || auditEventKind(row) === filters.kind);
  }), [filters, records]);

  const cards = useMemo(() => buildSummary(rows, summary), [rows, summary]);
  const updateFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));

  return (
    <section className="panel audit-panel">
      <div className="panel-heading">
        <div>
          <span>Compliance</span>
          <h2>Audit trail</h2>
          <p className="panel-subcopy">Every approval, AI action, workflow change, provider sync, and signature event is captured here with actor attribution and timestamp evidence.</p>
        </div>
        <div className="audit-toolbar">
          <StatusPill value={`${rows.length} visible`} />
          <button className="small-action" type="button" onClick={loadAudit} disabled={loading}>
            {loading ? <Loader2 className="spin" size={14} /> : <RefreshCcw size={14} />}
            Refresh
          </button>
        </div>
      </div>

      <div className="audit-summary-grid">
        {cards.map((card) => (
          <article className="audit-summary-card" key={card.label}>
            <span>{card.label}</span>
            <strong>{card.value}</strong>
            <small>{card.helper}</small>
          </article>
        ))}
      </div>

      <div className="audit-filter-grid" aria-label="Audit filters">
        <label>Actor<input value={filters.actor} onChange={updateFilter("actor")} placeholder="System or user" /></label>
        <label>Action<input value={filters.action} onChange={updateFilter("action")} placeholder="created, updated, sent" /></label>
        <label>Entity<input value={filters.entity} onChange={updateFilter("entity")} placeholder="Requisition, AI, Provider" /></label>
        <label>Date<input type="date" value={filters.date} onChange={updateFilter("date")} /></label>
        <label>Event type<select value={filters.kind} onChange={updateFilter("kind")}>
          <option value="all">All events</option>
          <option value="security">Security events</option>
          <option value="ai">AI events</option>
          <option value="integration">Integration events</option>
          <option value="workflow">Workflow events</option>
        </select></label>
      </div>

      {error ? <div className="error-banner">{error}</div> : null}

      <div className="audit-record-list">
        {rows.map((row) => {
          const kind = auditEventKind(row);
          const KindIcon = eventKindIcon(kind);
          const details = compactDetails(row);
          return (
            <button className="audit-record-card record-link" type="button" key={row.id} onClick={() => onNavigate?.(`/app/audit/${row.id}`)}>
              <div className="audit-record-main">
                <div className="audit-record-eyebrow">
                  <div className="audit-record-kind">
                    <KindIcon size={15} />
                    <span>{eventKindLabel(kind)}</span>
                  </div>
                  <StatusPill value={eventKindLabel(kind)} />
                </div>
                <strong>{auditRecordTitle(row)}</strong>
                <p>{buildNarrative(row)}</p>
                {details.length ? (
                  <div className="audit-record-details">
                    {details.map((detail) => (
                      <span key={`${row.id}-${detail.key}`}>
                        <b>{detail.key}</b>
                        {detail.value}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="audit-record-side">
                <div>
                  <small>Actor</small>
                  <strong>{actorLabel(row)}</strong>
                </div>
                <div>
                  <small>When</small>
                  <strong>{formatDateTime(row.created_at)}</strong>
                </div>
                <div>
                  <small>Evidence</small>
                  <strong>{row.ip_address || "System path"}</strong>
                </div>
                <div>
                  <small>Entity</small>
                  <strong>{entityLabel(row.entity)}</strong>
                </div>
              </div>
            </button>
          );
        })}
        {!rows.length && !loading && <p className="muted-copy">No audit records match the current filters.</p>}
        {!rows.length && loading && <p className="muted-copy">Loading live audit evidence...</p>}
      </div>
    </section>
  );
}
