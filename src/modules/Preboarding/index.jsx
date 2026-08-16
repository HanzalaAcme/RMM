import { useState } from "react";
import { ListChecks } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "../../components/Common/OperationalRecordPanel.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { displayRoleLabel } from "../../utils/roleLabels.js";

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

export default function PreboardingModule({ data, loading, role, search, onToggle, onNavigate }) {
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [requirementStatus, setRequirementStatus] = useState("Pending");
  const tasks = (data?.tasks || []).filter((task) => {
    const haystack = `${task.title} ${task.candidate_name} ${task.req_code} ${task.category} ${task.status} ${displayRoleLabel(task.owner_role)}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  const statusGroups = [
    { label: "Pending", matcher: (task) => task.status !== "Completed" && task.status !== "Done" },
    { label: "Completed", matcher: (task) => task.status === "Completed" || task.status === "Done" }
  ];
  const activeStatusGroup = statusGroups.find((group) => group.label === requirementStatus) || statusGroups[0];
  const requirementTasks = tasks.filter(activeStatusGroup.matcher);
  const selectedTask = tasks.find((task) => task.id === selectedTaskId) || requirementTasks[0] || tasks[0] || null;
  const selectedCandidatePendingTasks = selectedTask
    ? tasks.filter((task) => (
      task.candidate_name === selectedTask.candidate_name
      && task.req_code === selectedTask.req_code
      && task.status !== "Completed"
      && task.status !== "Done"
    ))
    : [];

  return (
    <>
      <ModuleHeader
        eyebrow="Joining readiness"
        title="Pre-boarding"
        description={`Track background checks, medical steps, visa work, IT access, payroll readiness, and owner accountability. Accepted offers turn into this checklist with owners, due dates, and evidence trails. Current owners: ${(data?.onboarding_policy?.owner_matrix || ["Recruiter", "PRO", "IT", "Sales - Business Development Manager", "Vendor"]).map(displayRoleLabel).join(", ")}.`}
      />
      <div className="candidate-workspace preboarding-workspace">
        <section className="panel" id="preboarding-queue" data-action-target="preboarding-queue" tabIndex={-1}>
          <div className="panel-heading">
            <div>
              <span>Task board</span>
              <h2>Joining checklist</h2>
            </div>
            <StatusPill value={loading ? "Pending" : `${tasks.filter((task) => task.status !== "Completed").length} open`} />
          </div>
          {tasks.length === 0 ? (
            <EmptyModule
              icon={ListChecks}
              title="No pre-boarding tasks"
              copy="Tasks will appear once candidates accept offers or recruiters create onboarding actions for real hires."
            />
          ) : (
            <>
              <div className="requirement-status-toolbar" aria-label="Pre-boarding requirement status filters">
                {statusGroups.map((group) => {
                  const count = tasks.filter(group.matcher).length;
                  return (
                    <button
                      className={cx("status-filter-button", requirementStatus === group.label && "active")}
                      type="button"
                      key={group.label}
                      onClick={() => {
                        setRequirementStatus(group.label);
                        setSelectedTaskId(null);
                      }}
                    >
                      <StatusPill value={group.label} />
                      <span>{count}</span>
                    </button>
                  );
                })}
              </div>
              {role === "Recruiter" && (
                <div className="recruiter-scope-filter">
                  <span>Recruiter filter</span>
                  <strong>Joining tasks for my assigned hires only</strong>
                </div>
              )}
              <div className="requirements-panel">
                <div className="requirements-heading">
                  <strong>{requirementStatus} requirements</strong>
                  <span>{requirementTasks.length} items</span>
                </div>
                <div className="requirements-list">
                  {requirementTasks.length ? requirementTasks.map((task) => (
                    <button
                      className={cx("requirement-item workflow-item workflow-task", selectedTask?.id === task.id && "selected")}
                      type="button"
                      key={`requirement-${task.id}`}
                      onClick={() => setSelectedTaskId(task.id)}
                    >
                      <span className="workflow-item-icon"><ListChecks size={15} /></span>
                      <span className="requirement-item-main">
                        <strong>{task.title}</strong>
                        <small>{task.candidate_name} - {displayRoleLabel(task.owner_role)} - due {formatDate(task.due_date)}</small>
                      </span>
                      <StatusPill value={task.status} />
                    </button>
                  )) : (
                    <p className="muted-copy">No {requirementStatus.toLowerCase()} requirements match the current search.</p>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
        {selectedTask && (
          <OperationalRecordPanel
            className="preboarding-record-panel"
            title={selectedTask.title}
            subtitle={`${selectedTask.candidate_name} - ${selectedTask.req_code}`}
            status={selectedTask.status}
            metrics={[
              { label: "Category", value: selectedTask.category },
              { label: "Owner", value: displayRoleLabel(selectedTask.owner_role) },
              { label: "Due date", value: formatDate(selectedTask.due_date) },
              { label: "Role", value: selectedTask.requisition_title }
            ]}
            sections={[
              { title: "Candidate context", rows: [
                { label: "Candidate", value: selectedTask.candidate_name },
                { label: "Email", value: selectedTask.candidate_email },
                { label: "Application stage", value: selectedTask.stage },
                { label: "Requisition", value: selectedTask.req_code }
              ] },
              { title: "Pending requirements for this candidate", badge: `${selectedCandidatePendingTasks.length} pending`, variant: "table", rows: selectedCandidatePendingTasks.length ? selectedCandidatePendingTasks.map((task) => ({
                label: task.candidate_name,
                requirement: task.title,
                owner: displayRoleLabel(task.owner_role),
                due: formatDate(task.due_date)
              })) : [{ label: "No pending requirements", value: "Candidate checklist is complete for this requisition." }] },
              { title: "Joining guidance", copy: selectedTask.status === "Completed" ? "This task is complete. Keep evidence attached for audit and onboarding readiness." : "Follow up with the owner and complete this before joining date risk increases." }
            ]}
            actions={[
              { label: selectedTask.status === "Completed" ? "Reopen task" : "Mark completed", onClick: () => onToggle(selectedTask) },
              { label: "Open task page", ghost: true, onClick: () => onNavigate?.(`/app/preboarding/${selectedTask.id}`) }
            ]}
          />
        )}
      </div>
    </>
  );
}
