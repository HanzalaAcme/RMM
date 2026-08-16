import express from "express";
import PDFDocument from "pdfkit";
import { z } from "zod";

function flattenRows(report) {
  return [
    ...report.recruiter_productivity.map((row) => ({ section: "Recruiter productivity", ...row })),
    ...report.stage_conversion.map((row) => ({ section: "Stage conversion", ...row })),
    ...report.client_sla.map((row) => ({ section: "Client SLA", ...row })),
    ...report.sources.map((row) => ({ section: "Source effectiveness", ...row })),
    ...report.rejection_analysis.reasons.map((row) => ({ section: "Rejection analysis", ...row })),
    ...report.finance_forecast.map((row) => ({ section: "Finance forecast", ...row }))
  ];
}

export function excelCsv(report) {
  const rows = flattenRows(report);
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const escape = (value) => {
    const text = String(value ?? "");
    const spreadsheetSafe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${spreadsheetSafe.replaceAll('"', '""')}"`;
  };
  return `\uFEFF${[keys.map(escape).join(","), ...rows.map((row) => keys.map((key) => escape(row[key])).join(","))].join("\r\n")}`;
}

export function pdfBuffer(report) {
  return new Promise((resolve) => {
    const document = new PDFDocument({ margin: 42, size: "A4" });
    const chunks = [];
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.fontSize(20).text("ACME Global Hub Management Report");
    document.moveDown().fontSize(10).fillColor("#53627a").text(`Generated ${new Date().toISOString()}`);
    document.moveDown().fillColor("#101828");
    const summary = [
      ["Average time to fill", `${report.cycle_time.avg_time_to_fill_days} days`],
      ["Average time to submit", `${report.cycle_time.avg_time_to_submit_days} days`],
      ["Offer decline rate", `${report.rejection_analysis.offer_decline_rate}%`],
      ["SLA records at risk/overdue", report.client_sla.filter((row) => row.health !== "Healthy").length]
    ];
    summary.forEach(([label, value]) => document.fontSize(11).text(`${label}: ${value}`));
    const sections = flattenRows(report).reduce((map, row) => { const list = map.get(row.section) || []; list.push(row); map.set(row.section, list); return map; }, new Map());
    sections.forEach((rows, name) => {
      document.moveDown().fontSize(14).fillColor("#153f8f").text(name);
      rows.slice(0, 15).forEach((row) => document.fontSize(8).fillColor("#101828").text(Object.entries(row).filter(([key]) => key !== "section" && key !== "score_total").map(([key, value]) => `${key.replaceAll("_", " ")}: ${value}`).join(" | ")));
    });
    document.end();
  });
}

function nextRun(cadence) {
  const date = new Date();
  if (cadence === "Monthly") date.setMonth(date.getMonth() + 1);
  else date.setDate(date.getDate() + 7);
  return date.toISOString();
}

function parseRecipients(value) {
  try {
    const recipients = JSON.parse(value || "[]");
    return Array.isArray(recipients) ? recipients : [];
  } catch {
    return [];
  }
}

export function createReportsRouter({ requireStaff, reports, all, insert, update, tenantId, actorId, nowIso, json }) {
  const router = express.Router();

  router.get("/reports", requireStaff, (_req, res) => res.json(reports()));

  router.get("/reports/export", requireStaff, async (req, res) => {
    const format = z.enum(["pdf", "xlsx", "csv"]).parse(String(req.query.format || "xlsx").toLowerCase());
    const report = reports();
    const date = new Date().toISOString().slice(0, 10);
    if (format === "pdf") {
      res.type("application/pdf").setHeader("Content-Disposition", `attachment; filename="acme-management-report-${date}.pdf"`);
      return res.send(await pdfBuffer(report));
    }
    res.type("text/csv; charset=utf-8").setHeader("Content-Disposition", `attachment; filename="acme-management-report-${date}.csv"`);
    return res.send(excelCsv(report));
  });

  router.get("/reports/schedules", requireStaff, (req, res) => {
    const rows = all("SELECT * FROM management_report_schedules WHERE tenant_id = ? ORDER BY created_at DESC", tenantId(req));
    res.json(rows.map((row) => ({ ...row, recipients: parseRecipients(row.recipients_json) })));
  });

  router.post("/reports/schedules", requireStaff, (req, res) => {
    const body = z.object({ name: z.string().trim().min(3).max(120), cadence: z.enum(["Weekly", "Monthly"]), format: z.enum(["PDF", "Excel"]), recipients: z.array(z.string().email()).min(1).max(20) }).parse(req.body || {});
    const timestamp = nowIso();
    const id = insert("management_report_schedules", { tenant_id: tenantId(req), name: body.name, cadence: body.cadence, format: body.format, recipients_json: json(body.recipients), status: "Active", next_run_at: nextRun(body.cadence), last_run_at: null, created_by: actorId(req), created_at: timestamp, updated_at: timestamp });
    res.status(201).json({ id, ...body, status: "Active", next_run_at: nextRun(body.cadence) });
  });

  router.patch("/reports/schedules/:id", requireStaff, (req, res) => {
    const body = z.object({ status: z.enum(["Active", "Paused"]) }).parse(req.body || {});
    const existing = all("SELECT id FROM management_report_schedules WHERE id = ? AND tenant_id = ?", req.params.id, tenantId(req))[0];
    if (!existing) return res.status(404).json({ error: "Report schedule not found" });
    update("management_report_schedules", { status: body.status, updated_at: nowIso() }, "id = ? AND tenant_id = ?", [req.params.id, tenantId(req)]);
    res.json({ id: Number(req.params.id), status: body.status });
  });

  return router;
}
