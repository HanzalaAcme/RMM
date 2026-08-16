import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  CircleDot,
  Copy,
  Database,
  Mail,
  Play,
  RefreshCw,
  ShieldCheck,
  Users
} from "lucide-react";
import { api } from "../../services/api.js";

const toneFor = (status) => ({
  ready: "ready",
  working: "working",
  attention: "attention",
  fallback: "fallback",
  blocked: "blocked"
}[status] || "neutral");

const labelFor = (status) => ({
  ready: "Ready",
  working: "In progress",
  attention: "Needs attention",
  fallback: "Fallback active",
  blocked: "Blocked"
}[status] || status || "Unknown");

function StatusIcon({ status }) {
  if (status === "ready") return <CheckCircle2 size={18} />;
  if (status === "blocked" || status === "attention") return <AlertTriangle size={18} />;
  return <CircleDot size={18} />;
}

function formatTime(value) {
  if (!value) return "Not recorded";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

export default function OperationsModule({ data, loading, onRefresh }) {
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const checks = data?.checks || [];
  const metrics = data?.metrics || {};
  const emailRows = data?.email?.recent || [];
  const auditRows = data?.audit?.recent || [];
  const healthScore = useMemo(() => {
    if (!checks.length) return 0;
    const points = checks.reduce((sum, check) => sum + ({ ready: 1, working: 0.8, fallback: 0.65, attention: 0.4, blocked: 0 }[check.status] ?? 0.5), 0);
    return Math.round((points / checks.length) * 100);
  }, [checks]);

  async function runDispatch() {
    setBusy("dispatch");
    setNotice("");
    try {
      const result = await api("/api/admin/operations/dispatch", {
        method: "POST",
        body: JSON.stringify({ limit: 20 })
      });
      const count = (result.service_email?.length || 0) + (result.planner_reminders?.length || 0);
      setNotice(`${count} queued email and reminder records processed.`);
      await onRefresh?.();
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy("");
    }
  }

  async function retryOutbox(id) {
    setBusy(`retry-${id}`);
    setNotice("");
    try {
      await api(`/api/admin/operations/outbox/${id}/retry`, { method: "POST", body: "{}" });
      setNotice(`Delivery ${id} returned to the top of the queue.`);
      await onRefresh?.();
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy("");
    }
  }

  async function copyCommand(command, label = "Command") {
    await navigator.clipboard?.writeText(command || "");
    setNotice(`${label} copied.`);
  }

  async function copyResetCommand() {
    await copyCommand(data?.test_workspace?.command || "npm run test:workspace:reset", "Test workspace reset command");
  }

  if (loading && !data) {
    return <div className="operations-loading">Loading operational readiness...</div>;
  }

  return (
    <section className="operations-page" aria-label="Operations and readiness">
      <header className="operations-hero">
        <div>
          <span className="operations-eyebrow">Production control</span>
          <h1>Operations &amp; Readiness</h1>
          <p>Live system health, delivery evidence, access separation, AI readiness, and promotion checks for both portals.</p>
        </div>
        <div className={`operations-score ${toneFor(data?.overall_status)}`}>
          <strong>{healthScore}%</strong>
          <span>{labelFor(data?.overall_status)}</span>
        </div>
      </header>

      <div className="operations-toolbar">
        <span>Updated {formatTime(data?.generated_at)}</span>
        <div className="operations-actions">
          <button type="button" className="operations-button secondary" onClick={() => onRefresh?.()} disabled={loading || busy}>
            <RefreshCw size={17} className={loading ? "spin" : ""} /> Refresh
          </button>
          <button type="button" className="operations-button primary" onClick={runDispatch} disabled={Boolean(busy)}>
            <Play size={17} /> {busy === "dispatch" ? "Processing..." : "Process delivery queue"}
          </button>
        </div>
      </div>

      {notice && <div className="operations-notice" role="status">{notice}</div>}

      <div className="operations-metrics">
        <article><Users /><span>Active staff</span><strong>{metrics.active_staff || 0}</strong></article>
        <article><ShieldCheck /><span>Active clients</span><strong>{metrics.active_clients || 0}</strong></article>
        <article><Activity /><span>Open requirements</span><strong>{metrics.open_requirements || 0}</strong></article>
        <article><Mail /><span>Client submissions</span><strong>{metrics.client_submissions || 0}</strong></article>
        <article><Bot /><span>AI assessments</span><strong>{metrics.ai_assessments || 0}</strong></article>
        <article className={metrics.demo_records ? "attention" : ""}><Database /><span>Demo records</span><strong>{metrics.demo_records || 0}</strong></article>
      </div>

      <section className="operations-section">
        <div className="operations-section-heading">
          <div><span>Promotion gates</span><h2>System readiness</h2></div>
          <small>{checks.filter((check) => check.status === "ready").length} of {checks.length} checks ready</small>
        </div>
        <div className="operations-checks">
          {checks.map((check) => (
            <article key={check.key} className={`operations-check ${toneFor(check.status)}`}>
              <StatusIcon status={check.status} />
              <div><strong>{check.label}</strong><p>{check.detail}</p></div>
              <span>{labelFor(check.status)}</span>
            </article>
          ))}
        </div>
      </section>

      <div className="operations-two-column">
        <section className="operations-section">
          <div className="operations-section-heading">
            <div><span>People and ownership</span><h2>Person-level access</h2></div>
          </div>
          <div className="operations-role-list">
            {(data?.staff_by_role || []).map((item) => (
              <div key={item.role}><span>{item.role}</span><strong>{item.count}</strong></div>
            ))}
          </div>
          <p className="operations-supporting-copy">Sales and recruiter work remains scoped to the signed-in person. Admin and DM retain governance visibility without changing record ownership.</p>
        </section>

        <section className="operations-section">
          <div className="operations-section-heading">
            <div><span>Runtime adapters</span><h2>Provider readiness</h2></div>
          </div>
          <div className="operations-provider-list">
            {(data?.providers || []).map((provider) => (
              <div key={provider.key}>
                <span>{provider.key.replaceAll("_", " ")}</span>
                <strong className={provider.configured ? "configured" : "fallback"}>{provider.configured ? "Configured" : provider.mode}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="operations-section">
        <div className="operations-section-heading">
          <div><span>Email and reminders</span><h2>Delivery operations</h2></div>
          <small>{data?.email?.outbox?.pending || 0} queued / {data?.email?.outbox?.failed || 0} failed</small>
        </div>
        <div className="operations-table-wrap">
          <table className="operations-table">
            <thead><tr><th>Event</th><th>Status</th><th>Attempts</th><th>Created</th><th>Action</th></tr></thead>
            <tbody>
              {emailRows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.event_type?.replaceAll(".", " ")}</strong>{row.last_error && <small>{row.last_error}</small>}</td>
                  <td><span className={`operations-pill ${row.status}`}>{row.status}</span></td>
                  <td>{row.attempts || 0}</td>
                  <td>{formatTime(row.created_at)}</td>
                  <td>{row.status === "failed" ? <button type="button" onClick={() => retryOutbox(row.id)} disabled={Boolean(busy)}>{busy === `retry-${row.id}` ? "Retrying..." : "Retry"}</button> : <span>-</span>}</td>
                </tr>
              ))}
              {!emailRows.length && <tr><td colSpan="5" className="operations-empty">No delivery records yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <div className="operations-two-column">
        <section className="operations-section">
          <div className="operations-section-heading"><div><span>Governance evidence</span><h2>Recent audit activity</h2></div></div>
          <div className="operations-audit-list">
            {auditRows.slice(0, 8).map((row) => (
              <article key={row.id}>
                <div><strong>{row.action?.replaceAll("_", " ")}</strong><span>{row.entity} #{row.entity_id}</span></div>
                <time>{formatTime(row.created_at)}</time>
              </article>
            ))}
          </div>
        </section>

        <section className="operations-section test-workspace">
          <div className="operations-section-heading"><div><span>Clean testing</span><h2>Test workspace</h2></div></div>
          <p>{data?.test_workspace?.note}</p>
          <div className="operations-command"><code>{data?.test_workspace?.command}</code><button type="button" onClick={copyResetCommand} title="Copy reset command"><Copy size={17} /></button></div>
          <div className="operations-warning"><AlertTriangle size={18} /><span>Reset stays command-gated and is never exposed as a one-click production action.</span></div>
        </section>
      </div>

      <section className="operations-section">
        <div className="operations-section-heading">
          <div><span>Seed discipline</span><h2>Workspace seed modes</h2></div>
          <small>empty / testing / demo / production</small>
        </div>
        <div className="operations-seed-grid">
          {(data?.seed_modes || []).map((mode) => (
            <article className="operations-seed-card" key={mode.key}>
              <div>
                <strong>{mode.label}</strong>
                <p>{mode.purpose}</p>
                <small>{mode.use_when}</small>
              </div>
              <div className="operations-command compact">
                <code>{mode.command}</code>
                <button type="button" onClick={() => copyCommand(mode.command, `${mode.label} seed command`)} title={`Copy ${mode.label} seed command`}>
                  <Copy size={16} />
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </section>
  );
}
