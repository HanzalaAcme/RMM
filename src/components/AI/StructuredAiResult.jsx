import { Loader2, Sparkles } from "lucide-react";
import { useState } from "react";

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function recommendationActionDetail(item) {
  const text = String(item || "").toLowerCase();
  if (text.includes("sla")) {
    return " Opens the at-risk demand view and explains which owners, dates, and blockers need recruitment follow-up.";
  }
  if (text.includes("cv") || text.includes("candidate") || text.includes("shortlist")) {
    return " Shows the ranked candidate evidence, matched skills, gaps, and recruiter-review checkpoints.";
  }
  if (text.includes("approval") || text.includes("nudge")) {
    return " Identifies pending approvers and drafts a professional reminder without sending it automatically.";
  }
  if (text.includes("compensation") || text.includes("offer")) {
    return " Reviews offer variance, approval status, and acceptance risk before the owner moves to signature.";
  }
  if (text.includes("consent") || text.includes("document")) {
    return " Checks consent, evidence, and document readiness before outreach or processing.";
  }
  return " Opens the relevant recruitment action with an explainable recommendation and audit-friendly context.";
}

function hasDetailRoute(route) {
  return /^\/app\/[^/?#]+\/[^/?#]+/.test(String(route || ""));
}

function withHash(route, hash) {
  const cleanRoute = String(route || "");
  if (!cleanRoute || !hash) return cleanRoute;
  const [base] = cleanRoute.split("#");
  return `${base}#${hash}`;
}

function routeForAction(item, structured) {
  const text = String(item || "").toLowerCase();
  const structuredRoute = structured?.route || "";

  if (text.includes("preboarding queue") || text.includes("pre-boarding queue") || text.includes("joining")) {
    return withHash(structuredRoute || "/app/preboarding", "preboarding-queue");
  }
  if ((text.includes("requisition") || text.includes("role")) && (text.includes("risk") || text.includes("sla"))) {
    return "/app/requisitions?filter=At%20Risk#requisition-workbench";
  }
  if (text.includes("approval") && (text.includes("queue") || text.includes("pending") || text.includes("nudge"))) {
    return "/app/requisitions?filter=Pending%20Approval#requisition-approval-queue";
  }
  if (text.includes("cv optimizer") || text.includes("best cv") || text.includes("shortlist")) {
    return "/app/ai-insights#cv-optimizer";
  }
  if (text.includes("semantic")) {
    return "/app/ai-insights#semantic-search";
  }
  if (text.includes("parsing queue") || (text.includes("queue") && (text.includes("cv") || text.includes("resume")))) {
    return "/app/ai-insights#resume-parsing-queue";
  }
  if (text.includes("compensation") || text.includes("offer")) {
    return hasDetailRoute(structuredRoute) ? structuredRoute : withHash(structuredRoute || "/app/offers", "offer-ledger");
  }
  if (text.includes("consent") || text.includes("document")) {
    return "/app/candidates#candidate-directory";
  }
  if (text.includes("candidate")) {
    return hasDetailRoute(structuredRoute) ? structuredRoute : withHash(structuredRoute || "/app/candidates", "candidate-directory");
  }
  if (text.includes("pipeline") || text.includes("bottleneck") || text.includes("stage")) {
    return hasDetailRoute(structuredRoute) ? structuredRoute : withHash(structuredRoute || "/app/pipeline", "pipeline-board");
  }
  if (text.includes("interview") || text.includes("feedback") || text.includes("schedule")) {
    return hasDetailRoute(structuredRoute) ? structuredRoute : withHash(structuredRoute || "/app/interviews", "interview-queue");
  }
  if (text.includes("posting") || text.includes("channel") || text.includes("copy")) {
    return hasDetailRoute(structuredRoute) ? structuredRoute : withHash(structuredRoute || "/app/job-postings", "posting-queue");
  }
  if (text.includes("provider") || text.includes("integration") || text.includes("readiness")) {
    return hasDetailRoute(structuredRoute) ? structuredRoute : withHash(structuredRoute || "/app/integrations", "provider-readiness");
  }
  if (text.includes("agency") || text.includes("supplier") || text.includes("vendor")) {
    return hasDetailRoute(structuredRoute) ? structuredRoute : withHash(structuredRoute || "/app/agencies", "agency-records");
  }
  if (text.includes("analytics") || text.includes("brief")) {
    return withHash(structuredRoute || "/app/analytics", "analytics-overview");
  }
  return structuredRoute || null;
}

function focusRouteTarget(route) {
  const hash = String(route || "").split("#")[1];
  if (!hash) return;
  let attempts = 0;
  function focusTarget() {
    const target = document.getElementById(hash);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      target.focus({ preventScroll: true });
      return;
    }
    attempts += 1;
    if (attempts < 12) window.setTimeout(focusTarget, 60);
  }
  window.setTimeout(focusTarget, 0);
}

export default function StructuredAiResult({ result, busy, onNavigate, onChange, onResolveAction, onResolveRowAction }) {
  const [runningAction, setRunningAction] = useState("");
  const [runningRowKey, setRunningRowKey] = useState("");
  if (!result) return null;
  const actions = (result.recommended_actions || []).slice(0, 4);
  const objects = result.recommendation_objects || [];
  async function handleAction(item) {
    const structured = objects.find((recommendation) => recommendation.label === item);
    const route = routeForAction(item, structured);
    setRunningAction(item);
    try {
      const actionResult = await onResolveAction?.(item, structured, route);
      onChange({
        ...result,
        selected_action: item,
        selected_action_detail: actionResult?.detail || recommendationActionDetail(item),
        selected_action_result: actionResult ? { ...actionResult, route: actionResult.route || route } : null
      });
    } catch (error) {
      onChange({
        ...result,
        selected_action: item,
        selected_action_detail: ` The action could not finish: ${error.message || "unknown error"}.`,
        selected_action_result: null
      });
    } finally {
      setRunningAction("");
    }
  }

  async function handleRow(row) {
    const rowKey = row.key || row.title;
    const currentActionResult = result.selected_action_result || {};
    setRunningRowKey(rowKey);
    onChange({
      ...result,
      selected_action_result: {
        ...currentActionResult,
        selected_row_key: rowKey
      }
    });
    try {
      const rowResult = await onResolveRowAction?.(result.selected_action, row, currentActionResult);
      if (rowResult) {
        onChange({
          ...result,
          selected_action_result: {
            ...currentActionResult,
            selected_row_key: rowKey,
            selected_row_detail: rowResult
          }
        });
        return;
      }
      if (row.route) {
        onNavigate(row.route);
        focusRouteTarget(row.route);
      }
    } catch (error) {
      onChange({
        ...result,
        selected_action_result: {
          ...currentActionResult,
          selected_row_key: rowKey,
          selected_row_detail: {
            title: row.title,
            badge: "Unavailable",
            summary: error.message || "The detail could not be loaded for this record.",
            sections: [
              {
                title: "What to do next",
                items: ["Refresh the module and try again, or open the related workspace record for the live detail view."]
              }
            ],
            detail_route: row.route || currentActionResult.route || null,
            detail_route_label: "Open related workspace"
          }
        }
      });
    } finally {
      setRunningRowKey("");
    }
  }

  return (
    <div className="ai-sidecar-result" role="status">
      <div className="ai-sidecar-result-heading">
        <strong>{result.title || "AI aggregation result"}</strong>
        <span className={cx("status-pill", busy ? "amber" : "green")}>{busy ? "Running" : "Ready"}</span>
      </div>
      <p>{result.answer}</p>
      {!!(result.highlights || []).length && (
        <div className="ai-result-facts">
          {(result.highlights || []).slice(0, 4).map((item) => <span key={item}>{item}</span>)}
        </div>
      )}
      {!!actions.length && (
        <div className="ai-result-actions">
          {actions.map((item) => (
            <button
              className={cx("text-action", result.selected_action === item && "selected")}
              type="button"
              key={item}
              onClick={() => handleAction(item)}
              disabled={Boolean(runningAction)}
            >
              {runningAction === item && <Loader2 className="spin" size={13} />}
              {item}
            </button>
          ))}
        </div>
      )}
      {(result.provider_mode || result.formula_version) && (
        <small className="ai-provider-note">Provider: {result.provider_mode || "local"} - Formula: {result.formula_version || "rules"}</small>
      )}
      {result.action_contract && (
        <div className="ai-result-governance" aria-label="AI action safeguards">
          <span>Tenant scoped</span>
          <span>Evidence based</span>
          <span>Human review required</span>
          <span>No automatic record changes</span>
        </div>
      )}
      {!!result.limitations?.length && (
        <details className="ai-result-limitations">
          <summary>Scope and limitations</summary>
          <ul>{result.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
        </details>
      )}
      {result.selected_action && (
        <div className="ai-selected-action">
          <Sparkles size={14} />
          <span>
            <strong>{result.selected_action}</strong>
            {result.selected_action_detail}
          </span>
        </div>
      )}
      {result.selected_action_result && (
        <div className="ai-action-result-card">
          <div className="ai-action-result-heading">
            <strong>{result.selected_action_result.title}</strong>
            {result.selected_action_result.badge && <span>{result.selected_action_result.badge}</span>}
          </div>
          {result.selected_action_result.summary && <p>{result.selected_action_result.summary}</p>}
          {!!result.selected_action_result.metrics?.length && (
            <div className="ai-action-result-metrics">
              {result.selected_action_result.metrics.slice(0, 4).map((metric) => (
                <div key={metric.label}>
                  <span>{metric.label}</span>
                  <strong>{metric.value}</strong>
                </div>
              ))}
            </div>
          )}
          {!!result.selected_action_result.rows?.length && (
            <div className="ai-action-result-rows">
              {result.selected_action_result.rows.slice(0, 5).map((row) => (
                <button
                  className={cx("ai-action-result-row", result.selected_action_result.selected_row_key === (row.key || row.title) && "selected")}
                  type="button"
                  key={row.key || `${row.title}-${row.meta || ""}`}
                  onClick={() => handleRow(row)}
                  disabled={Boolean(runningRowKey)}
                >
                  <strong>{row.title}</strong>
                  {row.meta && <span>{row.meta}</span>}
                  {row.status && (
                    <small>
                      {runningRowKey === (row.key || row.title) ? <Loader2 className="spin inline-spin" size={12} /> : null}
                      {row.status}
                    </small>
                  )}
                </button>
              ))}
            </div>
          )}
          {result.selected_action_result.selected_row_detail && (
            <div className="ai-action-drilldown">
              <div className="ai-action-result-heading">
                <strong>{result.selected_action_result.selected_row_detail.title}</strong>
                {result.selected_action_result.selected_row_detail.badge && <span>{result.selected_action_result.selected_row_detail.badge}</span>}
              </div>
              {result.selected_action_result.selected_row_detail.summary && <p>{result.selected_action_result.selected_row_detail.summary}</p>}
              {!!result.selected_action_result.selected_row_detail.metrics?.length && (
                <div className="ai-action-result-metrics">
                  {result.selected_action_result.selected_row_detail.metrics.slice(0, 4).map((metric) => (
                    <div key={metric.label}>
                      <span>{metric.label}</span>
                      <strong>{metric.value}</strong>
                    </div>
                  ))}
                </div>
              )}
              {!!result.selected_action_result.selected_row_detail.facts?.length && (
                <div className="ai-action-drilldown-grid">
                  {result.selected_action_result.selected_row_detail.facts.map((fact) => (
                    <div key={`${fact.label}-${fact.value}`}>
                      <span>{fact.label}</span>
                      <strong>{fact.value}</strong>
                    </div>
                  ))}
                </div>
              )}
              {!!result.selected_action_result.selected_row_detail.sections?.length && (
                <div className="ai-action-drilldown-sections">
                  {result.selected_action_result.selected_row_detail.sections.map((section) => (
                    <div className="ai-action-drilldown-section" key={section.title}>
                      <strong>{section.title}</strong>
                      <ul>
                        {(section.items || []).map((sectionItem) => <li key={sectionItem}>{sectionItem}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
              {(result.selected_action_result.selected_row_detail.detail_route || result.selected_action_result.selected_row_detail.route) && (
                <div className="ai-action-drilldown-actions">
                  {result.selected_action_result.selected_row_detail.detail_route && (
                    <button
                      className="text-action"
                      type="button"
                      onClick={() => {
                        onNavigate(result.selected_action_result.selected_row_detail.detail_route);
                        focusRouteTarget(result.selected_action_result.selected_row_detail.detail_route);
                      }}
                    >
                      {result.selected_action_result.selected_row_detail.detail_route_label || "Open record"}
                    </button>
                  )}
                  {result.selected_action_result.selected_row_detail.route && (
                    <button
                      className="text-action"
                      type="button"
                      onClick={() => {
                        onNavigate(result.selected_action_result.selected_row_detail.route);
                        focusRouteTarget(result.selected_action_result.selected_row_detail.route);
                      }}
                    >
                      {result.selected_action_result.selected_row_detail.route_label || "Open workspace"}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {result.selected_action_result.route && (
            <button
              className="text-action result-route-action"
              type="button"
              onClick={() => {
                onNavigate(result.selected_action_result.route);
                focusRouteTarget(result.selected_action_result.route);
              }}
            >
              {result.selected_action_result.route_label || "Open workspace"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
