import express from "express";
import { z } from "zod";

const contactSchema = z.object({
  name: z.string().trim().min(1).optional(),
  email: z.string().trim().email().optional().or(z.literal("")),
  phone: z.string().trim().min(3).optional().or(z.literal(""))
});

const agencyCreateSchema = z.object({
  name: z.string().trim().min(2),
  contract_type: z.string().trim().min(2),
  fee_model: z.string().trim().min(2),
  sla_hours: z.coerce.number().int().min(4).max(240),
  active: z.boolean().optional().default(true),
  contacts: z.array(contactSchema).max(8).optional().default([])
});

const agencyPatchSchema = agencyCreateSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: "At least one agency field is required"
});

const assignmentSchema = z.object({
  requisition_id: z.coerce.number().int().positive(),
  notes: z.string().trim().max(1200).optional().default("")
});

const followUpSchema = z.object({
  message: z.string().trim().max(2000).optional(),
  channel: z.enum(["email", "phone", "manual"]).optional()
}).optional().default({});

function vendorPolicy() {
  return {
    sla_metric: "submit qualified candidate within configured hours",
    invoice_guardrail: "fee and guarantee tracked against hired candidate",
    portal_access: "agency role only"
  };
}

function listResponse(agencyRows, extra = {}) {
  return {
    agencies: agencyRows(),
    vendor_policy: vendorPolicy(),
    ...extra
  };
}

function normalizeContacts(contacts = []) {
  return contacts
    .map((contact) => ({
      name: contact.name?.trim() || "Agency contact",
      email: contact.email?.trim() || "",
      phone: contact.phone?.trim() || ""
    }))
    .filter((contact) => contact.email || contact.phone || contact.name);
}

export function createAgenciesRouter({
  all,
  one,
  insert,
  update,
  json,
  nowIso,
  tenantId,
  actorId,
  requireStaff,
  requireRole,
  agencyRows,
  audit,
  enqueue
}) {
  const router = express.Router();

  router.get("/agencies", requireStaff, (_req, res) => {
    res.json(listResponse(agencyRows));
  });

  router.get("/agencies/:id", requireStaff, (req, res) => {
    const agency = agencyRows().find((row) => Number(row.id) === Number(req.params.id));
    if (!agency) return res.status(404).json({ error: "Agency not found" });
    res.json({ agency, vendor_policy: vendorPolicy() });
  });

  router.post("/agencies", requireStaff, requireRole("Admin", "TA Lead"), (req, res) => {
    const body = agencyCreateSchema.parse(req.body || {});
    const agencyId = insert("agencies", {
      tenant_id: tenantId(req),
      name: body.name,
      contract_type: body.contract_type,
      fee_model: body.fee_model,
      sla_hours: body.sla_hours,
      active: body.active ? 1 : 0,
      contacts_json: json(normalizeContacts(body.contacts))
    });
    audit(req, "Agency", agencyId, "created", null, body);
    enqueue("agency", agencyId, "agency.created", { agencyId, name: body.name, created_by: actorId(req) });
    res.status(201).json(listResponse(agencyRows, { last_action: { agency_id: agencyId, action: "created" } }));
  });

  router.patch("/agencies/:id", requireStaff, requireRole("Admin", "TA Lead"), (req, res) => {
    const agency = one("SELECT * FROM agencies WHERE id = ? AND tenant_id = ?", req.params.id, tenantId(req));
    if (!agency) return res.status(404).json({ error: "Agency not found" });
    const body = agencyPatchSchema.parse(req.body || {});
    const patch = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.contract_type !== undefined) patch.contract_type = body.contract_type;
    if (body.fee_model !== undefined) patch.fee_model = body.fee_model;
    if (body.sla_hours !== undefined) patch.sla_hours = body.sla_hours;
    if (body.active !== undefined) patch.active = body.active ? 1 : 0;
    if (body.contacts !== undefined) patch.contacts_json = json(normalizeContacts(body.contacts));
    update("agencies", patch, "id = ? AND tenant_id = ?", [agency.id, tenantId(req)]);
    audit(req, "Agency", agency.id, "updated", agency, body);
    enqueue("agency", agency.id, "agency.updated", { agencyId: agency.id, updated_by: actorId(req), fields: Object.keys(patch) });
    res.json(listResponse(agencyRows, { last_action: { agency_id: agency.id, action: "updated" } }));
  });

  function agencyFollowUp(req, res) {
    const agency = one("SELECT * FROM agencies WHERE id = ? AND tenant_id = ?", req.params.id, tenantId(req));
    if (!agency) return res.status(404).json({ error: "Agency not found" });
    const body = followUpSchema.parse(req.body || {});
    const contacts = JSON.parse(agency.contacts_json || "[]");
    const primaryContact = contacts[0] || {};
    const channel = body.channel || (primaryContact.email ? "email" : primaryContact.phone ? "phone" : "manual");
    const followUp = {
      agency_id: agency.id,
      agency_name: agency.name,
      contact: primaryContact.email || primaryContact.phone || "No contact configured",
      channel,
      subject: `SLA follow-up: ${agency.name}`,
      message: body.message || `Please share qualified candidate submissions or a status update within the agreed ${agency.sla_hours}-hour SLA so HR can protect open requisition timelines.`,
      requested_at: nowIso()
    };
    audit(req, "Agency", agency.id, "sla_follow_up_requested", agency, { requested_at: followUp.requested_at, channel });
    enqueue("agency", agency.id, "agency.sla.follow_up.requested", {
      agencyId: agency.id,
      agencyName: agency.name,
      contacts,
      sla_hours: agency.sla_hours,
      follow_up: followUp
    });
    res.json(listResponse(agencyRows, {
      last_action: { agency_id: agency.id, action: "sla_follow_up_requested", follow_up: followUp }
    }));
  }

  router.post("/agencies/:id/follow-up", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), agencyFollowUp);
  router.post("/agencies/:id/sla-follow-up", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), agencyFollowUp);

  router.post("/agencies/:id/assign-requisition", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
    const agency = one("SELECT * FROM agencies WHERE id = ? AND tenant_id = ?", req.params.id, tenantId(req));
    if (!agency) return res.status(404).json({ error: "Agency not found" });
    const body = assignmentSchema.parse(req.body || {});
    const requisition = one("SELECT id, req_code FROM requisitions WHERE id = ? AND tenant_id = ?", body.requisition_id, tenantId(req));
    if (!requisition) return res.status(404).json({ error: "Requisition not found" });
    const existing = one("SELECT * FROM agency_requisition_assignments WHERE agency_id = ? AND requisition_id = ?", agency.id, requisition.id);
    if (existing) {
      update("agency_requisition_assignments", {
        assigned_by_user_id: actorId(req),
        assigned_at: nowIso(),
        status: "Active",
        notes: body.notes
      }, "id = ?", [existing.id]);
    } else {
      insert("agency_requisition_assignments", {
        tenant_id: tenantId(req),
        agency_id: agency.id,
        requisition_id: requisition.id,
        assigned_by_user_id: actorId(req),
        assigned_at: nowIso(),
        status: "Active",
        notes: body.notes
      });
    }
    audit(req, "Agency", agency.id, "requisition_assigned", agency, { requisition_id: requisition.id, req_code: requisition.req_code });
    enqueue("agency", agency.id, "agency.requisition.assigned", {
      agencyId: agency.id,
      requisitionId: requisition.id,
      reqCode: requisition.req_code,
      assigned_by: actorId(req)
    });
    res.json(listResponse(agencyRows, {
      last_action: { agency_id: agency.id, action: "requisition_assigned", requisition_id: requisition.id }
    }));
  });

  router.get("/agencies/:id/submissions", requireStaff, (req, res) => {
    const agency = one("SELECT * FROM agencies WHERE id = ? AND tenant_id = ?", req.params.id, tenantId(req));
    if (!agency) return res.status(404).json({ error: "Agency not found" });
    const submissions = all(`
      SELECT s.*, c.full_name AS candidate_name, c.email_normalized AS candidate_email, r.req_code, p.title AS requisition_title
      FROM agency_submissions s
      JOIN candidates c ON c.id = s.candidate_id
      JOIN requisitions r ON r.id = s.requisition_id
      JOIN positions p ON p.id = r.position_id
      WHERE s.agency_id = ? AND r.tenant_id = ?
      ORDER BY s.submitted_at DESC
    `, agency.id, tenantId(req));
    res.json({ agency_id: agency.id, submissions });
  });

  return router;
}
