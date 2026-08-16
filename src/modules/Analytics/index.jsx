import { useEffect, useMemo, useState } from "react";
import { BarChart3, Download, Info, Send } from "lucide-react";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { API_BASE, api } from "../../services/api.js";

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

const adapterPresentation = {
  "amazon-bedrock": { name: "Amazon Bedrock", logo: "/brands/aws-mark.svg", family: "AWS AI" },
  "aws-cognito": { name: "Amazon Cognito · Workforce", logo: "/brands/aws-mark.svg", family: "AWS Identity" },
  "aws-cognito-client": { name: "Amazon Cognito · Client Portal", logo: "/brands/aws-mark.svg", family: "AWS Identity" },
  "aws-s3": { name: "Amazon S3", logo: "/brands/aws-mark.svg", family: "AWS Storage" },
  "aws-sqs": { name: "Amazon SQS", logo: "/brands/aws-mark.svg", family: "AWS Messaging" },
  cloudwatch: { name: "Amazon CloudWatch", logo: "/brands/aws-mark.svg", family: "AWS Observability" },
  "eventbridge-scheduler": { name: "Amazon EventBridge Scheduler", logo: "/brands/aws-mark.svg", family: "AWS Automation" },
  "rds-postgres": { name: "Amazon RDS for PostgreSQL", logo: "/brands/postgresql-mark.svg", family: "Database" },
  postgres: { name: "PostgreSQL", logo: "/brands/postgresql-mark.svg", family: "Database" },
  entra: { name: "Microsoft Entra ID", logo: "/brands/microsoft-mark.svg", family: "Microsoft Identity" },
  "external-id": { name: "Microsoft External ID", logo: "/brands/microsoft-mark.svg", family: "Microsoft Identity" },
  "graph-calendar": { name: "Microsoft Graph Calendar", logo: "/brands/microsoft-mark.svg", family: "Microsoft Graph" },
  "graph-mail": { name: "Microsoft Graph Mail", logo: "/brands/microsoft-mark.svg", family: "Microsoft Graph" },
  "graph-teams": { name: "Microsoft Teams", logo: "/brands/microsoft-mark.svg", family: "Microsoft Graph" },
  openai: { name: "OpenAI", logo: "/brands/openai-mark.svg", family: "AI Provider" },
  neon: { name: "Neon PostgreSQL", logo: "/brands/neon.svg", family: "Database" },
  smtp: { name: "SMTP Email", logo: "/brands/smtp-mark.svg", family: "Messaging" },
  docusign: { name: "DocuSign", logo: "/brands/docusign-mark.svg", family: "E-signature" },
  twilio: { name: "Twilio", logo: "/brands/twilio-mark.svg", family: "Communications" }
};

function adapterMeta(key) {
  return adapterPresentation[key] || {
    name: key.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" "),
    logo: "/brands/assessment-mark.svg",
    family: "Integration"
  };
}

export default function AnalyticsPanel({ reports, integrationHealth }) {
  const sourceDefaults = ["Portal", "SharePoint", "LinkedIn", "Bayt", "Agency", "Referral"];
  const sourceRows = reports?.sources || [];
  const normalizeSource = (value) => {
    if (value === "Career Site") return "Portal";
    if (value === "Linkedin") return "LinkedIn";
    return value || "Portal";
  };
  const sourceTotals = sourceRows.reduce((totals, source) => {
    const name = normalizeSource(source.source);
    const current = totals.get(name) || { candidates: 0, interview_rate_total: 0, avg_score_total: 0, rows: 0 };
    current.candidates += Number(source.candidates || source.count || 0);
    current.interview_rate_total += Number(source.interview_rate || 0);
    current.avg_score_total += Number(source.avg_score || 0);
    current.rows += 1;
    totals.set(name, current);
    return totals;
  }, new Map());
  const sourceNames = Array.from(new Set([...sourceDefaults, ...Array.from(sourceTotals.keys())]));
  const sourceChartRows = sourceNames.map((name) => {
    const existing = sourceTotals.get(name);
    return {
      source: name,
      candidates: Number(existing?.candidates || 0),
      interview_rate: existing?.rows ? Math.round(existing.interview_rate_total / existing.rows) : 0,
      avg_score: existing?.rows ? Math.round(existing.avg_score_total / existing.rows) : 0
    };
  });
  const stageCounts = new Map((reports?.byStage || []).map((stage) => [stage.stage, Number(stage.count || 0)]));
  const pipelineRows = [
    { key: "Applied", label: "APPLIED", count: stageCounts.get("Applied") || 0 },
    { key: "Screening", label: "SCREENED", count: stageCounts.get("Screening") || 0 },
    { key: "Interview", label: "INTERVIEWED", count: stageCounts.get("Interview") || 0 },
    { key: "Offer", label: "OFFERED", count: stageCounts.get("Offer") || 0 },
    { key: "Hired", label: "HIRED", count: stageCounts.get("Hired") || 0, tone: "success" }
  ];
  const maxSource = Math.max(1, ...sourceChartRows.map((source) => source.candidates));
  const maxStage = Math.max(1, ...pipelineRows.map((stage) => stage.count));
  const totalApplications = sourceChartRows.reduce((sum, row) => sum + row.candidates, 0);
  const [selectedSourceName, setSelectedSourceName] = useState(sourceChartRows[0]?.source || "Portal");
  const [selectedStageKey, setSelectedStageKey] = useState(pipelineRows.find((stage) => stage.count)?.key || pipelineRows[0]?.key || "Applied");
  const [schedules, setSchedules] = useState([]);
  const [scheduleDraft, setScheduleDraft] = useState({ name: "Management operating review", cadence: "Weekly", format: "PDF", recipients: "" });
  const [scheduleMessage, setScheduleMessage] = useState("");

  useEffect(() => {
    api("/api/reports/schedules").then(setSchedules).catch(() => setSchedules([]));
  }, []);

  async function createSchedule(event) {
    event.preventDefault();
    setScheduleMessage("");
    try {
      const created = await api("/api/reports/schedules", { method: "POST", body: JSON.stringify({ ...scheduleDraft, recipients: scheduleDraft.recipients.split(",").map((item) => item.trim()).filter(Boolean) }) });
      setSchedules((current) => [created, ...current]);
      setScheduleMessage("Management report schedule saved.");
    } catch (error) {
      setScheduleMessage(error.message || "Report schedule could not be saved.");
    }
  }

  async function downloadReport(format) {
    setScheduleMessage("");
    try {
      const response = await fetch(`${API_BASE}/api/reports/export?format=${format}`, { credentials: "include" });
      if (!response.ok) throw new Error("Report export could not be generated.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `acme-management-report.${format === "pdf" ? "pdf" : "csv"}`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setScheduleMessage(error.message || "Report export could not be generated.");
    }
  }

  const selectedSource = useMemo(
    () => sourceChartRows.find((row) => row.source === selectedSourceName) || sourceChartRows[0] || null,
    [selectedSourceName, sourceChartRows]
  );
  const selectedStage = useMemo(
    () => pipelineRows.find((row) => row.key === selectedStageKey) || pipelineRows[0] || null,
    [pipelineRows, selectedStageKey]
  );
  const sourceShare = selectedSource && totalApplications
    ? Math.round((selectedSource.candidates / totalApplications) * 100)
    : 0;
  const stageShare = selectedStage && totalApplications
    ? Math.round((selectedStage.count / Math.max(1, totalApplications)) * 100)
    : 0;
  const sourceInsight = selectedSource
    ? selectedSource.candidates
      ? `${selectedSource.source} currently contributes ${selectedSource.candidates} applications, ${sourceShare}% of tracked volume, with ${selectedSource.interview_rate}% reaching interview and an average quality score of ${selectedSource.avg_score}.`
      : `${selectedSource.source} has no active applications in the current dataset. Keep the source available, but it is not contributing meaningful hiring volume right now.`
    : "Select a source to inspect channel contribution, interview reach, and average quality.";
  const stageInsight = selectedStage
    ? selectedStage.count
      ? `${selectedStage.label} contains ${selectedStage.count} applications, roughly ${stageShare}% of the tracked pipeline. Use this as the control point for recruiter attention and throughput planning.`
      : `${selectedStage.label} is currently empty. This usually means the team is moving faster through this stage or no new records are entering it right now.`
    : "Select a pipeline stage to inspect count, share, and planning guidance.";

  return (
    <section className="analytics-grid" id="analytics-overview" data-action-target="analytics-overview" tabIndex={-1}>
      <div className="analytics-column">
      <div className="analytics-card source-chart-card">
        <div className="analytics-card-heading">
          <div>
            <h2>Applications by Source</h2>
            <span>Selectable channel snapshot</span>
          </div>
          <StatusPill value={`${totalApplications} total`} />
        </div>
        <div className="source-chart-plot" aria-label="Applications by source">
          <div className="source-chart-grid" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="source-chart-columns">
            {sourceChartRows.map((source) => (
              <button
                className={cx("source-chart-column", selectedSource?.source === source.source && "active")}
                type="button"
                key={source.source}
                onClick={() => setSelectedSourceName(source.source)}
              >
                <span className="source-chart-track">
                  <span
                    className="source-chart-bar"
                    style={{ height: source.candidates ? `${Math.max(8, (source.candidates / maxSource) * 100)}%` : 0 }}
                    title={`${source.source}: ${source.candidates} applications, ${source.interview_rate}% interview reach, score ${source.avg_score}`}
                  >
                    {source.candidates > 0 && <b>{source.candidates}</b>}
                  </span>
                </span>
                <strong>{source.source}</strong>
              </button>
            ))}
          </div>
        </div>
        {selectedSource && (
          <div className="analytics-selection-card">
            <div className="analytics-selection-card__header">
              <div className="analytics-selection-source">
                <span className="analytics-selection-source__icon analytics-selection-source__icon--bar" aria-hidden="true"><BarChart3 size={21} /></span>
                <div>
                  <span>Selected source</span>
                  <strong>{selectedSource.source}</strong>
                </div>
              </div>
              <span className="analytics-selection-info" title="Metrics reflect the current filtered tenant dataset"><Info size={17} /></span>
            </div>
            <div className="analytics-selection-facts">
              <div><span>Applications</span><strong>{selectedSource.candidates}</strong></div>
              <div><span>Interview reach</span><strong>{selectedSource.interview_rate}%</strong></div>
              <div><span>Average score</span><strong>{selectedSource.avg_score}</strong></div>
            </div>
            <p>{sourceInsight}</p>
          </div>
        )}
      </div>
      <div className="analytics-card analytics-compact-card">
        <div className="analytics-card-heading">
          <div>
            <span>Source quality</span>
            <h2>Channel effectiveness</h2>
          </div>
        </div>
        <div className="source-list analytics-selectable-list">
          {sourceChartRows.map((source) => (
            <button
              className={cx("analytics-selectable-row", selectedSource?.source === source.source && "active")}
              type="button"
              key={source.source}
              onClick={() => setSelectedSourceName(source.source)}
            >
              <div>
                <strong>{source.source}</strong>
                <span>{source.interview_rate}% reach interview - score {source.avg_score}</span>
              </div>
              <i style={{ width: `${source.candidates ? Math.max(12, (source.candidates / maxSource) * 100) : 0}%` }} />
            </button>
          ))}
        </div>
      </div>
      </div>
      <div className="analytics-column">
      <div className="analytics-card pipeline-chart-card">
        <div className="analytics-card-heading">
          <div>
            <h2>Hiring Pipeline</h2>
            <span>Selectable throughput view</span>
          </div>
          <StatusPill value={`${pipelineRows.reduce((sum, stage) => sum + stage.count, 0)} tracked`} />
        </div>
        <div className="pipeline-bars" aria-label="Hiring pipeline by stage">
          {pipelineRows.map((stage) => {
            const width = stage.count ? Math.max(8, (stage.count / maxStage) * 100) : 0;
            return (
              <button
                className={cx("pipeline-bar-row", "is-selectable", selectedStage?.key === stage.key && "active")}
                type="button"
                key={stage.key}
                onClick={() => setSelectedStageKey(stage.key)}
              >
                <span>{stage.label}</span>
                <div className="pipeline-track">
                  {stage.count > 0 && (
                    <i
                      className={stage.tone === "success" ? "success" : undefined}
                      style={{ width: `${width}%` }}
                      title={`${stage.count} ${stage.label.toLowerCase()} applications`}
                    />
                  )}
                </div>
                <strong className={cx("pipeline-count", stage.tone === "success" && "success")}>{stage.count}</strong>
              </button>
            );
          })}
        </div>
        {selectedStage && (
          <div className="analytics-selection-card">
            <div className="analytics-selection-card__header">
              <div>
                <span>Selected stage</span>
                <strong>{selectedStage.label}</strong>
              </div>
              <Info size={16} />
            </div>
            <div className="analytics-selection-facts">
              <div><span>Applications</span><strong>{selectedStage.count}</strong></div>
              <div><span>Pipeline share</span><strong>{stageShare}%</strong></div>
              <div><span>Owner focus</span><strong>{selectedStage.key === "Interview" ? "Scheduling" : selectedStage.key === "Offer" ? "Closure" : "Review"}</strong></div>
            </div>
            <p>{stageInsight}</p>
          </div>
        )}
      </div>
      <div className="analytics-card analytics-compact-card">
        <div className="analytics-card-heading">
          <div>
            <span>Vendors</span>
            <h2>Agency SLA</h2>
          </div>
        </div>
        {(reports?.agency || []).length ? (reports?.agency || []).map((agency) => (
          <div className="agency-row" key={agency.name}>
            <div>
              <strong>{agency.name}</strong>
              <span>{agency.submissions} submissions - {agency.shortlist_ratio}% shortlist ratio</span>
            </div>
            <StatusPill value={agency.avg_submit_hours <= agency.sla_hours ? "Healthy" : "At Risk"} />
          </div>
        )) : (
          <div className="analytics-empty-state">
            <strong>No agency SLA records</strong>
            <span>Agency performance will appear after submissions are received from active partners.</span>
          </div>
        )}
      </div>
      </div>
      <div className="analytics-card analytics-compact-card analytics-wide-card">
        <div className="analytics-card-heading">
          <div>
            <span>Integration substrate</span>
            <h2>Adapter readiness</h2>
          </div>
        </div>
        <div className="health-list">
          {Object.entries(integrationHealth || {}).map(([key, value]) => {
            const adapter = adapterMeta(key);
            return (
              <div className="adapter-readiness-row" key={key}>
                <span className="adapter-readiness-brand"><img src={adapter.logo} alt="" aria-hidden="true" /></span>
                <span className="adapter-readiness-name"><strong>{adapter.name}</strong><small>{adapter.family}</small></span>
                <strong className="adapter-readiness-status">{value}</strong>
              </div>
            );
          })}
        </div>
      </div>
      <div className="analytics-card analytics-compact-card analytics-wide-card">
        <div className="analytics-card-heading"><div><span>Delivery team</span><h2>Recruiter productivity and workload</h2></div><StatusPill value={`${reports?.recruiter_productivity?.length || 0} recruiters`} /></div>
        <div className="source-list analytics-selectable-list">
          {(reports?.recruiter_productivity || []).map((row) => <div className="agency-row" key={row.recruiter_id}><div><strong>{row.recruiter}</strong><span>{row.applications} applications · {row.interviews} interviews · {row.hires} hires · score {row.avg_score}</span></div><StatusPill value={`${row.hire_conversion}% hire`} /></div>)}
          {!reports?.recruiter_productivity?.length && <div className="analytics-empty-state"><strong>No recruiter activity yet</strong><span>Productivity appears when assigned requisitions receive applications.</span></div>}
        </div>
      </div>
      <div className="analytics-card analytics-compact-card">
        <div className="analytics-card-heading"><div><span>Cycle time</span><h2>Hiring speed</h2></div></div>
        <div className="analytics-selection-facts"><div><span>Time to fill</span><strong>{reports?.cycle_time?.avg_time_to_fill_days || 0}d</strong></div><div><span>Time to submit</span><strong>{reports?.cycle_time?.avg_time_to_submit_days || 0}d</strong></div><div><span>Offer decline</span><strong>{reports?.rejection_analysis?.offer_decline_rate || 0}%</strong></div></div>
        <div className="source-list analytics-selectable-list">{(reports?.stage_conversion || []).map((row) => <div className="agency-row" key={row.stage}><div><strong>{row.stage}</strong><span>{row.count} applications</span></div><StatusPill value={`${row.conversion_rate}%`} /></div>)}</div>
      </div>
      <div className="analytics-card analytics-compact-card">
        <div className="analytics-card-heading"><div><span>Client delivery</span><h2>SLA health</h2></div><StatusPill value={`${(reports?.client_sla || []).filter((row) => row.health !== "Healthy").length} attention`} /></div>
        <div className="source-list analytics-selectable-list">{(reports?.client_sla || []).slice(0, 8).map((row) => <div className="agency-row" key={row.id}><div><strong>{row.requirement_code} · {row.client_name}</strong><span>{row.days_open}/{row.sla_days} days · {row.title}</span></div><StatusPill value={row.health} /></div>)}</div>
      </div>
      <div className="analytics-card analytics-compact-card">
        <div className="analytics-card-heading"><div><span>Decisions</span><h2>Rejection analysis</h2></div></div>
        <div className="source-list analytics-selectable-list">{(reports?.rejection_analysis?.reasons || []).slice(0, 8).map((row, index) => <div className="agency-row" key={`${row.reason_code}-${index}`}><div><strong>{row.reason_code || "Not specified"}</strong><span>{row.outcome}</span></div><StatusPill value={`${row.count} profiles`} /></div>)}{!reports?.rejection_analysis?.reasons?.length && <div className="analytics-empty-state"><strong>No structured rejections yet</strong><span>Reasons appear as candidate dispositions are recorded.</span></div>}</div>
      </div>
      <div className="analytics-card analytics-compact-card">
        <div className="analytics-card-heading"><div><span>Placement finance</span><h2>Revenue forecast</h2></div></div>
        <div className="source-list analytics-selectable-list">{(reports?.finance_forecast || []).map((row) => <div className="agency-row" key={row.currency}><div><strong>{row.currency} {row.placement_value.toLocaleString()}</strong><span>Invoiced {row.invoiced.toLocaleString()} · collected {row.collected.toLocaleString()} · unbilled {row.projected_unbilled.toLocaleString()}</span></div><StatusPill value={`${row.placements} placements`} /></div>)}{!reports?.finance_forecast?.length && <div className="analytics-empty-state"><strong>No placement forecast yet</strong><span>Forecast values appear after confirmed placements.</span></div>}</div>
      </div>
      <div className="analytics-card analytics-compact-card analytics-wide-card">
        <div className="analytics-card-heading"><div><span>Management distribution</span><h2>Exports and scheduled reports</h2></div><div><button className="text-action" type="button" onClick={() => downloadReport("xlsx")}><Download size={15} /> Excel</button><button className="text-action" type="button" onClick={() => downloadReport("pdf")}><Download size={15} /> PDF</button></div></div>
        {scheduleMessage && <p>{scheduleMessage}</p>}
        <form className="client-planning-form" onSubmit={createSchedule}><label>Report name<input required value={scheduleDraft.name} onChange={(event) => setScheduleDraft({ ...scheduleDraft, name: event.target.value })} /></label><label>Cadence<select value={scheduleDraft.cadence} onChange={(event) => setScheduleDraft({ ...scheduleDraft, cadence: event.target.value })}><option>Weekly</option><option>Monthly</option></select></label><label>Format<select value={scheduleDraft.format} onChange={(event) => setScheduleDraft({ ...scheduleDraft, format: event.target.value })}><option>PDF</option><option>Excel</option></select></label><label className="client-planning-form-wide">Recipients<input type="text" required placeholder="manager@acmeglobal.tech, finance@acmeglobal.tech" value={scheduleDraft.recipients} onChange={(event) => setScheduleDraft({ ...scheduleDraft, recipients: event.target.value })} /></label><button className="client-site-primary" type="submit"><Send size={15} /> Save schedule</button></form>
        <div className="source-list analytics-selectable-list">{schedules.map((row) => <div className="agency-row" key={row.id}><div><strong>{row.name}</strong><span>{row.cadence} · {row.format} · next {new Date(row.next_run_at).toLocaleDateString()}</span></div><StatusPill value={row.status} /></div>)}</div>
      </div>
    </section>
  );
}

