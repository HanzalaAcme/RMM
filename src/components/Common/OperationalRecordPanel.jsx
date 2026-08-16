import {
  BadgeCheck,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  CircleDollarSign,
  FileText,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  UserRound
} from "lucide-react";
import StatusPill from "./StatusPill.jsx";

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

const rowIconMatchers = [
  { test: /email/i, icon: Mail },
  { test: /phone|mobile|contact/i, icon: Phone },
  { test: /candidate|signer|owner|recruiter|manager|approver|interviewer/i, icon: UserRound },
  { test: /requisition|role|application|stage|pipeline|position|job/i, icon: BriefcaseBusiness },
  { test: /location|city|country|region/i, icon: MapPin },
  { test: /date|due|expiry|updated|start|schedule|time|calendar/i, icon: CalendarClock },
  { test: /budget|salary|package|currency|variance|compensation|ctc|pay|amount/i, icon: CircleDollarSign },
  { test: /document|letter|file|resume|cv|attachment/i, icon: FileText },
  { test: /department|source|provider|channel|agency/i, icon: Building2 },
  { test: /status|consent|approval|auth|risk|health|eligibility/i, icon: BadgeCheck }
];

function iconForRow(row) {
  if (row.icon) return row.icon;
  const label = `${row.label || ""} ${row.requirement || ""} ${row.value || ""}`;
  return rowIconMatchers.find((matcher) => matcher.test.test(label))?.icon || ShieldCheck;
}

export default function OperationalRecordPanel({ title, subtitle, status, metrics = [], sections = [], actions = [], children = null, className = "" }) {
  return (
    <aside className={cx("candidate-profile-panel panel", className)}>
      <div className="detail-title">
        <div>
          <span>Selected record</span>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {status && <StatusPill value={status} />}
      </div>
      {!!metrics.length && (
        <div className="detail-grid candidate-detail-grid">
          {metrics.map((metric) => (
            <div key={metric.label}><span>{metric.label}</span><strong>{metric.value ?? "Not set"}</strong></div>
          ))}
        </div>
      )}
      {sections.map((section) => (
        <section className="mini-section" key={section.id || section.title} id={section.id}>
          <div className="mini-heading">
            <h3>{section.title}</h3>
            {section.badge && <span>{section.badge}</span>}
          </div>
          {section.copy && <p className="muted-copy">{section.copy}</p>}
          {!!section.tags?.length && <div className="tag-row">{section.tags.map((tag) => <em key={tag}>{tag}</em>)}</div>}
          {!!section.rows?.length && (
            section.variant === "table" ? (
              <div className="mini-table-wrap">
                <table className="mini-table">
                  <thead>
                    <tr>
                      <th>Candidate</th>
                      <th>Requirement</th>
                      <th>Owner / Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {section.rows.map((row, index) => (
                      <tr key={`${row.label}-${index}`}>
                        <td><strong>{row.label}</strong></td>
                        <td>{row.requirement || row.value || "Not set"}</td>
                        <td>{[row.owner, row.due].filter(Boolean).join(" - ") || "Not set"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : section.variant === "stackedFacts" ? (
              <div className="operational-stacked-facts">
                {section.rows.map((row, index) => {
                  const Icon = iconForRow(row);
                  return (
                    <div className="operational-stacked-fact" key={`${row.label}-${index}`}>
                      <div className="operational-stacked-fact-header">
                        <Icon size={16} />
                        <span>{row.label}</span>
                      </div>
                      <strong>{row.value ?? "Not set"}</strong>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="health-list candidate-profile-facts">
                {section.rows.map((row, index) => {
                  const Icon = iconForRow(row);
                  return (
                    <div className="operational-fact-card workflow-item" key={`${row.label}-${index}`}>
                      <Icon size={15} />
                      <span>{row.label}</span>
                      <strong>{row.value ?? "Not set"}</strong>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </section>
      ))}
      {!!actions.length && (
        <section className="mini-section">
          <div className="mini-heading"><h3>Actions</h3><span>{actions.length}</span></div>
          <div className="segment-actions">
            {actions.map((action, index) => (
              <button className={cx("small-action", action.ghost && "ghost-action")} type="button" key={`${action.label}-${index}`} onClick={action.onClick} disabled={action.disabled}>
                {action.label}
              </button>
            ))}
          </div>
        </section>
      )}
      {children}
    </aside>
  );
}
