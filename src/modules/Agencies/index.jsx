import { useEffect, useState } from "react";
import { Building2, Check, Loader2 } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "../../components/Common/OperationalRecordPanel.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";

function formatMoney(value, currency = "AED") {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(value || 0);
}

function AgencyAssignmentControl({ agency, requisitions = [], onAssign, busy }) {
  const assignableRequisitions = requisitions.filter((req) => ["Open", "Approved"].includes(req.status) || Number(req.openings || 0) > Number(req.filled_openings || 0));
  const [requisitionId, setRequisitionId] = useState(() => String(assignableRequisitions[0]?.id || ""));
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!requisitionId && assignableRequisitions[0]?.id) {
      setRequisitionId(String(assignableRequisitions[0].id));
    }
  }, [assignableRequisitions, requisitionId]);

  if (!agency) return null;

  return (
    <section className="mini-section agency-assignment-control">
      <div className="mini-heading">
        <h3>Assign requisition</h3>
        <span>{agency.assignments?.filter((item) => item.status === "Active").length || 0} active</span>
      </div>
      {!!agency.assignments?.length && (
        <div className="agency-assignment-list">
          {agency.assignments.slice(0, 4).map((assignment) => (
            <div key={assignment.id}>
              <strong>{assignment.req_code}</strong>
              <span>{assignment.requisition_title} - {assignment.status}</span>
            </div>
          ))}
        </div>
      )}
      <div className="agency-assignment-form">
        <label>
          <span>Open requisition</span>
          <select value={requisitionId} onChange={(event) => setRequisitionId(event.target.value)}>
            {assignableRequisitions.map((req) => (
              <option key={req.id} value={req.id}>{req.req_code} - {req.title}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Notes</span>
          <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Coverage, SLA, or sourcing instructions" />
        </label>
        <button
          className="small-action"
          type="button"
          disabled={!requisitionId || busy}
          onClick={() => onAssign(agency, { requisition_id: Number(requisitionId), notes })}
        >
          {busy ? <Loader2 className="spin" size={14} /> : <Check size={14} />}
          Assign selected requisition
        </button>
      </div>
    </section>
  );
}

export default function AgenciesModule({ data, loading, search, onFollowUp, onAssignRequisition, busyAgencyId, assigningAgencyId, followUpResult, requisitions = [], onNavigate }) {
  const [selectedAgencyId, setSelectedAgencyId] = useState(null);
  const agencies = (data?.agencies || []).filter((agency) => {
    const haystack = `${agency.name} ${agency.contract_type} ${agency.fee_model} ${agency.status || ""}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  const selectedAgency = agencies.find((agency) => agency.id === selectedAgencyId) || agencies[0] || null;

  return (
    <>
      <ModuleHeader
        eyebrow="Vendor performance"
        title="Agency Management"
        description="Manage recruitment partners, SLA performance, submissions, shortlist quality, and fee/invoice exposure."
      />
      <div className="candidate-workspace">
        <section className="panel" id="agency-records" data-action-target="agency-records" tabIndex={-1}>
          <div className="panel-heading">
            <div>
              <span>Partner ledger</span>
              <h2>Agencies</h2>
            </div>
            <StatusPill value={loading ? "Pending" : `${agencies.length} partners`} />
          </div>
          {agencies.length === 0 ? (
            <EmptyModule
              icon={Building2}
              title="No agencies configured"
              copy="Preferred suppliers, fee models, contacts, submissions, invoices, and SLA metrics will appear here after vendor onboarding."
            />
          ) : (
            <>
              {followUpResult?.follow_up && (
                <div className="success-banner agency-followup-banner">
                  <Check size={16} />
                  <div>
                    <strong>SLA follow-up queued for {followUpResult.follow_up.agency_name}</strong>
                    <span>{followUpResult.follow_up.channel.toUpperCase()} - {followUpResult.follow_up.contact}</span>
                    <p>{followUpResult.follow_up.message}</p>
                  </div>
                </div>
              )}
              <div className="agency-ledger-list" role="list" aria-label="Agency partner ledger">
                {agencies.map((agency) => (
                  <article
                    key={agency.id}
                    className={`agency-ledger-card${selectedAgency?.id === agency.id ? " selected" : ""}`}
                    role="listitem"
                    onClick={() => setSelectedAgencyId(agency.id)}
                  >
                    <button className="agency-ledger-main" type="button" onClick={() => setSelectedAgencyId(agency.id)}>
                      <span className="agency-ledger-icon"><Building2 size={18} /></span>
                      <span>
                        <strong>{agency.name}</strong>
                        <small>{agency.contacts[0]?.email || "No contact"} - SLA {agency.sla_hours}h</small>
                      </span>
                    </button>
                    <div className="agency-ledger-facts">
                      <div><span>Contract</span><strong>{agency.contract_type}</strong></div>
                      <div><span>Fee model</span><strong>{agency.fee_model}</strong></div>
                      <div><span>Submissions</span><strong>{agency.metrics.submissions_30d}</strong></div>
                      <div><span>Shortlist</span><strong>{agency.metrics.shortlist_rate}%</strong></div>
                      <div><span>Invoices</span><strong>{formatMoney(agency.metrics.pending_invoice_amount, agency.invoices[0]?.currency || "AED")}</strong></div>
                    </div>
                    <div className="agency-ledger-actions">
                      <StatusPill value={agency.active ? "Active" : "Inactive"} />
                      <button
                        className="small-action"
                        type="button"
                        disabled={busyAgencyId === agency.id}
                        onClick={(event) => { event.stopPropagation(); onFollowUp(agency); }}
                      >
                        {busyAgencyId === agency.id ? <Loader2 className="spin" size={14} /> : null}
                        SLA follow-up
                      </button>
                      <button
                        className="small-action ghost-action"
                        type="button"
                        onClick={(event) => { event.stopPropagation(); onNavigate(`/app/agencies/${agency.id}`); }}
                      >
                        Open profile
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
        {selectedAgency && (
          <OperationalRecordPanel
            title={selectedAgency.name}
            subtitle={`${selectedAgency.contract_type} - ${selectedAgency.fee_model}`}
            status={selectedAgency.active ? "Active" : "Inactive"}
            metrics={[
              { label: "SLA", value: `${selectedAgency.sla_hours}h` },
              { label: "Submissions", value: selectedAgency.metrics.submissions_30d },
              { label: "Shortlist rate", value: `${selectedAgency.metrics.shortlist_rate}%` },
              { label: "Pending invoices", value: formatMoney(selectedAgency.metrics.pending_invoice_amount, selectedAgency.invoices?.[0]?.currency || "AED") }
            ]}
            sections={[
              { title: "Contacts", rows: (selectedAgency.contacts || []).slice(0, 4).map((contact) => ({ label: contact.name || "Contact", value: contact.email || contact.phone || "Not set" })) },
              { title: "Recent submissions", badge: `${selectedAgency.submissions?.length || 0}`, rows: (selectedAgency.submissions || []).slice(0, 5).map((submission) => ({ label: submission.candidate_name, value: `${submission.req_code} - ${submission.status}` })) },
              { title: "Vendor guidance", copy: selectedAgency.metrics.shortlist_rate >= 40 ? "Partner quality is strong. Continue using this agency for similar roles." : "Review submission quality and send an SLA follow-up before assigning more demand." }
            ]}
            actions={[
              { label: busyAgencyId === selectedAgency.id ? "Queueing follow-up" : "Send SLA follow-up", onClick: () => onFollowUp(selectedAgency), disabled: busyAgencyId === selectedAgency.id }
            ]}
          >
            <AgencyAssignmentControl
              agency={selectedAgency}
              requisitions={requisitions}
              onAssign={onAssignRequisition}
              busy={assigningAgencyId === selectedAgency.id}
            />
          </OperationalRecordPanel>
        )}
      </div>
    </>
  );
}
