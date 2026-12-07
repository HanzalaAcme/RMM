import { useEffect, useState } from "react";
import {
  BellRing,
  BriefcaseBusiness,
  Building2,
  CheckCircle2,
  FileSignature,
  Send
} from "lucide-react";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { getNotifications } from "../../services/staffApi.js";

function notificationTime(value) {
  if (!value) return "No timestamp";
  try {
    return new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(value));
  } catch {
    return String(value);
  }
}

function buildWorkflowCards(bootstrap = {}) {
  const pendingApproval = bootstrap.pendingApprovalRequisitions?.items || [];
  const recentRequisitions = bootstrap.recentRequisitions || bootstrap.requisitions || [];
  const serviceSummary = bootstrap.serviceSummary || bootstrap.recruitmentServices?.summary || {};
  const pendingServiceClients = bootstrap.pendingServiceClients || [];
  const pendingServiceRequirements = bootstrap.pendingServiceRequirements || [];

  return [
    {
      key: "client-intake",
      icon: Building2,
      label: "Client registrations",
      value: pendingServiceClients.length || serviceSummary.active_clients || 0,
      copy: "Review new client accounts, clarify missing details, and activate approved clients.",
      status: pendingServiceClients.length ? "Review required" : Number(serviceSummary.active_clients || 0) ? "Active" : "Waiting",
      target: "client-accounts"
    },
    {
      key: "client-requirements",
      icon: BriefcaseBusiness,
      label: "Client requisitions",
      value: pendingServiceRequirements.length || serviceSummary.open_service_requirements || pendingApproval.length,
      copy: "Validate external requirements before recruiter assignment.",
      status: Number(pendingServiceRequirements.length || serviceSummary.open_service_requirements || pendingApproval.length || 0) ? "Pending" : "Healthy",
      target: "client-requirements"
    },
    {
      key: "client-submissions",
      icon: Send,
      label: "Client submission updates",
      value: serviceSummary.client_submissions ?? 0,
      copy: "Track shortlist packets and profile review responses sent to clients.",
      status: Number(serviceSummary.client_submissions || 0) ? "Review required" : "Waiting",
      target: "client-submissions"
    },
    {
      key: "finance",
      icon: FileSignature,
      label: "Billing notifications",
      value: serviceSummary.open_service_invoices ?? 0,
      copy: "Watch invoice triggers, payment acknowledgements, and overdue collections.",
      status: Number(serviceSummary.open_service_invoices || 0) ? "Pending" : "Healthy",
      target: "placement-finance"
    },
    {
      key: "recent",
      icon: CheckCircle2,
      label: "Recent requisition activity",
      value: recentRequisitions.length,
      copy: "Use recent movement to catch client-side status changes quickly.",
      status: recentRequisitions.length ? "Active" : "Waiting",
      target: "requisitions"
    }
  ];
}

export default function ClientNotificationsModule({ bootstrap = {}, onNavigate }) {
  const [inbox, setInbox] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getNotifications()
      .then((result) => { if (active) setInbox(result); })
      .catch(() => { if (active) setError("Notifications could not be loaded."); });
    return () => { active = false; };
  }, []);

  const rows = inbox?.notifications || [];
  const unreadCount = Number(inbox?.unread_count ?? rows.filter((row) => !row.read_at).length);
  const workflowCards = buildWorkflowCards(bootstrap);
  const registrationNotifications = (bootstrap.pendingServiceClients || []).map((client) => ({
    id: `registration-${client.id}`,
    title: `${client.name} registration waiting for approval`,
    body: `${client.primary_contact_name || "Client contact"} submitted a client registration. Review it in Approvals before it becomes an active Client Account.`,
    created_at: client.created_at || client.updated_at,
    route: "dm-approvals",
    read_at: null
  }));
  const visibleRows = [
    ...registrationNotifications,
    ...rows
  ].slice(0, 24);

  return (
    <>
      <ModuleHeader
        eyebrow="DM client communication"
        title="Client Notification"
        description="Client-facing workflow alerts appear here first. Open a notification only after you decide which linked workflow record needs action."
      />

      <section className="client-notification-summary">
        <article className="panel client-notification-hero">
          <div className="client-notification-icon">
            <BellRing size={28} />
          </div>
          <div>
            <span>Unread client-facing alerts</span>
            <strong>{unreadCount}</strong>
            <p>Client registrations, portal demand requests, shortlist updates, interview decisions, joining confirmations, and billing triggers land here before they move to the next owner. Clearing an item should update the linked client, requisition, or delivery record.</p>
          </div>
        </article>
        {workflowCards.slice(0, 2).map((card) => (
          <article className="panel client-notification-stat" key={card.key}>
            <card.icon size={22} />
            <span>{card.label}</span>
            <strong>{card.value}</strong>
          </article>
        ))}
      </section>

      <section className="panel client-notification-feed">
        <div className="client-notification-feed-header">
          <div>
            <span>Live feed</span>
            <h2>Notification inbox</h2>
          </div>
          <StatusPill value={unreadCount ? "Review required" : "Healthy"} />
        </div>
        {error && <p className="error-banner" role="alert">{error}</p>}
        {!inbox && !error && <p role="status">Loading notifications…</p>}
        {visibleRows.length ? (
          <div className="client-notification-list">
            {visibleRows.map((row) => (
              <button className={`client-notification-row${row.read_at ? "" : " unread"}`} key={row.id} type="button" onClick={() => onNavigate?.(row.route || row.action_target || "dm-approvals")}>
                <span className="client-notification-dot" />
                <div>
                  <strong>{row.title || row.event_type || "Client notification"}</strong>
                  <p>{row.body || row.message || "Review the linked client workflow item."}</p>
                </div>
                <time>{notificationTime(row.created_at || row.available_at)}</time>
              </button>
            ))}
          </div>
        ) : inbox && (
          <div className="module-empty">
            <BellRing size={24} />
            <div>
              <h2>No client notifications yet</h2>
              <p>Client registration, requisition, shortlist, interview, joining, and finance notifications will appear here for DM review.</p>
            </div>
          </div>
        )}
      </section>

      <section className="panel client-notification-grid compact">
        {workflowCards.map((card) => (
          <article className="client-notification-card" key={card.key}>
            <div className="client-notification-card-top">
              <span className="client-notification-card-icon"><card.icon size={18} /></span>
              <StatusPill value={card.status} />
            </div>
            <strong>{card.label}</strong>
            <p>{card.copy}</p>
          </article>
        ))}
      </section>
    </>
  );
}
