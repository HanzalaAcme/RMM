import { getDb, insert, json, nowIso } from "../server/db.js";

const db = getDb();

function one(sql, ...params) {
  return db.prepare(sql).get(...params);
}

function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}

function addDays(days) {
  const date = new Date("2026-06-22T08:00:00.000Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function addDateTime(days, hour = 8) {
  const date = new Date("2026-06-22T08:00:00.000Z");
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, 0, 0, 0);
  return date.toISOString();
}

function nextNumber(table, column, prefix) {
  const row = one(`SELECT ${column} AS code FROM ${table} WHERE ${column} LIKE ? ORDER BY id DESC LIMIT 1`, `${prefix}-%`);
  const found = String(row?.code || "").match(/(\d+)$/);
  return found ? Number(found[1]) + 1 : 1;
}

function byCode(table, column, code) {
  return one(`SELECT * FROM ${table} WHERE tenant_id = ? AND ${column} = ?`, tenant.id, code);
}

function ensureRow(table, codeColumn, code, values) {
  const existing = byCode(table, codeColumn, code);
  if (existing) return existing.id;
  return insert(db, table, { tenant_id: tenant.id, [codeColumn]: code, ...values });
}

function ensureUser(email, fullName, roleName, initials) {
  let user = one("SELECT * FROM users WHERE LOWER(email) = ?", email.toLowerCase());
  if (!user) {
    const userId = insert(db, "users", {
      tenant_id: tenant.id,
      full_name: fullName,
      email: email.toLowerCase(),
      external_subject: `sample|${email.toLowerCase()}`,
      status: "active",
      avatar_initials: initials
    });
    user = one("SELECT * FROM users WHERE id = ?", userId);
  }
  const tenantUser = one("SELECT id FROM tenant_users WHERE tenant_id = ? AND user_id = ?", tenant.id, user.id);
  if (!tenantUser) {
    insert(db, "tenant_users", {
      tenant_id: tenant.id,
      user_id: user.id,
      company_id: null,
      country_scope: json(["UAE", "Saudi Arabia", "Qatar"]),
      status: "active",
      created_at: nowIso()
    });
  }
  const role = one("SELECT id FROM roles WHERE name = ?", roleName);
  if (role && !one("SELECT user_id FROM user_roles WHERE user_id = ? AND role_id = ?", user.id, role.id)) {
    insert(db, "user_roles", { user_id: user.id, role_id: role.id });
  }
  return user.id;
}

const tenant = one("SELECT id FROM tenants ORDER BY id LIMIT 1");
if (!tenant) {
  throw new Error("Install or seed a tenant before adding client-services sample data.");
}

const actorId = ensureUser("sample.ta@acme.example", "Sample TA Lead", "TA Lead", "ST");
const recruiterIds = [
  ensureUser("sample.recruiter1@acme.example", "Sample Recruiter 1", "Recruiter", "R1"),
  ensureUser("sample.recruiter2@acme.example", "Sample Recruiter 2", "Recruiter", "R2"),
  ensureUser("sample.recruiter3@acme.example", "Sample Recruiter 3", "Recruiter", "R3")
];
const financeId = ensureUser("sample.finance@acme.example", "Sample Finance Controller", "Finance", "SF");

const requisitions = all(`
  SELECT r.*, p.title, p.grade, d.name AS department, l.city, l.country
  FROM requisitions r
  JOIN positions p ON p.id = r.position_id
  JOIN departments d ON d.id = p.department_id
  JOIN locations l ON l.id = p.location_id
  WHERE r.tenant_id = ?
  ORDER BY r.id
`, tenant.id);

if (!requisitions.length) {
  throw new Error("Add requisitions before adding client-services sample data.");
}

const applications = all(`
  SELECT a.*, c.full_name, c.email_normalized, c.phone_normalized, c.location, c.skills_json, c.expected_ctc
  FROM applications a
  JOIN candidates c ON c.id = a.candidate_id
  WHERE a.tenant_id = ?
  ORDER BY a.id
`, tenant.id);

const industries = ["Technology", "Healthcare", "Banking", "Logistics", "Energy", "Retail", "Government", "Education"];
const clientTypes = ["Corporate Client", "Affiliate Company", "Startup Client", "Managed Service Client"];
const regions = ["UAE", "Saudi Arabia", "Qatar", "GCC / MEA"];
const priorities = ["High", "Medium", "Critical", "Low"];
const statuses = ["Draft", "Sales Review", "Approved for Recruitment", "Recruiter Assigned", "Delivery", "Billing Pending", "Filled", "Clarification Required"];
const cities = ["Dubai, UAE", "Abu Dhabi, UAE", "Doha, Qatar", "Riyadh, Saudi Arabia", "Jeddah, Saudi Arabia"];
const skills = [
  ["Dynamics 365", "Finance operations", "GCC localization"],
  ["People analytics", "SQL", "Power BI"],
  ["Payroll", "GCC labor law", "HR operations"],
  ["Recruitment operations", "ATS", "Stakeholder management"],
  ["Data migration", "ERP controls", "UAT"],
  ["Client service", "SLA management", "Commercial operations"]
];

const created = {
  clients: 0,
  contracts: 0,
  requirements: 0,
  assignments: 0,
  submissions: 0,
  submission_candidates: 0,
  placements: 0,
  invoices: 0
};

db.exec("BEGIN");
try {
  const clientIds = [];
  const contractIds = [];
  for (let i = 1; i <= 20; i += 1) {
    const code = `SAMPLE-CLI-${String(i).padStart(3, "0")}`;
    const existed = byCode("service_clients", "client_code", code);
    const clientId = ensureRow("service_clients", "client_code", code, {
      name: `Sample Client ${String(i).padStart(2, "0")} ${industries[i % industries.length]}`,
      industry: industries[i % industries.length],
      region: regions[i % regions.length],
      client_type: clientTypes[i % clientTypes.length],
      primary_contact_name: `Client Sponsor ${i}`,
      primary_contact_email: `client.sponsor${i}@sample-client.example`,
      primary_contact_phone: `971500${String(100000 + i).slice(-6)}`,
      status: i % 9 === 0 ? "Prospect" : "Active",
      notes: "Sample client-services dataset for testing recruitment/client bridge workflows.",
      metadata_json: json({
        sample_dataset: "client-services-100",
        prerequisites: [
          { key: "msa", label: "Master service agreement", status: "Ready" },
          { key: "billing", label: "Billing contact", status: "Ready" },
          { key: "sla", label: "SLA matrix", status: i % 4 === 0 ? "Review" : "Ready" }
        ]
      }),
      created_by: actorId,
      created_at: addDateTime(-60 + i),
      updated_at: addDateTime(-20 + i)
    });
    if (!existed) created.clients += 1;
    clientIds.push(clientId);

    const contractCode = `SAMPLE-CON-${String(i).padStart(3, "0")}`;
    const contractExisted = byCode("service_contracts", "contract_code", contractCode);
    const contractId = ensureRow("service_contracts", "contract_code", contractCode, {
      service_client_id: clientId,
      fee_model: i % 3 === 0 ? "Fixed Fee" : "Percentage of CTC",
      fee_percentage: i % 3 === 0 ? 0 : 8 + (i % 6),
      currency: "AED",
      replacement_days: 45 + (i % 4) * 15,
      payment_terms_days: 30 + (i % 3) * 15,
      start_date: addDays(-90 + i),
      end_date: null,
      status: "Active",
      rate_card_json: json({ standard: 9500 + i * 120, senior: 14500 + i * 150, executive: 22000 + i * 250 }),
      terms_json: json({ sample_dataset: true, invoice_trigger: "candidate_joined", replacement_terms: "one free replacement" }),
      created_by: actorId,
      created_at: addDateTime(-58 + i),
      updated_at: addDateTime(-18 + i)
    });
    if (!contractExisted) created.contracts += 1;
    contractIds.push(contractId);
  }

  const requirementIds = [];
  for (let i = 1; i <= 100; i += 1) {
    const req = requisitions[(i - 1) % requisitions.length];
    const clientId = clientIds[(i - 1) % clientIds.length];
    const contractId = contractIds[(i - 1) % contractIds.length];
    const code = `SAMPLE-REQ-${String(i).padStart(3, "0")}`;
    const status = statuses[(i - 1) % statuses.length];
    const existed = byCode("service_requirements", "requirement_code", code);
    const requirementId = ensureRow("service_requirements", "requirement_code", code, {
      service_client_id: clientId,
      service_contract_id: contractId,
      requisition_id: req.id,
      title: `${req.title} - Client delivery ${String(i).padStart(3, "0")}`,
      department: req.department || "Technology",
      location: cities[i % cities.length],
      headcount: 1 + (i % 4),
      priority: priorities[i % priorities.length],
      status,
      required_skills_json: json(skills[i % skills.length]),
      experience_level: i % 4 === 0 ? "Senior" : "Mid",
      work_mode: req.work_mode || (i % 2 ? "Hybrid" : "Onsite"),
      budget_min: 24000 + i * 120,
      budget_max: 36000 + i * 180,
      currency: "AED",
      target_start_date: addDays(7 + (i % 45)),
      fulfillment_strategy_json: json({
        sample_dataset: true,
        bridge_source: "internal_requisition",
        internal_requisition_id: req.id,
        internal_req_code: req.req_code,
        sourcing_channels: ["internal pipeline", "client referral", "agency fallback"]
      }),
      risk_summary_json: json({
        duplicate_demand_risk: i % 7 === 0 ? "review" : "controlled",
        budget_risk: i % 9 === 0 ? "at-risk" : "normal",
        recommendation_readiness: status === "Approved for Recruitment" ? "ready" : "pending gate"
      }),
      created_by: actorId,
      created_at: addDateTime(-40 + i % 20),
      updated_at: addDateTime(-10 + i % 14)
    });
    if (!existed) created.requirements += 1;
    requirementIds.push(requirementId);

    if (!one("SELECT id FROM service_requirement_events WHERE tenant_id = ? AND service_requirement_id = ? AND event_type = 'sample.bridge_created'", tenant.id, requirementId)) {
      insert(db, "service_requirement_events", {
        tenant_id: tenant.id,
        service_requirement_id: requirementId,
        previous_status: null,
        new_status: status,
        event_type: "sample.bridge_created",
        reason: "Sample dataset linked this client requirement to an internal requisition.",
        actor_user_id: actorId,
        correlation_id: null,
        metadata_json: json({ sample_dataset: "client-services-100", requisition_id: req.id }),
        created_at: addDateTime(-10 + i % 10)
      });
    }

    if (["Recruiter Assigned", "Delivery", "Billing Pending", "Filled"].includes(status)) {
      if (!one("SELECT id FROM service_recruiter_assignments WHERE tenant_id = ? AND service_requirement_id = ?", tenant.id, requirementId)) {
        insert(db, "service_recruiter_assignments", {
          tenant_id: tenant.id,
          service_requirement_id: requirementId,
          requisition_id: req.id,
          primary_recruiter_id: recruiterIds[i % recruiterIds.length],
          sourcer_id: recruiterIds[(i + 1) % recruiterIds.length],
          secondary_recruiter_id: null,
          priority: priorities[i % priorities.length],
          target_closure_date: addDays(14 + (i % 35)),
          status: status === "Filled" ? "Completed" : "Active",
          workload_snapshot_json: json({ active_service_assignments: i % 6, open_recruitment_tasks: i % 11 }),
          recommendation_json: json({ sample_dataset: true, assignment_reason: "Bridge dataset assignment" }),
          assigned_by: actorId,
          assigned_at: addDateTime(-8 + i % 6),
          created_at: addDateTime(-8 + i % 6),
          updated_at: addDateTime(-4 + i % 5)
        });
        created.assignments += 1;
      }
    }
  }

  // Client submission batches are intentionally not seeded. They should be
  // created from the recruiter review workflow so the Client Submissions queue
  // reflects real selected profiles rather than demo packets.

  const usedPlacementApplications = new Set(all("SELECT application_id FROM service_placements WHERE tenant_id = ?", tenant.id).map((row) => row.application_id));
  const placementApps = applications.filter((app) => !usedPlacementApplications.has(app.id)).slice(0, 25);
  placementApps.forEach((app, index) => {
    const i = index + 1;
    const requirement = one("SELECT * FROM service_requirements WHERE tenant_id = ? AND requisition_id = ? ORDER BY id LIMIT 1", tenant.id, app.requisition_id)
      || one("SELECT * FROM service_requirements WHERE tenant_id = ? ORDER BY id LIMIT 1", tenant.id);
    if (!requirement) return;
    const contract = one("SELECT * FROM service_contracts WHERE tenant_id = ? AND service_client_id = ? ORDER BY id LIMIT 1", tenant.id, requirement.service_client_id);
    if (one("SELECT id FROM service_placements WHERE tenant_id = ? AND application_id = ?", tenant.id, app.id)) return;
    const placementId = ensureRow("service_placements", "placement_code", `SAMPLE-PLC-${String(i).padStart(3, "0")}`, {
      service_requirement_id: requirement.id,
      service_client_id: requirement.service_client_id,
      service_contract_id: contract?.id || null,
      requisition_id: app.requisition_id,
      application_id: app.id,
      candidate_id: app.candidate_id,
      offer_id: null,
      status: i <= 10 ? "Paid" : i <= 18 ? "Invoice Issued" : "Billing Pending",
      joined_on: addDays(-20 + i),
      billable_amount: 32000 + i * 750,
      currency: "AED",
      joining_notes: "Sample placement linked from internal hired application.",
      evidence_json: json({ sample_dataset: true, joining_confirmation: "client accepted", source_application_id: app.id }),
      confirmed_by: actorId,
      confirmed_at: addDateTime(-18 + i),
      created_at: addDateTime(-18 + i),
      updated_at: addDateTime(-8 + i)
    });
    created.placements += 1;

    const feeAmount = Math.round((32000 + i * 750) * ((contract?.fee_percentage || 10) / 100));
    let fee = one("SELECT * FROM service_fee_calculations WHERE tenant_id = ? AND service_placement_id = ?", tenant.id, placementId);
    if (!fee) {
      const feeId = insert(db, "service_fee_calculations", {
        tenant_id: tenant.id,
        service_placement_id: placementId,
        service_contract_id: contract?.id || null,
        fee_model: contract?.fee_model || "Percentage of CTC",
        fee_percentage: contract?.fee_percentage || 10,
        billable_amount: 32000 + i * 750,
        fee_amount: feeAmount,
        currency: "AED",
        status: "Approved",
        calculation_json: json({ sample_dataset: true, formula: "billable_amount * fee_percentage" }),
        calculated_by: financeId,
        calculated_at: addDateTime(-16 + i),
        created_at: addDateTime(-16 + i),
        updated_at: addDateTime(-16 + i)
      });
      fee = one("SELECT * FROM service_fee_calculations WHERE id = ?", feeId);
    }

    let billing = one("SELECT * FROM service_billing_instructions WHERE tenant_id = ? AND service_placement_id = ?", tenant.id, placementId);
    if (!billing) {
      const billingId = insert(db, "service_billing_instructions", {
        tenant_id: tenant.id,
        service_placement_id: placementId,
        service_fee_calculation_id: fee.id,
        instruction_code: `SAMPLE-BIL-${String(i).padStart(3, "0")}`,
        status: "Approved",
        billing_amount: fee.fee_amount,
        currency: "AED",
        billing_contact_name: "Sample Client Finance",
        billing_contact_email: `client.finance${i}@sample-client.example`,
        purchase_order_ref: `SAMPLE-PO-${String(i).padStart(3, "0")}`,
        notes: "Sample billing instruction generated from placement.",
        metadata_json: json({ sample_dataset: true, placement_code: `SAMPLE-PLC-${String(i).padStart(3, "0")}` }),
        approved_by: financeId,
        approved_at: addDateTime(-15 + i),
        created_at: addDateTime(-15 + i),
        updated_at: addDateTime(-15 + i)
      });
      billing = one("SELECT * FROM service_billing_instructions WHERE id = ?", billingId);
    }

    if (i <= 18 && !one("SELECT id FROM service_invoices WHERE tenant_id = ? AND service_billing_instruction_id = ?", tenant.id, billing.id)) {
      const paid = i <= 10 ? billing.billing_amount : 0;
      const invoiceId = insert(db, "service_invoices", {
        tenant_id: tenant.id,
        service_billing_instruction_id: billing.id,
        service_placement_id: placementId,
        invoice_number: `SAMPLE-INV-${String(i).padStart(3, "0")}`,
        status: paid ? "Paid" : "Submitted",
        invoice_date: addDays(-14 + i),
        due_date: addDays(16 + i),
        subtotal_amount: billing.billing_amount,
        tax_amount: 0,
        total_amount: billing.billing_amount,
        amount_paid: paid,
        balance_due: billing.billing_amount - paid,
        currency: "AED",
        metadata_json: json({ sample_dataset: true, bridge_source: "service_placement" }),
        issued_by: financeId,
        issued_at: addDateTime(-14 + i),
        created_at: addDateTime(-14 + i),
        updated_at: addDateTime(-4 + i)
      });
      insert(db, "service_invoice_lines", {
        tenant_id: tenant.id,
        service_invoice_id: invoiceId,
        line_type: "placement_fee",
        description: "Recruitment service placement fee",
        quantity: 1,
        unit_amount: billing.billing_amount,
        line_amount: billing.billing_amount,
        metadata_json: json({ sample_dataset: true }),
        created_at: addDateTime(-14 + i)
      });
      if (paid) {
        const paymentId = insert(db, "service_payments", {
          tenant_id: tenant.id,
          payment_reference: `SAMPLE-PAY-${String(i).padStart(3, "0")}`,
          amount: paid,
          currency: "AED",
          method: "Bank Transfer",
          status: "Allocated",
          received_on: addDays(-2 + i),
          notes: "Sample payment allocation.",
          received_by: financeId,
          created_at: addDateTime(-2 + i),
          updated_at: addDateTime(-2 + i)
        });
        insert(db, "service_payment_allocations", {
          tenant_id: tenant.id,
          service_payment_id: paymentId,
          service_invoice_id: invoiceId,
          allocated_amount: paid,
          allocated_at: addDateTime(-2 + i),
          allocated_by: financeId,
          created_at: addDateTime(-2 + i)
        });
      }
      insert(db, "service_collection_actions", {
        tenant_id: tenant.id,
        service_invoice_id: invoiceId,
        action_type: paid ? "payment_allocated" : "invoice_follow_up",
        status: paid ? "Closed" : "Open",
        due_date: paid ? null : addDays(16 + i),
        notes: paid ? "Sample invoice paid." : "Sample invoice awaiting client acknowledgement.",
        metadata_json: json({ sample_dataset: true }),
        created_by: financeId,
        created_at: addDateTime(-3 + i),
        updated_at: addDateTime(-3 + i)
      });
      created.invoices += 1;
    }
  });

  db.exec("COMMIT");
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}

console.log(JSON.stringify({
  ok: true,
  message: "Client-services sample dataset installed.",
  created
}, null, 2));
