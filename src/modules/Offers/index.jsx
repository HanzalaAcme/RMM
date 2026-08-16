import { useEffect, useState } from "react";
import { FileSignature } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "../../components/Common/OperationalRecordPanel.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { displayRoleLabel } from "../../utils/roleLabels.js";

function formatMoney(value, currency = "AED") {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(value || 0);
}

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

const MAX_SIGNATURE_REQUESTS = 2;

function signatureRequestCount(offer) {
  return Number(offer?.signature_request_count || offer?.signature?.request_count || 0);
}

function OfferLedgerCard({ offer, selected, pending, onSelect, onOpen, onPrepare }) {
  const signatureCount = signatureRequestCount(offer);
  const capped = signatureCount >= MAX_SIGNATURE_REQUESTS;
  return (
    <article className={`offer-ledger-card${selected ? " selected" : ""}`}>
      <button className="offer-ledger-main" type="button" onClick={() => onSelect(offer.id)}>
        <div>
          <span>Candidate</span>
          <strong>{offer.candidate_name}</strong>
          <small>{offer.candidate_email}</small>
        </div>
        <div>
          <span>Requisition</span>
          <strong>{offer.req_code}</strong>
          <small>{offer.requisition_title}</small>
        </div>
        <div>
          <span>Package</span>
          <strong>{formatMoney(offer.base_amount, offer.currency)}</strong>
          <small>{offer.grade} - {offer.variance_percent}% variance</small>
        </div>
        <div>
          <span>Approvals</span>
          <strong>{pending} pending</strong>
          <small>{offer.approvals.length} total steps</small>
        </div>
        <StatusPill value={offer.status} />
      </button>
      <div className="offer-ledger-actions">
        <button className="small-action" type="button" onClick={() => onOpen(offer)}>Open offer page</button>
        <button
          className="small-action signature-action"
          type="button"
          onClick={() => onPrepare(offer)}
          aria-label={capped ? `Signature already requested ${MAX_SIGNATURE_REQUESTS} times for ${offer.candidate_name}` : `Prepare signature request for ${offer.candidate_name}`}
        >
          <FileSignature size={14} />
          {capped ? "Signature requested" : "Prepare signature"}
        </button>
      </div>
    </article>
  );
}

export default function OffersModule({ data, loading, role, search, onSendSignature, onNavigate }) {
  const [selectedOfferId, setSelectedOfferId] = useState(null);
  const [signatureNotice, setSignatureNotice] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const offerStatuses = Array.from(new Set((data?.offers || []).map((offer) => offer.status).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const offers = (data?.offers || []).filter((offer) => {
    const haystack = `${offer.candidate_name} ${offer.req_code} ${offer.requisition_title} ${offer.status}`.toLowerCase();
    const statusOk = statusFilter === "All" || offer.status === statusFilter;
    return statusOk && haystack.includes(search.toLowerCase());
  });
  const selectedOffer = offers.find((offer) => offer.id === selectedOfferId) || offers[0] || null;

  useEffect(() => {
    if (!signatureNotice) return undefined;
    const timer = window.setTimeout(() => setSignatureNotice(""), 2200);
    return () => window.clearTimeout(timer);
  }, [signatureNotice]);

  function prepareSignature(offer) {
    if (signatureRequestCount(offer) >= MAX_SIGNATURE_REQUESTS) {
      setSignatureNotice(`Signature already requested twice for ${offer.candidate_name}. Check the existing request before sending again.`);
      return;
    }
    onNavigate?.(`/app/offers/${offer.id}/signature`);
  }

  return (
    <>
      <ModuleHeader
        eyebrow="Compensation and approvals"
        title="Offer Management"
        description="Build compensation packages, route finance approvals, track variance, and prepare e-signature handoff."
      />
      {signatureNotice && <div className="success-banner module-feedback signature-notice" role="status">{signatureNotice}</div>}
      <div className="candidate-workspace">
      <section className="panel" id="offer-ledger" data-action-target="offer-ledger" tabIndex={-1}>
        <div className="panel-heading">
          <div>
            <span>Offer ledger</span>
            <h2>Compensation packages</h2>
          </div>
          <StatusPill value={loading ? "Pending" : `${offers.length} offers`} />
        </div>
        <div className="pipeline-filterbar compact-filterbar" aria-label="Offer filters">
          <label>
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option>All</option>
              {offerStatuses.map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
        </div>
        {role === "Recruiter" && (
          <div className="recruiter-scope-filter">
            <span>Recruiter filter</span>
            <strong>Offers for my assigned requisitions only</strong>
          </div>
        )}
        {offers.length === 0 ? (
          <EmptyModule
            icon={FileSignature}
            title="No offers created"
            copy="Offers will appear after shortlisted candidates are moved into the offer stage and compensation packages are routed for approval."
          />
        ) : (
          <div className="offer-ledger-list">
            {offers.map((offer) => {
              const pending = offer.approvals.filter((approval) => approval.status === "Pending").length;
              return (
                <OfferLedgerCard
                  key={offer.id}
                  offer={offer}
                  pending={pending}
                  selected={selectedOffer?.id === offer.id}
                  onSelect={setSelectedOfferId}
                  onOpen={(item) => onNavigate(`/app/offers/${item.id}`)}
                  onPrepare={prepareSignature}
                />
              );
            })}
          </div>
        )}
      </section>
      {selectedOffer && (
        <OperationalRecordPanel
          title={selectedOffer.candidate_name}
          subtitle={`${selectedOffer.req_code} - ${selectedOffer.requisition_title}`}
          status={selectedOffer.status}
          metrics={[
            { label: "Base", value: formatMoney(selectedOffer.base_amount, selectedOffer.currency) },
            { label: "Variable", value: formatMoney(selectedOffer.variable_pay, selectedOffer.currency) },
            { label: "Variance", value: `${selectedOffer.variance_percent}%` },
            { label: "Expiry", value: formatDate(selectedOffer.expiry_date) }
          ]}
          sections={[
            { title: "Approval route", badge: `${selectedOffer.approvals?.filter((approval) => approval.status === "Pending").length || 0} pending`, rows: (selectedOffer.approvals || []).map((approval) => ({ label: displayRoleLabel(approval.approver_role), value: approval.status })) },
            { title: "Package detail", rows: [
              { label: "Grade", value: selectedOffer.grade },
              { label: "Letter", value: selectedOffer.letter_blob_id },
              { label: "Candidate email", value: selectedOffer.candidate_email },
              { label: "Currency", value: selectedOffer.currency }
            ]},
            { title: "AI offer guidance", copy: Number(selectedOffer.variance_percent || 0) > 5 ? "Variance is above leadership threshold. Resolve approvals before sending signature." : "Compensation is within normal guardrails. Send signature after approvals are complete." }
          ]}
          actions={[
            {
              label: signatureRequestCount(selectedOffer) >= MAX_SIGNATURE_REQUESTS ? "Signature requested" : "Prepare signature request",
              onClick: () => prepareSignature(selectedOffer)
            },
            { label: "Open offer page", ghost: true, onClick: () => onNavigate?.(`/app/offers/${selectedOffer.id}`) }
          ]}
        />
      )}
      </div>
      <section className="panel module-note">
        <h2>Offer movement</h2>
        <p>Offer records arrive after a candidate clears shortlist and interview review. Build the package here, resolve Sales approval for commercial fit, escalate to the Divisional Manager when variance crosses {data?.compensation_policy?.leadership_threshold_percent || 5}%, then send signature only after the approval route is clean. Accepted offers feed pre-boarding and placement finance.</p>
      </section>
    </>
  );
}

