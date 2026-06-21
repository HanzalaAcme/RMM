import express from "express";
import { z } from "zod";
import {
  recruitmentServicesEnabled,
  recruitmentServicesFlagSnapshot
} from "./shared/feature-flags.js";

const serviceWorkstreams = [
  {
    key: "client-portal",
    label: "Client portal",
    flag: "SERVICES_CLIENT_PORTAL_ENABLED",
    description: "Client account access, requirement intake, approval evidence, and client-visible delivery reporting."
  },
  {
    key: "commercial",
    label: "Commercial controls",
    flag: "SERVICES_COMMERCIAL_ENABLED",
    description: "Rate cards, fee models, replacement terms, invoice triggers, and collection checkpoints."
  },
  {
    key: "requirement-intelligence",
    label: "Requirement intelligence",
    flag: "SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED",
    description: "Requirement normalization, duplicate demand detection, fulfillment strategy, and sourcing feasibility checks."
  },
  {
    key: "sourcing",
    label: "Sourcing",
    flag: "SERVICES_SOURCING_ENABLED",
    description: "Service-side sourcing campaigns that bridge into the existing requisition, candidate, and pipeline engine."
  },
  {
    key: "engagement",
    label: "Candidate engagement",
    flag: "SERVICES_ENGAGEMENT_ENABLED",
    description: "Contact cadence, consent-aware outreach, screening reminders, and delivery-side communication logs."
  },
  {
    key: "ai-screening",
    label: "AI screening",
    flag: "SERVICES_AI_SCREENING_ENABLED",
    description: "Explainable shortlist support that reuses the internal recommendation model without duplicating the engine."
  },
  {
    key: "finance",
    label: "Placement finance",
    flag: "SERVICES_FINANCE_ENABLED",
    description: "Placement confirmation, invoice readiness, finance review, and contract-aligned billing status."
  },
  {
    key: "collections",
    label: "Collections",
    flag: "SERVICES_COLLECTIONS_ENABLED",
    description: "Aging, payment follow-up, dispute logging, and finance handoff for recruitment service invoices."
  }
];

const contactSchema = z.object({
  name: z.string().trim().max(180).optional().default(""),
  email: z.string().trim().email().optional().or(z.literal("")).default(""),
  phone: z.string().trim().max(64).optional().default("")
}).optional().default({});

const metadataSchema = z.record(z.string(), z.unknown()).optional().default({});

const clientTypes = ["Corporate Client", "Affiliate Company"];

const serviceRequirementStatuses = [
  "Draft",
  "Submitted",
  "Sales Review",
  "Clarification Required",
  "Approved for Recruitment",
  "Recruiter Assigned",
  "Delivery",
  "Filled",
  "Billing Pending",
  "Closed",
  "Intake",
  "Qualified",
  "Assigned",
  "In Delivery",
  "On Hold",
  "Fulfilled",
  "Cancelled"
];

const clientCreateSchema = z.object({
  client_code: z.string().trim().min(2).max(64).optional(),
  name: z.string().trim().min(2).max(255),
  client_type: z.enum(clientTypes).optional().default("Corporate Client"),
  industry: z.string().trim().min(2).max(128).default("General"),
  region: z.string().trim().min(2).max(128).default("GCC/MEA"),
  primary_contact: contactSchema,
  status: z.enum(["Prospect", "Active", "Paused", "Closed"]).optional().default("Active"),
  notes: z.string().trim().max(2000).optional().default(""),
  metadata: metadataSchema
});

const clientPatchSchema = clientCreateSchema.partial();

const contractCreateSchema = z.object({
  service_client_id: z.coerce.number().int().positive(),
  contract_code: z.string().trim().min(2).max(64).optional(),
  fee_model: z.enum(["contingency", "retained", "rpo", "fixed_fee"]).optional().default("contingency"),
  fee_percentage: z.coerce.number().min(0).max(100).optional().default(12),
  currency: z.string().trim().length(3).optional().default("AED"),
  replacement_days: z.coerce.number().int().min(0).max(365).optional().default(90),
  payment_terms_days: z.coerce.number().int().min(0).max(180).optional().default(30),
  start_date: z.string().trim().min(8).optional(),
  end_date: z.string().trim().min(8).nullable().optional().default(null),
  status: z.enum(["Draft", "Active", "Paused", "Expired"]).optional().default("Active"),
  rate_card: metadataSchema,
  terms: metadataSchema
});

const requirementCreateSchema = z.object({
  service_client_id: z.coerce.number().int().positive(),
  service_contract_id: z.coerce.number().int().positive().nullable().optional().default(null),
  requisition_id: z.coerce.number().int().positive().nullable().optional().default(null),
  requirement_code: z.string().trim().min(2).max(64).optional(),
  title: z.string().trim().min(2).max(255),
  department: z.string().trim().min(2).max(128).default("People Operations"),
  location: z.string().trim().min(2).max(128).default("Dubai, UAE"),
  headcount: z.coerce.number().int().min(1).max(500).optional().default(1),
  priority: z.enum(["Low", "Medium", "High", "Critical"]).optional().default("Medium"),
  status: z.enum(serviceRequirementStatuses).optional().default("Approved for Recruitment"),
  required_skills: z.array(z.string().trim().min(1)).max(40).optional().default([]),
  experience_level: z.string().trim().min(2).max(64).optional().default("Mid"),
  work_mode: z.enum(["Onsite", "Hybrid", "Remote"]).optional().default("Hybrid"),
  budget_min: z.coerce.number().int().min(0).nullable().optional().default(null),
  budget_max: z.coerce.number().int().min(0).nullable().optional().default(null),
  currency: z.string().trim().length(3).optional().default("AED"),
  target_start_date: z.string().trim().min(8).nullable().optional().default(null),
  fulfillment_strategy: metadataSchema,
  risk_summary: metadataSchema
});

const requirementPatchSchema = requirementCreateSchema.omit({ service_client_id: true }).partial();

const assignmentCreateSchema = z.object({
  primary_recruiter_id: z.coerce.number().int().positive(),
  sourcer_id: z.coerce.number().int().positive().nullable().optional().default(null),
  secondary_recruiter_id: z.coerce.number().int().positive().nullable().optional().default(null),
  priority: z.enum(["Low", "Medium", "High", "Critical"]).optional(),
  target_closure_date: z.string().trim().min(8).nullable().optional().default(null),
  reason: z.string().trim().min(3).max(2000).optional().default("Manager assigned recruiter for service requirement delivery."),
  recommendation: metadataSchema
});

const assignmentPatchSchema = assignmentCreateSchema.partial().extend({
  status: z.enum(["Active", "Paused", "Completed", "Reassigned"]).optional()
});

const clientSubmissionCreateSchema = z.object({
  service_requirement_id: z.coerce.number().int().positive(),
  application_ids: z.array(z.coerce.number().int().positive()).min(1).max(25),
  title: z.string().trim().max(255).optional().default(""),
  recruiter_comments: z.string().trim().max(3000).optional().default(""),
  masking_policy: metadataSchema
});

const clientDecisionCreateSchema = z.object({
  application_id: z.coerce.number().int().positive(),
  decision: z.enum(["Shortlist", "Reject", "Hold", "Request More Profiles", "Request Clarification", "Request Interview"]),
  reason: z.string().trim().min(3).max(2000),
  comments: z.string().trim().max(3000).optional().default(""),
  metadata: metadataSchema
});

const requirementReviewSchema = z.object({
  decision: z.enum(["Approve", "Reject", "Clarification Required"]),
  reason: z.string().trim().min(3).max(2000).optional().default("Sales review completed for this client requirement."),
  notes: z.string().trim().max(3000).optional().default(""),
  metadata: metadataSchema
});

const placementCreateSchema = z.object({
  service_requirement_id: z.coerce.number().int().positive(),
  application_id: z.coerce.number().int().positive(),
  joined_on: z.string().trim().min(8),
  billable_amount: z.coerce.number().int().min(0),
  currency: z.string().trim().length(3).optional().default("AED"),
  joining_notes: z.string().trim().max(3000).optional().default(""),
  evidence: metadataSchema
});

const billingInstructionCreateSchema = z.object({
  billing_contact_name: z.string().trim().min(2).max(180),
  billing_contact_email: z.string().trim().email(),
  purchase_order_ref: z.string().trim().max(128).optional().default(""),
  notes: z.string().trim().max(3000).optional().default(""),
  metadata: metadataSchema
});

const billingInstructionDirectCreateSchema = billingInstructionCreateSchema.extend({
  service_placement_id: z.coerce.number().int().positive()
});

const invoiceCreateSchema = z.object({
  invoice_date: z.string().trim().min(8).optional().default(todayIsoDate()),
  tax_amount: z.coerce.number().int().min(0).optional().default(0),
  metadata: metadataSchema
});

const invoiceDirectCreateSchema = invoiceCreateSchema.extend({
  service_billing_instruction_id: z.coerce.number().int().positive()
});

const paymentCreateSchema = z.object({
  amount: z.coerce.number().int().positive(),
  received_on: z.string().trim().min(8).optional().default(todayIsoDate()),
  payment_reference: z.string().trim().min(2).max(128),
  method: z.string().trim().min(2).max(80).optional().default("bank_transfer"),
  notes: z.string().trim().max(3000).optional().default("")
});

const collectionActionCreateSchema = z.object({
  action_type: z.string().trim().min(2).max(80).optional().default("follow_up"),
  status: z.enum(["Open", "Pending", "Closed"]).optional().default("Open"),
  due_date: z.string().trim().min(8).nullable().optional().default(null),
  notes: z.string().trim().max(3000).optional().default("Collection follow-up logged."),
  metadata: metadataSchema
});

const actionNoteSchema = z.object({
  reason: z.string().trim().max(2000).optional().default("Workflow action completed."),
  notes: z.string().trim().max(3000).optional().default(""),
  metadata: metadataSchema
});

function providerState(enabled) {
  return enabled ? "sandbox" : "disabled";
}

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function parseJsonValue(parseJson, value, fallback) {
  if (parseJson) return parseJson(value, fallback);
  if (value === null || value === undefined || value === "") return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function normalizeClientType(value) {
  return value === "Affiliate Company" ? "Affiliate Company" : "Corporate Client";
}

function clientWorkflowBlueprint(clientTypeValue) {
  const clientType = normalizeClientType(clientTypeValue);
  if (clientType === "Affiliate Company") {
    return {
      workflow_model: "affiliate-company",
      prerequisites: [
        "Affiliate agreement and authorized signatory confirmed.",
        "Candidate ownership, duplication rules, and replacement window agreed.",
        "Referral channel, sourcing territory, and client-facing submission rights approved.",
        "Commission or revenue-share model and invoicing trigger validated.",
        "Data-sharing, consent, and profile-masking policy accepted."
      ],
      workflow_stages: [
        "Affiliate registration",
        "Compliance and ownership validation",
        "Referral or requirement intake",
        "Candidate/profile submission",
        "Client decision and interview coordination",
        "Placement confirmation and affiliate commission billing"
      ],
      requirement_controls: {
        duplicate_ownership_check: true,
        candidate_source_lock: true,
        client_visibility: "masked-until-shortlist",
        billing_basis: "commission_or_revenue_share"
      }
    };
  }
  return {
    workflow_model: "corporate-client",
    prerequisites: [
      "Authorized client sponsor with requirement and commercial sign-off authority.",
      "Commercial terms, payment terms, replacement rules, and billing contact confirmed.",
      "Data processing basis, privacy scope, and profile-sharing rules approved.",
      "Delivery scope, locations, role families, SLA, and recruiter ownership documented."
    ],
    workflow_stages: [
      "Corporate client registration",
      "Commercial and governance readiness",
      "Client requirement intake",
      "Sales review and recruiter assignment",
      "Candidate submission and client decision",
      "Placement confirmation, billing instruction, invoice, and collection"
    ],
    requirement_controls: {
      duplicate_ownership_check: false,
      candidate_source_lock: false,
      client_visibility: "client-approved-shortlist",
      billing_basis: "contract_fee_model"
    }
  };
}

function decorateClientMetadata(metadata, clientTypeValue) {
  const clientType = normalizeClientType(clientTypeValue || metadata?.client_type);
  const blueprint = clientWorkflowBlueprint(clientType);
  return {
    ...metadata,
    client_type: clientType,
    workflow_model: metadata?.workflow_model || blueprint.workflow_model,
    prerequisites: metadata?.prerequisites || blueprint.prerequisites,
    workflow_stages: metadata?.workflow_stages || blueprint.workflow_stages,
    requirement_controls: metadata?.requirement_controls || blueprint.requirement_controls
  };
}

function clientDto(row, parseJson) {
  const metadata = parseJsonValue(parseJson, row.metadata_json, {});
  const clientType = normalizeClientType(row.client_type || metadata.client_type);
  const decoratedMetadata = decorateClientMetadata(metadata, clientType);
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    client_code: row.client_code,
    name: row.name,
    client_type: clientType,
    workflow_model: metadata.workflow_model || clientWorkflowBlueprint(clientType).workflow_model,
    industry: row.industry,
    region: row.region,
    primary_contact: {
      name: row.primary_contact_name || "",
      email: row.primary_contact_email || "",
      phone: row.primary_contact_phone || ""
    },
    status: row.status,
    notes: row.notes || "",
    metadata: decoratedMetadata,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function contractDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_client_id: row.service_client_id,
    client_name: row.client_name || null,
    contract_code: row.contract_code,
    fee_model: row.fee_model,
    fee_percentage: Number(row.fee_percentage || 0),
    currency: row.currency,
    replacement_days: row.replacement_days,
    payment_terms_days: row.payment_terms_days,
    start_date: row.start_date,
    end_date: row.end_date,
    status: row.status,
    rate_card: parseJsonValue(parseJson, row.rate_card_json, {}),
    terms: parseJsonValue(parseJson, row.terms_json, {}),
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function requirementDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_client_id: row.service_client_id,
    service_client_name: row.service_client_name || null,
    service_contract_id: row.service_contract_id,
    contract_code: row.contract_code || null,
    requisition_id: row.requisition_id,
    requisition_code: row.requisition_code || null,
    requirement_code: row.requirement_code,
    title: row.title,
    department: row.department,
    location: row.location,
    headcount: row.headcount,
    priority: row.priority,
    status: row.status,
    required_skills: parseJsonValue(parseJson, row.required_skills_json, []),
    experience_level: row.experience_level,
    work_mode: row.work_mode,
    budget_min: row.budget_min,
    budget_max: row.budget_max,
    currency: row.currency,
    target_start_date: row.target_start_date,
    fulfillment_strategy: parseJsonValue(parseJson, row.fulfillment_strategy_json, {}),
    risk_summary: parseJsonValue(parseJson, row.risk_summary_json, {}),
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function assignmentDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_requirement_id: row.service_requirement_id,
    requirement_code: row.requirement_code || null,
    requirement_title: row.requirement_title || null,
    service_client_name: row.service_client_name || null,
    requisition_id: row.requisition_id,
    requisition_code: row.requisition_code || null,
    primary_recruiter_id: row.primary_recruiter_id,
    primary_recruiter_name: row.primary_recruiter_name || null,
    sourcer_id: row.sourcer_id,
    sourcer_name: row.sourcer_name || null,
    secondary_recruiter_id: row.secondary_recruiter_id,
    secondary_recruiter_name: row.secondary_recruiter_name || null,
    priority: row.priority,
    target_closure_date: row.target_closure_date,
    status: row.status,
    workload_snapshot: parseJsonValue(parseJson, row.workload_snapshot_json, {}),
    recommendation: parseJsonValue(parseJson, row.recommendation_json, {}),
    assigned_by: row.assigned_by,
    assigned_by_name: row.assigned_by_name || null,
    assigned_at: row.assigned_at,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function requirementEventDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_requirement_id: row.service_requirement_id,
    previous_status: row.previous_status,
    new_status: row.new_status,
    event_type: row.event_type,
    reason: row.reason || "",
    actor_user_id: row.actor_user_id,
    actor_name: row.actor_name || null,
    correlation_id: row.correlation_id || null,
    metadata: parseJsonValue(parseJson, row.metadata_json, {}),
    created_at: row.created_at
  };
}

function submissionDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_requirement_id: row.service_requirement_id,
    service_client_id: row.service_client_id,
    service_client_name: row.service_client_name || null,
    requirement_code: row.requirement_code || null,
    requirement_title: row.requirement_title || null,
    requisition_id: row.requisition_id || null,
    requisition_code: row.requisition_code || null,
    submission_code: row.submission_code,
    title: row.title,
    status: row.status,
    recruiter_comments: row.recruiter_comments || "",
    masking_policy: parseJsonValue(parseJson, row.masking_policy_json, {}),
    candidate_count: Number(row.candidate_count || 0),
    submitted_by: row.submitted_by,
    submitted_by_name: row.submitted_by_name || null,
    submitted_at: row.submitted_at,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function submissionCandidateDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_client_submission_id: row.service_client_submission_id,
    application_id: row.application_id,
    candidate_id: row.candidate_id,
    candidate_name: row.candidate_name || null,
    requisition_code: row.requisition_code || null,
    suitability_score: Number(row.suitability_score || 0),
    status: row.status,
    masked_profile: parseJsonValue(parseJson, row.profile_snapshot_json, {}),
    recruiter_comments: row.recruiter_comments || "",
    submitted_at: row.submitted_at,
    decision_at: row.decision_at,
    updated_at: row.updated_at
  };
}

function clientDecisionDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_client_submission_id: row.service_client_submission_id,
    service_submission_candidate_id: row.service_submission_candidate_id,
    application_id: row.application_id,
    candidate_id: row.candidate_id,
    candidate_name: row.candidate_name || null,
    decision: row.decision,
    reason: row.reason || "",
    comments: row.comments || "",
    decided_by: row.decided_by,
    decided_by_name: row.decided_by_name || null,
    decided_at: row.decided_at,
    metadata: parseJsonValue(parseJson, row.metadata_json, {}),
    created_at: row.created_at
  };
}

function placementDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_requirement_id: row.service_requirement_id,
    requirement_code: row.requirement_code || null,
    requirement_title: row.requirement_title || null,
    service_client_id: row.service_client_id,
    service_client_name: row.service_client_name || null,
    service_contract_id: row.service_contract_id,
    contract_code: row.contract_code || null,
    requisition_id: row.requisition_id,
    requisition_code: row.requisition_code || null,
    application_id: row.application_id,
    candidate_id: row.candidate_id,
    candidate_name: row.candidate_name || null,
    offer_id: row.offer_id,
    placement_code: row.placement_code,
    status: row.status,
    joined_on: row.joined_on,
    billable_amount: row.billable_amount,
    currency: row.currency,
    joining_notes: row.joining_notes || "",
    evidence: parseJsonValue(parseJson, row.evidence_json, {}),
    confirmed_by: row.confirmed_by,
    confirmed_by_name: row.confirmed_by_name || null,
    confirmed_at: row.confirmed_at,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function feeCalculationDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_placement_id: row.service_placement_id,
    service_contract_id: row.service_contract_id,
    fee_model: row.fee_model,
    fee_percentage: Number(row.fee_percentage || 0),
    billable_amount: row.billable_amount,
    fee_amount: row.fee_amount,
    currency: row.currency,
    status: row.status,
    calculation: parseJsonValue(parseJson, row.calculation_json, {}),
    calculated_by: row.calculated_by,
    calculated_by_name: row.calculated_by_name || null,
    calculated_at: row.calculated_at,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function billingInstructionDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_placement_id: row.service_placement_id,
    service_fee_calculation_id: row.service_fee_calculation_id,
    instruction_code: row.instruction_code,
    status: row.status,
    billing_amount: row.billing_amount,
    currency: row.currency,
    billing_contact_name: row.billing_contact_name,
    billing_contact_email: row.billing_contact_email,
    purchase_order_ref: row.purchase_order_ref || "",
    notes: row.notes || "",
    metadata: parseJsonValue(parseJson, row.metadata_json, {}),
    approved_by: row.approved_by,
    approved_by_name: row.approved_by_name || null,
    approved_at: row.approved_at,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function invoiceDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_billing_instruction_id: row.service_billing_instruction_id,
    service_placement_id: row.service_placement_id,
    invoice_number: row.invoice_number,
    status: row.status,
    invoice_date: row.invoice_date,
    due_date: row.due_date,
    subtotal_amount: row.subtotal_amount,
    tax_amount: row.tax_amount,
    total_amount: row.total_amount,
    amount_paid: row.amount_paid,
    balance_due: row.balance_due,
    currency: row.currency,
    metadata: parseJsonValue(parseJson, row.metadata_json, {}),
    issued_by: row.issued_by,
    issued_by_name: row.issued_by_name || null,
    issued_at: row.issued_at,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function invoiceLineDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_invoice_id: row.service_invoice_id,
    line_type: row.line_type,
    description: row.description,
    quantity: row.quantity,
    unit_amount: row.unit_amount,
    line_amount: row.line_amount,
    metadata: parseJsonValue(parseJson, row.metadata_json, {}),
    created_at: row.created_at
  };
}

function paymentDto(row) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    payment_reference: row.payment_reference,
    amount: row.amount,
    currency: row.currency,
    method: row.method,
    status: row.status,
    received_on: row.received_on,
    notes: row.notes || "",
    received_by: row.received_by,
    received_by_name: row.received_by_name || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function collectionActionDto(row, parseJson) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_invoice_id: row.service_invoice_id,
    action_type: row.action_type,
    status: row.status,
    due_date: row.due_date,
    notes: row.notes || "",
    metadata: parseJsonValue(parseJson, row.metadata_json, {}),
    created_by: row.created_by,
    created_by_name: row.created_by_name || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function decisionEventKey(decision) {
  return decision.toLowerCase().replace(/\s+/g, "_");
}

function decisionOutcome(decision) {
  const outcomes = {
    Shortlist: {
      candidate_status: "Shortlisted",
      application_stage: "Client Shortlist",
      application_status: "Client Shortlisted",
      task_title: "Schedule client interview",
      task_type: "Client shortlist follow-up"
    },
    Reject: {
      candidate_status: "Rejected",
      application_stage: null,
      application_status: "Client Rejected",
      task_title: "Record client rejection",
      task_type: "Client decision follow-up"
    },
    Hold: {
      candidate_status: "Hold",
      application_stage: null,
      application_status: "Client Hold",
      task_title: "Review held client submission",
      task_type: "Client decision follow-up"
    },
    "Request More Profiles": {
      candidate_status: "More Profiles Requested",
      application_stage: null,
      application_status: "Client requested more profiles",
      task_title: "Source additional profiles",
      task_type: "Client more profiles request"
    },
    "Request Clarification": {
      candidate_status: "Clarification Requested",
      application_stage: null,
      application_status: "Client clarification requested",
      task_title: "Respond to client clarification",
      task_type: "Client clarification request"
    },
    "Request Interview": {
      candidate_status: "Interview Requested",
      application_stage: "Interview",
      application_status: "Client Interview Requested",
      task_title: "Schedule client interview",
      task_type: "Client interview request"
    }
  };
  return outcomes[decision];
}

function maskedSubmissionProfile(row, requirement, parseJson) {
  const matchedSkills = parseJsonValue(parseJson, row.matched_skills_json, []);
  const missingSkills = parseJsonValue(parseJson, row.missing_skills_json, []);
  const candidateSkills = parseJsonValue(parseJson, row.skills_json, []);
  return {
    candidate_name: row.full_name,
    location: row.location,
    work_auth: row.work_auth,
    notice_period_days: row.notice_period_days,
    expected_ctc: row.expected_ctc,
    currency: row.candidate_currency || row.currency,
    source: row.candidate_source || row.source,
    score: Number(row.score || 0),
    matched_skills: matchedSkills,
    missing_skills: missingSkills,
    visible_skills: matchedSkills.length ? matchedSkills : candidateSkills.slice(0, 8),
    resume_available: Boolean(row.resume_blob_id),
    suitability_summary: `${row.full_name} is presented for ${requirement.title} with a ${Number(row.score || 0)}% application match and ${matchedSkills.length || candidateSkills.length} relevant skills available for client review.`,
    requirement: {
      id: requirement.id,
      code: requirement.requirement_code,
      title: requirement.title,
      location: requirement.location
    }
  };
}

function addDaysIso(days) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function addDaysFromDateIso(dateString, days) {
  const date = new Date(`${dateString.slice(0, 10)}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + Number(days || 0));
  return date.toISOString().slice(0, 10);
}

function dateStartIso(dateString) {
  if (!dateString) return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  return `${dateString.slice(0, 10)}T09:00:00.000Z`;
}

function dateEndIso(dateString) {
  const start = new Date(dateStartIso(dateString));
  start.setUTCHours(start.getUTCHours() + 1);
  return start.toISOString();
}

function nextCode(one, tenantIdValue, table, prefix) {
  const result = one(`SELECT COUNT(*) AS count FROM ${table} WHERE tenant_id = ?`, tenantIdValue);
  return `${prefix}-${String(Number(result?.count || 0) + 1).padStart(4, "0")}`;
}

function countRows(one, sql, ...params) {
  if (!one) return 0;
  return Number(one(sql, ...params)?.count || 0);
}

function dashboardPayload(flags, { one, tenantIdValue } = {}) {
  return {
    module: "recruitment-services",
    release_gate: "gate-5",
    summary: {
      active_clients: countRows(one, "SELECT COUNT(*) AS count FROM service_clients WHERE tenant_id = ? AND status = 'Active'", tenantIdValue),
      open_service_requirements: countRows(one, "SELECT COUNT(*) AS count FROM service_requirements WHERE tenant_id = ? AND status NOT IN ('Filled','Closed','Fulfilled','Cancelled')", tenantIdValue),
      active_service_assignments: countRows(one, "SELECT COUNT(*) AS count FROM service_recruiter_assignments WHERE tenant_id = ? AND status = 'Active'", tenantIdValue),
      unassigned_service_requirements: countRows(one, `
        SELECT COUNT(*) AS count
        FROM service_requirements sr
        LEFT JOIN service_recruiter_assignments sra
          ON sra.service_requirement_id = sr.id
          AND sra.tenant_id = sr.tenant_id
          AND sra.status = 'Active'
        WHERE sr.tenant_id = ?
          AND sr.status NOT IN ('Recruiter Assigned','Delivery','Filled','Billing Pending','Closed','Assigned','In Delivery','Fulfilled','Cancelled')
          AND sra.id IS NULL
      `, tenantIdValue),
      client_submissions: countRows(one, "SELECT COUNT(*) AS count FROM service_client_submissions WHERE tenant_id = ?", tenantIdValue),
      client_shortlists: countRows(one, "SELECT COUNT(*) AS count FROM service_submission_candidates WHERE tenant_id = ? AND status = 'Shortlisted'", tenantIdValue),
      placements_ready_for_billing: countRows(one, "SELECT COUNT(*) AS count FROM service_placements WHERE tenant_id = ? AND status = 'Billing Eligible'", tenantIdValue),
      open_service_invoices: countRows(one, "SELECT COUNT(*) AS count FROM service_invoices WHERE tenant_id = ? AND status NOT IN ('Paid','Cancelled','Written Off')", tenantIdValue),
      collections_overdue: countRows(one, "SELECT COUNT(*) AS count FROM service_collection_actions WHERE tenant_id = ? AND status IN ('Pending','Open') AND due_date IS NOT NULL AND due_date < date('now')", tenantIdValue),
      service_revenue_collected: Number(one ? one("SELECT COALESCE(SUM(amount), 0) AS total FROM service_payments WHERE tenant_id = ? AND status = 'Allocated'", tenantIdValue)?.total || 0 : 0)
    },
    boundaries: {
      internal_recruitment_preserved: true,
      duplicate_recruitment_engine_created: false,
      api_root: "/api/recruitment-services",
      frontend_root: "src/modules/recruitment-services",
      backend_root: "server/modules/recruitment-services"
    },
    bridges: [
      "requisitions",
      "candidates",
      "applications",
      "interviews",
      "preboarding",
      "offers"
    ],
    workstreams: serviceWorkstreams.map((item) => ({
      ...item,
      enabled: Boolean(flags[item.flag]),
      state: providerState(flags[item.flag])
    })),
    provider_states: [
      { provider: "Client portal", state: providerState(flags.SERVICES_CLIENT_PORTAL_ENABLED) },
      { provider: "Commercial ledger", state: providerState(flags.SERVICES_COMMERCIAL_ENABLED) },
      { provider: "Requirement intelligence", state: providerState(flags.SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED) },
      { provider: "Candidate engagement", state: providerState(flags.SERVICES_ENGAGEMENT_ENABLED) },
      { provider: "Finance and collections", state: providerState(flags.SERVICES_FINANCE_ENABLED || flags.SERVICES_COLLECTIONS_ENABLED) }
    ],
    foundation: {
      service_tables: ["service_clients", "service_contracts", "service_requirements", "service_recruiter_assignments", "service_requirement_events", "service_client_submissions", "service_submission_candidates", "service_client_decisions", "service_placements", "service_fee_calculations", "service_billing_instructions", "service_invoices", "service_invoice_lines", "service_payments", "service_payment_allocations", "service_collection_actions"],
      mutation_controls: ["tenant scope", "role scope", "feature flags", "audit log", "outbox event"],
      bridge_policy: "Service requirements may reference existing requisitions, but the internal recruitment engine remains the source of truth for delivery workflow. Placement finance references existing accepted offers and applications instead of duplicating candidate records."
    },
    empty_state: {
      title: "Recruitment Services is installed with placement-to-payment controls ready",
      description: "Gate 5 adds placement confirmation, fee calculation, billing instruction, invoice issuance, payment allocation, and collection status while preserving the existing internal recruitment workflow."
    }
  };
}

export function createRecruitmentServicesRouter({
  requireStaff,
  requireRole = () => (_req, _res, next) => next(),
  apiSuccess,
  apiError,
  all,
  one,
  insert,
  update,
  json = JSON.stringify,
  parseJson,
  nowIso = () => new Date().toISOString(),
  tenantId,
  actorId = () => null,
  audit = () => {},
  enqueue = () => {}
}) {
  const router = express.Router();

  function requireDataLayer(req, res, next) {
    if (all && one && insert && update && tenantId) return next();
    return res.status(503).json(apiError(
      req,
      "RECRUITMENT_SERVICES_DATA_LAYER_UNAVAILABLE",
      "Recruitment Services data layer is not configured for this runtime."
    ));
  }

  function requireWorkstream(flag, label) {
    return (req, res, next) => {
      const flags = recruitmentServicesFlagSnapshot();
      if (flags[flag]) return next();
      return res.status(403).json(apiError(
        req,
        "SERVICES_WORKSTREAM_DISABLED",
        `${label} is disabled by feature flag.`,
        { required_flag: flag, flags }
      ));
    };
  }

  function currentTenant(req) {
    return tenantId(req);
  }

  function getClientById(req, clientId) {
    return one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", clientId, currentTenant(req));
  }

  function addRequirementEvent(req, requirement, nextStatus, eventType, reason, metadata = {}) {
    const timestamp = nowIso();
    const previousRisk = parseJsonValue(parseJson, requirement.risk_summary_json, {});
    update("service_requirements", {
      status: nextStatus,
      risk_summary_json: json({
        ...previousRisk,
        last_service_action: {
          event_type: eventType,
          reason,
          actor_user_id: actorId(req),
          acted_at: timestamp,
          ...metadata
        }
      }),
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);

    const eventId = insert("service_requirement_events", {
      tenant_id: currentTenant(req),
      service_requirement_id: requirement.id,
      previous_status: requirement.status,
      new_status: nextStatus,
      event_type: eventType,
      reason,
      actor_user_id: actorId(req),
      correlation_id: req.correlationId || null,
      metadata_json: json(metadata),
      created_at: timestamp
    });

    const updatedRequirement = requirementDto(getRequirementById(req, requirement.id), parseJson);
    audit(req, "service_requirement", requirement.id, eventType, requirementDto(requirement, parseJson), updatedRequirement);
    audit(req, "service_requirement_event", eventId, "created", null, { event_id: eventId, event_type: eventType });
    enqueue("service_requirement", requirement.id, `service.requirement.${eventType}`, {
      requirement_id: requirement.id,
      status: nextStatus,
      reason,
      actor_user_id: actorId(req)
    });
    return updatedRequirement;
  }

  function getRequirementById(req, requirementId) {
    return one(`
      SELECT service_requirements.*,
        service_clients.name AS service_client_name,
        service_contracts.contract_code AS contract_code,
        requisitions.req_code AS requisition_code
      FROM service_requirements
      JOIN service_clients ON service_clients.id = service_requirements.service_client_id
      LEFT JOIN service_contracts ON service_contracts.id = service_requirements.service_contract_id
      LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
      WHERE service_requirements.id = ? AND service_requirements.tenant_id = ?
    `, requirementId, currentTenant(req));
  }

  function getAssignmentById(req, assignmentId) {
    return one(`
      SELECT service_recruiter_assignments.*,
        service_requirements.requirement_code,
        service_requirements.title AS requirement_title,
        service_clients.name AS service_client_name,
        requisitions.req_code AS requisition_code,
        primary_user.full_name AS primary_recruiter_name,
        sourcer_user.full_name AS sourcer_name,
        secondary_user.full_name AS secondary_recruiter_name,
        assigned_user.full_name AS assigned_by_name
      FROM service_recruiter_assignments
      JOIN service_requirements ON service_requirements.id = service_recruiter_assignments.service_requirement_id
      JOIN service_clients ON service_clients.id = service_requirements.service_client_id
      LEFT JOIN requisitions ON requisitions.id = service_recruiter_assignments.requisition_id
      JOIN users primary_user ON primary_user.id = service_recruiter_assignments.primary_recruiter_id
      LEFT JOIN users sourcer_user ON sourcer_user.id = service_recruiter_assignments.sourcer_id
      LEFT JOIN users secondary_user ON secondary_user.id = service_recruiter_assignments.secondary_recruiter_id
      LEFT JOIN users assigned_user ON assigned_user.id = service_recruiter_assignments.assigned_by
      WHERE service_recruiter_assignments.id = ? AND service_recruiter_assignments.tenant_id = ?
    `, assignmentId, currentTenant(req));
  }

  function getActiveAssignment(req, requirementId) {
    return one(
      "SELECT * FROM service_recruiter_assignments WHERE service_requirement_id = ? AND tenant_id = ? AND status = 'Active' ORDER BY id DESC LIMIT 1",
      requirementId,
      currentTenant(req)
    );
  }

  function getTenantUser(req, userId) {
    return one("SELECT * FROM users WHERE id = ? AND tenant_id = ? AND status = 'active'", userId, currentTenant(req));
  }

  function workloadSnapshot(req, recruiterId, requirement) {
    const tenantIdValue = currentTenant(req);
    const activeAssignments = countRows(
      one,
      "SELECT COUNT(*) AS count FROM service_recruiter_assignments WHERE tenant_id = ? AND primary_recruiter_id = ? AND status = 'Active'",
      tenantIdValue,
      recruiterId
    );
    const openTasks = countRows(
      one,
      "SELECT COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ? AND assigned_user_id = ? AND status NOT IN ('Completed','Done','Cancelled')",
      tenantIdValue,
      recruiterId
    );
    const linkedApplications = requirement?.requisition_id
      ? countRows(one, "SELECT COUNT(*) AS count FROM applications WHERE tenant_id = ? AND requisition_id = ?", tenantIdValue, requirement.requisition_id)
      : 0;
    return {
      active_service_assignments: activeAssignments,
      open_recruitment_tasks: openTasks,
      linked_requirement_applications: linkedApplications,
      target_start_date: requirement?.target_start_date || null,
      sla_risk: requirement?.priority === "Critical" || linkedApplications === 0 ? "elevated" : "normal",
      calculated_at: nowIso()
    };
  }

  function getSubmissionById(req, submissionId) {
    return one(`
      SELECT service_client_submissions.*,
        service_clients.name AS service_client_name,
        service_requirements.requirement_code,
        service_requirements.title AS requirement_title,
        service_requirements.requisition_id,
        requisitions.req_code AS requisition_code,
        users.full_name AS submitted_by_name,
        (
          SELECT COUNT(*)
          FROM service_submission_candidates
          WHERE service_submission_candidates.service_client_submission_id = service_client_submissions.id
            AND service_submission_candidates.tenant_id = service_client_submissions.tenant_id
        ) AS candidate_count
      FROM service_client_submissions
      JOIN service_clients ON service_clients.id = service_client_submissions.service_client_id
      JOIN service_requirements ON service_requirements.id = service_client_submissions.service_requirement_id
      LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
      LEFT JOIN users ON users.id = service_client_submissions.submitted_by
      WHERE service_client_submissions.id = ? AND service_client_submissions.tenant_id = ?
    `, submissionId, currentTenant(req));
  }

  function getSubmissionCandidates(req, submissionId) {
    return all(`
      SELECT service_submission_candidates.*,
        candidates.full_name AS candidate_name,
        requisitions.req_code AS requisition_code
      FROM service_submission_candidates
      JOIN candidates ON candidates.id = service_submission_candidates.candidate_id
      LEFT JOIN applications ON applications.id = service_submission_candidates.application_id
      LEFT JOIN requisitions ON requisitions.id = applications.requisition_id
      WHERE service_submission_candidates.tenant_id = ?
        AND service_submission_candidates.service_client_submission_id = ?
      ORDER BY service_submission_candidates.suitability_score DESC, service_submission_candidates.id DESC
    `, currentTenant(req), submissionId);
  }

  function getApplicationCandidateRows(req, requirement, applicationIds) {
    const placeholders = applicationIds.map(() => "?").join(", ");
    return all(`
      SELECT applications.*,
        candidates.full_name,
        candidates.location,
        candidates.work_auth,
        candidates.notice_period_days,
        candidates.expected_ctc,
        candidates.currency AS candidate_currency,
        candidates.skills_json,
        candidates.resume_blob_id,
        candidates.source AS candidate_source
      FROM applications
      JOIN candidates
        ON candidates.id = applications.candidate_id
        AND candidates.tenant_id = applications.tenant_id
      WHERE applications.tenant_id = ?
        AND applications.requisition_id = ?
        AND applications.id IN (${placeholders})
    `, currentTenant(req), requirement.requisition_id, ...applicationIds);
  }

  function getApplicationForPlacement(req, requirement, applicationId) {
    return one(`
      SELECT applications.*,
        candidates.full_name AS candidate_name,
        candidates.email_normalized,
        candidates.phone_normalized,
        offers.id AS offer_id,
        offers.status AS offer_status,
        offers.base_amount AS offer_amount,
        offers.currency AS offer_currency
      FROM applications
      JOIN candidates
        ON candidates.id = applications.candidate_id
        AND candidates.tenant_id = applications.tenant_id
      LEFT JOIN offers
        ON offers.application_id = applications.id
        AND offers.status IN ('Accepted','Signed','Signature Requested')
      WHERE applications.tenant_id = ?
        AND applications.requisition_id = ?
        AND applications.id = ?
      ORDER BY offers.id DESC
      LIMIT 1
    `, currentTenant(req), requirement.requisition_id, applicationId);
  }

  function getPlacementById(req, placementId) {
    return one(`
      SELECT service_placements.*,
        service_clients.name AS service_client_name,
        service_requirements.requirement_code,
        service_requirements.title AS requirement_title,
        service_contracts.contract_code,
        requisitions.req_code AS requisition_code,
        candidates.full_name AS candidate_name,
        users.full_name AS confirmed_by_name
      FROM service_placements
      JOIN service_clients ON service_clients.id = service_placements.service_client_id
      JOIN service_requirements ON service_requirements.id = service_placements.service_requirement_id
      LEFT JOIN service_contracts ON service_contracts.id = service_placements.service_contract_id
      JOIN requisitions ON requisitions.id = service_placements.requisition_id
      JOIN candidates ON candidates.id = service_placements.candidate_id
      LEFT JOIN users ON users.id = service_placements.confirmed_by
      WHERE service_placements.id = ? AND service_placements.tenant_id = ?
    `, placementId, currentTenant(req));
  }

  function getFeeCalculationByPlacement(req, placementId) {
    return one(`
      SELECT service_fee_calculations.*, users.full_name AS calculated_by_name
      FROM service_fee_calculations
      LEFT JOIN users ON users.id = service_fee_calculations.calculated_by
      WHERE service_fee_calculations.service_placement_id = ?
        AND service_fee_calculations.tenant_id = ?
    `, placementId, currentTenant(req));
  }

  function getBillingInstructionById(req, billingInstructionId) {
    return one(`
      SELECT service_billing_instructions.*, users.full_name AS approved_by_name
      FROM service_billing_instructions
      LEFT JOIN users ON users.id = service_billing_instructions.approved_by
      WHERE service_billing_instructions.id = ?
        AND service_billing_instructions.tenant_id = ?
    `, billingInstructionId, currentTenant(req));
  }

  function getInvoiceById(req, invoiceId) {
    return one(`
      SELECT service_invoices.*, users.full_name AS issued_by_name
      FROM service_invoices
      LEFT JOIN users ON users.id = service_invoices.issued_by
      WHERE service_invoices.id = ?
        AND service_invoices.tenant_id = ?
    `, invoiceId, currentTenant(req));
  }

  function getInvoiceLines(req, invoiceId) {
    return all(`
      SELECT *
      FROM service_invoice_lines
      WHERE tenant_id = ? AND service_invoice_id = ?
      ORDER BY id ASC
    `, currentTenant(req), invoiceId);
  }

  function getCollectionActions(req, invoiceId) {
    return all(`
      SELECT service_collection_actions.*, users.full_name AS created_by_name
      FROM service_collection_actions
      LEFT JOIN users ON users.id = service_collection_actions.created_by
      WHERE service_collection_actions.tenant_id = ?
        AND service_collection_actions.service_invoice_id = ?
      ORDER BY service_collection_actions.created_at DESC, service_collection_actions.id DESC
    `, currentTenant(req), invoiceId);
  }

  function getSubmissionCandidateForDecision(req, submissionId, applicationId = null) {
    const applicationClause = applicationId ? "AND service_submission_candidates.application_id = ?" : "";
    const params = applicationId
      ? [currentTenant(req), submissionId, applicationId]
      : [currentTenant(req), submissionId];
    return one(`
      SELECT service_submission_candidates.*,
        candidates.full_name AS candidate_name,
        applications.stage AS application_stage,
        applications.status AS application_status,
        applications.score AS application_score,
        applications.requisition_id AS requisition_id
      FROM service_submission_candidates
      JOIN candidates ON candidates.id = service_submission_candidates.candidate_id
      JOIN applications ON applications.id = service_submission_candidates.application_id
      WHERE service_submission_candidates.tenant_id = ?
        AND service_submission_candidates.service_client_submission_id = ?
        ${applicationClause}
      ORDER BY service_submission_candidates.suitability_score DESC, service_submission_candidates.id DESC
      LIMIT 1
    `, ...params);
  }

  function applyClientSubmissionDecision(req, submission, submittedCandidate, body) {
    const outcome = decisionOutcome(body.decision);
    const timestamp = nowIso();
    const eventKey = decisionEventKey(body.decision);
    const decisionId = insert("service_client_decisions", {
      tenant_id: currentTenant(req),
      service_client_submission_id: submission.id,
      service_submission_candidate_id: submittedCandidate.id,
      application_id: submittedCandidate.application_id,
      candidate_id: submittedCandidate.candidate_id,
      decision: body.decision,
      reason: body.reason,
      comments: body.comments || null,
      decided_by: actorId(req),
      decided_at: timestamp,
      metadata_json: json(body.metadata),
      created_at: timestamp
    });

    update("service_submission_candidates", {
      status: outcome.candidate_status,
      decision_at: timestamp,
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [submittedCandidate.id, currentTenant(req)]);
    update("service_client_submissions", {
      status: "Decision Received",
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [submission.id, currentTenant(req)]);
    update("applications", {
      stage: outcome.application_stage || submittedCandidate.application_stage,
      status: outcome.application_status,
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [submittedCandidate.application_id, currentTenant(req)]);
    insert("application_events", {
      application_id: submittedCandidate.application_id,
      event_type: `client_decision.${eventKey}`,
      from_stage: submittedCandidate.application_stage,
      to_stage: outcome.application_stage || submittedCandidate.application_stage,
      actor_user_id: actorId(req),
      notes: `${body.decision}: ${body.reason}`,
      created_at: timestamp
    });

    const taskId = insert("recruitment_tasks", {
      tenant_id: currentTenant(req),
      created_by: actorId(req),
      created_at: timestamp,
      updated_at: timestamp,
      title: `${outcome.task_title}: ${submittedCandidate.candidate_name}`,
      description: `${body.decision} decision for ${submission.requirement_code || "service requirement"}. ${body.comments || body.reason}`,
      task_type: outcome.task_type,
      priority: body.decision === "Shortlist" || body.decision === "Request Interview" ? "High" : "Medium",
      status: "Not started",
      assigned_user_id: submission.submitted_by || actorId(req),
      due_at: dateStartIso(todayIsoDate()),
      completed_at: null,
      related_entity_type: "service_client_submission",
      related_entity_id: submission.id,
      reminder_config_json: json({ channels: ["in_app"], before_hours: [24, 4] })
    });

    const decision = one(`
      SELECT service_client_decisions.*, candidates.full_name AS candidate_name, users.full_name AS decided_by_name
      FROM service_client_decisions
      JOIN candidates ON candidates.id = service_client_decisions.candidate_id
      LEFT JOIN users ON users.id = service_client_decisions.decided_by
      WHERE service_client_decisions.id = ? AND service_client_decisions.tenant_id = ?
    `, decisionId, currentTenant(req));
    const candidate = one("SELECT * FROM service_submission_candidates WHERE id = ? AND tenant_id = ?", submittedCandidate.id, currentTenant(req));
    const application = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", submittedCandidate.application_id, currentTenant(req));
    const decisionPayload = clientDecisionDto(decision, parseJson);
    audit(req, "service_client_decision", decisionId, "created", null, decisionPayload);
    audit(req, "application", submittedCandidate.application_id, "client_decision.applied", {
      stage: submittedCandidate.application_stage,
      status: submittedCandidate.application_status
    }, {
      stage: application.stage,
      status: application.status
    });
    enqueue("service_client_submission", submission.id, `service.client_decision.${eventKey}`, {
      submission_id: submission.id,
      decision_id: decisionId,
      application_id: submittedCandidate.application_id,
      candidate_id: submittedCandidate.candidate_id,
      decision: body.decision,
      task_id: taskId
    });
    return {
      decision: decisionPayload,
      candidate: submissionCandidateDto(candidate, parseJson),
      application: {
        id: application.id,
        candidate_id: application.candidate_id,
        requisition_id: application.requisition_id,
        stage: application.stage,
        status: application.status,
        score: application.score,
        updated_at: application.updated_at
      },
      task: { id: taskId, related_entity_type: "service_client_submission" },
      last_action: { entity: "service_client_decision", id: decisionId, action: "created" }
    };
  }

  function createBillingInstructionFromPlacement(req, placementId, rawBody = {}) {
    const body = billingInstructionCreateSchema.parse(rawBody || {});
    const tenantIdValue = currentTenant(req);
    const placement = getPlacementById(req, placementId);
    if (!placement) {
      return { error: apiError(req, "SERVICE_PLACEMENT_NOT_FOUND", "Service placement not found for billing instruction."), status: 404 };
    }
    const feeCalculation = getFeeCalculationByPlacement(req, placement.id);
    if (!feeCalculation) {
      return { error: apiError(req, "FEE_CALCULATION_REQUIRED", "A fee calculation is required before billing instruction."), status: 409 };
    }
    const existing = one("SELECT * FROM service_billing_instructions WHERE tenant_id = ? AND service_placement_id = ?", tenantIdValue, placement.id);
    if (existing) {
      return {
        error: apiError(req, "BILLING_INSTRUCTION_ALREADY_EXISTS", "This placement already has a billing instruction.", { billing_instruction_id: existing.id }),
        status: 409
      };
    }

    const timestamp = nowIso();
    const billingInstructionId = insert("service_billing_instructions", {
      tenant_id: tenantIdValue,
      service_placement_id: placement.id,
      service_fee_calculation_id: feeCalculation.id,
      instruction_code: nextCode(one, tenantIdValue, "service_billing_instructions", "SVC-BIL"),
      status: "Approved",
      billing_amount: feeCalculation.fee_amount,
      currency: feeCalculation.currency,
      billing_contact_name: body.billing_contact_name,
      billing_contact_email: body.billing_contact_email,
      purchase_order_ref: body.purchase_order_ref || null,
      notes: body.notes || null,
      metadata_json: json({
        placement_code: placement.placement_code,
        requirement_code: placement.requirement_code,
        ...body.metadata
      }),
      approved_by: actorId(req),
      approved_at: timestamp,
      created_at: timestamp,
      updated_at: timestamp
    });
    update("service_placements", {
      status: "Billing Initiated",
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [placement.id, tenantIdValue]);

    const updatedPlacement = getPlacementById(req, placement.id);
    const billingInstruction = getBillingInstructionById(req, billingInstructionId);
    const billingPayload = billingInstructionDto(billingInstruction, parseJson);
    audit(req, "service_billing_instruction", billingInstructionId, "created", null, billingPayload);
    audit(req, "service_placement", placement.id, "status.changed", placementDto(placement, parseJson), placementDto(updatedPlacement, parseJson));
    enqueue("service_billing_instruction", billingInstructionId, "service.billing_instruction.created", {
      billing_instruction_id: billingInstructionId,
      placement_id: placement.id,
      fee_calculation_id: feeCalculation.id
    });
    return {
      body: {
        billing_instruction: billingPayload,
        placement: placementDto(updatedPlacement, parseJson),
        fee_calculation: feeCalculationDto(feeCalculation, parseJson),
        last_action: { entity: "service_billing_instruction", id: billingInstructionId, action: "created" }
      },
      status: 201
    };
  }

  function createInvoiceFromBillingInstruction(req, billingInstructionId, rawBody = {}) {
    const body = invoiceCreateSchema.parse(rawBody || {});
    const tenantIdValue = currentTenant(req);
    const billingInstruction = getBillingInstructionById(req, billingInstructionId);
    if (!billingInstruction) {
      return { error: apiError(req, "BILLING_INSTRUCTION_NOT_FOUND", "Billing instruction not found for invoice."), status: 404 };
    }
    const existing = one("SELECT * FROM service_invoices WHERE tenant_id = ? AND service_billing_instruction_id = ?", tenantIdValue, billingInstruction.id);
    if (existing) {
      return { error: apiError(req, "SERVICE_INVOICE_ALREADY_EXISTS", "This billing instruction already has an invoice.", { invoice_id: existing.id }), status: 409 };
    }

    const placement = getPlacementById(req, billingInstruction.service_placement_id);
    const contract = placement?.service_contract_id
      ? one("SELECT * FROM service_contracts WHERE tenant_id = ? AND id = ?", tenantIdValue, placement.service_contract_id)
      : null;
    const invoiceDate = body.invoice_date.slice(0, 10);
    const dueDate = addDaysFromDateIso(invoiceDate, contract?.payment_terms_days || 30);
    const totalAmount = billingInstruction.billing_amount + body.tax_amount;
    const timestamp = nowIso();
    const invoiceNumber = nextCode(one, tenantIdValue, "service_invoices", "SVC-INV");
    const invoiceId = insert("service_invoices", {
      tenant_id: tenantIdValue,
      service_billing_instruction_id: billingInstruction.id,
      service_placement_id: billingInstruction.service_placement_id,
      invoice_number: invoiceNumber,
      status: "Issued",
      invoice_date: invoiceDate,
      due_date: dueDate,
      subtotal_amount: billingInstruction.billing_amount,
      tax_amount: body.tax_amount,
      total_amount: totalAmount,
      amount_paid: 0,
      balance_due: totalAmount,
      currency: billingInstruction.currency,
      metadata_json: json({
        billing_instruction_code: billingInstruction.instruction_code,
        placement_code: placement?.placement_code || null,
        payment_terms_days: contract?.payment_terms_days || 30,
        ...body.metadata
      }),
      issued_by: actorId(req),
      issued_at: timestamp,
      created_at: timestamp,
      updated_at: timestamp
    });
    insert("service_invoice_lines", {
      tenant_id: tenantIdValue,
      service_invoice_id: invoiceId,
      line_type: "placement_fee",
      description: `Recruitment service placement fee for ${placement?.candidate_name || "placed candidate"} - ${placement?.requirement_title || "service requirement"}`,
      quantity: 1,
      unit_amount: billingInstruction.billing_amount,
      line_amount: billingInstruction.billing_amount,
      metadata_json: json({
        placement_id: billingInstruction.service_placement_id,
        service_fee_calculation_id: billingInstruction.service_fee_calculation_id
      }),
      created_at: timestamp
    });
    update("service_billing_instructions", {
      status: "Converted to Invoice",
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [billingInstruction.id, tenantIdValue]);
    update("service_placements", {
      status: "Invoiced",
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [billingInstruction.service_placement_id, tenantIdValue]);
    const collectionActionId = insert("service_collection_actions", {
      tenant_id: tenantIdValue,
      service_invoice_id: invoiceId,
      action_type: "invoice_issued",
      status: "Pending",
      due_date: dueDate,
      notes: `Invoice issued with ${contract?.payment_terms_days || 30}-day payment terms.`,
      metadata_json: json({ invoice_number: invoiceNumber, balance_due: totalAmount }),
      created_by: actorId(req),
      created_at: timestamp,
      updated_at: timestamp
    });

    const invoice = getInvoiceById(req, invoiceId);
    const lines = getInvoiceLines(req, invoiceId);
    const invoicePayload = invoiceDto(invoice, parseJson);
    audit(req, "service_invoice", invoiceId, "issued", null, invoicePayload);
    audit(req, "service_collection_action", collectionActionId, "created", null, { invoice_id: invoiceId, action_type: "invoice_issued" });
    enqueue("service_invoice", invoiceId, "service.invoice.issued", {
      invoice_id: invoiceId,
      placement_id: billingInstruction.service_placement_id,
      billing_instruction_id: billingInstruction.id,
      total_amount: totalAmount,
      due_date: dueDate
    });
    return {
      body: {
        invoice: invoicePayload,
        lines: lines.map((row) => invoiceLineDto(row, parseJson)),
        billing_instruction: billingInstructionDto(getBillingInstructionById(req, billingInstruction.id), parseJson),
        placement: placementDto(getPlacementById(req, billingInstruction.service_placement_id), parseJson),
        collection_actions: getCollectionActions(req, invoiceId).map((row) => collectionActionDto(row, parseJson)),
        last_action: { entity: "service_invoice", id: invoiceId, action: "issued" }
      },
      status: 201
    };
  }

  function recordInvoicePayment(req, invoiceId, rawBody = {}) {
    const body = paymentCreateSchema.parse(rawBody || {});
    const tenantIdValue = currentTenant(req);
    const invoice = getInvoiceById(req, invoiceId);
    if (!invoice) {
      return { error: apiError(req, "SERVICE_INVOICE_NOT_FOUND", "Service invoice not found for payment allocation."), status: 404 };
    }
    if (invoice.status === "Paid" || Number(invoice.balance_due || 0) <= 0) {
      return { error: apiError(req, "SERVICE_INVOICE_ALREADY_PAID", "This invoice has already been paid."), status: 409 };
    }
    if (body.amount > Number(invoice.balance_due || 0)) {
      return { error: apiError(req, "PAYMENT_EXCEEDS_BALANCE", "Payment amount cannot exceed invoice balance.", { balance_due: invoice.balance_due }), status: 422 };
    }

    const timestamp = nowIso();
    const paymentId = insert("service_payments", {
      tenant_id: tenantIdValue,
      payment_reference: body.payment_reference,
      amount: body.amount,
      currency: invoice.currency,
      method: body.method,
      status: "Allocated",
      received_on: body.received_on.slice(0, 10),
      notes: body.notes || null,
      received_by: actorId(req),
      created_at: timestamp,
      updated_at: timestamp
    });
    const allocationId = insert("service_payment_allocations", {
      tenant_id: tenantIdValue,
      service_payment_id: paymentId,
      service_invoice_id: invoice.id,
      allocated_amount: body.amount,
      allocated_at: timestamp,
      allocated_by: actorId(req),
      created_at: timestamp
    });
    const nextAmountPaid = Number(invoice.amount_paid || 0) + body.amount;
    const nextBalanceDue = Number(invoice.total_amount || 0) - nextAmountPaid;
    const nextStatus = nextBalanceDue <= 0 ? "Paid" : "Partially Paid";
    update("service_invoices", {
      status: nextStatus,
      amount_paid: nextAmountPaid,
      balance_due: nextBalanceDue,
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [invoice.id, tenantIdValue]);
    update("service_placements", {
      status: nextStatus === "Paid" ? "Paid" : "Payment Pending",
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [invoice.service_placement_id, tenantIdValue]);
    const actionId = insert("service_collection_actions", {
      tenant_id: tenantIdValue,
      service_invoice_id: invoice.id,
      action_type: "payment_allocated",
      status: nextStatus === "Paid" ? "Closed" : "Open",
      due_date: nextStatus === "Paid" ? null : invoice.due_date,
      notes: `${body.amount} ${invoice.currency} allocated from ${body.payment_reference}.`,
      metadata_json: json({ payment_id: paymentId, allocation_id: allocationId, balance_due: nextBalanceDue }),
      created_by: actorId(req),
      created_at: timestamp,
      updated_at: timestamp
    });

    const updatedInvoice = getInvoiceById(req, invoice.id);
    const payment = one(`
      SELECT service_payments.*, users.full_name AS received_by_name
      FROM service_payments
      LEFT JOIN users ON users.id = service_payments.received_by
      WHERE service_payments.id = ? AND service_payments.tenant_id = ?
    `, paymentId, tenantIdValue);
    const invoicePayload = invoiceDto(updatedInvoice, parseJson);
    const paymentPayload = paymentDto(payment);
    audit(req, "service_payment", paymentId, "allocated", null, paymentPayload);
    audit(req, "service_invoice", invoice.id, "payment.applied", invoiceDto(invoice, parseJson), invoicePayload);
    audit(req, "service_collection_action", actionId, "created", null, { invoice_id: invoice.id, action_type: "payment_allocated" });
    enqueue("service_payment", paymentId, "service.payment.allocated", {
      payment_id: paymentId,
      invoice_id: invoice.id,
      allocation_id: allocationId,
      amount: body.amount,
      balance_due: nextBalanceDue,
      invoice_status: nextStatus
    });
    return {
      body: {
        payment: paymentPayload,
        allocation: { id: allocationId, service_payment_id: paymentId, service_invoice_id: invoice.id, allocated_amount: body.amount },
        invoice: invoicePayload,
        placement: placementDto(getPlacementById(req, invoice.service_placement_id), parseJson),
        collection_actions: getCollectionActions(req, invoice.id).map((row) => collectionActionDto(row, parseJson)),
        last_action: { entity: "service_payment", id: paymentId, action: "allocated" }
      },
      status: 201
    };
  }

  router.get("/status", requireStaff, (req, res) => {
    const flags = recruitmentServicesFlagSnapshot();
    res.json(apiSuccess(req, {
      module: "recruitment-services",
      enabled: recruitmentServicesEnabled(),
      release_gate: "gate-5",
      api_root: "/api/recruitment-services",
      flags,
      state: recruitmentServicesEnabled() ? "enabled" : "disabled"
    }));
  });

  router.use(requireStaff);
  router.use((req, res, next) => {
    if (recruitmentServicesEnabled()) return next();
    return res.status(403).json(apiError(
      req,
      "RECRUITMENT_SERVICES_DISABLED",
      "Recruitment Services is disabled by feature flag.",
      {
        flags: recruitmentServicesFlagSnapshot(),
        required_flag: "RECRUITMENT_SERVICES_ENABLED"
      }
    ));
  });

  router.get("/dashboard", (req, res) => {
    const tenantIdValue = tenantId ? currentTenant(req) : null;
    res.json(apiSuccess(req, dashboardPayload(recruitmentServicesFlagSnapshot(), { one, tenantIdValue })));
  });

  router.get("/overview", (req, res) => {
    const tenantIdValue = tenantId ? currentTenant(req) : null;
    res.json(apiSuccess(req, dashboardPayload(recruitmentServicesFlagSnapshot(), { one, tenantIdValue })));
  });

  router.get("/clients", requireDataLayer, requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"), (req, res) => {
    const rows = all("SELECT * FROM service_clients WHERE tenant_id = ? ORDER BY updated_at DESC, id DESC", currentTenant(req));
    res.json(apiSuccess(req, { clients: rows.map((row) => clientDto(row, parseJson)) }));
  });

  router.get("/clients/:id", requireDataLayer, requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"), (req, res) => {
    const row = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", req.params.id, currentTenant(req));
    if (!row) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
    res.json(apiSuccess(req, { client: clientDto(row, parseJson) }));
  });

  router.post("/clients",
    requireDataLayer,
    requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"),
    requireRole("Admin", "TA Lead"),
    (req, res) => {
      const body = clientCreateSchema.parse(req.body || {});
      const tenantIdValue = currentTenant(req);
      const timestamp = nowIso();
      const metadata = decorateClientMetadata(body.metadata, body.client_type);
      const clientId = insert("service_clients", {
        tenant_id: tenantIdValue,
        client_code: body.client_code || nextCode(one, tenantIdValue, "service_clients", "SVC-CLI"),
        name: body.name,
        industry: body.industry,
        region: body.region,
        client_type: body.client_type,
        primary_contact_name: body.primary_contact.name || null,
        primary_contact_email: body.primary_contact.email || null,
        primary_contact_phone: body.primary_contact.phone || null,
        status: body.status,
        notes: body.notes || null,
        metadata_json: json(metadata),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp
      });
      const row = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", clientId, tenantIdValue);
      const dto = clientDto(row, parseJson);
      audit(req, "service_client", clientId, "created", null, dto);
      enqueue("service_client", clientId, "service.client.created", { client_id: clientId, client_code: dto.client_code, client_type: dto.client_type, created_by: actorId(req) });
      res.status(201).json(apiSuccess(req, { client: dto, last_action: { entity: "service_client", id: clientId, action: "created" } }));
    }
  );

  router.patch("/clients/:id",
    requireDataLayer,
    requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"),
    requireRole("Admin", "TA Lead"),
    (req, res) => {
      const existing = getClientById(req, req.params.id);
      if (!existing) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
      const body = clientPatchSchema.parse(req.body || {});
      const currentMetadata = parseJsonValue(parseJson, existing.metadata_json, {});
      const metadata = decorateClientMetadata({ ...currentMetadata, ...(body.metadata || {}) }, body.client_type || currentMetadata.client_type);
      const nextPrimaryContact = { ...parseJsonValue(parseJson, json({
        name: existing.primary_contact_name || "",
        email: existing.primary_contact_email || "",
        phone: existing.primary_contact_phone || ""
      }), {}), ...(body.primary_contact || {}) };
      const patch = {
        client_code: body.client_code ?? existing.client_code,
        name: body.name ?? existing.name,
        industry: body.industry ?? existing.industry,
        region: body.region ?? existing.region,
        client_type: body.client_type ?? existing.client_type ?? currentMetadata.client_type ?? "Corporate Client",
        primary_contact_name: nextPrimaryContact.name || null,
        primary_contact_email: nextPrimaryContact.email || null,
        primary_contact_phone: nextPrimaryContact.phone || null,
        status: body.status ?? existing.status,
        notes: body.notes ?? existing.notes,
        metadata_json: json(metadata),
        updated_at: nowIso()
      };
      update("service_clients", patch, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
      const dto = clientDto(getClientById(req, existing.id), parseJson);
      audit(req, "service_client", existing.id, "updated", clientDto(existing, parseJson), dto);
      enqueue("service_client", existing.id, "service.client.updated", { client_id: existing.id, client_type: dto.client_type });
      res.json(apiSuccess(req, { client: dto, last_action: { entity: "service_client", id: existing.id, action: "updated" } }));
    }
  );

  router.post("/clients/:id/verify",
    requireDataLayer,
    requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"),
    requireRole("Admin", "TA Lead"),
    (req, res) => {
      const existing = getClientById(req, req.params.id);
      if (!existing) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
      const body = actionNoteSchema.parse(req.body || {});
      const metadata = decorateClientMetadata({
        ...parseJsonValue(parseJson, existing.metadata_json, {}),
        verification: { status: "Verified", reason: body.reason, notes: body.notes, verified_by: actorId(req), verified_at: nowIso(), ...body.metadata }
      });
      update("service_clients", { status: "Active", metadata_json: json(metadata), updated_at: nowIso() }, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
      const dto = clientDto(getClientById(req, existing.id), parseJson);
      audit(req, "service_client", existing.id, "verified", clientDto(existing, parseJson), dto);
      enqueue("service_client", existing.id, "service.client.verified", { client_id: existing.id, client_type: dto.client_type });
      res.json(apiSuccess(req, { client: dto, last_action: { entity: "service_client", id: existing.id, action: "verified" } }));
    }
  );

  for (const [action, status, eventType] of [
    ["approve", "Active", "approved"],
    ["reject", "Closed", "rejected"],
    ["suspend", "Paused", "suspended"]
  ]) {
    router.post(`/clients/:id/${action}`,
      requireDataLayer,
      requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"),
      requireRole("Admin", "TA Lead"),
      (req, res) => {
        const existing = getClientById(req, req.params.id);
        if (!existing) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
        const body = actionNoteSchema.parse(req.body || {});
        const currentMetadata = parseJsonValue(parseJson, existing.metadata_json, {});
        const metadata = decorateClientMetadata({
          ...currentMetadata,
          last_client_action: { action, reason: body.reason, notes: body.notes, actor_user_id: actorId(req), acted_at: nowIso(), ...body.metadata }
        }, currentMetadata.client_type);
        update("service_clients", { status, metadata_json: json(metadata), updated_at: nowIso() }, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
        const dto = clientDto(getClientById(req, existing.id), parseJson);
        audit(req, "service_client", existing.id, eventType, clientDto(existing, parseJson), dto);
        enqueue("service_client", existing.id, `service.client.${eventType}`, { client_id: existing.id, status, actor_user_id: actorId(req) });
        res.json(apiSuccess(req, { client: dto, last_action: { entity: "service_client", id: existing.id, action: eventType } }));
      }
    );
  }

  router.get("/contracts", requireDataLayer, requireWorkstream("SERVICES_COMMERCIAL_ENABLED", "Commercial controls"), (req, res) => {
    const rows = all(`
      SELECT service_contracts.*, service_clients.name AS client_name
      FROM service_contracts
      JOIN service_clients ON service_clients.id = service_contracts.service_client_id
      WHERE service_contracts.tenant_id = ?
      ORDER BY service_contracts.updated_at DESC, service_contracts.id DESC
    `, currentTenant(req));
    res.json(apiSuccess(req, { contracts: rows.map((row) => contractDto(row, parseJson)) }));
  });

  router.get("/contracts/:id", requireDataLayer, requireWorkstream("SERVICES_COMMERCIAL_ENABLED", "Commercial controls"), (req, res) => {
    const row = one(`
      SELECT service_contracts.*, service_clients.name AS client_name
      FROM service_contracts
      JOIN service_clients ON service_clients.id = service_contracts.service_client_id
      WHERE service_contracts.id = ? AND service_contracts.tenant_id = ?
    `, req.params.id, currentTenant(req));
    if (!row) return res.status(404).json(apiError(req, "SERVICE_CONTRACT_NOT_FOUND", "Service contract not found."));
    res.json(apiSuccess(req, { contract: contractDto(row, parseJson) }));
  });

  router.post("/contracts",
    requireDataLayer,
    requireWorkstream("SERVICES_COMMERCIAL_ENABLED", "Commercial controls"),
    requireRole("Admin", "TA Lead", "Finance"),
    (req, res) => {
      const body = contractCreateSchema.parse(req.body || {});
      const tenantIdValue = currentTenant(req);
      const client = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", body.service_client_id, tenantIdValue);
      if (!client) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found for contract."));
      const timestamp = nowIso();
      const contractId = insert("service_contracts", {
        tenant_id: tenantIdValue,
        service_client_id: body.service_client_id,
        contract_code: body.contract_code || nextCode(one, tenantIdValue, "service_contracts", "SVC-CON"),
        fee_model: body.fee_model,
        fee_percentage: body.fee_percentage,
        currency: body.currency.toUpperCase(),
        replacement_days: body.replacement_days,
        payment_terms_days: body.payment_terms_days,
        start_date: body.start_date || todayIsoDate(),
        end_date: body.end_date || null,
        status: body.status,
        rate_card_json: json(body.rate_card),
        terms_json: json(body.terms),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp
      });
      const row = one(`
        SELECT service_contracts.*, service_clients.name AS client_name
        FROM service_contracts
        JOIN service_clients ON service_clients.id = service_contracts.service_client_id
        WHERE service_contracts.id = ? AND service_contracts.tenant_id = ?
      `, contractId, tenantIdValue);
      const dto = contractDto(row, parseJson);
      audit(req, "service_contract", contractId, "created", null, dto);
      enqueue("service_contract", contractId, "service.contract.created", { contract_id: contractId, client_id: body.service_client_id, created_by: actorId(req) });
      res.status(201).json(apiSuccess(req, { contract: dto, last_action: { entity: "service_contract", id: contractId, action: "created" } }));
    }
  );

  router.get("/requirements", requireDataLayer, requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"), (req, res) => {
    const rows = all(`
      SELECT service_requirements.*,
        service_clients.name AS service_client_name,
        service_contracts.contract_code AS contract_code,
        requisitions.req_code AS requisition_code
      FROM service_requirements
      JOIN service_clients ON service_clients.id = service_requirements.service_client_id
      LEFT JOIN service_contracts ON service_contracts.id = service_requirements.service_contract_id
      LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
      WHERE service_requirements.tenant_id = ?
      ORDER BY service_requirements.updated_at DESC, service_requirements.id DESC
    `, currentTenant(req));
    res.json(apiSuccess(req, { requirements: rows.map((row) => requirementDto(row, parseJson)) }));
  });

  router.get("/requirements/:id", requireDataLayer, requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"), (req, res) => {
    const row = one(`
      SELECT service_requirements.*,
        service_clients.name AS service_client_name,
        service_contracts.contract_code AS contract_code,
        requisitions.req_code AS requisition_code
      FROM service_requirements
      JOIN service_clients ON service_clients.id = service_requirements.service_client_id
      LEFT JOIN service_contracts ON service_contracts.id = service_requirements.service_contract_id
      LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
      WHERE service_requirements.id = ? AND service_requirements.tenant_id = ?
    `, req.params.id, currentTenant(req));
    if (!row) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
    res.json(apiSuccess(req, { requirement: requirementDto(row, parseJson) }));
  });

  router.patch("/requirements/:id",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const existing = getRequirementById(req, req.params.id);
      if (!existing) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const body = requirementPatchSchema.parse(req.body || {});
      if (body.service_contract_id) {
        const contract = one("SELECT * FROM service_contracts WHERE id = ? AND tenant_id = ? AND service_client_id = ?", body.service_contract_id, currentTenant(req), existing.service_client_id);
        if (!contract) return res.status(404).json(apiError(req, "SERVICE_CONTRACT_NOT_FOUND", "Service contract not found for requirement."));
      }
      if (body.requisition_id) {
        const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", body.requisition_id, currentTenant(req));
        if (!requisition) return res.status(404).json(apiError(req, "REQUISITION_NOT_FOUND", "Linked requisition not found."));
      }
      const fulfillment = { ...parseJsonValue(parseJson, existing.fulfillment_strategy_json, {}), ...(body.fulfillment_strategy || {}) };
      const risk = { ...parseJsonValue(parseJson, existing.risk_summary_json, {}), ...(body.risk_summary || {}) };
      update("service_requirements", {
        service_contract_id: body.service_contract_id !== undefined ? body.service_contract_id : existing.service_contract_id,
        requisition_id: body.requisition_id !== undefined ? body.requisition_id : existing.requisition_id,
        requirement_code: body.requirement_code ?? existing.requirement_code,
        title: body.title ?? existing.title,
        department: body.department ?? existing.department,
        location: body.location ?? existing.location,
        headcount: body.headcount ?? existing.headcount,
        priority: body.priority ?? existing.priority,
        status: body.status ?? existing.status,
        required_skills_json: json(body.required_skills || parseJsonValue(parseJson, existing.required_skills_json, [])),
        experience_level: body.experience_level ?? existing.experience_level,
        work_mode: body.work_mode ?? existing.work_mode,
        budget_min: body.budget_min !== undefined ? body.budget_min : existing.budget_min,
        budget_max: body.budget_max !== undefined ? body.budget_max : existing.budget_max,
        currency: (body.currency || existing.currency || "AED").toUpperCase(),
        target_start_date: body.target_start_date !== undefined ? body.target_start_date : existing.target_start_date,
        fulfillment_strategy_json: json(fulfillment),
        risk_summary_json: json(risk),
        updated_at: nowIso()
      }, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
      const dto = requirementDto(getRequirementById(req, existing.id), parseJson);
      audit(req, "service_requirement", existing.id, "updated", requirementDto(existing, parseJson), dto);
      enqueue("service_requirement", existing.id, "service.requirement.updated", { requirement_id: existing.id, status: dto.status });
      res.json(apiSuccess(req, { requirement: dto, last_action: { entity: "service_requirement", id: existing.id, action: "updated" } }));
    }
  );

  router.post("/requirements/:id/submit",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const body = actionNoteSchema.parse(req.body || {});
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const updatedRequirement = addRequirementEvent(req, requirement, "Submitted", "submitted", body.reason || "Client requirement submitted for sales review.", body.metadata);
      res.json(apiSuccess(req, { requirement: updatedRequirement, last_action: { entity: "service_requirement", id: requirement.id, action: "submitted" } }));
    }
  );

  router.post("/requirements/:id/sales-approve",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const body = actionNoteSchema.parse(req.body || {});
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const updatedRequirement = addRequirementEvent(req, requirement, "Approved for Recruitment", "sales_approved", body.reason || "Sales and commercial readiness approved.", body.metadata);
      res.json(apiSuccess(req, { requirement: updatedRequirement, last_action: { entity: "service_requirement", id: requirement.id, action: "sales_approved" } }));
    }
  );

  router.post("/requirements/:id/clarification",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const body = actionNoteSchema.parse(req.body || {});
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const updatedRequirement = addRequirementEvent(req, requirement, "Clarification Required", "clarification_requested", body.reason || "Clarification requested before delivery assignment.", body.metadata);
      res.json(apiSuccess(req, { requirement: updatedRequirement, last_action: { entity: "service_requirement", id: requirement.id, action: "clarification_requested" } }));
    }
  );

  router.post("/requirements/:id/analyze",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const body = actionNoteSchema.parse(req.body || {});
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const client = getClientById(req, requirement.service_client_id);
      const clientMeta = parseJsonValue(parseJson, client?.metadata_json, {});
      const skills = parseJsonValue(parseJson, requirement.required_skills_json, []);
      const analysis = {
        client_type: normalizeClientType(clientMeta.client_type),
        workflow_model: clientMeta.workflow_model || clientWorkflowBlueprint(clientMeta.client_type).workflow_model,
        skill_count: skills.length,
        sourcing_feasibility: skills.length >= 3 ? "strong" : "needs-more-signal",
        duplicate_demand_risk: requirement.requisition_id ? "controlled-by-linked-requisition" : "review-before-sourcing",
        recommended_next_step: requirement.requisition_id ? "Assign recruiter and start delivery." : "Link or create a requisition before assignment.",
        analyzed_by: actorId(req),
        analyzed_at: nowIso()
      };
      const previousRisk = parseJsonValue(parseJson, requirement.risk_summary_json, {});
      update("service_requirements", {
        status: requirement.status === "Draft" ? "Sales Review" : requirement.status,
        risk_summary_json: json({ ...previousRisk, requirement_analysis: { ...analysis, reason: body.reason, notes: body.notes, ...body.metadata } }),
        updated_at: nowIso()
      }, "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);
      const updatedRequirement = requirementDto(getRequirementById(req, requirement.id), parseJson);
      audit(req, "service_requirement", requirement.id, "analyzed", requirementDto(requirement, parseJson), updatedRequirement);
      enqueue("service_requirement", requirement.id, "service.requirement.analyzed", { requirement_id: requirement.id, ...analysis });
      res.json(apiSuccess(req, { requirement: updatedRequirement, analysis, last_action: { entity: "service_requirement", id: requirement.id, action: "analyzed" } }));
    }
  );

  router.post("/requirements/:id/review",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const body = requirementReviewSchema.parse(req.body || {});
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));

      const nextStatus = body.decision === "Approve"
        ? "Approved for Recruitment"
        : body.decision === "Reject"
          ? "On Hold"
          : "Clarification Required";
      const timestamp = nowIso();
      const previousRisk = parseJsonValue(parseJson, requirement.risk_summary_json, {});
      const review = {
        decision: body.decision,
        reason: body.reason,
        notes: body.notes,
        reviewed_by: actorId(req),
        reviewed_at: timestamp,
        ...body.metadata
      };

      update("service_requirements", {
        status: nextStatus,
        risk_summary_json: json({
          ...previousRisk,
          sales_review: review
        }),
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);

      const eventId = insert("service_requirement_events", {
        tenant_id: currentTenant(req),
        service_requirement_id: requirement.id,
        previous_status: requirement.status,
        new_status: nextStatus,
        event_type: `sales_review.${body.decision.toLowerCase().replace(/\s+/g, "_")}`,
        reason: body.reason,
        actor_user_id: actorId(req),
        correlation_id: req.correlationId || null,
        metadata_json: json(review),
        created_at: timestamp
      });

      const updatedRequirement = requirementDto(getRequirementById(req, requirement.id), parseJson);
      audit(req, "service_requirement", requirement.id, "sales_review.completed", requirementDto(requirement, parseJson), updatedRequirement);
      audit(req, "service_requirement_event", eventId, "created", null, { event_id: eventId, decision: body.decision, new_status: nextStatus });
      enqueue("service_requirement", requirement.id, "service.requirement.sales_review", {
        requirement_id: requirement.id,
        decision: body.decision,
        status: nextStatus,
        reviewed_by: actorId(req)
      });

      res.json(apiSuccess(req, {
        requirement: updatedRequirement,
        review,
        last_action: { entity: "service_requirement", id: requirement.id, action: "sales_review.completed" }
      }));
    }
  );

  router.post("/requirements",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const body = requirementCreateSchema.parse(req.body || {});
      const tenantIdValue = currentTenant(req);
      const client = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", body.service_client_id, tenantIdValue);
      if (!client) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found for requirement."));
      if (body.service_contract_id) {
        const contract = one("SELECT * FROM service_contracts WHERE id = ? AND tenant_id = ? AND service_client_id = ?", body.service_contract_id, tenantIdValue, body.service_client_id);
        if (!contract) return res.status(404).json(apiError(req, "SERVICE_CONTRACT_NOT_FOUND", "Service contract not found for requirement."));
      }
      if (body.requisition_id) {
        const requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", body.requisition_id, tenantIdValue);
        if (!requisition) return res.status(404).json(apiError(req, "REQUISITION_NOT_FOUND", "Linked requisition not found."));
      }
      const timestamp = nowIso();
      const requirementId = insert("service_requirements", {
        tenant_id: tenantIdValue,
        service_client_id: body.service_client_id,
        service_contract_id: body.service_contract_id || null,
        requisition_id: body.requisition_id || null,
        requirement_code: body.requirement_code || nextCode(one, tenantIdValue, "service_requirements", "SVC-REQ"),
        title: body.title,
        department: body.department,
        location: body.location,
        headcount: body.headcount,
        priority: body.priority,
        status: body.status,
        required_skills_json: json(body.required_skills),
        experience_level: body.experience_level,
        work_mode: body.work_mode,
        budget_min: body.budget_min,
        budget_max: body.budget_max,
        currency: body.currency.toUpperCase(),
        target_start_date: body.target_start_date || null,
        fulfillment_strategy_json: json(body.fulfillment_strategy),
        risk_summary_json: json(body.risk_summary),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp
      });
      const row = one(`
        SELECT service_requirements.*,
          service_clients.name AS service_client_name,
          service_contracts.contract_code AS contract_code,
          requisitions.req_code AS requisition_code
        FROM service_requirements
        JOIN service_clients ON service_clients.id = service_requirements.service_client_id
        LEFT JOIN service_contracts ON service_contracts.id = service_requirements.service_contract_id
        LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
        WHERE service_requirements.id = ? AND service_requirements.tenant_id = ?
      `, requirementId, tenantIdValue);
      const dto = requirementDto(row, parseJson);
      audit(req, "service_requirement", requirementId, "created", null, dto);
      enqueue("service_requirement", requirementId, "service.requirement.created", {
        requirement_id: requirementId,
        client_id: body.service_client_id,
        requisition_id: body.requisition_id || null,
        created_by: actorId(req)
      });
      res.status(201).json(apiSuccess(req, { requirement: dto, last_action: { entity: "service_requirement", id: requirementId, action: "created" } }));
    }
  );

  router.get("/assignments/queue",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const rows = all(`
        SELECT service_requirements.*,
          service_clients.name AS service_client_name,
          service_contracts.contract_code AS contract_code,
          requisitions.req_code AS requisition_code
        FROM service_requirements
        JOIN service_clients ON service_clients.id = service_requirements.service_client_id
        LEFT JOIN service_contracts ON service_contracts.id = service_requirements.service_contract_id
        LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
        LEFT JOIN service_recruiter_assignments active_assignment
          ON active_assignment.service_requirement_id = service_requirements.id
          AND active_assignment.tenant_id = service_requirements.tenant_id
          AND active_assignment.status = 'Active'
        WHERE service_requirements.tenant_id = ?
          AND service_requirements.status NOT IN ('Recruiter Assigned','Delivery','Filled','Billing Pending','Closed','Assigned','In Delivery','Fulfilled','Cancelled')
          AND active_assignment.id IS NULL
        ORDER BY service_requirements.priority DESC, service_requirements.target_start_date ASC, service_requirements.updated_at DESC
      `, currentTenant(req));
      res.json(apiSuccess(req, {
        requirements: rows.map((row) => requirementDto(row, parseJson)),
        queue_policy: "Only approved service requirements with an existing requisition link should be assigned into delivery."
      }));
    }
  );

  router.get("/assignments",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const status = req.query.status || "Active";
      const rows = all(`
        SELECT service_recruiter_assignments.*,
          service_requirements.requirement_code,
          service_requirements.title AS requirement_title,
          service_clients.name AS service_client_name,
          requisitions.req_code AS requisition_code,
          primary_user.full_name AS primary_recruiter_name,
          sourcer_user.full_name AS sourcer_name,
          secondary_user.full_name AS secondary_recruiter_name,
          assigned_user.full_name AS assigned_by_name
        FROM service_recruiter_assignments
        JOIN service_requirements ON service_requirements.id = service_recruiter_assignments.service_requirement_id
        JOIN service_clients ON service_clients.id = service_requirements.service_client_id
        LEFT JOIN requisitions ON requisitions.id = service_recruiter_assignments.requisition_id
        JOIN users primary_user ON primary_user.id = service_recruiter_assignments.primary_recruiter_id
        LEFT JOIN users sourcer_user ON sourcer_user.id = service_recruiter_assignments.sourcer_id
        LEFT JOIN users secondary_user ON secondary_user.id = service_recruiter_assignments.secondary_recruiter_id
        LEFT JOIN users assigned_user ON assigned_user.id = service_recruiter_assignments.assigned_by
        WHERE service_recruiter_assignments.tenant_id = ?
          AND (? = 'All' OR service_recruiter_assignments.status = ?)
        ORDER BY service_recruiter_assignments.updated_at DESC, service_recruiter_assignments.id DESC
      `, currentTenant(req), status, status);
      res.json(apiSuccess(req, { assignments: rows.map((row) => assignmentDto(row, parseJson)) }));
    }
  );

  router.patch("/assignments/:id",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const body = assignmentPatchSchema.parse(req.body || {});
      const assignment = getAssignmentById(req, req.params.id);
      if (!assignment) return res.status(404).json(apiError(req, "SERVICE_ASSIGNMENT_NOT_FOUND", "Service assignment not found."));

      if (body.primary_recruiter_id && !getTenantUser(req, body.primary_recruiter_id)) {
        return res.status(404).json(apiError(req, "PRIMARY_RECRUITER_NOT_FOUND", "Primary recruiter is not an active tenant user."));
      }
      if (body.sourcer_id && !getTenantUser(req, body.sourcer_id)) {
        return res.status(404).json(apiError(req, "SOURCER_NOT_FOUND", "Sourcer is not an active tenant user."));
      }
      if (body.secondary_recruiter_id && !getTenantUser(req, body.secondary_recruiter_id)) {
        return res.status(404).json(apiError(req, "SECONDARY_RECRUITER_NOT_FOUND", "Secondary recruiter is not an active tenant user."));
      }

      const timestamp = nowIso();
      const previous = assignmentDto(assignment, parseJson);
      const recommendation = {
        ...(parseJson(assignment.recommendation_json, {}) || {}),
        ...(body.recommendation || {}),
        last_assignment_update_reason: body.reason || "Service assignment updated."
      };
      const patch = {
        primary_recruiter_id: body.primary_recruiter_id || assignment.primary_recruiter_id,
        sourcer_id: body.sourcer_id === undefined ? assignment.sourcer_id : body.sourcer_id,
        secondary_recruiter_id: body.secondary_recruiter_id === undefined ? assignment.secondary_recruiter_id : body.secondary_recruiter_id,
        priority: body.priority || assignment.priority,
        target_closure_date: body.target_closure_date === undefined ? assignment.target_closure_date : body.target_closure_date,
        status: body.status || assignment.status,
        recommendation_json: json(recommendation),
        updated_at: timestamp
      };
      update("service_recruiter_assignments", patch, "id = ? AND tenant_id = ?", [assignment.id, currentTenant(req)]);
      const updated = assignmentDto(getAssignmentById(req, assignment.id), parseJson);
      audit(req, "service_recruiter_assignment", assignment.id, "updated", previous, updated);
      enqueue("service_recruiter_assignment", assignment.id, "service.assignment.updated", {
        assignment_id: assignment.id,
        service_requirement_id: assignment.service_requirement_id,
        status: updated.status
      });
      res.json(apiSuccess(req, { assignment: updated, last_action: { entity: "service_recruiter_assignment", id: assignment.id, action: "updated" } }));
    }
  );

  router.post("/assignments/:id/reassign",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead"),
    (req, res) => {
      const body = assignmentPatchSchema.parse({ ...(req.body || {}), status: "Active" });
      const assignment = getAssignmentById(req, req.params.id);
      if (!assignment) return res.status(404).json(apiError(req, "SERVICE_ASSIGNMENT_NOT_FOUND", "Service assignment not found."));
      if (!body.primary_recruiter_id) {
        return res.status(422).json(apiError(req, "PRIMARY_RECRUITER_REQUIRED", "Choose a recruiter before reassigning this service requirement."));
      }
      if (!getTenantUser(req, body.primary_recruiter_id)) {
        return res.status(404).json(apiError(req, "PRIMARY_RECRUITER_NOT_FOUND", "Primary recruiter is not an active tenant user."));
      }
      const timestamp = nowIso();
      const previous = assignmentDto(assignment, parseJson);
      const recommendation = {
        ...(parseJson(assignment.recommendation_json, {}) || {}),
        ...(body.recommendation || {}),
        reassigned_by: actorId(req),
        reassigned_at: timestamp,
        reassignment_reason: body.reason || "Service requirement reassigned to a new delivery owner."
      };
      update("service_recruiter_assignments", {
        primary_recruiter_id: body.primary_recruiter_id,
        sourcer_id: body.sourcer_id === undefined ? assignment.sourcer_id : body.sourcer_id,
        secondary_recruiter_id: body.secondary_recruiter_id === undefined ? assignment.secondary_recruiter_id : body.secondary_recruiter_id,
        priority: body.priority || assignment.priority,
        target_closure_date: body.target_closure_date === undefined ? assignment.target_closure_date : body.target_closure_date,
        status: "Active",
        recommendation_json: json(recommendation),
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [assignment.id, currentTenant(req)]);
      const updated = assignmentDto(getAssignmentById(req, assignment.id), parseJson);
      audit(req, "service_recruiter_assignment", assignment.id, "reassigned", previous, updated);
      enqueue("service_recruiter_assignment", assignment.id, "service.assignment.reassigned", {
        assignment_id: assignment.id,
        service_requirement_id: assignment.service_requirement_id,
        primary_recruiter_id: body.primary_recruiter_id
      });
      res.json(apiSuccess(req, { assignment: updated, last_action: { entity: "service_recruiter_assignment", id: assignment.id, action: "reassigned" } }));
    }
  );

  router.get("/assignment-options",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const tenantIdValue = currentTenant(req);
      const rows = all(`
        SELECT users.id,
          users.full_name,
          users.email,
          users.status,
          COALESCE(GROUP_CONCAT(DISTINCT roles.name), '') AS roles,
          (
            SELECT COUNT(*)
            FROM service_recruiter_assignments
            WHERE service_recruiter_assignments.tenant_id = users.tenant_id
              AND service_recruiter_assignments.primary_recruiter_id = users.id
              AND service_recruiter_assignments.status = 'Active'
          ) AS active_service_assignments,
          (
            SELECT COUNT(*)
            FROM recruitment_tasks
            WHERE recruitment_tasks.tenant_id = users.tenant_id
              AND recruitment_tasks.assigned_user_id = users.id
              AND recruitment_tasks.status NOT IN ('Completed','Done','Cancelled')
          ) AS open_recruitment_tasks
        FROM users
        LEFT JOIN user_roles ON user_roles.user_id = users.id
        LEFT JOIN roles ON roles.id = user_roles.role_id
        WHERE users.tenant_id = ?
          AND users.status = 'active'
        GROUP BY users.id
        ORDER BY users.full_name ASC
      `, tenantIdValue);

      res.json(apiSuccess(req, {
        users: rows.map((row) => ({
          id: row.id,
          full_name: row.full_name,
          email: row.email,
          roles: String(row.roles || "").split(",").filter(Boolean),
          active_service_assignments: Number(row.active_service_assignments || 0),
          open_recruitment_tasks: Number(row.open_recruitment_tasks || 0)
        }))
      }));
    }
  );

  router.get("/requirements/:id/assignment",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const assignment = getActiveAssignment(req, requirement.id);
      const events = all(`
        SELECT service_requirement_events.*, users.full_name AS actor_name
        FROM service_requirement_events
        LEFT JOIN users ON users.id = service_requirement_events.actor_user_id
        WHERE service_requirement_events.tenant_id = ?
          AND service_requirement_events.service_requirement_id = ?
        ORDER BY service_requirement_events.created_at DESC, service_requirement_events.id DESC
      `, currentTenant(req), requirement.id);
      res.json(apiSuccess(req, {
        requirement: requirementDto(requirement, parseJson),
        assignment: assignment ? assignmentDto(getAssignmentById(req, assignment.id), parseJson) : null,
        events: events.map((row) => requirementEventDto(row, parseJson))
      }));
    }
  );

  router.post("/requirements/:id/assign",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "TA Lead"),
    (req, res) => {
      const body = assignmentCreateSchema.parse(req.body || {});
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      if (!requirement.requisition_id) {
        return res.status(409).json(apiError(
          req,
          "REQUISITION_LINK_REQUIRED",
          "A service requirement must be linked to an existing requisition before recruiter assignment."
        ));
      }

      const primaryRecruiter = getTenantUser(req, body.primary_recruiter_id);
      if (!primaryRecruiter) return res.status(404).json(apiError(req, "PRIMARY_RECRUITER_NOT_FOUND", "Primary recruiter was not found in this tenant."));
      if (body.sourcer_id && !getTenantUser(req, body.sourcer_id)) {
        return res.status(404).json(apiError(req, "SOURCER_NOT_FOUND", "Sourcer was not found in this tenant."));
      }
      if (body.secondary_recruiter_id && !getTenantUser(req, body.secondary_recruiter_id)) {
        return res.status(404).json(apiError(req, "SECONDARY_RECRUITER_NOT_FOUND", "Secondary recruiter was not found in this tenant."));
      }

      const timestamp = nowIso();
      const targetClosureDate = body.target_closure_date || requirement.target_start_date || addDaysIso(14);
      const priority = body.priority || requirement.priority || "Medium";
      const previousAssignment = getActiveAssignment(req, requirement.id);
      if (previousAssignment) {
        update("service_recruiter_assignments", {
          status: "Reassigned",
          updated_at: timestamp
        }, "id = ? AND tenant_id = ?", [previousAssignment.id, currentTenant(req)]);
      }

      const workload = workloadSnapshot(req, body.primary_recruiter_id, requirement);
      const recommendation = {
        manager_selected: true,
        advisory_only: true,
        reason: body.reason,
        requested_recruiter: primaryRecruiter.full_name,
        ...body.recommendation
      };
      const assignmentId = insert("service_recruiter_assignments", {
        tenant_id: currentTenant(req),
        service_requirement_id: requirement.id,
        requisition_id: requirement.requisition_id,
        primary_recruiter_id: body.primary_recruiter_id,
        sourcer_id: body.sourcer_id || null,
        secondary_recruiter_id: body.secondary_recruiter_id || null,
        priority,
        target_closure_date: targetClosureDate,
        status: "Active",
        workload_snapshot_json: json(workload),
        recommendation_json: json(recommendation),
        assigned_by: actorId(req),
        assigned_at: timestamp,
        created_at: timestamp,
        updated_at: timestamp
      });

      const nextStatus = "Recruiter Assigned";
      update("service_requirements", {
        status: nextStatus,
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);

      const eventId = insert("service_requirement_events", {
        tenant_id: currentTenant(req),
        service_requirement_id: requirement.id,
        previous_status: requirement.status,
        new_status: nextStatus,
        event_type: "recruiter_assigned",
        reason: body.reason,
        actor_user_id: actorId(req),
        correlation_id: req.correlationId || null,
        metadata_json: json({
          assignment_id: assignmentId,
          primary_recruiter_id: body.primary_recruiter_id,
          sourcer_id: body.sourcer_id || null,
          secondary_recruiter_id: body.secondary_recruiter_id || null,
          requisition_id: requirement.requisition_id
        }),
        created_at: timestamp
      });

      const taskId = insert("recruitment_tasks", {
        tenant_id: currentTenant(req),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp,
        title: `Deliver ${requirement.requirement_code} - ${requirement.title}`,
        description: `Service requirement assigned to ${primaryRecruiter.full_name}. Link back to existing requisition ${requirement.requisition_code || requirement.requisition_id}.`,
        task_type: "Service requirement delivery",
        priority,
        status: "Not started",
        assigned_user_id: body.primary_recruiter_id,
        due_at: dateStartIso(targetClosureDate),
        completed_at: null,
        related_entity_type: "service_requirement",
        related_entity_id: requirement.id,
        reminder_config_json: json({ channels: ["in_app"], before_hours: [48, 24, 4] })
      });

      const plannerEventId = insert("planner_events", {
        tenant_id: currentTenant(req),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp,
        title: `Service delivery target: ${requirement.requirement_code}`,
        description: `Recruiter assignment target for ${requirement.title}.`,
        event_type: "Service requirement",
        start_at: dateStartIso(targetClosureDate),
        end_at: dateEndIso(targetClosureDate),
        all_day: 0,
        timezone: "Asia/Dubai",
        assigned_user_id: body.primary_recruiter_id,
        related_entity_type: "service_requirement",
        related_entity_id: requirement.id,
        status: "Scheduled",
        location: requirement.location,
        meeting_url: null,
        source_type: "service_assignment",
        source_id: `assignment:${assignmentId}`
      });

      const assignment = assignmentDto(getAssignmentById(req, assignmentId), parseJson);
      const updatedRequirement = requirementDto(getRequirementById(req, requirement.id), parseJson);
      audit(req, "service_recruiter_assignment", assignmentId, previousAssignment ? "reassigned" : "created", previousAssignment, assignment);
      audit(req, "service_requirement", requirement.id, "status.changed", requirementDto(requirement, parseJson), updatedRequirement);
      audit(req, "service_requirement_event", eventId, "created", null, { event_id: eventId, new_status: nextStatus });
      enqueue("service_requirement", requirement.id, "service.requirement.assigned", {
        requirement_id: requirement.id,
        assignment_id: assignmentId,
        requisition_id: requirement.requisition_id,
        primary_recruiter_id: body.primary_recruiter_id,
        task_id: taskId,
        planner_event_id: plannerEventId
      });
      enqueue("recruitment_task", taskId, "planner.task.created", { task_id: taskId, source: "recruitment-services" });
      enqueue("planner_event", plannerEventId, "planner.event.created", { planner_event_id: plannerEventId, source: "recruitment-services" });

      res.status(201).json(apiSuccess(req, {
        requirement: updatedRequirement,
        assignment,
        planner: { task_id: taskId, event_id: plannerEventId },
        last_action: { entity: "service_recruiter_assignment", id: assignmentId, action: previousAssignment ? "reassigned" : "created" }
      }));
    }
  );

  router.get("/submissions",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const rows = all(`
        SELECT service_client_submissions.*,
          service_clients.name AS service_client_name,
          service_requirements.requirement_code,
          service_requirements.title AS requirement_title,
          service_requirements.requisition_id,
          requisitions.req_code AS requisition_code,
          users.full_name AS submitted_by_name,
          (
            SELECT COUNT(*)
            FROM service_submission_candidates
            WHERE service_submission_candidates.service_client_submission_id = service_client_submissions.id
              AND service_submission_candidates.tenant_id = service_client_submissions.tenant_id
          ) AS candidate_count
        FROM service_client_submissions
        JOIN service_clients ON service_clients.id = service_client_submissions.service_client_id
        JOIN service_requirements ON service_requirements.id = service_client_submissions.service_requirement_id
        LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
        LEFT JOIN users ON users.id = service_client_submissions.submitted_by
        WHERE service_client_submissions.tenant_id = ?
        ORDER BY service_client_submissions.updated_at DESC, service_client_submissions.id DESC
      `, currentTenant(req));
      res.json(apiSuccess(req, { submissions: rows.map((row) => submissionDto(row, parseJson)) }));
    }
  );

  router.get("/submissions/:id",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const submission = getSubmissionById(req, req.params.id);
      if (!submission) return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Client submission batch not found."));
      const candidates = getSubmissionCandidates(req, submission.id);
      const decisions = all(`
        SELECT service_client_decisions.*, candidates.full_name AS candidate_name, users.full_name AS decided_by_name
        FROM service_client_decisions
        JOIN candidates ON candidates.id = service_client_decisions.candidate_id
        LEFT JOIN users ON users.id = service_client_decisions.decided_by
        WHERE service_client_decisions.tenant_id = ?
          AND service_client_decisions.service_client_submission_id = ?
        ORDER BY service_client_decisions.decided_at DESC, service_client_decisions.id DESC
      `, currentTenant(req), submission.id);
      res.json(apiSuccess(req, {
        submission: submissionDto(submission, parseJson),
        candidates: candidates.map((row) => submissionCandidateDto(row, parseJson)),
        decisions: decisions.map((row) => clientDecisionDto(row, parseJson))
      }));
    }
  );

  router.post("/submissions",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const body = clientSubmissionCreateSchema.parse(req.body || {});
      const requirement = getRequirementById(req, body.service_requirement_id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found for client submission."));
      if (!requirement.requisition_id) {
        return res.status(409).json(apiError(req, "REQUISITION_LINK_REQUIRED", "Client submissions require a linked internal requisition."));
      }
      const activeAssignment = getActiveAssignment(req, requirement.id);
      if (!activeAssignment) {
        return res.status(409).json(apiError(req, "ACTIVE_ASSIGNMENT_REQUIRED", "Assign the service requirement to a recruiter before client submission."));
      }

      const uniqueApplicationIds = [...new Set(body.application_ids)];
      const applicationRows = getApplicationCandidateRows(req, requirement, uniqueApplicationIds);
      if (applicationRows.length !== uniqueApplicationIds.length) {
        return res.status(404).json(apiError(
          req,
          "APPLICATION_NOT_FOUND_FOR_REQUIREMENT",
          "Every submitted application must belong to the linked requisition and tenant."
        ));
      }

      const timestamp = nowIso();
      const submissionId = insert("service_client_submissions", {
        tenant_id: currentTenant(req),
        service_requirement_id: requirement.id,
        service_client_id: requirement.service_client_id,
        submission_code: nextCode(one, currentTenant(req), "service_client_submissions", "SVC-SUB"),
        title: body.title || `Client submission for ${requirement.requirement_code}`,
        status: "Client Review",
        recruiter_comments: body.recruiter_comments || null,
        masking_policy_json: json({
          hide_contact: true,
          expose_resume: true,
          client_id: requirement.service_client_id,
          ...body.masking_policy
        }),
        submitted_by: actorId(req),
        submitted_at: timestamp,
        created_at: timestamp,
        updated_at: timestamp
      });

      const candidateIds = [];
      for (const application of applicationRows) {
        candidateIds.push(application.candidate_id);
        insert("service_submission_candidates", {
          tenant_id: currentTenant(req),
          service_client_submission_id: submissionId,
          application_id: application.id,
          candidate_id: application.candidate_id,
          suitability_score: application.score,
          status: "Submitted",
          profile_snapshot_json: json(maskedSubmissionProfile(application, requirement, parseJson)),
          recruiter_comments: body.recruiter_comments || null,
          submitted_at: timestamp,
          decision_at: null,
          updated_at: timestamp
        });
        insert("application_events", {
          application_id: application.id,
          event_type: "client_submitted",
          from_stage: application.stage,
          to_stage: application.stage,
          actor_user_id: actorId(req),
          notes: `Submitted to ${requirement.service_client_name || "client"} through ${requirement.requirement_code}.`,
          created_at: timestamp
        });
      }

      if (requirement.status !== "Delivery") {
        update("service_requirements", {
          status: "Delivery",
          updated_at: timestamp
        }, "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);
        insert("service_requirement_events", {
          tenant_id: currentTenant(req),
          service_requirement_id: requirement.id,
          previous_status: requirement.status,
          new_status: "Delivery",
          event_type: "client_submission_created",
          reason: `Submitted ${applicationRows.length} existing application${applicationRows.length === 1 ? "" : "s"} for client review.`,
          actor_user_id: actorId(req),
          correlation_id: req.correlationId || null,
          metadata_json: json({ submission_id: submissionId, application_ids: uniqueApplicationIds }),
          created_at: timestamp
        });
      }

      const submission = getSubmissionById(req, submissionId);
      const candidates = getSubmissionCandidates(req, submissionId);
      const submissionPayload = submissionDto(submission, parseJson);
      audit(req, "service_client_submission", submissionId, "created", null, {
        ...submissionPayload,
        candidate_ids: candidateIds,
        application_ids: uniqueApplicationIds
      });
      enqueue("service_client_submission", submissionId, "service.client_submission.created", {
        submission_id: submissionId,
        requirement_id: requirement.id,
        requisition_id: requirement.requisition_id,
        application_ids: uniqueApplicationIds,
        candidate_ids: candidateIds,
        submitted_by: actorId(req)
      });
      res.status(201).json(apiSuccess(req, {
        submission: submissionPayload,
        requirement: requirementDto(getRequirementById(req, requirement.id), parseJson),
        candidates: candidates.map((row) => submissionCandidateDto(row, parseJson)),
        last_action: { entity: "service_client_submission", id: submissionId, action: "created" }
      }));
    }
  );

  router.post("/submissions/:id/decisions",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "TA Lead", "Recruiter"),
    (req, res) => {
      const body = clientDecisionCreateSchema.parse(req.body || {});
      const submission = getSubmissionById(req, req.params.id);
      if (!submission) return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Client submission batch not found."));

      const submittedCandidate = one(`
        SELECT service_submission_candidates.*,
          candidates.full_name AS candidate_name,
          applications.stage AS application_stage,
          applications.status AS application_status,
          applications.score AS application_score,
          applications.requisition_id AS requisition_id
        FROM service_submission_candidates
        JOIN candidates ON candidates.id = service_submission_candidates.candidate_id
        JOIN applications ON applications.id = service_submission_candidates.application_id
        WHERE service_submission_candidates.tenant_id = ?
          AND service_submission_candidates.service_client_submission_id = ?
          AND service_submission_candidates.application_id = ?
      `, currentTenant(req), submission.id, body.application_id);
      if (!submittedCandidate) {
        return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_CANDIDATE_NOT_FOUND", "Submitted application was not found in this client batch."));
      }

      const outcome = decisionOutcome(body.decision);
      const timestamp = nowIso();
      const eventKey = decisionEventKey(body.decision);
      const decisionId = insert("service_client_decisions", {
        tenant_id: currentTenant(req),
        service_client_submission_id: submission.id,
        service_submission_candidate_id: submittedCandidate.id,
        application_id: body.application_id,
        candidate_id: submittedCandidate.candidate_id,
        decision: body.decision,
        reason: body.reason,
        comments: body.comments || null,
        decided_by: actorId(req),
        decided_at: timestamp,
        metadata_json: json(body.metadata),
        created_at: timestamp
      });

      update("service_submission_candidates", {
        status: outcome.candidate_status,
        decision_at: timestamp,
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [submittedCandidate.id, currentTenant(req)]);
      update("service_client_submissions", {
        status: "Decision Received",
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [submission.id, currentTenant(req)]);
      update("applications", {
        stage: outcome.application_stage || submittedCandidate.application_stage,
        status: outcome.application_status,
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [body.application_id, currentTenant(req)]);
      insert("application_events", {
        application_id: body.application_id,
        event_type: `client_decision.${eventKey}`,
        from_stage: submittedCandidate.application_stage,
        to_stage: outcome.application_stage || submittedCandidate.application_stage,
        actor_user_id: actorId(req),
        notes: `${body.decision}: ${body.reason}`,
        created_at: timestamp
      });

      const taskId = insert("recruitment_tasks", {
        tenant_id: currentTenant(req),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp,
        title: `${outcome.task_title}: ${submittedCandidate.candidate_name}`,
        description: `${body.decision} decision for ${submission.requirement_code || "service requirement"}. ${body.comments || body.reason}`,
        task_type: outcome.task_type,
        priority: body.decision === "Shortlist" || body.decision === "Request Interview" ? "High" : "Medium",
        status: "Not started",
        assigned_user_id: submission.submitted_by || actorId(req),
        due_at: dateStartIso(todayIsoDate()),
        completed_at: null,
        related_entity_type: "service_client_submission",
        related_entity_id: submission.id,
        reminder_config_json: json({ channels: ["in_app"], before_hours: [24, 4] })
      });

      const decision = one(`
        SELECT service_client_decisions.*, candidates.full_name AS candidate_name, users.full_name AS decided_by_name
        FROM service_client_decisions
        JOIN candidates ON candidates.id = service_client_decisions.candidate_id
        LEFT JOIN users ON users.id = service_client_decisions.decided_by
        WHERE service_client_decisions.id = ? AND service_client_decisions.tenant_id = ?
      `, decisionId, currentTenant(req));
      const candidate = one("SELECT * FROM service_submission_candidates WHERE id = ? AND tenant_id = ?", submittedCandidate.id, currentTenant(req));
      const application = one("SELECT * FROM applications WHERE id = ? AND tenant_id = ?", body.application_id, currentTenant(req));
      const decisionPayload = clientDecisionDto(decision, parseJson);
      audit(req, "service_client_decision", decisionId, "created", null, decisionPayload);
      audit(req, "application", body.application_id, "client_decision.applied", {
        stage: submittedCandidate.application_stage,
        status: submittedCandidate.application_status
      }, {
        stage: application.stage,
        status: application.status
      });
      enqueue("service_client_submission", submission.id, `service.client_decision.${eventKey}`, {
        submission_id: submission.id,
        decision_id: decisionId,
        application_id: body.application_id,
        candidate_id: submittedCandidate.candidate_id,
        decision: body.decision,
        task_id: taskId
      });
      res.status(201).json(apiSuccess(req, {
        decision: decisionPayload,
        candidate: submissionCandidateDto(candidate, parseJson),
        application: {
          id: application.id,
          candidate_id: application.candidate_id,
          requisition_id: application.requisition_id,
          stage: application.stage,
          status: application.status,
          score: application.score,
          updated_at: application.updated_at
        },
        task: { id: taskId, related_entity_type: "service_client_submission" },
        last_action: { entity: "service_client_decision", id: decisionId, action: "created" }
      }));
    }
  );

  [
    ["shortlist", "Shortlist", "Client shortlisted this profile for the requirement."],
    ["reject", "Reject", "Client rejected this profile for the requirement."],
    ["hold", "Hold", "Client placed this profile on hold pending further review."],
    ["request-interview", "Request Interview", "Client requested an interview for this profile."],
    ["request-more-profiles", "Request More Profiles", "Client requested additional profiles for this requirement."]
  ].forEach(([path, decision, defaultReason]) => {
    router.post(`/submissions/:id/${path}`,
      requireDataLayer,
      requireWorkstream("SERVICES_ENGAGEMENT_ENABLED", "Candidate engagement"),
      requireRole("Admin", "TA Lead", "Recruiter"),
      (req, res) => {
        const note = actionNoteSchema.parse(req.body || {});
        const submission = getSubmissionById(req, req.params.id);
        if (!submission) {
          return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Client submission batch not found."));
        }
        const submittedCandidate = getSubmissionCandidateForDecision(req, submission.id, req.body?.application_id || null);
        if (!submittedCandidate) {
          return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_CANDIDATE_NOT_FOUND", "No submitted candidate was found for this client workflow action."));
        }
        const body = clientDecisionCreateSchema.parse({
          application_id: submittedCandidate.application_id,
          decision,
          reason: note.reason === "Workflow action completed." ? defaultReason : note.reason,
          comments: note.notes || "",
          metadata: note.metadata || {}
        });
        res.status(201).json(apiSuccess(req, applyClientSubmissionDecision(req, submission, submittedCandidate, body)));
      }
    );
  });

  router.get("/placements",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Recruiter", "Finance"),
    (req, res) => {
      const rows = all(`
        SELECT service_placements.*,
          service_clients.name AS service_client_name,
          service_requirements.requirement_code,
          service_requirements.title AS requirement_title,
          service_contracts.contract_code,
          requisitions.req_code AS requisition_code,
          candidates.full_name AS candidate_name,
          users.full_name AS confirmed_by_name
        FROM service_placements
        JOIN service_clients ON service_clients.id = service_placements.service_client_id
        JOIN service_requirements ON service_requirements.id = service_placements.service_requirement_id
        LEFT JOIN service_contracts ON service_contracts.id = service_placements.service_contract_id
        JOIN requisitions ON requisitions.id = service_placements.requisition_id
        JOIN candidates ON candidates.id = service_placements.candidate_id
        LEFT JOIN users ON users.id = service_placements.confirmed_by
        WHERE service_placements.tenant_id = ?
        ORDER BY service_placements.updated_at DESC, service_placements.id DESC
      `, currentTenant(req));
      res.json(apiSuccess(req, { placements: rows.map((row) => placementDto(row, parseJson)) }));
    }
  );

  router.get("/placements/:id",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Recruiter", "Finance"),
    (req, res) => {
      const placement = getPlacementById(req, req.params.id);
      if (!placement) return res.status(404).json(apiError(req, "SERVICE_PLACEMENT_NOT_FOUND", "Service placement not found."));
      const feeCalculation = getFeeCalculationByPlacement(req, placement.id);
      const billingInstruction = one("SELECT * FROM service_billing_instructions WHERE tenant_id = ? AND service_placement_id = ?", currentTenant(req), placement.id);
      const invoice = one("SELECT * FROM service_invoices WHERE tenant_id = ? AND service_placement_id = ?", currentTenant(req), placement.id);
      res.json(apiSuccess(req, {
        placement: placementDto(placement, parseJson),
        fee_calculation: feeCalculation ? feeCalculationDto(feeCalculation, parseJson) : null,
        billing_instruction: billingInstruction ? billingInstructionDto(billingInstruction, parseJson) : null,
        invoice: invoice ? invoiceDto(invoice, parseJson) : null
      }));
    }
  );

  router.post("/placements",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Recruiter", "Finance"),
    (req, res) => {
      const body = placementCreateSchema.parse(req.body || {});
      const tenantIdValue = currentTenant(req);
      const requirement = getRequirementById(req, body.service_requirement_id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found for placement."));
      if (!requirement.requisition_id) return res.status(409).json(apiError(req, "REQUISITION_LINK_REQUIRED", "Placement confirmation requires a linked internal requisition."));

      const application = getApplicationForPlacement(req, requirement, body.application_id);
      if (!application) {
        return res.status(404).json(apiError(req, "APPLICATION_NOT_FOUND_FOR_REQUIREMENT", "The placement application must belong to the linked internal requisition."));
      }
      if (!["Accepted", "Signed", "Signature Requested"].includes(application.offer_status || "")) {
        return res.status(409).json(apiError(req, "ACCEPTED_OFFER_REQUIRED", "Placement confirmation requires an accepted or signed offer."));
      }
      const existingPlacement = one("SELECT * FROM service_placements WHERE tenant_id = ? AND application_id = ?", tenantIdValue, application.id);
      if (existingPlacement) {
        return res.status(409).json(apiError(req, "SERVICE_PLACEMENT_ALREADY_EXISTS", "This application already has a service placement.", {
          placement_id: existingPlacement.id
        }));
      }

      const contract = requirement.service_contract_id
        ? one("SELECT * FROM service_contracts WHERE id = ? AND tenant_id = ?", requirement.service_contract_id, tenantIdValue)
        : null;
      const feePercentage = Number(contract?.fee_percentage || 0);
      const feeAmount = Math.round(Number(body.billable_amount) * (feePercentage / 100));
      const timestamp = nowIso();
      const placementId = insert("service_placements", {
        tenant_id: tenantIdValue,
        service_requirement_id: requirement.id,
        service_client_id: requirement.service_client_id,
        service_contract_id: requirement.service_contract_id || null,
        requisition_id: requirement.requisition_id,
        application_id: application.id,
        candidate_id: application.candidate_id,
        offer_id: application.offer_id || null,
        placement_code: nextCode(one, tenantIdValue, "service_placements", "SVC-PLC"),
        status: "Billing Eligible",
        joined_on: body.joined_on.slice(0, 10),
        billable_amount: body.billable_amount,
        currency: body.currency.toUpperCase(),
        joining_notes: body.joining_notes || null,
        evidence_json: json({
          application_id: application.id,
          offer_id: application.offer_id || null,
          source: "internal_offer_acceptance",
          ...body.evidence
        }),
        confirmed_by: actorId(req),
        confirmed_at: timestamp,
        created_at: timestamp,
        updated_at: timestamp
      });
      const feeCalculationId = insert("service_fee_calculations", {
        tenant_id: tenantIdValue,
        service_placement_id: placementId,
        service_contract_id: requirement.service_contract_id || null,
        fee_model: contract?.fee_model || "manual",
        fee_percentage: feePercentage,
        billable_amount: body.billable_amount,
        fee_amount: feeAmount,
        currency: body.currency.toUpperCase(),
        status: "Approved",
        calculation_json: json({
          formula: "billable_amount * fee_percentage / 100",
          billable_amount: body.billable_amount,
          fee_percentage: feePercentage,
          fee_amount: feeAmount,
          source_contract_id: requirement.service_contract_id || null
        }),
        calculated_by: actorId(req),
        calculated_at: timestamp,
        created_at: timestamp,
        updated_at: timestamp
      });

      update("service_requirements", {
        status: "Billing Pending",
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [requirement.id, tenantIdValue]);
      insert("service_requirement_events", {
        tenant_id: tenantIdValue,
        service_requirement_id: requirement.id,
        previous_status: requirement.status,
        new_status: "Billing Pending",
        event_type: "placement_confirmed",
        reason: `Placement confirmed for ${application.candidate_name}.`,
        actor_user_id: actorId(req),
        correlation_id: req.correlationId || null,
        metadata_json: json({ placement_id: placementId, application_id: application.id, fee_calculation_id: feeCalculationId }),
        created_at: timestamp
      });
      update("applications", {
        stage: "Hired",
        status: "Hired",
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [application.id, tenantIdValue]);
      insert("application_events", {
        application_id: application.id,
        event_type: "service_placement.confirmed",
        from_stage: application.stage,
        to_stage: "Hired",
        actor_user_id: actorId(req),
        notes: body.joining_notes || "Service placement confirmed for billing.",
        created_at: timestamp
      });

      const placement = getPlacementById(req, placementId);
      const feeCalculation = getFeeCalculationByPlacement(req, placementId);
      const placementPayload = placementDto(placement, parseJson);
      const feePayload = feeCalculationDto(feeCalculation, parseJson);
      audit(req, "service_placement", placementId, "created", null, placementPayload);
      audit(req, "service_fee_calculation", feeCalculationId, "created", null, feePayload);
      enqueue("service_placement", placementId, "service.placement.created", {
        placement_id: placementId,
        requirement_id: requirement.id,
        requisition_id: requirement.requisition_id,
        application_id: application.id,
        candidate_id: application.candidate_id,
        fee_calculation_id: feeCalculationId
      });
      res.status(201).json(apiSuccess(req, {
        placement: placementPayload,
        fee_calculation: feePayload,
        requirement: requirementDto(getRequirementById(req, requirement.id), parseJson),
        last_action: { entity: "service_placement", id: placementId, action: "created" }
      }));
    }
  );

  router.post("/placements/:id/confirm-joining",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Recruiter", "Finance"),
    (req, res) => {
      const note = actionNoteSchema.parse(req.body || {});
      const placement = getPlacementById(req, req.params.id);
      if (!placement) {
        return res.status(404).json(apiError(req, "SERVICE_PLACEMENT_NOT_FOUND", "Service placement not found."));
      }
      const timestamp = nowIso();
      update("service_placements", {
        status: "Billing Eligible",
        joining_notes: note.notes || placement.joining_notes || note.reason,
        confirmed_by: actorId(req),
        confirmed_at: timestamp,
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [placement.id, currentTenant(req)]);
      const updatedPlacement = getPlacementById(req, placement.id);
      const previousPayload = placementDto(placement, parseJson);
      const placementPayload = placementDto(updatedPlacement, parseJson);
      audit(req, "service_placement", placement.id, "joining.confirmed", previousPayload, placementPayload);
      enqueue("service_placement", placement.id, "service.placement.joining_confirmed", {
        placement_id: placement.id,
        application_id: placement.application_id,
        candidate_id: placement.candidate_id,
        confirmed_by: actorId(req)
      });
      res.json(apiSuccess(req, {
        placement: placementPayload,
        last_action: { entity: "service_placement", id: placement.id, action: "joining.confirmed" }
      }));
    }
  );

  router.post("/placements/:id/create-billing-instruction",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Recruiter", "Finance"),
    (req, res) => {
      const result = createBillingInstructionFromPlacement(req, req.params.id, req.body || {});
      if (result.error) return res.status(result.status).json(result.error);
      res.status(result.status).json(apiSuccess(req, result.body));
    }
  );

  router.post("/placements/:id/billing-instructions",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Recruiter", "Finance"),
    (req, res) => {
      const body = billingInstructionCreateSchema.parse(req.body || {});
      const tenantIdValue = currentTenant(req);
      const placement = getPlacementById(req, req.params.id);
      if (!placement) return res.status(404).json(apiError(req, "SERVICE_PLACEMENT_NOT_FOUND", "Service placement not found for billing instruction."));
      const feeCalculation = getFeeCalculationByPlacement(req, placement.id);
      if (!feeCalculation) return res.status(409).json(apiError(req, "FEE_CALCULATION_REQUIRED", "A fee calculation is required before billing instruction."));
      const existing = one("SELECT * FROM service_billing_instructions WHERE tenant_id = ? AND service_placement_id = ?", tenantIdValue, placement.id);
      if (existing) return res.status(409).json(apiError(req, "BILLING_INSTRUCTION_ALREADY_EXISTS", "This placement already has a billing instruction.", { billing_instruction_id: existing.id }));

      const timestamp = nowIso();
      const billingInstructionId = insert("service_billing_instructions", {
        tenant_id: tenantIdValue,
        service_placement_id: placement.id,
        service_fee_calculation_id: feeCalculation.id,
        instruction_code: nextCode(one, tenantIdValue, "service_billing_instructions", "SVC-BIL"),
        status: "Approved",
        billing_amount: feeCalculation.fee_amount,
        currency: feeCalculation.currency,
        billing_contact_name: body.billing_contact_name,
        billing_contact_email: body.billing_contact_email,
        purchase_order_ref: body.purchase_order_ref || null,
        notes: body.notes || null,
        metadata_json: json({
          placement_code: placement.placement_code,
          requirement_code: placement.requirement_code,
          ...body.metadata
        }),
        approved_by: actorId(req),
        approved_at: timestamp,
        created_at: timestamp,
        updated_at: timestamp
      });
      update("service_placements", {
        status: "Billing Initiated",
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [placement.id, tenantIdValue]);

      const updatedPlacement = getPlacementById(req, placement.id);
      const billingInstruction = getBillingInstructionById(req, billingInstructionId);
      const billingPayload = billingInstructionDto(billingInstruction, parseJson);
      audit(req, "service_billing_instruction", billingInstructionId, "created", null, billingPayload);
      audit(req, "service_placement", placement.id, "status.changed", placementDto(placement, parseJson), placementDto(updatedPlacement, parseJson));
      enqueue("service_billing_instruction", billingInstructionId, "service.billing_instruction.created", {
        billing_instruction_id: billingInstructionId,
        placement_id: placement.id,
        fee_calculation_id: feeCalculation.id
      });
      res.status(201).json(apiSuccess(req, {
        billing_instruction: billingPayload,
        placement: placementDto(updatedPlacement, parseJson),
        fee_calculation: feeCalculationDto(feeCalculation, parseJson),
        last_action: { entity: "service_billing_instruction", id: billingInstructionId, action: "created" }
      }));
    }
  );

  router.get("/billing-instructions",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Recruiter", "Finance"),
    (req, res) => {
      const rows = all(`
        SELECT service_billing_instructions.*, users.full_name AS approved_by_name
        FROM service_billing_instructions
        LEFT JOIN users ON users.id = service_billing_instructions.approved_by
        WHERE service_billing_instructions.tenant_id = ?
        ORDER BY service_billing_instructions.updated_at DESC, service_billing_instructions.id DESC
      `, currentTenant(req));
      res.json(apiSuccess(req, { billing_instructions: rows.map((row) => billingInstructionDto(row, parseJson)) }));
    }
  );

  router.post("/billing-instructions",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Recruiter", "Finance"),
    (req, res) => {
      const body = billingInstructionDirectCreateSchema.parse(req.body || {});
      const result = createBillingInstructionFromPlacement(req, body.service_placement_id, body);
      if (result.error) return res.status(result.status).json(result.error);
      res.status(result.status).json(apiSuccess(req, result.body));
    }
  );

  [
    ["submit", "Submitted", "submitted"],
    ["approve", "Approved", "approved"]
  ].forEach(([path, status, action]) => {
    router.post(`/billing-instructions/:id/${path}`,
      requireDataLayer,
      requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
      requireRole("Admin", "TA Lead", "Finance"),
      (req, res) => {
        const note = actionNoteSchema.parse(req.body || {});
        const billingInstruction = getBillingInstructionById(req, req.params.id);
        if (!billingInstruction) {
          return res.status(404).json(apiError(req, "BILLING_INSTRUCTION_NOT_FOUND", "Billing instruction not found."));
        }
        const timestamp = nowIso();
        update("service_billing_instructions", {
          status,
          notes: note.notes || billingInstruction.notes,
          approved_by: status === "Approved" ? actorId(req) : billingInstruction.approved_by,
          approved_at: status === "Approved" ? timestamp : billingInstruction.approved_at,
          updated_at: timestamp
        }, "id = ? AND tenant_id = ?", [billingInstruction.id, currentTenant(req)]);
        const updated = getBillingInstructionById(req, billingInstruction.id);
        const payload = billingInstructionDto(updated, parseJson);
        audit(req, "service_billing_instruction", billingInstruction.id, `workflow.${action}`, billingInstructionDto(billingInstruction, parseJson), payload);
        enqueue("service_billing_instruction", billingInstruction.id, `service.billing_instruction.${action}`, {
          billing_instruction_id: billingInstruction.id,
          status,
          actor_user_id: actorId(req)
        });
        res.json(apiSuccess(req, {
          billing_instruction: payload,
          last_action: { entity: "service_billing_instruction", id: billingInstruction.id, action: `workflow.${action}` }
        }));
      }
    );
  });

  router.post("/billing-instructions/:id/create-invoice",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Finance"),
    (req, res) => {
      const result = createInvoiceFromBillingInstruction(req, req.params.id, req.body || {});
      if (result.error) return res.status(result.status).json(result.error);
      res.status(result.status).json(apiSuccess(req, result.body));
    }
  );

  router.post("/billing-instructions/:id/invoices",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Finance"),
    (req, res) => {
      const body = invoiceCreateSchema.parse(req.body || {});
      const tenantIdValue = currentTenant(req);
      const billingInstruction = getBillingInstructionById(req, req.params.id);
      if (!billingInstruction) return res.status(404).json(apiError(req, "BILLING_INSTRUCTION_NOT_FOUND", "Billing instruction not found for invoice."));
      const existing = one("SELECT * FROM service_invoices WHERE tenant_id = ? AND service_billing_instruction_id = ?", tenantIdValue, billingInstruction.id);
      if (existing) return res.status(409).json(apiError(req, "SERVICE_INVOICE_ALREADY_EXISTS", "This billing instruction already has an invoice.", { invoice_id: existing.id }));

      const placement = getPlacementById(req, billingInstruction.service_placement_id);
      const contract = placement?.service_contract_id
        ? one("SELECT * FROM service_contracts WHERE tenant_id = ? AND id = ?", tenantIdValue, placement.service_contract_id)
        : null;
      const invoiceDate = body.invoice_date.slice(0, 10);
      const dueDate = addDaysFromDateIso(invoiceDate, contract?.payment_terms_days || 30);
      const totalAmount = billingInstruction.billing_amount + body.tax_amount;
      const timestamp = nowIso();
      const invoiceNumber = nextCode(one, tenantIdValue, "service_invoices", "SVC-INV");
      const invoiceId = insert("service_invoices", {
        tenant_id: tenantIdValue,
        service_billing_instruction_id: billingInstruction.id,
        service_placement_id: billingInstruction.service_placement_id,
        invoice_number: invoiceNumber,
        status: "Issued",
        invoice_date: invoiceDate,
        due_date: dueDate,
        subtotal_amount: billingInstruction.billing_amount,
        tax_amount: body.tax_amount,
        total_amount: totalAmount,
        amount_paid: 0,
        balance_due: totalAmount,
        currency: billingInstruction.currency,
        metadata_json: json({
          billing_instruction_code: billingInstruction.instruction_code,
          placement_code: placement?.placement_code || null,
          payment_terms_days: contract?.payment_terms_days || 30,
          ...body.metadata
        }),
        issued_by: actorId(req),
        issued_at: timestamp,
        created_at: timestamp,
        updated_at: timestamp
      });
      insert("service_invoice_lines", {
        tenant_id: tenantIdValue,
        service_invoice_id: invoiceId,
        line_type: "placement_fee",
        description: `Recruitment service placement fee for ${placement?.candidate_name || "placed candidate"} - ${placement?.requirement_title || "service requirement"}`,
        quantity: 1,
        unit_amount: billingInstruction.billing_amount,
        line_amount: billingInstruction.billing_amount,
        metadata_json: json({
          placement_id: billingInstruction.service_placement_id,
          service_fee_calculation_id: billingInstruction.service_fee_calculation_id
        }),
        created_at: timestamp
      });
      update("service_billing_instructions", {
        status: "Converted to Invoice",
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [billingInstruction.id, tenantIdValue]);
      update("service_placements", {
        status: "Invoiced",
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [billingInstruction.service_placement_id, tenantIdValue]);
      const collectionActionId = insert("service_collection_actions", {
        tenant_id: tenantIdValue,
        service_invoice_id: invoiceId,
        action_type: "invoice_issued",
        status: "Pending",
        due_date: dueDate,
        notes: `Invoice issued with ${contract?.payment_terms_days || 30}-day payment terms.`,
        metadata_json: json({ invoice_number: invoiceNumber, balance_due: totalAmount }),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp
      });

      const invoice = getInvoiceById(req, invoiceId);
      const lines = getInvoiceLines(req, invoiceId);
      const invoicePayload = invoiceDto(invoice, parseJson);
      audit(req, "service_invoice", invoiceId, "issued", null, invoicePayload);
      audit(req, "service_collection_action", collectionActionId, "created", null, { invoice_id: invoiceId, action_type: "invoice_issued" });
      enqueue("service_invoice", invoiceId, "service.invoice.issued", {
        invoice_id: invoiceId,
        placement_id: billingInstruction.service_placement_id,
        billing_instruction_id: billingInstruction.id,
        total_amount: totalAmount,
        due_date: dueDate
      });
      res.status(201).json(apiSuccess(req, {
        invoice: invoicePayload,
        lines: lines.map((row) => invoiceLineDto(row, parseJson)),
        billing_instruction: billingInstructionDto(getBillingInstructionById(req, billingInstruction.id), parseJson),
        placement: placementDto(getPlacementById(req, billingInstruction.service_placement_id), parseJson),
        collection_actions: getCollectionActions(req, invoiceId).map((row) => collectionActionDto(row, parseJson)),
        last_action: { entity: "service_invoice", id: invoiceId, action: "issued" }
      }));
    }
  );

  router.get("/invoices",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Finance"),
    (req, res) => {
      const rows = all(`
        SELECT service_invoices.*, users.full_name AS issued_by_name
        FROM service_invoices
        LEFT JOIN users ON users.id = service_invoices.issued_by
        WHERE service_invoices.tenant_id = ?
        ORDER BY service_invoices.updated_at DESC, service_invoices.id DESC
      `, currentTenant(req));
      res.json(apiSuccess(req, { invoices: rows.map((row) => invoiceDto(row, parseJson)) }));
    }
  );

  router.post("/invoices",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "TA Lead", "Finance"),
    (req, res) => {
      const body = invoiceDirectCreateSchema.parse(req.body || {});
      const result = createInvoiceFromBillingInstruction(req, body.service_billing_instruction_id, body);
      if (result.error) return res.status(result.status).json(result.error);
      res.status(result.status).json(apiSuccess(req, result.body));
    }
  );

  [
    ["submit", "Submitted", "submitted"],
    ["acknowledge", "Acknowledged", "acknowledged"]
  ].forEach(([path, status, action]) => {
    router.post(`/invoices/:id/${path}`,
      requireDataLayer,
      requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
      requireRole("Admin", "TA Lead", "Finance"),
      (req, res) => {
        const note = actionNoteSchema.parse(req.body || {});
        const invoice = getInvoiceById(req, req.params.id);
        if (!invoice) {
          return res.status(404).json(apiError(req, "SERVICE_INVOICE_NOT_FOUND", "Service invoice not found."));
        }
        if (invoice.status === "Paid" || invoice.status === "Partially Paid") {
          return res.status(409).json(apiError(req, "SERVICE_INVOICE_PAYMENT_STARTED", "Invoice workflow status cannot be changed after payment allocation starts."));
        }
        const timestamp = nowIso();
        const metadata = {
          ...parseJsonValue(parseJson, invoice.metadata_json, {}),
          last_invoice_action: {
            action,
            reason: note.reason,
            notes: note.notes,
            actor_user_id: actorId(req),
            acted_at: timestamp,
            ...note.metadata
          }
        };
        update("service_invoices", {
          status,
          metadata_json: json(metadata),
          updated_at: timestamp
        }, "id = ? AND tenant_id = ?", [invoice.id, currentTenant(req)]);
        const updated = getInvoiceById(req, invoice.id);
        const payload = invoiceDto(updated, parseJson);
        audit(req, "service_invoice", invoice.id, `workflow.${action}`, invoiceDto(invoice, parseJson), payload);
        enqueue("service_invoice", invoice.id, `service.invoice.${action}`, {
          invoice_id: invoice.id,
          status,
          actor_user_id: actorId(req)
        });
        res.json(apiSuccess(req, {
          invoice: payload,
          last_action: { entity: "service_invoice", id: invoice.id, action: `workflow.${action}` }
        }));
      }
    );
  });

  router.post("/invoices/:id/payments",
    requireDataLayer,
    requireWorkstream("SERVICES_COLLECTIONS_ENABLED", "Collections"),
    requireRole("Admin", "TA Lead", "Finance"),
    (req, res) => {
      const body = paymentCreateSchema.parse(req.body || {});
      const tenantIdValue = currentTenant(req);
      const invoice = getInvoiceById(req, req.params.id);
      if (!invoice) return res.status(404).json(apiError(req, "SERVICE_INVOICE_NOT_FOUND", "Service invoice not found for payment allocation."));
      if (invoice.status === "Paid" || Number(invoice.balance_due || 0) <= 0) {
        return res.status(409).json(apiError(req, "SERVICE_INVOICE_ALREADY_PAID", "This invoice has already been paid."));
      }
      if (body.amount > Number(invoice.balance_due || 0)) {
        return res.status(422).json(apiError(req, "PAYMENT_EXCEEDS_BALANCE", "Payment amount cannot exceed invoice balance.", {
          balance_due: invoice.balance_due
        }));
      }

      const timestamp = nowIso();
      const paymentId = insert("service_payments", {
        tenant_id: tenantIdValue,
        payment_reference: body.payment_reference,
        amount: body.amount,
        currency: invoice.currency,
        method: body.method,
        status: "Allocated",
        received_on: body.received_on.slice(0, 10),
        notes: body.notes || null,
        received_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp
      });
      const allocationId = insert("service_payment_allocations", {
        tenant_id: tenantIdValue,
        service_payment_id: paymentId,
        service_invoice_id: invoice.id,
        allocated_amount: body.amount,
        allocated_at: timestamp,
        allocated_by: actorId(req),
        created_at: timestamp
      });
      const nextAmountPaid = Number(invoice.amount_paid || 0) + body.amount;
      const nextBalanceDue = Number(invoice.total_amount || 0) - nextAmountPaid;
      const nextStatus = nextBalanceDue <= 0 ? "Paid" : "Partially Paid";
      update("service_invoices", {
        status: nextStatus,
        amount_paid: nextAmountPaid,
        balance_due: nextBalanceDue,
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [invoice.id, tenantIdValue]);
      update("service_placements", {
        status: nextStatus === "Paid" ? "Paid" : "Payment Pending",
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [invoice.service_placement_id, tenantIdValue]);
      const actionId = insert("service_collection_actions", {
        tenant_id: tenantIdValue,
        service_invoice_id: invoice.id,
        action_type: "payment_allocated",
        status: nextStatus === "Paid" ? "Closed" : "Open",
        due_date: nextStatus === "Paid" ? null : invoice.due_date,
        notes: `${body.amount} ${invoice.currency} allocated from ${body.payment_reference}.`,
        metadata_json: json({ payment_id: paymentId, allocation_id: allocationId, balance_due: nextBalanceDue }),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp
      });

      const updatedInvoice = getInvoiceById(req, invoice.id);
      const payment = one(`
        SELECT service_payments.*, users.full_name AS received_by_name
        FROM service_payments
        LEFT JOIN users ON users.id = service_payments.received_by
        WHERE service_payments.id = ? AND service_payments.tenant_id = ?
      `, paymentId, tenantIdValue);
      const invoicePayload = invoiceDto(updatedInvoice, parseJson);
      const paymentPayload = paymentDto(payment);
      audit(req, "service_payment", paymentId, "allocated", null, paymentPayload);
      audit(req, "service_invoice", invoice.id, "payment.applied", invoiceDto(invoice, parseJson), invoicePayload);
      audit(req, "service_collection_action", actionId, "created", null, { invoice_id: invoice.id, action_type: "payment_allocated" });
      enqueue("service_payment", paymentId, "service.payment.allocated", {
        payment_id: paymentId,
        invoice_id: invoice.id,
        allocation_id: allocationId,
        amount: body.amount,
        balance_due: nextBalanceDue,
        invoice_status: nextStatus
      });
      res.status(201).json(apiSuccess(req, {
        payment: paymentPayload,
        allocation: { id: allocationId, service_payment_id: paymentId, service_invoice_id: invoice.id, allocated_amount: body.amount },
        invoice: invoicePayload,
        placement: placementDto(getPlacementById(req, invoice.service_placement_id), parseJson),
        collection_actions: getCollectionActions(req, invoice.id).map((row) => collectionActionDto(row, parseJson)),
        last_action: { entity: "service_payment", id: paymentId, action: "allocated" }
      }));
    }
  );

  [
    ["submit", "Submitted", "submitted"],
    ["acknowledge", "Acknowledged", "acknowledged"]
  ].forEach(([path, status, action]) => {
    router.post(`/invoices/:id/${path}`,
      requireDataLayer,
      requireWorkstream("SERVICES_COLLECTIONS_ENABLED", "Collections"),
      requireRole("Admin", "TA Lead", "Finance"),
      (req, res) => {
        const note = actionNoteSchema.parse(req.body || {});
        const invoice = getInvoiceById(req, req.params.id);
        if (!invoice) {
          return res.status(404).json(apiError(req, "SERVICE_INVOICE_NOT_FOUND", "Service invoice not found."));
        }
        const timestamp = nowIso();
        update("service_invoices", {
          status,
          metadata_json: json({
            ...parseJson(invoice.metadata_json, {}),
            workflow_note: note.notes || note.reason
          }),
          updated_at: timestamp
        }, "id = ? AND tenant_id = ?", [invoice.id, currentTenant(req)]);
        const updatedInvoice = getInvoiceById(req, invoice.id);
        const invoicePayload = invoiceDto(updatedInvoice, parseJson);
        audit(req, "service_invoice", invoice.id, `workflow.${action}`, invoiceDto(invoice, parseJson), invoicePayload);
        enqueue("service_invoice", invoice.id, `service.invoice.${action}`, {
          invoice_id: invoice.id,
          invoice_number: invoice.invoice_number,
          status,
          actor_user_id: actorId(req)
        });
        res.json(apiSuccess(req, {
          invoice: invoicePayload,
          collection_actions: getCollectionActions(req, invoice.id).map((row) => collectionActionDto(row, parseJson)),
          last_action: { entity: "service_invoice", id: invoice.id, action: `workflow.${action}` }
        }));
      }
    );
  });

  router.post("/invoices/:id/mark-paid",
    requireDataLayer,
    requireWorkstream("SERVICES_COLLECTIONS_ENABLED", "Collections"),
    requireRole("Admin", "TA Lead", "Finance"),
    (req, res) => {
      const invoice = getInvoiceById(req, req.params.id);
      if (!invoice) {
        return res.status(404).json(apiError(req, "SERVICE_INVOICE_NOT_FOUND", "Service invoice not found for payment allocation."));
      }
      const result = recordInvoicePayment(req, invoice.id, {
        payment_reference: req.body?.payment_reference || `manual-paid-${invoice.invoice_number}`,
        amount: Number(invoice.balance_due || invoice.total_amount || 0),
        method: req.body?.method || "Bank Transfer",
        received_on: req.body?.received_on || todayIsoDate(),
        notes: req.body?.notes || "Invoice marked paid from the recruitment-services collection workflow."
      });
      if (result.error) return res.status(result.status).json(result.error);
      res.status(result.status).json(apiSuccess(req, result.body));
    }
  );

  router.post("/invoices/:id/record-payment",
    requireDataLayer,
    requireWorkstream("SERVICES_COLLECTIONS_ENABLED", "Collections"),
    requireRole("Admin", "TA Lead", "Finance"),
    (req, res) => {
      const result = recordInvoicePayment(req, req.params.id, req.body || {});
      if (result.error) return res.status(result.status).json(result.error);
      res.status(result.status).json(apiSuccess(req, result.body));
    }
  );

  router.get("/collections",
    requireDataLayer,
    requireWorkstream("SERVICES_COLLECTIONS_ENABLED", "Collections"),
    requireRole("Admin", "TA Lead", "Finance"),
    (req, res) => {
      const rows = all(`
        SELECT service_collection_actions.*, service_invoices.invoice_number, service_invoices.status AS invoice_status,
          service_invoices.balance_due, service_invoices.currency, users.full_name AS created_by_name
        FROM service_collection_actions
        JOIN service_invoices ON service_invoices.id = service_collection_actions.service_invoice_id
        LEFT JOIN users ON users.id = service_collection_actions.created_by
        WHERE service_collection_actions.tenant_id = ?
        ORDER BY service_collection_actions.updated_at DESC, service_collection_actions.id DESC
      `, currentTenant(req));
      res.json(apiSuccess(req, {
        collections: rows.map((row) => ({
          ...collectionActionDto(row, parseJson),
          invoice_number: row.invoice_number,
          invoice_status: row.invoice_status,
          balance_due: row.balance_due,
          currency: row.currency
        }))
      }));
    }
  );

  router.post("/collections/:invoiceId/action",
    requireDataLayer,
    requireWorkstream("SERVICES_COLLECTIONS_ENABLED", "Collections"),
    requireRole("Admin", "TA Lead", "Finance"),
    (req, res) => {
      const body = collectionActionCreateSchema.parse(req.body || {});
      const invoice = getInvoiceById(req, req.params.invoiceId);
      if (!invoice) {
        return res.status(404).json(apiError(req, "SERVICE_INVOICE_NOT_FOUND", "Service invoice not found for collection action."));
      }
      const timestamp = nowIso();
      const actionId = insert("service_collection_actions", {
        tenant_id: currentTenant(req),
        service_invoice_id: invoice.id,
        action_type: body.action_type,
        status: body.status,
        due_date: body.due_date ? body.due_date.slice(0, 10) : null,
        notes: body.notes,
        metadata_json: json(body.metadata),
        created_by: actorId(req),
        created_at: timestamp,
        updated_at: timestamp
      });
      const action = one(`
        SELECT service_collection_actions.*, users.full_name AS created_by_name
        FROM service_collection_actions
        LEFT JOIN users ON users.id = service_collection_actions.created_by
        WHERE service_collection_actions.id = ? AND service_collection_actions.tenant_id = ?
      `, actionId, currentTenant(req));
      const actionPayload = collectionActionDto(action, parseJson);
      audit(req, "service_collection_action", actionId, "created", null, actionPayload);
      enqueue("service_collection_action", actionId, "service.collection.action_created", {
        collection_action_id: actionId,
        invoice_id: invoice.id,
        action_type: body.action_type
      });
      res.status(201).json(apiSuccess(req, {
        collection_action: actionPayload,
        invoice: invoiceDto(invoice, parseJson),
        last_action: { entity: "service_collection_action", id: actionId, action: "created" }
      }));
    }
  );

  return router;
}

export default createRecruitmentServicesRouter;
