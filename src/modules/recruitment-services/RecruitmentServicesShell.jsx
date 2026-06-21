import { useCallback, useEffect, useState } from "react";
import RecruitmentServicesDashboard from "./RecruitmentServicesDashboard.jsx";
import {
  getRecruitmentServicesAssignmentQueue,
  getRecruitmentServicesAssignments,
  getRecruitmentServicesAssignmentOptions,
  getRecruitmentServicesClients,
  getRecruitmentServicesContracts,
  getRecruitmentServicesDashboard,
  getRecruitmentServicesInvoices,
  getRecruitmentServicesPlacements,
  getRecruitmentServicesRequirements,
  getRecruitmentServicesStatus,
  getRecruitmentServicesSubmissions
} from "./api/index.js";
import "./styles/recruitment-services.css";

export default function RecruitmentServicesShell({ section = "recruitment-services", onNavigate }) {
  const [status, setStatus] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [foundation, setFoundation] = useState({ clients: [], contracts: [], requirements: [], assignmentQueue: [], assignments: [], submissions: [], placements: [], invoices: [] });
  const [assignmentOptions, setAssignmentOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const nextStatus = await getRecruitmentServicesStatus();
      setStatus(nextStatus);
      if (nextStatus.enabled) {
        const nextDashboard = await getRecruitmentServicesDashboard();
        const loaders = [];
        if (nextStatus.flags?.SERVICES_CLIENT_PORTAL_ENABLED) {
          loaders.push(["clients", "clients", getRecruitmentServicesClients]);
        }
        if (nextStatus.flags?.SERVICES_COMMERCIAL_ENABLED) {
          loaders.push(["contracts", "contracts", getRecruitmentServicesContracts]);
        }
        if (nextStatus.flags?.SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED) {
          loaders.push(["requirements", "requirements", getRecruitmentServicesRequirements]);
          loaders.push(["assignmentQueue", "requirements", getRecruitmentServicesAssignmentQueue]);
          loaders.push(["assignments", "assignments", getRecruitmentServicesAssignments]);
          loaders.push(["assignmentOptions", "users", getRecruitmentServicesAssignmentOptions]);
        }
        if (nextStatus.flags?.SERVICES_SOURCING_ENABLED) {
          loaders.push(["submissions", "submissions", getRecruitmentServicesSubmissions]);
        }
        if (nextStatus.flags?.SERVICES_FINANCE_ENABLED) {
          loaders.push(["placements", "placements", getRecruitmentServicesPlacements]);
          loaders.push(["invoices", "invoices", getRecruitmentServicesInvoices]);
        }
        const results = await Promise.allSettled(loaders.map(([, , loadList]) => loadList()));
        const nextFoundation = { clients: [], contracts: [], requirements: [], assignmentQueue: [], assignments: [], submissions: [], placements: [], invoices: [] };
        let nextAssignmentOptions = [];
        const loaderErrors = [];
        results.forEach((result, index) => {
          const [key, responseKey] = loaders[index];
          if (result.status !== "fulfilled") {
            loaderErrors.push(`${key}: ${result.reason?.message || "request failed"}`);
            return;
          }
          if (key === "assignmentOptions") nextAssignmentOptions = result.value[responseKey] || [];
          else nextFoundation[key] = result.value[responseKey] || [];
        });
        setDashboard(nextDashboard);
        setFoundation(nextFoundation);
        setAssignmentOptions(nextAssignmentOptions);
        if (loaderErrors.length) {
          setError(`Some Client Services data could not load: ${loaderErrors.join("; ")}`);
        }
      }
    } catch (err) {
      setError(err.message || "Recruitment Services could not load.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <RecruitmentServicesDashboard
      section={section}
      onNavigate={onNavigate}
      status={status}
      dashboard={dashboard}
      foundation={foundation}
      assignmentOptions={assignmentOptions}
      loading={loading}
      error={error}
      onRefresh={load}
    />
  );
}
