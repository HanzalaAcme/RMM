export class ReportingProjectionService {
  buildPipelineDailyProjection({ applications = [], reportDate = new Date().toISOString().slice(0, 10) }) {
    const rows = new Map();
    for (const application of applications) {
      const key = `${application.requisition_id || "all"}|${application.source || "unknown"}|${application.stage || "unknown"}`;
      const current = rows.get(key) || {
        report_date: reportDate,
        requisition_id: application.requisition_id || null,
        source: application.source || "unknown",
        stage: application.stage || "unknown",
        application_count: 0,
        conversion_count: 0
      };
      current.application_count += 1;
      if (["Offer", "Pre-boarding", "Hired"].includes(application.stage)) current.conversion_count += 1;
      rows.set(key, current);
    }
    return [...rows.values()];
  }
}
