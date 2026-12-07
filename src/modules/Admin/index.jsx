import { startTransition, useEffect, useRef, useState } from "react";
import { ArrowRight, Database, Globe2, LogOut, ShieldCheck, UserPlus, Users } from "lucide-react";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { adminActions, routeForActionTarget } from "../../config/actions.js";
import { createStaffEmployee, getMasterData, revokeStaffSessions, updateStaffAccess, updateStaffRole } from "../../services/adminApi.js";
import { STAFF_ROLE_HIERARCHY } from "../../utils/roleLabels.js";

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

function staffRoleLabel(role) {
  return role === "Admin" ? "Super Admin" : role;
}

function StaffEmployeeForm({ employee, companies, currentUserId, busy, error, onSave, onCancel }) {
  const editing = Boolean(employee.id);
  const [role, setRole] = useState(employee.role || "Recruiter");
  const firstField = useRef(null);
  useEffect(() => {
    firstField.current?.scrollIntoView({ block: "nearest" });
    firstField.current?.focus({ preventScroll: true });
  }, []);

  function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const job_title = String(fields.get("job_title") || "").trim() || null;
    if (editing) {
      onSave({ job_title, ...(role !== employee.role ? { role } : {}) });
      return;
    }
    onSave({
      full_name: fields.get("full_name"),
      email: fields.get("email"),
      job_title,
      role,
      password: fields.get("password"),
      ...(fields.get("company_id") ? { company_id: Number(fields.get("company_id")) } : {})
    });
  }

  return (
    <form className="staff-employee-form" onSubmit={submit} aria-labelledby="staff-employee-form-title">
      <h3 ref={firstField} tabIndex={-1} id="staff-employee-form-title">
        {editing ? `Edit role and designation for ${employee.full_name}` : "Add employee"}
      </h3>
      {editing
        ? <p>Changing the role signs the employee out. Their new permissions apply when they sign back in.</p>
        : <p>Choose the employee’s access role and give them their initial password securely.</p>}
      {error && <p className="error-banner" role="alert">{error}</p>}
      <fieldset disabled={busy}>
        {!editing && <>
          <label>Full name<input name="full_name" autoComplete="off" required minLength={2} maxLength={120} /></label>
          <label>Work email<input name="email" type="email" autoComplete="off" required maxLength={254} /></label>
        </>}
        <label>Role
          <select aria-label="Role" value={role} onChange={(event) => setRole(event.target.value)} disabled={editing && employee.id === currentUserId}>
            {!STAFF_ROLE_HIERARCHY.includes(role) && <option value={role}>{staffRoleLabel(role)}</option>}
            {STAFF_ROLE_HIERARCHY.map((value) => <option key={value} value={value}>{staffRoleLabel(value)}</option>)}
          </select>
        </label>
        <label>Designation <small>Optional</small><input name="job_title" defaultValue={employee.job_title || ""} maxLength={120} /></label>
        {!editing && companies.length > 1 && (
          <label>Company<select name="company_id" required>
            {companies.map((company) => <option value={company.id} key={company.id}>{company.name}</option>)}
          </select></label>
        )}
        {!editing && (
          <label>Initial password <small>At least 12 characters</small>
            <input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} />
          </label>
        )}
      </fieldset>
      <div className="staff-employee-form-actions">
        <button className="secondary-button" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? "Saving…" : editing ? "Save changes" : "Create employee"}
        </button>
      </div>
    </form>
  );
}

export default function AdminModule({ data, loading, onNavigate, currentUserId, onStaffChanged }) {
  const departments = data?.master_data?.departments || [];
  const locations = data?.master_data?.locations || [];
  const [users, setUsers] = useState(data?.master_data?.users || []);
  const [accessAction, setAccessAction] = useState("");
  const [accessMessage, setAccessMessage] = useState("");
  const [employeeForm, setEmployeeForm] = useState(null);
  const [employeeError, setEmployeeError] = useState("");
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
  useEffect(() => {
    setUsers(data?.master_data?.users || []);
  }, [data?.master_data?.users]);

  async function refreshUsers() {
    const response = await getMasterData();
    setUsers(response?.master_data?.users || []);
  }

  function openEmployee(employee) {
    setEmployeeError("");
    setEmployeeForm(employee);
  }

  async function saveEmployee(changes) {
    setAccessAction("employee");
    setEmployeeError("");
    setAccessMessage("");
    try {
      const response = employeeForm.id
        ? await updateStaffRole(employeeForm.id, changes)
        : await createStaffEmployee(changes);
      setEmployeeForm(null);
      try {
        await refreshUsers();
        onStaffChanged?.();
        setAccessMessage(employeeForm.id ? `Access details saved for ${response.user.full_name}.` : `${response.user.full_name} can now sign in.`);
      } catch {
        setAccessMessage("Employee saved. Reload this page to refresh the staff list.");
      }
    } catch (error) {
      setEmployeeError(error.message);
    } finally {
      setAccessAction("");
    }
  }

  async function changeAccess(user, access) {
    const actionKey = `access-${user.id}`;
    const verb = access === "active" ? "restore" : "disable";
    if (!window.confirm(`${verb === "disable" ? "Disable" : "Restore"} access for ${user.full_name}?${verb === "disable" ? " Their active sessions will be revoked immediately." : ""}`)) return;
    setAccessAction(actionKey);
    setAccessMessage("");
    try {
      const response = await updateStaffAccess(user.id, access);
      await refreshUsers();
      onStaffChanged?.();
      setAccessMessage(access === "active"
        ? `${user.full_name}'s access was restored.`
        : `${user.full_name}'s access was disabled and ${response.sessions_revoked || 0} session(s) were revoked.`);
    } catch (error) {
      setAccessMessage(error.message);
    } finally {
      setAccessAction("");
    }
  }

  async function revokeSessions(user) {
    if (!window.confirm(`Sign ${user.full_name} out of every active session?`)) return;
    const actionKey = `sessions-${user.id}`;
    setAccessAction(actionKey);
    setAccessMessage("");
    try {
      const response = await revokeStaffSessions(user.id);
      await refreshUsers();
      setAccessMessage(`${response.sessions_revoked || 0} active session(s) revoked for ${user.full_name}.`);
    } catch (error) {
      setAccessMessage(error.message);
    } finally {
      setAccessAction("");
    }
  }

  return (
    <>
      <ModuleHeader
        eyebrow="Super Admin"
        title="Super Admin Settings"
        description="Manage staff access, master data, approval workflows, scoring weights, feature flags, and enterprise setup readiness."
      />
      <section className="panel super-admin-access">
        <div className="panel-heading">
          <div>
            <span>Identity and access</span>
            <h2>Staff access management</h2>
            <p className="panel-subcopy">Add employees, assign roles, or revoke workspace access. Changes are recorded in the audit trail.</p>
          </div>
          <div className="staff-access-header-actions">
            <StatusPill value={`${users.filter((user) => user.status === "active" && user.tenant_status === "active").length} active`} />
            <button className="primary-button" type="button" disabled={Boolean(accessAction)} onClick={() => openEmployee({})}>
              <UserPlus size={17} /> Add employee
            </button>
          </div>
        </div>
        {accessMessage && <div className="access-management-message" role="status">{accessMessage}</div>}
        {employeeForm && <StaffEmployeeForm
          key={employeeForm.id || "new"}
          employee={employeeForm}
          companies={data?.master_data?.companies || []}
          currentUserId={currentUserId}
          busy={Boolean(accessAction)}
          error={employeeError}
          onSave={saveEmployee}
          onCancel={() => setEmployeeForm(null)}
        />}
        <div className="staff-access-list">
          {users.map((user) => {
            const active = user.status === "active" && user.tenant_status === "active";
            const roleLabel = staffRoleLabel(user.role);
            return (
              <article className="staff-access-row" key={user.id}>
                <div className="staff-access-identity">
                  <span className="staff-access-avatar">{user.avatar_initials}</span>
                  <div>
                    <strong>{user.full_name}</strong>
                    <small>{user.email}</small>
                  </div>
                </div>
                <div className="staff-access-state">
                  <span>{user.job_title || roleLabel}{user.job_title && user.job_title !== roleLabel ? ` · ${roleLabel}` : ""}</span>
                  <StatusPill value={active ? "Active" : "Disabled"} />
                  <small>{Number(user.active_sessions || 0)} active session(s)</small>
                </div>
                <div className="staff-access-actions">
                  <button className="small-action" type="button" disabled={Boolean(accessAction)} onClick={() => openEmployee(user)}>
                    Edit role
                  </button>
                  <button
                    className="small-action"
                    type="button"
                    disabled={Boolean(accessAction) || Number(user.active_sessions || 0) === 0}
                    onClick={() => revokeSessions(user)}
                  >
                    <LogOut size={15} />
                    {accessAction === `sessions-${user.id}` ? "Revoking…" : "Revoke sessions"}
                  </button>
                  <button
                    className={cx("small-action", active ? "danger-action" : "success-action")}
                    type="button"
                    disabled={Boolean(accessAction) || (active && user.id === currentUserId)}
                    onClick={() => changeAccess(user, active ? "inactive" : "active")}
                  >
                    <ShieldCheck size={15} />
                    {accessAction === `access-${user.id}` ? "Saving…" : active ? "Revoke access" : "Restore access"}
                  </button>
                </div>
              </article>
            );
          })}
          {!users.length && <p className="muted-copy">No staff identities are available.</p>}
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span>System actions</span>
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

