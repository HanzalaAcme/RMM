import { Download } from "lucide-react";
import { API_BASE } from "../../services/api.js";

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC"
  }).format(date);
}

function formatBudget(packet) {
  const { budget_min: minimum, budget_max: maximum, currency } = packet;
  if (minimum == null && maximum == null) return "";
  const amount = (value) => [currency, new Intl.NumberFormat("en").format(value)].filter(Boolean).join(" ");
  if (minimum == null) return `Up to ${amount(maximum)}`;
  if (maximum == null) return `From ${amount(minimum)}`;
  return `${amount(minimum)} to ${amount(maximum)}`;
}

function Skills({ title, items }) {
  return (
    <div>
      <h4>{title}</h4>
      {items?.length ? <ul className="requirement-packet-skill-tags" role="list">{items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : <p>None specified</p>}
    </div>
  );
}

export default function RequirementPacket({ packet, heading = "Client requirement details", children }) {
  const fields = [
    ["Client", packet.client],
    ["Department", packet.department],
    ["Location", packet.location],
    ["Openings", packet.headcount],
    ["Priority", packet.priority],
    ["Grade", packet.grade],
    ...(packet.experience ? [["Experience", packet.experience]] : []),
    ["Band", packet.band],
    ["Employment type", packet.employment_type],
    ["Work mode", packet.work_mode],
    ["Target start", formatDate(packet.target_start_date)],
    ["Hiring SLA", packet.sla_days ? `${packet.sla_days} days` : ""],
    ["Client budget", formatBudget(packet)],
    ["Submitted", formatDate(packet.submitted_at)]
  ];

  return (
    <section className="requirement-packet" aria-label={heading}>
      <header>
        <div>
          <h3>{heading}</h3>
          <p>{[packet.code, packet.title].filter(Boolean).join(" · ")}</p>
        </div>
      </header>
      <dl className="requirement-packet-facts">
        {fields.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value === 0 ? 0 : value || "Not specified"}</dd></div>
        ))}
      </dl>
      <div className="requirement-packet-skills">
        <Skills title="Required skills" items={packet.required_skills} />
        <Skills title="Nice-to-have skills" items={packet.nice_to_have} />
      </div>
      <div>
        <h4>Job description</h4>
        <p className="requirement-packet-copy">{packet.jd_summary || "No job description provided."}</p>
      </div>
      {packet.notes && (
        <div>
          <h4>Client notes</h4>
          <p className="requirement-packet-copy">{packet.notes}</p>
        </div>
      )}
      {Boolean(packet.attachments?.length) && (
        <div>
          <h4>Supporting documents</h4>
          <ul className="requirement-packet-documents">
            {packet.attachments.map((document) => (
              <li key={document.id}><a href={`${API_BASE}/api/documents/${document.id}/download`}><Download size={16} aria-hidden="true" />{document.file_name}</a></li>
            ))}
          </ul>
        </div>
      )}
      {children && <footer className="requirement-packet-actions">{children}</footer>}
    </section>
  );
}
