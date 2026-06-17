import { useMemo, useState } from "react";
import { Info, Sparkles } from "lucide-react";
import StatusPill from "../../components/Common/StatusPill.jsx";

function cx(...values) {
  return values.filter(Boolean).join(" ");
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
              <div>
                <span>Selected source</span>
                <strong>{selectedSource.source}</strong>
              </div>
              <Info size={16} />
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
                  <i
                    className={stage.tone === "success" ? "success" : undefined}
                    style={{ width: `${width}%` }}
                    title={`${stage.count} ${stage.label.toLowerCase()} applications`}
                  >
                    {stage.count > 0 && <strong>{stage.count}</strong>}
                  </i>
                  {stage.count === 0 && <strong className="pipeline-zero">0</strong>}
                </div>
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
              <div><span>HR focus</span><strong>{selectedStage.key === "Interview" ? "Scheduling" : selectedStage.key === "Offer" ? "Closure" : "Review"}</strong></div>
            </div>
            <p>{stageInsight}</p>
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
      <div className="analytics-card analytics-compact-card">
        <div className="analytics-card-heading">
          <div>
            <span>Vendors</span>
            <h2>Agency SLA</h2>
          </div>
        </div>
        {(reports?.agency || []).map((agency) => (
          <div className="agency-row" key={agency.name}>
            <div>
              <strong>{agency.name}</strong>
              <span>{agency.submissions} submissions - {agency.shortlist_ratio}% shortlist ratio</span>
            </div>
            <StatusPill value={agency.avg_submit_hours <= agency.sla_hours ? "Healthy" : "At Risk"} />
          </div>
        ))}
      </div>
      <div className="analytics-card analytics-compact-card analytics-wide-card">
        <div className="analytics-card-heading">
          <div>
            <span>Integration substrate</span>
            <h2>Adapter readiness</h2>
          </div>
        </div>
        <div className="health-list">
          {Object.entries(integrationHealth || {}).map(([key, value]) => (
            <div key={key}>
              <Sparkles size={15} />
              <span>{key}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

