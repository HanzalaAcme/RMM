function cx(...values) {
  return values.filter(Boolean).join(" ");
}

export default function StatusPill({ value }) {
  const tone = {
    Open: "green",
    "Pending Approval": "amber",
    Pending: "amber",
    Waiting: "muted",
    Approved: "green",
    "At Risk": "red",
    "Approval Hold": "amber",
    Healthy: "green",
    Blocked: "red",
    Completed: "green",
    Issued: "green",
    "Signature Requested": "green",
    Rejected: "red",
    Scheduled: "green",
    "Feedback due": "amber",
    "Not Started": "muted",
    Draft: "muted",
    Published: "green",
    Active: "green",
    Critical: "red",
    High: "amber",
    Standard: "green",
    Low: "muted",
    "Review required": "amber",
    security: "red",
    ai: "blue",
    integration: "amber",
    workflow: "slate",
    Configured: "amber",
    "Configuration required": "amber"
  }[value] || "slate";
  return <span className={cx("status-pill", tone)}>{value}</span>;
}
