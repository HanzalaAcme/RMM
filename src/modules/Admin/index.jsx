import { startTransition, useState } from "react";
import { ArrowRight, Database, Globe2, Users } from "lucide-react";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { adminActions, routeForActionTarget } from "../../config/actions.js";

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function ActionCardLink({ action, onNavigate, className = "" }) {
  const href = action.route || routeForActionTarget(action.target);
  if (!href) {
    return (
      <article className={cx("action-card", "informational", className)}>
        <span className="action-card__title">{action.title}</span>
        <small className="action-card__description">{action.description || action.copy}</small>
      </article>
    );
  }
  return (
    <a
      className={cx("action-card", className)}
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.(href);
      }}
    >
      <ArrowRight size={17} />
      <span className="action-card__title">{action.title}</span>
      <small className="action-card__description">{action.description || action.copy}</small>
    </a>
  );
}

function MasterDataButton({ icon: Icon, label, value, helper, active, onClick }) {
  return (
    <button
      className={cx("master-data-button", active && "active")}
      type="button"
      onClick={onClick}
      aria-pressed={active}
    >
      <div className="master-data-button__icon"><Icon size={16} /></div>
      <div className="master-data-button__content">
        <span>{label}</span>
        <small>{helper}</small>
      </div>
      <strong>{value}</strong>
    </button>
  );
}

export default function AdminModule({ data, loading, onNavigate }) {
  const departments = data?.master_data?.departments || [];
  const locations = data?.master_data?.locations || [];
  const users = data?.master_data?.users || [];
  const flags = data?.flags || [];
  const [selectedMasterKey, setSelectedMasterKey] = useState("departments");
  const masterDataGroups = {
    departments: {
      label: "Departments",
      helper: "Hiring teams and ownership groups",
      icon: Database,
      items: departments.map((department) => department.name),
      paragraph: departments.length
        ? `${departments.length} departments are configured for enterprise hiring. These names drive requisition ownership, reporting, routing, and applicant-facing role grouping across the software.`
        : "No departments are configured yet. Add departments to organize requisitions, ownership, and reporting properly."
    },
    locations: {
      label: "Locations",
      helper: "Cities and countries available for hiring",
      icon: Globe2,
      items: locations.map((location) => `${location.city}, ${location.country}`),
      paragraph: locations.length
        ? `${locations.length} hiring locations are available. These locations are used in requisitions, applicant postings, planning, interview logistics, and regional filtering across the recruitment workspace.`
        : "No hiring locations are configured yet. Add locations so requisitions and career-site postings can be assigned correctly."
    },
    users: {
      label: "Staff users",
      helper: "Recruiters, approvers, and operating users",
      icon: Users,
      items: users.map((user) => user.full_name),
      paragraph: users.length
        ? `${users.length} staff users are active in this tenant. These users participate in approvals, recruiter workflows, role-based access, planning, and audit visibility throughout the platform.`
        : "No staff users are configured yet. Add users before running live approvals, routing, and recruiter workflows."
    }
  };
  const selectedMasterData = masterDataGroups[selectedMasterKey] || masterDataGroups.departments;
  const SelectedMasterIcon = selectedMasterData.icon;
  return (
    <>
      <ModuleHeader
        eyebrow="Configuration"
        title="Admin Settings"
        description="Configure master data, approval workflows, scoring weights, feature flags, and enterprise setup readiness."
      />
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span>Administrative actions</span>
            <h2>Production readiness controls</h2>
          </div>
        </div>
        <div className="admin-action-grid">
          {adminActions.map((action) => (
            <ActionCardLink key={action.key} action={action} onNavigate={onNavigate} />
          ))}
        </div>
      </section>
      <div className="module-grid">
        <section className="panel">
          <div className="panel-heading"><div><span>Organization</span><h2>Master data</h2></div></div>
          <div className="master-data-stack">
            <div className="master-data-actions">
              <MasterDataButton
                icon={Database}
                label="Departments"
                value={departments.length}
                helper="Hiring teams"
                active={selectedMasterKey === "departments"}
                onClick={() => startTransition(() => setSelectedMasterKey("departments"))}
              />
              <MasterDataButton
                icon={Globe2}
                label="Locations"
                value={locations.length}
                helper="Hiring regions"
                active={selectedMasterKey === "locations"}
                onClick={() => startTransition(() => setSelectedMasterKey("locations"))}
              />
              <MasterDataButton
                icon={Users}
                label="Staff users"
                value={users.length}
                helper="Operating users"
                active={selectedMasterKey === "users"}
                onClick={() => startTransition(() => setSelectedMasterKey("users"))}
              />
            </div>
            <section className="master-data-detail" aria-live="polite">
              <div className="master-data-detail__header">
                <div>
                  <span>Selected category</span>
                  <h3>{selectedMasterData.label}</h3>
                </div>
                <div className="master-data-detail__badge">
                  <SelectedMasterIcon size={14} />
                  <strong>{selectedMasterData.items.length}</strong>
                </div>
              </div>
              <p>{selectedMasterData.paragraph}</p>
              <div className="master-data-name-list">
                {selectedMasterData.items.map((item) => (
                  <button className="master-data-name-chip" type="button" key={item}>
                    {item}
                  </button>
                ))}
                {!selectedMasterData.items.length && <span className="muted-copy">No entries are available in this category yet.</span>}
              </div>
            </section>
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><span>Workflow</span><h2>Approval route</h2></div></div>
          <div className="approval-route">
            {(data?.workflow_steps || []).map((step, index) => (
              <div className="approval-step" key={step}>
                <span className="step-dot">{index + 1}</span>
                <div><strong>{step}</strong><small>Enterprise workflow step</small></div>
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span>AI governance</span>
            <h2>Scoring weights and flags</h2>
          </div>
          <StatusPill value={loading ? "Pending" : `${flags.length} flags`} />
        </div>
        <div className="weight-grid">
          {Object.entries(data?.scoring_weights || {}).map(([key, value]) => (
            <div key={key}><span>{key.replaceAll("_", " ")}</span><strong>{value}%</strong></div>
          ))}
        </div>
      </section>
    </>
  );
}

