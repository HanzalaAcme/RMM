function cx(...values) {
  return values.filter(Boolean).join(" ");
}

export default function StatusPill({ value }) {
  const displayValue = {
    "HM Review": "Divisional Review",
    HM: "Divisional Manager",
    Finance: "Sales - Business Development Manager",
    HR: "Recruiter",
    "Hiring Manager": "Divisional Manager",
    "TA Lead": "Divisional Manager",
    Admin: "Super Admin",
    Interviewer: "Recruiter"
  }[value] || value;
  const tone = {
    Open: "green",
    "Pending Approval": "amber",
    Pending: "amber",
    Waiting: "muted",
    Approved: "green",
    "Approved for Recruitment": "green",
    "Recruiter Assigned": "blue",
    Delivery: "blue",
    Filled: "green",
    Fulfilled: "green",
    "Clarification Required": "amber",
    "Client Change Requested": "red",
    "Change request sent to ACME Global Hub": "red",
    "Changes sent to ACME Global Hub": "red",
    "Sales Review": "amber",
    "On Hold": "amber",
    Cancelled: "red",
    Canceled: "red",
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
  return <span className={cx("status-pill", tone)}>{displayValue}</span>;
}
