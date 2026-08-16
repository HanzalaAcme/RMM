import { useCallback, useEffect, useState } from "react";
import RecruitmentServicesDashboard from "./RecruitmentServicesDashboard.jsx";
import {
  getRecruitmentServicesDashboard
} from "./api/index.js";
import "./styles/recruitment-services.css";

function parseJsonObject(value, fallback = {}) {
  if (!value) return fallback;
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string") return fallback;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function parseJsonArray(value, fallback = []) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "string") return fallback;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function normalizeClientRecord(client) {
  return {
    ...client,
    metadata: parseJsonObject(client?.metadata || client?.metadata_json),
    metadata_json: parseJsonObject(client?.metadata_json || client?.metadata)
  };
}

function normalizeContractRecord(contract) {
  return {
    ...contract,
    commercial_terms: parseJsonObject(contract?.commercial_terms),
    metadata: parseJsonObject(contract?.metadata)
  };
}

function normalizeRequirementRecord(requirement) {
  const riskSummary = parseJsonObject(requirement?.risk_summary);
  const metadata = parseJsonObject(requirement?.metadata);
  const requiredSkills = parseJsonArray(requirement?.required_skills, Array.isArray(requirement?.skills) ? requirement.skills : []);
  return {
    ...requirement,
    metadata,
    risk_summary: riskSummary,
    required_skills: requiredSkills,
    skills: Array.isArray(requirement?.skills) ? requirement.skills : requiredSkills
  };
}

function normalizeAssignmentRecord(assignment) {
  return {
    ...assignment,
    metadata: parseJsonObject(assignment?.metadata),
    risk_summary: parseJsonObject(assignment?.risk_summary),
    candidates: parseJsonArray(assignment?.candidates, Array.isArray(assignment?.candidates) ? assignment.candidates : []),
    required_skills: parseJsonArray(assignment?.required_skills)
  };
}

function normalizeSubmissionRecord(submission) {
  return {
    ...submission,
    metadata: parseJsonObject(submission?.metadata),
    decision_payload: parseJsonObject(submission?.decision_payload),
    candidate_payload: parseJsonArray(submission?.candidate_payload, Array.isArray(submission?.candidates) ? submission.candidates : [])
  };
}

function normalizeFinanceRecord(record) {
  return {
    ...record,
    metadata: parseJsonObject(record?.metadata)
  };
}

function normalizeFoundationRecords(records = {}) {
  return {
    registrationApprovals: (records.registrationApprovals || []).map(normalizeClientRecord),
    clients: (records.clients || []).map(normalizeClientRecord),
    contracts: (records.contracts || []).map(normalizeContractRecord),
    requirements: (records.requirements || []).map(normalizeRequirementRecord),
    assignmentQueue: (records.assignmentQueue || []).map(normalizeRequirementRecord),
    assignments: (records.assignments || []).map(normalizeAssignmentRecord),
    submissions: (records.submissions || []).map(normalizeSubmissionRecord),
    placements: (records.placements || []).map(normalizeFinanceRecord),
    invoices: (records.invoices || []).map(normalizeFinanceRecord)
  };
}

export default function RecruitmentServicesShell({ section = "recruitment-services", role = "Admin", onNavigate }) {
  const [status, setStatus] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [foundation, setFoundation] = useState({ clients: [], contracts: [], requirements: [], assignmentQueue: [], assignments: [], submissions: [], placements: [], invoices: [] });
  const [assignmentOptions, setAssignmentOptions] = useState([]);
  const [requisitions, setRequisitions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const dashboardPayload = await getRecruitmentServicesDashboard(section);
      const normalizedFoundation = normalizeFoundationRecords(dashboardPayload.foundation_records);
      setDashboard(dashboardPayload);
      setStatus({
        module: dashboardPayload.module,
        enabled: true,
        release_gate: dashboardPayload.release_gate,
        api_root: dashboardPayload.boundaries?.api_root || "/api/recruitment-services",
        flags: Object.fromEntries((dashboardPayload.workstreams || []).map((item) => [item.flag, item.enabled])),
        state: "enabled"
      });
      setFoundation(normalizedFoundation);
      setAssignmentOptions(dashboardPayload.assignment_options || []);
      setRequisitions(dashboardPayload.requisitions || []);
    } catch (err) {
      setError(err.message || "Recruitment Services could not load.");
    } finally {
      setLoading(false);
    }
  }, [section]);

  useEffect(() => {
    load();
  }, [load, section]);

  useEffect(() => {
    const refreshFromPortal = () => {
      load();
    };
    const refreshFromStorage = (event) => {
      if (event.key === "rmm:client-requirements:refresh") load();
    };
    window.addEventListener("rmm:client-requirements-updated", refreshFromPortal);
    window.addEventListener("storage", refreshFromStorage);
    window.addEventListener("focus", refreshFromPortal);
    return () => {
      window.removeEventListener("rmm:client-requirements-updated", refreshFromPortal);
      window.removeEventListener("storage", refreshFromStorage);
      window.removeEventListener("focus", refreshFromPortal);
    };
  }, [load]);

  return (
    <RecruitmentServicesDashboard
      section={section}
      role={role}
      onNavigate={onNavigate}
      status={status}
      dashboard={dashboard}
      foundation={foundation}
      assignmentOptions={assignmentOptions}
      requisitions={requisitions}
      loading={loading}
      error={error}
      onRefresh={load}
    />
  );
}
