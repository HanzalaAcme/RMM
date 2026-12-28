import express from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { createDocumentStorageProvider } from "../../services/document.service.js";
import { submissionMatchesClient } from "../../services/client-submission-target.service.js";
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

const defaultApprovalPolicy = {
  client: {
    verify: ["Admin", "Divisional Manager", "Sales - Business Development Manager"],
    approve: ["Admin", "Divisional Manager"],
    reject: ["Admin", "Divisional Manager"],
    suspend: ["Divisional Manager"],
    reinstate: ["Divisional Manager"],
    "commercial-ready": ["Admin", "Divisional Manager"],
    "internal-policy-ready": ["Admin", "Divisional Manager"],
    "ask-clarification": ["Admin", "Divisional Manager", "Sales - Business Development Manager"]
  },
  requirement: {
    submit: ["Admin", "Divisional Manager", "Sales - Business Development Manager"],
    analyze: ["Admin", "Divisional Manager", "Sales - Business Development Manager"],
    clarification: ["Admin", "Divisional Manager", "Sales - Business Development Manager"],
    review: ["Admin", "Divisional Manager"],
    assign: ["Admin", "Divisional Manager", "Sales - Business Development Manager"]
  },
  delivery: {
    submission_decision: ["Admin", "Divisional Manager", "Sales - Business Development Manager"],
    placement_confirm: ["Admin", "Divisional Manager"]
  },
  finance: {
    billing_instruction: ["Admin", "Divisional Manager", "Sales - Business Development Manager"],
    invoice: ["Admin", "Divisional Manager"],
    payment: ["Admin", "Divisional Manager"],
    collections: ["Admin", "Divisional Manager"]
  }
};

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

const contractPatchSchema = contractCreateSchema.partial().extend({
  /*
   * Client review is stored on the same contract record. These states are
   * produced by the send-to-client and client-decision routes, so an existing
   * contract must remain editable after entering that workflow. Contract
   * creation stays restricted to the four lifecycle states above.
   */
  status: z.enum([
    "Draft",
    "Active",
    "Paused",
    "Expired",
    "Sent to Client",
    "Client Accepted",
    "Client Change Requested"
  ]).optional()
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

const clientSubmissionCandidateAddSchema = z.object({
  application_id: z.coerce.number().int().positive(),
  notes: z.string().trim().max(2000).optional().default("Added from suitable candidate queue.")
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

const assignmentWorkflowActionSchema = actionNoteSchema.extend({
  action: z.enum(["accept", "start-recruitment", "raise-query", "submit-to-sales", "mark-joined", "replacement-required", "schedule-interviews"]).optional(),
  candidate_ids: z.array(z.coerce.number().int().positive()).optional().default([]),
  application_ids: z.array(z.coerce.number().int().positive()).optional().default([]),
  interviewDate: z.string().trim().min(8).max(64).optional(),
  interviewMode: z.string().trim().max(40).optional(),
  interview_date: z.string().trim().min(8).max(64).optional(),
  interview_mode: z.string().trim().max(40).optional(),
  duration_minutes: z.coerce.number().int().min(15).max(180).optional().default(60),
  timezone: z.string().trim().max(80).optional().default("Asia/Dubai"),
  location: z.string().trim().max(255).optional(),
  meeting_link: z.url({ protocol: /^https?$/ }).max(2000).optional(),
  panelist_user_ids: z.array(z.coerce.number().int().positive()).optional().default([])
});

const attachmentSchema = z.object({
  name: z.string().trim().min(1).max(255),
  size: z.coerce.number().int().min(0).max(25 * 1024 * 1024).optional().default(0),
  type: z.string().trim().max(120).optional().default("application/octet-stream"),
  last_modified: z.union([z.string(), z.number(), z.null()]).optional().default(null),
  data_base64: z.string().max(40_000_000).optional()
}).optional().nullable();

const clarificationRequestSchema = actionNoteSchema.extend({
  email: z.string().trim().email().optional(),
  subject: z.string().trim().min(3).max(180).optional(),
  attachment: attachmentSchema
});

function providerState(enabled) {
  return enabled ? "sandbox" : "disabled";
}

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function formatMoney(value, currency = "AED") {
  return `${currency || "AED"} ${Number(value || 0).toLocaleString()}`;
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

function clientRegionFromMetadata(region, metadata = {}) {
  const country = String(metadata.country || metadata.registration_country || "").trim().toLowerCase();
  if (!country) return region;
  const groups = [
    ["GCC", ["united arab emirates", "uae", "saudi arabia", "ksa", "qatar", "kuwait", "bahrain", "oman"]],
    ["Middle East", ["jordan", "lebanon", "iraq", "yemen", "palestine", "israel", "syria", "iran", "turkey", "türkiye"]],
    ["South Asia", ["india", "pakistan", "bangladesh", "sri lanka", "nepal", "bhutan", "maldives", "afghanistan"]],
    ["Southeast Asia", ["singapore", "malaysia", "indonesia", "philippines", "thailand", "vietnam", "cambodia", "laos", "myanmar", "brunei"]],
    ["East Asia", ["china", "japan", "south korea", "korea", "hong kong", "taiwan", "mongolia"]],
    ["Europe", ["united kingdom", "uk", "ireland", "france", "germany", "spain", "italy", "netherlands", "belgium", "switzerland", "austria", "poland", "portugal", "sweden", "norway", "denmark", "finland", "greece", "romania", "czech republic"]],
    ["North America", ["united states", "united states of america", "usa", "us", "canada", "mexico"]],
    ["Africa", ["south africa", "egypt", "morocco", "algeria", "tunisia", "kenya", "nigeria", "ghana", "ethiopia", "tanzania", "uganda", "rwanda"]],
    ["Oceania", ["australia", "new zealand", "fiji", "papua new guinea"]],
    ["South America", ["brazil", "argentina", "chile", "colombia", "peru", "ecuador", "uruguay", "paraguay", "bolivia", "venezuela"]]
  ];
  return groups.find(([, countries]) => countries.includes(country))?.[0]
    || metadata.country
    || region;
}

function clientDto(row, parseJson) {
  const metadata = parseJsonValue(parseJson, row.metadata_json, {});
  const clientType = normalizeClientType(row.client_type || metadata.client_type);
  const decoratedMetadata = decorateClientMetadata(metadata, clientType);
  const accountOwner = metadata.account_owner_name || metadata.account_owner || metadata.sales_owner_name || metadata.owner_name || null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    client_code: row.client_code,
    name: row.name,
    client_type: clientType,
    workflow_model: metadata.workflow_model || clientWorkflowBlueprint(clientType).workflow_model,
    industry: row.industry,
    region: clientRegionFromMetadata(row.region, metadata),
    primary_contact: {
      name: row.primary_contact_name || "",
      email: row.primary_contact_email || "",
      phone: row.primary_contact_phone || ""
    },
    status: row.status,
    account_owner: accountOwner,
    account_owner_email: metadata.account_owner_email || metadata.sales_owner_email || null,
    assigned_recruiter_name: metadata.assigned_recruiter_name || metadata.preferred_recruiter_name || null,
    assigned_recruiter_email: metadata.assigned_recruiter_email || metadata.preferred_recruiter_email || null,
    assigned_recruiter_user_id: metadata.assigned_recruiter_user_id || metadata.preferred_recruiter_user_id || null,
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

function isPresent(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function commercialReadinessIssues(client, contracts, parseJson) {
  const missing = [];
  if (!isPresent(client.primary_contact_name)) missing.push("Primary contact name is missing.");
  if (!isPresent(client.primary_contact_email)) missing.push("Primary contact email is missing.");

  const activeContracts = contracts.filter((contract) => String(contract.status || "").toLowerCase() === "active");
  if (!activeContracts.length) {
    missing.push("No active commercial contract is linked to this client.");
    return missing;
  }

  const contract = activeContracts[0];
  const rateCard = parseJsonValue(parseJson, contract.rate_card_json, {});
  const terms = parseJsonValue(parseJson, contract.terms_json, {});
  const acceptance = terms.client_acceptance || {};
  if (!isPresent(contract.fee_model)) missing.push("Contract fee model is missing.");
  if (!Number(contract.fee_percentage)) missing.push("Contract fee percentage is missing.");
  if (!isPresent(contract.currency)) missing.push("Contract currency is missing.");
  if (!Number(contract.payment_terms_days)) missing.push("Payment terms are missing.");
  if (!Number(contract.replacement_days)) missing.push("Replacement guarantee days are missing.");
  if (!rateCard || !Object.keys(rateCard).length) missing.push("Rate card is missing.");
  if (!terms || !Object.keys(terms).length) missing.push("Commercial terms are missing.");
  if (contract.status !== "Client Accepted" && acceptance.status !== "Accepted") {
    missing.push("Client has not accepted the commercial contract yet.");
  }
  return missing;
}

function internalPolicyReadinessIssues(client, parseJson) {
  const missing = [];
  const metadata = parseJsonValue(parseJson, client.metadata_json, {});
  const owner = metadata.budget_owner || metadata.cost_center_owner || metadata.internal_owner;
  const costCenter = metadata.cost_center || metadata.chargeback_cost_center;
  const approvalRule = metadata.approval_rule || metadata.internal_approval_rule;
  if (!isPresent(client.primary_contact_name)) missing.push("Internal owner/contact name is missing.");
  if (!isPresent(client.primary_contact_email)) missing.push("Internal owner/contact email is missing.");
  if (!isPresent(owner)) missing.push("Budget or cost-center owner is missing.");
  if (!isPresent(costCenter)) missing.push("Cost center or chargeback code is missing.");
  if (!isPresent(approvalRule)) missing.push("Internal approval rule is missing.");
  return missing;
}

function requirementDto(row, parseJson) {
  const serviceClientMetadata = parseJsonValue(parseJson, row.service_client_metadata_json, {});
  const salesOwnerName = serviceClientMetadata.account_owner_name
    || serviceClientMetadata.account_owner
    || serviceClientMetadata.sales_owner_name
    || null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    service_client_id: row.service_client_id,
    service_client_name: row.service_client_name || null,
    service_client_type: row.service_client_type || null,
    sales_owner_name: salesOwnerName,
    sales_owner_email: serviceClientMetadata.account_owner_email || serviceClientMetadata.sales_owner_email || null,
    sales_owner_user_id: serviceClientMetadata.account_owner_user_id || serviceClientMetadata.sales_owner_user_id || null,
    sales_handoff_status: salesOwnerName ? `Assigned to Sales: ${salesOwnerName}` : null,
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
    primary_contact_name: row.primary_contact_name || null,
    primary_contact_email: row.primary_contact_email || null,
    requirement_code: row.requirement_code || null,
    requirement_title: row.requirement_title || null,
    requisition_id: row.requisition_id || null,
    requisition_code: row.requisition_code || null,
    assignment_id: row.assignment_id || null,
    assignment_code: row.assignment_code || null,
    assignment_status: row.assignment_status || null,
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
    resume: row.resume_document_id ? {
      id: row.resume_document_id,
      file_name: row.resume_file_name,
      category: row.resume_category,
      status: row.resume_status,
      created_at: row.resume_created_at
    } : null,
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
      task_type: "Client shortlist follow-up",
      next_step: "Profile moved to Client Shortlist. Recruiter should prepare interview or offer planning."
    },
    Reject: {
      candidate_status: "Rejected",
      application_stage: null,
      application_status: "Client Rejected",
      task_title: "Record client rejection",
      task_type: "Client decision follow-up",
      next_step: "Candidate path closed as Client Rejected. Recruiter should replace the profile if the requirement remains open."
    },
    Hold: {
      candidate_status: "Hold",
      application_stage: null,
      application_status: "Client Hold",
      task_title: "Review held client submission",
      task_type: "Client decision follow-up",
      next_step: "Profile kept on the current pipeline stage with Client Hold status for recruiter follow-up."
    },
    "Request More Profiles": {
      candidate_status: "More Profiles Requested",
      application_stage: null,
      application_status: "Client requested more profiles",
      task_title: "Source additional profiles",
      task_type: "Client more profiles request",
      next_step: "Requirement looped back to sourcing. Recruiter should add more qualified profiles to the client packet."
    },
    "Request Clarification": {
      candidate_status: "Clarification Requested",
      application_stage: null,
      application_status: "Client clarification requested",
      task_title: "Respond to client clarification",
      task_type: "Client clarification request",
      next_step: "Profile paused for clarification. Recruiter should answer the client question before progressing."
    },
    "Request Interview": {
      candidate_status: "Interview Requested",
      application_stage: "Interview",
      application_status: "Client Interview Requested",
      task_title: "Schedule client interview",
      task_type: "Client interview request",
      next_step: "Application moved to Interview. Recruiter should schedule client interview slots."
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
  const today = new Date().toISOString().slice(0, 10);
  return {
    module: "recruitment-services",
    release_gate: "gate-5",
    summary: {
      active_clients: countRows(one, "SELECT COUNT(*) AS count FROM service_clients WHERE tenant_id = ? AND status = 'Active'", tenantIdValue),
      open_service_requirements: countRows(one, "SELECT COUNT(*) AS count FROM service_requirements WHERE tenant_id = ? AND status NOT IN ('Filled','Closed','Fulfilled','Cancelled','Pending Client Registration Approval','Archived Registration Draft')", tenantIdValue),
      active_service_assignments: countRows(one, "SELECT COUNT(*) AS count FROM service_recruiter_assignments WHERE tenant_id = ? AND status NOT IN ('Returned to Queue','Sales Handoff Ready','Sales Approved','Submitted to Client','Joined','Completed','Closed','Cancelled')", tenantIdValue),
      unassigned_service_requirements: countRows(one, `
        SELECT COUNT(*) AS count
        FROM service_requirements sr
        LEFT JOIN service_recruiter_assignments sra
          ON sra.service_requirement_id = sr.id
          AND sra.tenant_id = sr.tenant_id
          AND sra.status NOT IN ('Returned to Queue','Sales Handoff Ready','Sales Approved','Submitted to Client','Joined','Completed','Closed','Cancelled')
        WHERE sr.tenant_id = ?
          AND sr.status = 'Approved for Recruitment'
          AND sra.id IS NULL
      `, tenantIdValue),
      client_submissions: countRows(one, "SELECT COUNT(*) AS count FROM service_client_submissions WHERE tenant_id = ?", tenantIdValue),
      client_shortlists: countRows(one, "SELECT COUNT(*) AS count FROM service_submission_candidates WHERE tenant_id = ? AND status = 'Shortlisted'", tenantIdValue),
      placements_ready_for_billing: countRows(one, "SELECT COUNT(*) AS count FROM service_placements WHERE tenant_id = ? AND status = 'Billing Eligible'", tenantIdValue),
      open_service_invoices: countRows(one, "SELECT COUNT(*) AS count FROM service_invoices WHERE tenant_id = ? AND status NOT IN ('Paid','Cancelled','Written Off')", tenantIdValue),
      collections_overdue: countRows(one, "SELECT COUNT(*) AS count FROM service_collection_actions WHERE tenant_id = ? AND status IN ('Pending','Open') AND due_date IS NOT NULL AND due_date < ?", tenantIdValue, today),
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

function dashboardUnavailablePayload() {
  return {
    module: "recruitment-services",
    release_gate: "gate-5",
    summary: {
      active_clients: 0,
      open_service_requirements: 0,
      active_service_assignments: 0,
      unassigned_service_requirements: 0,
      client_submissions: 0,
      client_shortlists: 0,
      placements_ready_for_billing: 0,
      open_service_invoices: 0,
      collections_overdue: 0,
      service_revenue_collected: 0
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
      enabled: false,
      state: providerState("services_disabled")
    })),
    fallback_mode: "neon-service-workflow-not-ready"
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
  enqueue = () => {},
  sendEmail = async () => ({ sent: false, skipped: true, reason: "email_provider_unavailable" }),
  providerCallLog = () => {},
  createClientIntakeRequisition = null,
  transaction = (work) => work()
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
    return typeof tenantId === "function" ? tenantId(req) : null;
  }

  function currentRole(req) {
    return req.auth?.role || "Recruiter";
  }

  function isSalesRole(req) {
    return currentRole(req) === "Sales - Business Development Manager";
  }

  function isRecruiterRole(req) {
    return currentRole(req) === "Recruiter";
  }

  function actorProfile(req) {
    return {
      id: actorId(req),
      name: req.auth?.actor?.full_name || null,
      email: req.auth?.actor?.email || null
    };
  }

  function notifyWorkflowDone(req, { title, body, destination, entityType, entityId, route, severity = "Info" }) {
    const destinationText = destination ? ` Moved to: ${destination}.` : "";
    insert("notifications", {
      tenant_id: currentTenant(req),
      user_id: actorId(req),
      title,
      body: `${body}${destinationText}`,
      severity,
      entity_type: entityType || null,
      entity_id: entityId || null,
      route: route || null,
      read_at: null,
      created_at: nowIso()
    });
  }

  function labelsForAssignmentAction(action) {
    return ({
      accept: "accepted",
      "start-recruitment": "started",
      "raise-query": "sent for clarification",
      "submit-to-sales": "submitted to Sales",
      "mark-joined": "marked joined",
      "replacement-required": "flagged for replacement",
      "schedule-interviews": "scheduled"
    })[action] || "updated";
  }

  function labelForAssignmentWorkflow(req, action, metadata = {}) {
    if (action === "submit-to-sales") {
      const actorRole = String(metadata.handoff_actor_role || "").toLowerCase();
      const targetStatus = String(metadata.target_status || "").toLowerCase();
      if (isSalesRole(req) || actorRole.includes("sales") || targetStatus === "sales approved") {
        return "moved to Client Submissions";
      }
      return "moved to Sales Handoff";
    }
    return labelsForAssignmentAction(action);
  }

  function withSalesOwnership(req, metadata = {}) {
    if (!isSalesRole(req)) return metadata;
    const actor = actorProfile(req);
    return {
      ...metadata,
      account_owner: actor.name || metadata.account_owner || "Sales - Business Development Manager",
      account_owner_name: actor.name || metadata.account_owner_name || "Sales - Business Development Manager",
      account_owner_email: actor.email || metadata.account_owner_email || null,
      account_owner_user_id: actor.id || metadata.account_owner_user_id || null,
      sales_owner_name: actor.name || metadata.sales_owner_name || "Sales - Business Development Manager",
      sales_owner_email: actor.email || metadata.sales_owner_email || null,
      sales_owner_user_id: actor.id || metadata.sales_owner_user_id || null
    };
  }

  function salesClientScope(req, alias = "service_clients") {
    if (!isSalesRole(req)) return { sql: "", params: [] };
    const actor = actorProfile(req);
    return {
      sql: `
        AND (
          (
            ${alias}.created_by = ?
            AND ${salesOwnerUnassignedPredicate(alias)}
          )
          OR json_extract(${alias}.metadata_json, '$.account_owner_user_id') = ?
          OR json_extract(${alias}.metadata_json, '$.sales_owner_user_id') = ?
          OR lower(COALESCE(json_extract(${alias}.metadata_json, '$.account_owner_email'), '')) = lower(?)
          OR lower(COALESCE(json_extract(${alias}.metadata_json, '$.sales_owner_email'), '')) = lower(?)
        )
      `,
      params: [actor.id, String(actor.id || ""), String(actor.id || ""), actor.email || "", actor.email || ""]
    };
  }

  function salesOwnerUnassignedPredicate(alias = "service_clients") {
    return `
      COALESCE(
        NULLIF(CAST(json_extract(${alias}.metadata_json, '$.account_owner_user_id') AS TEXT), ''),
        NULLIF(CAST(json_extract(${alias}.metadata_json, '$.sales_owner_user_id') AS TEXT), ''),
        NULLIF(CAST(json_extract(${alias}.metadata_json, '$.account_owner_email') AS TEXT), ''),
        NULLIF(CAST(json_extract(${alias}.metadata_json, '$.sales_owner_email') AS TEXT), '')
      ) IS NULL
    `;
  }

  function salesClientSubmissionScope(req) {
    if (!isSalesRole(req)) return salesClientScope(req);
    const scope = salesClientScope(req);
    const normalized = String(scope.sql || "").trim().replace(/^AND\s*/, "");
    const salesSubmissionStatuses = `(
      service_client_submissions.status IN ('Recruiter Approved Submission', 'Sales Approved', 'Submitted to Sales', 'Sales Review')
      AND ${salesOwnerUnassignedPredicate("service_clients")}
    )`;
    const baseSql = normalized
      ? `(${normalized} OR ${salesSubmissionStatuses})`
      : salesSubmissionStatuses;
    return {
      ...scope,
      sql: `AND ${baseSql}`
    };
  }

  function salesRequirementScope(req) {
    if (!isSalesRole(req)) return salesClientScope(req);
    const scope = salesClientScope(req);
    const normalized = String(scope.sql || "").trim().replace(/^AND\s*/, "");
    const salesRequirementStatuses = `(
      service_requirements.status IN ('Sales Review', 'Approved for Recruitment', 'Sales Approved', 'Submitted', 'Clarification Required', 'Clarification Response', 'Client Rejection Response')
      AND ${salesOwnerUnassignedPredicate("service_clients")}
    )`;
    const baseSql = normalized
      ? `(${normalized} OR ${salesRequirementStatuses})`
      : salesRequirementStatuses;
    return {
      ...scope,
      sql: `AND ${baseSql}`
    };
  }

  function clientRegistrationApprovalPredicate(alias = "service_clients") {
    return `
      (
        lower(trim(${alias}.status)) IN ('pending approval', 'pending client registration approval')
      )
    `;
  }

  function recruiterAssignmentScope(req, alias = "service_recruiter_assignments") {
    if (!isRecruiterRole(req)) return { sql: "", params: [] };
    const actor = actorProfile(req);
    return {
      sql: `
        AND (
          ${alias}.primary_recruiter_id = ?
          OR ${alias}.sourcer_id = ?
          OR ${alias}.secondary_recruiter_id = ?
        )
      `,
      params: [actor.id, actor.id, actor.id]
    };
  }

  function recruiterClientScope(req, alias = "service_clients") {
    if (!isRecruiterRole(req)) return { sql: "", params: [] };
    const actor = actorProfile(req);
    return {
      sql: `
        AND (
          json_extract(${alias}.metadata_json, '$.assigned_recruiter_user_id') = ?
          OR json_extract(${alias}.metadata_json, '$.preferred_recruiter_user_id') = ?
          OR lower(COALESCE(json_extract(${alias}.metadata_json, '$.assigned_recruiter_email'), '')) = lower(?)
          OR lower(COALESCE(json_extract(${alias}.metadata_json, '$.preferred_recruiter_email'), '')) = lower(?)
          OR EXISTS (
            SELECT 1
            FROM service_requirements scoped_requirement
            JOIN service_recruiter_assignments scoped_assignment
              ON scoped_assignment.service_requirement_id = scoped_requirement.id
              AND scoped_assignment.tenant_id = scoped_requirement.tenant_id
            WHERE scoped_requirement.tenant_id = ${alias}.tenant_id
              AND scoped_requirement.service_client_id = ${alias}.id
              AND scoped_assignment.status NOT IN (
                'Returned to Queue',
                'Sales Handoff Ready',
                'Sales Approved',
                'Submitted to Client',
                'Joined',
                'Completed',
                'Closed',
                'Cancelled'
              )
              AND (
                scoped_assignment.primary_recruiter_id = ?
                OR scoped_assignment.sourcer_id = ?
                OR scoped_assignment.secondary_recruiter_id = ?
              )
          )
        )
      `,
      params: [String(actor.id || ""), String(actor.id || ""), actor.email || "", actor.email || "", actor.id, actor.id, actor.id]
    };
  }

  function serviceClientVisibilityScope(req, alias = "service_clients") {
    if (isRecruiterRole(req)) return recruiterClientScope(req, alias);
    return salesClientScope(req, alias);
  }

  function mergeApprovalPolicy(base, override) {
    return Object.fromEntries(Object.entries(base).map(([area, actions]) => [
      area,
      { ...actions, ...(override?.[area] || {}) }
    ]));
  }

  function readApprovalPolicy(req) {
    try {
      const row = one("SELECT policy_json FROM service_approval_policies WHERE tenant_id = ?", currentTenant(req));
      return mergeApprovalPolicy(defaultApprovalPolicy, parseJson(row?.policy_json, {}));
    } catch {
      return defaultApprovalPolicy;
    }
  }

  function writeApprovalPolicy(req, policy) {
    one(`
      INSERT INTO service_approval_policies (tenant_id, policy_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT (tenant_id) DO UPDATE SET
        policy_json = EXCLUDED.policy_json,
        updated_at = EXCLUDED.updated_at
      RETURNING tenant_id
    `, currentTenant(req), json(policy), nowIso());
    return policy;
  }

  function policyAllowsRole(role, allowedRoles, area, action) {
    if (!allowedRoles.length || allowedRoles.includes(role)) return true;
    if (role !== "Divisional Manager") return false;
    const dmOwnedActions = new Set([
      "client.verify",
      "client.approve",
      "client.reject",
      "client.suspend",
      "client.reinstate",
      "client.commercial-ready",
      "client.internal-policy-ready",
      "client.ask-clarification",
      "requirement.submit",
      "requirement.analyze",
      "requirement.clarification",
      "requirement.review",
      "requirement.assign",
      "delivery.submission_decision",
      "delivery.placement_confirm",
      "finance.billing_instruction",
      "finance.invoice",
      "finance.payment",
      "finance.collections"
    ]);
    return dmOwnedActions.has(`${area}.${action}`);
  }

  function requirePolicyRole(area, action) {
    return (req, res, next) => {
      const policy = readApprovalPolicy(req);
      const allowedRoles = policy?.[area]?.[action] || defaultApprovalPolicy?.[area]?.[action] || [];
      const role = req.auth?.role || "Recruiter";
      if (policyAllowsRole(role, allowedRoles, area, action)) return next();
      return res.status(403).json(apiError(
        req,
        "INSUFFICIENT_SERVICE_APPROVAL_SCOPE",
        `${action} requires one of: ${allowedRoles.join(", ")}.`,
        { area, action, required_roles: allowedRoles, actor_role: role }
      ));
    };
  }

  function htmlEscape(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function htmlPage({ eyebrow, title, subtitle, status, accent = "#2563eb", intro, facts = [], sections = [] }) {
    const factCards = facts
      .filter((item) => item?.value !== undefined && item?.value !== null && item.value !== "")
      .map((item) => `<div class="fact"><span>${htmlEscape(item.label)}</span><strong>${htmlEscape(item.value)}</strong></div>`)
      .join("");
    const sectionCards = sections
      .filter((section) => section?.body || section?.items?.length)
      .map((section) => `
        <section class="section">
          <h2>${htmlEscape(section.title)}</h2>
          ${section.body ? `<p>${htmlEscape(section.body)}</p>` : ""}
          ${(section.items || []).length ? `<ul>${section.items.map((item) => `<li>${htmlEscape(item)}</li>`).join("")}</ul>` : ""}
        </section>
      `)
      .join("");
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${htmlEscape(title)}</title>
  <style>
    :root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; background: #eef3f9; color: #111827; }
    main { max-width: 1120px; margin: 34px auto; padding: 0 24px 42px; }
    .panel { background: #fff; border: 1px solid #d8e5f4; border-radius: 24px; box-shadow: 0 24px 60px rgba(15, 23, 42, .08); overflow: hidden; }
    .hero { padding: 30px 34px; background: linear-gradient(135deg, color-mix(in srgb, ${accent} 13%, #fff), #fff 62%); border-bottom: 1px solid #e2e8f0; }
    .eyebrow { color: ${accent}; font-size: 12px; font-weight: 850; letter-spacing: .08em; text-transform: uppercase; }
    h1 { font-size: clamp(30px, 4vw, 48px); line-height: 1.05; margin: 10px 0 12px; letter-spacing: 0; }
    p { color: #5c6d83; font-size: 18px; line-height: 1.55; margin: 0; }
    .status { display: inline-flex; margin-top: 18px; padding: 9px 13px; border-radius: 999px; background: color-mix(in srgb, ${accent} 12%, #fff); color: ${accent}; font-weight: 850; }
    .content { display: grid; gap: 20px; padding: 26px 34px 34px; }
    .intro, .section { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 18px; padding: 18px; }
    .intro strong, .section h2 { display: block; font-size: 13px; color: #64748b; letter-spacing: .04em; text-transform: uppercase; margin: 0 0 8px; }
    .intro span { color: #0f172a; font-size: 22px; font-weight: 850; line-height: 1.25; }
    .grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); }
    .fact { background: #f8fbff; border: 1px solid #dbeafe; border-radius: 16px; padding: 16px; display: grid; gap: 8px; }
    .fact span { color: #64748b; font-size: 12px; font-weight: 850; letter-spacing: .04em; text-transform: uppercase; }
    .fact strong { color: #111827; font-size: 18px; line-height: 1.3; overflow-wrap: anywhere; }
    ul { margin: 8px 0 0; padding-left: 20px; color: #344256; font-size: 17px; line-height: 1.55; }
  </style>
</head>
<body>
  <main>
    <article class="panel">
      <div class="hero">
        <span class="eyebrow">${htmlEscape(eyebrow)}</span>
        <h1>${htmlEscape(title)}</h1>
        <p>${htmlEscape(subtitle)}</p>
        <span class="status">${htmlEscape(status)}</span>
      </div>
      <div class="content">
        ${intro ? `<div class="intro"><strong>Current result</strong><span>${htmlEscape(intro)}</span></div>` : ""}
        ${factCards ? `<div class="grid">${factCards}</div>` : ""}
        ${sectionCards}
      </div>
    </article>
  </main>
</body>
</html>`;
  }

  function sendHtml(res, page) {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(page);
  }

  async function storeServiceAttachment(req, attachment, entityType, entityId) {
    if (!attachment?.data_base64) return attachment || null;
    const buffer = Buffer.from(String(attachment.data_base64), "base64");
    if (attachment.size && buffer.length !== Number(attachment.size)) {
      throw Object.assign(new Error("Attachment payload size does not match the uploaded file metadata."), { statusCode: 422 });
    }
    const safeName = path.basename(attachment.name).replace(/[^\w.\- ]+/g, "_").slice(0, 160) || "attachment.bin";
    const checksum = crypto.createHash("sha256").update(buffer).digest("hex");

    if (["s3", "vercel-blob"].includes(process.env.DOCUMENT_STORAGE_PROVIDER)) {
      const provider = createDocumentStorageProvider(process.env);
      const stored = await provider.putBuffer({
        buffer,
        tenantId: currentTenant(req),
        category: `Service ${entityType}`,
        fileName: safeName,
        contentType: attachment.type || "application/octet-stream"
      });
      return {
        name: safeName,
        size: buffer.length,
        type: attachment.type || "application/octet-stream",
        last_modified: attachment.last_modified || null,
        storage_provider: stored.provider,
        storage_path: stored.storagePath,
        download_url: stored.downloadUrl || null,
        checksum: stored.checksum || checksum
      };
    }

    const root = path.resolve(process.cwd(), "data", "service-attachments", String(currentTenant(req)));
    fs.mkdirSync(root, { recursive: true });
    const storedName = `${entityType}-${entityId}-${Date.now()}-${checksum.slice(0, 12)}-${safeName}`;
    const storagePath = path.join(root, storedName);
    fs.writeFileSync(storagePath, buffer);
    return {
      name: safeName,
      size: buffer.length,
      type: attachment.type || "application/octet-stream",
      last_modified: attachment.last_modified || null,
      storage_provider: "local",
      storage_path: storagePath,
      checksum
    };
  }

  function getClientById(req, clientId) {
    return one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", clientId, currentTenant(req));
  }

  function canAccessServiceClient(req, clientId) {
    if (!isSalesRole(req) && !isRecruiterRole(req)) return true;
    const scope = serviceClientVisibilityScope(req);
    return Boolean(one(`
      SELECT service_clients.id
      FROM service_clients
      WHERE service_clients.id = ?
        AND service_clients.tenant_id = ?
        ${scope.sql}
      LIMIT 1
    `, clientId, currentTenant(req), ...scope.params));
  }

  function canAccessServiceRequirement(req, requirementId) {
    if (!isSalesRole(req) && !isRecruiterRole(req)) return true;
    if (isRecruiterRole(req)) {
      const scope = recruiterAssignmentScope(req, "service_recruiter_assignments");
      return Boolean(one(`
        SELECT service_requirements.id
        FROM service_requirements
        JOIN service_recruiter_assignments
          ON service_recruiter_assignments.service_requirement_id = service_requirements.id
          AND service_recruiter_assignments.tenant_id = service_requirements.tenant_id
        WHERE service_requirements.id = ?
          AND service_requirements.tenant_id = ?
          ${scope.sql}
        LIMIT 1
      `, requirementId, currentTenant(req), ...scope.params));
    }
    const scope = salesRequirementScope(req);
    return Boolean(one(`
      SELECT service_requirements.id
      FROM service_requirements
      JOIN service_clients ON service_clients.id = service_requirements.service_client_id
      WHERE service_requirements.id = ?
        AND service_requirements.tenant_id = ?
        ${scope.sql}
      LIMIT 1
    `, requirementId, currentTenant(req), ...scope.params));
  }

  function canAccessServiceSubmission(req, submissionId) {
    if (!isSalesRole(req) && !isRecruiterRole(req)) return true;
    const scope = salesClientSubmissionScope(req);
    const recruiterScope = recruiterAssignmentScope(req, "latest_assignment");
    return Boolean(one(`
      SELECT service_client_submissions.id
      FROM service_client_submissions
      JOIN service_clients ON service_clients.id = service_client_submissions.service_client_id
      JOIN service_requirements ON service_requirements.id = service_client_submissions.service_requirement_id
      LEFT JOIN service_recruiter_assignments latest_assignment
        ON latest_assignment.id = (
          SELECT service_recruiter_assignments.id
          FROM service_recruiter_assignments
          WHERE service_recruiter_assignments.tenant_id = service_client_submissions.tenant_id
            AND service_recruiter_assignments.service_requirement_id = service_client_submissions.service_requirement_id
          ORDER BY service_recruiter_assignments.updated_at DESC, service_recruiter_assignments.id DESC
          LIMIT 1
        )
      WHERE service_client_submissions.id = ?
        AND service_client_submissions.tenant_id = ?
        ${scope.sql}
        ${recruiterScope.sql}
      LIMIT 1
    `, submissionId, currentTenant(req), ...scope.params, ...recruiterScope.params));
  }

  function defaultSalesOwner(req) {
    return one(`
      SELECT users.id, users.full_name, users.email
      FROM users
      JOIN user_roles ON user_roles.user_id = users.id
      JOIN roles ON roles.id = user_roles.role_id
      WHERE users.tenant_id = ?
        AND users.status = 'active'
        AND roles.name = 'Sales - Business Development Manager'
      ORDER BY users.id
      LIMIT 1
    `, currentTenant(req));
  }

  function ensureSalesOwnerMetadata(req, metadata = {}) {
    const current = metadata || {};
    if (current.account_owner_user_id || current.sales_owner_user_id || current.account_owner_email || current.sales_owner_email) return current;
    const owner = defaultSalesOwner(req);
    if (!owner) return current;
    return {
      ...current,
      account_owner: owner.full_name,
      account_owner_name: owner.full_name,
      account_owner_email: owner.email,
      account_owner_user_id: owner.id,
      sales_owner_name: owner.full_name,
      sales_owner_email: owner.email,
      sales_owner_user_id: owner.id,
      assigned_to_sales_at: nowIso()
    };
  }

  async function sendClientActivationEmail(req, client) {
    const to = client?.primary_contact_email;
    if (!to) return { sent: false, skipped: true, reason: "missing_client_email" };
    const loginUrl = `${req.protocol}://${req.get("host")}/client-portal/sign-in`;
    const started = Date.now();
    try {
      const delivery = await sendEmail({
        to,
        subject: "ACME Global Hub client portal access activated",
        text: [
          `Welcome to ACME Global Hub${client.primary_contact_name ? `, ${client.primary_contact_name}` : ""}.`,
          "",
          `Your client account for ${client.name} is now active.`,
          `Client ID: ${client.client_code}`,
          "",
          `Open the client portal login: ${loginUrl}`,
          "",
          "Use your registered business email to access the workspace.",
          "",
          "ACME Global Hub"
        ].join("\n"),
        html: `
          <p>Welcome to ACME Global Hub${client.primary_contact_name ? `, ${htmlEscape(client.primary_contact_name)}` : ""}.</p>
          <p>Your client account for <strong>${htmlEscape(client.name)}</strong> is now active.</p>
          <p><strong>Client ID:</strong> ${htmlEscape(client.client_code)}</p>
          <p><a href="${htmlEscape(loginUrl)}">Open the client portal login</a></p>
          <p>Use your registered business email to access the workspace.</p>
          <p>ACME Global Hub</p>
        `
      });
      providerCallLog(req, {
        provider_key: "smtp-email",
        operation: "service.client.activation_email",
        status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
        latency_ms: Date.now() - started,
        error_code: delivery.reason || delivery.error || null
      });
      return delivery;
    } catch (error) {
      providerCallLog(req, {
        provider_key: "smtp-email",
        operation: "service.client.activation_email",
        status: "failed",
        latency_ms: Date.now() - started,
        error_code: error.code || error.message?.slice(0, 80) || "smtp_failed"
      });
      return { sent: false, skipped: false, error: error.message?.slice(0, 160) || "email_failed" };
    }
  }

  async function sendClientPortalUpdateEmail(req, { client, subject, lines = [], operation = "service.client_portal.update" } = {}) {
    const to = client?.primary_contact_email || client?.primary_contact?.email;
    if (!to) return { sent: false, skipped: true, reason: "missing_client_email" };
    const started = Date.now();
    const greetingName = client.primary_contact_name || client?.primary_contact?.name || client.name || "there";
    const text = [
      `Hi ${greetingName},`,
      "",
      ...lines.filter(Boolean),
      "",
      "You can log in to the ACME Global Hub client portal to review the latest status.",
      "",
      "ACME Global Hub"
    ].join("\n");
    const html = [
      `<p>Hi ${htmlEscape(greetingName)},</p>`,
      ...lines.filter(Boolean).map((line) => `<p>${htmlEscape(line)}</p>`),
      "<p>You can log in to the ACME Global Hub client portal to review the latest status.</p>",
      "<p>ACME Global Hub</p>"
    ].join("");
    try {
      const delivery = await sendEmail({
        to,
        subject: subject || "ACME Global Hub client portal update",
        text,
        html
      });
      providerCallLog(req, {
        provider_key: "smtp-email",
        operation,
        status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
        latency_ms: Date.now() - started,
        error_code: delivery.reason || delivery.error || null
      });
      return delivery;
    } catch (error) {
      providerCallLog(req, {
        provider_key: "smtp-email",
        operation,
        status: "failed",
        latency_ms: Date.now() - started,
        error_code: error.message?.slice(0, 120) || "email_failed"
      });
      return { sent: false, skipped: false, error: error.message || "email_failed" };
    }
  }

  function queueClientPortalUpdateEmail(req, options) {
    Promise.resolve(sendClientPortalUpdateEmail(req, options)).catch(() => {});
  }

  async function sendCandidateInterviewInviteEmail(req, { candidate, requirement, interview, assignment, mode }) {
    const to = candidate?.email_normalized || candidate?.email || candidate?.candidate_email;
    if (!to) return { sent: false, skipped: true, reason: "missing_candidate_email" };
    const started = Date.now();
    const candidateName = candidate.full_name || candidate.name || "Candidate";
    const requirementLabel = requirement?.title || assignment?.requirement_title || requirement?.requirement_code || "the role";
    const scheduledStart = interview?.scheduled_start || interview?.interview_start || null;
    const meetingLink = interview?.meeting_link || null;
    const subject = `Interview scheduled for ${requirementLabel}`;
    const lines = [
      `Hi ${candidateName},`,
      "",
      `Your interview has been scheduled by ACME Global Hub.`,
      `Role: ${requirementLabel}`,
      scheduledStart ? `Schedule: ${scheduledStart}` : null,
      mode ? `Mode: ${mode}` : null,
      meetingLink ? `Meeting link: ${meetingLink}` : null,
      "",
      "Please be available at the scheduled time. ACME Global Hub will update you if there are any changes.",
      "",
      "ACME Global Hub"
    ].filter(Boolean);
    const html = [
      `<p>Hi ${htmlEscape(candidateName)},</p>`,
      "<p>Your interview has been scheduled by ACME Global Hub.</p>",
      `<p><strong>Role:</strong> ${htmlEscape(requirementLabel)}</p>`,
      scheduledStart ? `<p><strong>Schedule:</strong> ${htmlEscape(scheduledStart)}</p>` : "",
      mode ? `<p><strong>Mode:</strong> ${htmlEscape(mode)}</p>` : "",
      meetingLink ? `<p><strong>Meeting link:</strong> <a href="${htmlEscape(meetingLink)}">${htmlEscape(meetingLink)}</a></p>` : "",
      "<p>Please be available at the scheduled time. ACME Global Hub will update you if there are any changes.</p>",
      "<p>ACME Global Hub</p>"
    ].join("");
    try {
      const delivery = await sendEmail({
        to,
        subject,
        text: lines.join("\n"),
        html
      });
      providerCallLog(req, {
        provider_key: "smtp-email",
        operation: "candidate.interview_invite.email",
        status: delivery.sent ? "sent" : delivery.skipped ? "skipped" : "failed",
        latency_ms: Date.now() - started,
        error_code: delivery.reason || delivery.error || null
      });
      return { ...delivery, message: { to, subject, text: lines.join("\n"), html } };
    } catch (error) {
      providerCallLog(req, {
        provider_key: "smtp-email",
        operation: "candidate.interview_invite.email",
        status: "failed",
        latency_ms: Date.now() - started,
        error_code: error.message?.slice(0, 120) || "email_failed"
      });
      return { sent: false, skipped: false, error: error.message || "email_failed", message: { to, subject, text: lines.join("\n"), html } };
    }
  }

  function queueClientEmailReminders(req, { client, relatedEntityType, relatedEntityId, remindFor, title, message, subject, link = "/client-portal/sign-in", beforeHours = [24, 4] } = {}) {
    const to = client?.primary_contact_email || client?.primary_contact?.email;
    if (!to || !remindFor || !relatedEntityType || !relatedEntityId) return [];
    const targetTime = new Date(remindFor).getTime();
    if (Number.isNaN(targetTime)) return [];
    const reminderIds = [];
    beforeHours.forEach((hours) => {
      const remindAt = new Date(targetTime - Number(hours || 0) * 60 * 60 * 1000);
      if (Number.isNaN(remindAt.getTime()) || remindAt.getTime() <= Date.now()) return;
      reminderIds.push(insert("planner_reminders", {
        tenant_id: currentTenant(req),
        created_by: actorId(req),
        created_at: nowIso(),
        updated_at: nowIso(),
        reminder_type: "Client email reminder",
        related_entity_type: relatedEntityType,
        related_entity_id: relatedEntityId,
        remind_at: remindAt.toISOString(),
        channel: "email",
        status: "Pending",
        payload_json: json({
          to,
          subject: subject || "ACME Global Hub reminder",
          greeting: `Hi ${client.primary_contact_name || client?.primary_contact?.name || client.name || "there"},`,
          title,
          message,
          when: new Date(remindFor).toISOString(),
          link
        })
      }));
    });
    return reminderIds;
  }

  function clientForRequirement(req, requirement) {
    const clientId = requirement?.service_client_id;
    if (!clientId) return null;
    return one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", clientId, currentTenant(req));
  }

  function createContractForRequirement(req, { tenantIdValue, client, body = {}, requisition = null, source = "service_requirement" }) {
    const timestamp = nowIso();
    const clientMetadata = parseJsonValue(parseJson, client?.metadata_json, {});
    const commercial = clientMetadata.commercial_validation || {};
    const requestedModel = String(commercial.contract_model || body.fulfillment_strategy?.contract_model || "contingency").toLowerCase();
    const feeModel = requestedModel.includes("retain")
      ? "retained"
      : requestedModel.includes("rpo")
        ? "rpo"
        : requestedModel.includes("project") || requestedModel.includes("fixed")
          ? "fixed_fee"
          : "contingency";
    const contractId = insert("service_contracts", {
      tenant_id: tenantIdValue,
      service_client_id: client.id,
      contract_code: nextCode(one, tenantIdValue, "service_contracts", "SVC-CON"),
      fee_model: feeModel,
      fee_percentage: Number(commercial.fee_percentage || body.risk_summary?.fee_percentage || 12),
      currency: String(commercial.currency || body.currency || requisition?.currency || "AED").toUpperCase(),
      replacement_days: Number(commercial.replacement_days || 60),
      payment_terms_days: Number.parseInt(commercial.payment_terms || commercial.payment_terms_days || 30, 10) || 30,
      start_date: body.target_start_date || requisition?.target_start_date || todayIsoDate(),
      end_date: null,
      status: "Draft",
      rate_card_json: json({
        source,
        requirement_specific: true,
        source_requisition_id: body.requisition_id || requisition?.id || null,
        source_requisition_code: requisition?.req_code || null
      }),
      terms_json: json({
        approval_required: true,
        invoice_trigger: "placement_joined",
        billing_contact_ready: false,
        sla_ready: false,
        requirement_specific: true,
        source
      }),
      created_by: actorId(req),
      created_at: timestamp,
      updated_at: timestamp
    });
    const contract = one("SELECT * FROM service_contracts WHERE id = ? AND tenant_id = ?", contractId, tenantIdValue);
    audit(req, "service_contract", contractId, "created.for_requirement", null, contractDto({ ...contract, client_name: client.name }, parseJson));
    enqueue("service_contract", contractId, "service.contract.created_for_requirement", {
      contract_id: contractId,
      client_id: client.id,
      requisition_id: body.requisition_id || requisition?.id || null,
      source
    });
    return contract;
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
    const client = clientForRequirement(req, requirement);
    const clientVisibleMilestone = ["Filled", "Closed", "Cancelled"].includes(nextStatus);
    if (clientVisibleMilestone && client?.primary_contact_email) {
      queueClientPortalUpdateEmail(req, {
        client,
        subject: `${requirement.requirement_code || "Requirement"} updated to ${nextStatus}`,
        lines: [
          `${requirement.title || requirement.requirement_code || "Your requirement"} has been updated by ACME Global Hub.`,
          `Current status: ${nextStatus}.`,
          reason ? `Update note: ${reason}` : ""
        ],
        operation: `service.client_portal.requirement.${eventType}.email`
      });
    }
    return updatedRequirement;
  }

  function ensureInternalRequisitionForApprovedRequirement(req, requirement, reason = "") {
    if (!createClientIntakeRequisition || requirement.requisition_id) {
      return { requirement: requirementDto(getRequirementById(req, requirement.id), parseJson), requisition: null, created: false };
    }
    const client = getClientById(req, requirement.service_client_id);
    if (!client) {
      throw Object.assign(new Error("Client record is required before creating the internal RMM requisition."), { statusCode: 422 });
    }
    const tenantIdValue = currentTenant(req);
    const timestamp = nowIso();
    const skills = parseJsonValue(parseJson, requirement.required_skills_json, []);
    const fulfillment = parseJsonValue(parseJson, requirement.fulfillment_strategy_json, {});
    const risk = parseJsonValue(parseJson, requirement.risk_summary_json, {});
    const clientRequisition = createClientIntakeRequisition({
      tenantIdValue,
      body: {
        title: requirement.title,
        department: requirement.department || "People Operations",
        location: requirement.location || "Dubai, UAE",
        headcount: Number(requirement.headcount || 1),
        priority: requirement.priority || "Medium",
        grade: requirement.experience_level || "G7",
        band: fulfillment.band,
        currency: String(requirement.currency || "AED").toUpperCase(),
        budget_min: Number(requirement.budget_min || 1),
        budget_max: Number(requirement.budget_max || requirement.budget_min || 1),
        target_start_date: requirement.target_start_date || todayIsoDate(),
        employment_type: fulfillment.employment_type || "Full-time",
        work_mode: requirement.work_mode || "Hybrid",
        sla_days: fulfillment.sla_days || 35,
        required_skills: Array.isArray(skills) ? skills : [],
        nice_to_have: fulfillment.nice_to_have || [],
        jd_summary: risk.jd_summary || `${client.name} approved ${requirement.title} through client services.`
      },
      client,
      requirementCode: requirement.requirement_code,
      timestamp
    });
    const nextFulfillment = {
      ...fulfillment,
      internal_requisition_id: clientRequisition.requisitionId,
      internal_requisition_code: clientRequisition.reqCode,
      pending_internal_requisition: false,
      internal_requisition_created_at: timestamp,
      internal_requisition_created_after: "dm_approval"
    };
    update("service_requirements", {
      requisition_id: clientRequisition.requisitionId,
      fulfillment_strategy_json: json(nextFulfillment),
      updated_at: timestamp
    }, "id = ? AND tenant_id = ?", [requirement.id, tenantIdValue]);
    insert("service_requirement_events", {
      tenant_id: tenantIdValue,
      service_requirement_id: requirement.id,
      previous_status: requirement.status,
      new_status: "Approved for Recruitment",
      event_type: "internal_requisition_created",
      reason: reason || `${requirement.requirement_code} passed DM approval; internal RMM requisition created.`,
      actor_user_id: actorId(req),
      correlation_id: req.correlationId || null,
      metadata_json: json({
        requisition_id: clientRequisition.requisitionId,
        requisition_code: clientRequisition.reqCode,
        gate: "dm_approval"
      }),
      created_at: timestamp
    });
    audit(req, "service_requirement", requirement.id, "internal_requisition_created", requirementDto(requirement, parseJson), {
      requirement_id: requirement.id,
      requisition_id: clientRequisition.requisitionId,
      requisition_code: clientRequisition.reqCode
    });
    enqueue("service_requirement", requirement.id, "service.requirement.internal_requisition_created", {
      requirement_id: requirement.id,
      requirement_code: requirement.requirement_code,
      requisition_id: clientRequisition.requisitionId,
      requisition_code: clientRequisition.reqCode
    });
    return {
      requirement: requirementDto(getRequirementById(req, requirement.id), parseJson),
      requisition: clientRequisition,
      created: true
    };
  }

  function getRequirementById(req, requirementId) {
    return one(`
      SELECT service_requirements.*,
        service_clients.name AS service_client_name,
        service_clients.metadata_json AS service_client_metadata_json,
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
        service_clients.metadata_json AS service_client_metadata_json,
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
      "SELECT * FROM service_recruiter_assignments WHERE service_requirement_id = ? AND tenant_id = ? AND status NOT IN ('Returned to Queue','Sales Handoff Ready','Sales Approved','Submitted to Client','Joined','Completed','Closed','Cancelled') ORDER BY id DESC LIMIT 1",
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
      "SELECT COUNT(*) AS count FROM service_recruiter_assignments WHERE tenant_id = ? AND primary_recruiter_id = ? AND status NOT IN ('Returned to Queue','Sales Handoff Ready','Sales Approved','Submitted to Client','Joined','Completed','Closed','Cancelled')",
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
        service_clients.status AS service_client_status,
        service_clients.metadata_json AS service_client_metadata_json,
        service_clients.primary_contact_name,
        service_clients.primary_contact_email,
        service_requirements.requirement_code,
        service_requirements.service_client_id AS requirement_client_id,
        service_requirements.title AS requirement_title,
        service_requirements.requisition_id,
        requisitions.req_code AS requisition_code,
        latest_assignment.id AS assignment_id,
        NULL AS assignment_code,
        latest_assignment.status AS assignment_status,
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
      LEFT JOIN service_recruiter_assignments latest_assignment
        ON latest_assignment.id = (
          SELECT service_recruiter_assignments.id
          FROM service_recruiter_assignments
          WHERE service_recruiter_assignments.tenant_id = service_client_submissions.tenant_id
            AND service_recruiter_assignments.service_requirement_id = service_client_submissions.service_requirement_id
          ORDER BY service_recruiter_assignments.updated_at DESC, service_recruiter_assignments.id DESC
          LIMIT 1
        )
      LEFT JOIN users ON users.id = service_client_submissions.submitted_by
      WHERE service_client_submissions.id = ? AND service_client_submissions.tenant_id = ?
    `, submissionId, currentTenant(req));
  }

  function getSubmissionCandidates(req, submissionId) {
    return all(`
      SELECT service_submission_candidates.*,
        candidates.full_name AS candidate_name,
        requisitions.req_code AS requisition_code,
        resume_document.id AS resume_document_id,
        resume_document.file_name AS resume_file_name,
        resume_document.category AS resume_category,
        resume_document.status AS resume_status,
        resume_document.created_at AS resume_created_at
      FROM service_submission_candidates
      JOIN candidates ON candidates.id = service_submission_candidates.candidate_id
      LEFT JOIN applications ON applications.id = service_submission_candidates.application_id
      LEFT JOIN requisitions ON requisitions.id = applications.requisition_id
      LEFT JOIN LATERAL (
        SELECT candidate_documents.id, candidate_documents.file_name, candidate_documents.category,
          candidate_documents.status, candidate_documents.created_at
        FROM candidate_documents
        WHERE candidate_documents.candidate_id = candidates.id
          AND lower(candidate_documents.category) IN ('cv', 'resume')
        ORDER BY candidate_documents.created_at DESC, candidate_documents.id DESC
        LIMIT 1
      ) resume_document ON TRUE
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
        candidates.email_normalized,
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

function normalizeNumericIds(values) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const out = [];
  for (const value of values) {
    const numeric = Number(value);
    if (Number.isInteger(numeric) && numeric > 0 && !seen.has(numeric)) {
      seen.add(numeric);
      out.push(numeric);
    }
  }
  return out;
}

function getApplicationsForCandidateIds(req, requirement, candidateIds) {
  const validCandidateIds = normalizeNumericIds(candidateIds);
  if (!validCandidateIds.length) return [];
  const placeholders = validCandidateIds.map(() => "?").join(", ");
  const rows = all(`
    SELECT applications.*,
      candidates.full_name,
      candidates.location,
      candidates.work_auth,
      candidates.notice_period_days,
      candidates.expected_ctc,
      candidates.email_normalized,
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
      AND applications.candidate_id IN (${placeholders})
  `, currentTenant(req), requirement.requisition_id, ...validCandidateIds);

  const latestByCandidate = new Map();
  for (const row of rows) {
    const existing = latestByCandidate.get(row.candidate_id);
    if (!existing || existing.id < row.id) latestByCandidate.set(row.candidate_id, row);
  }
  return Array.from(latestByCandidate.values());
}

function normalizeEmailValues(values) {
  const source = Array.isArray(values) ? values : [values];
  const seen = new Set();
  const out = [];
  for (const value of source) {
    const email = String(value || "").trim().toLowerCase();
    if (email && email.includes("@") && !seen.has(email)) {
      seen.add(email);
      out.push(email);
    }
  }
  return out;
}

function getApplicationsForCandidateEmails(req, requirement, emails) {
  const validEmails = normalizeEmailValues(emails);
  if (!validEmails.length) return [];
  const placeholders = validEmails.map(() => "?").join(", ");
  const rows = all(`
    SELECT applications.*,
      candidates.full_name,
      candidates.location,
      candidates.work_auth,
      candidates.notice_period_days,
      candidates.expected_ctc,
      candidates.email_normalized,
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
      AND lower(candidates.email_normalized) IN (${placeholders})
  `, currentTenant(req), requirement.requisition_id, ...validEmails);

  const latestByEmail = new Map();
  for (const row of rows) {
    const key = String(row.email_normalized || row.full_name || row.candidate_id).toLowerCase();
    const existing = latestByEmail.get(key);
    if (!existing || existing.id < row.id) latestByEmail.set(key, row);
  }
  return Array.from(latestByEmail.values());
}

function getTopApplicationsForRequirement(req, requirement, limit = 3) {
  if (!requirement?.requisition_id) return [];
  const safeLimit = Math.max(1, Math.min(Number(limit) || 3, 10));
  return all(`
    SELECT applications.*,
      candidates.full_name,
      candidates.location,
      candidates.work_auth,
      candidates.notice_period_days,
      candidates.expected_ctc,
      candidates.email_normalized,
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
    ORDER BY COALESCE(applications.score, 0) DESC, applications.updated_at DESC, applications.id DESC
    LIMIT ?
  `, currentTenant(req), requirement.requisition_id, safeLimit);
}

function sourceCandidateDto(row, requirement, parseJson) {
  const profile = maskedSubmissionProfile(row, requirement, parseJson);
  return {
    application_id: row.id,
    candidate_id: row.candidate_id,
    candidate_name: row.full_name,
    email: row.email_normalized || "",
    requisition_id: row.requisition_id,
    requisition_code: row.req_code || requirement.requisition_code || null,
    stage: row.stage,
    status: row.status,
    score: Number(row.score || 0),
    location: row.location || "",
    work_auth: row.work_auth || "",
    notice_period_days: row.notice_period_days,
    source: row.candidate_source || row.source || "Candidate directory",
    resume_available: Boolean(row.resume_blob_id),
    profile
  };
}

function reviewedCandidateSnapshots(metadata = {}) {
  const source = Array.isArray(metadata.reviewed_candidates) ? metadata.reviewed_candidates : [];
  return source
    .map((candidate, index) => ({
      index,
      candidate_id: Number(candidate?.candidate_id || candidate?.candidateId || 0) || null,
      application_id: Number(candidate?.application_id || candidate?.applicationId || 0) || null,
      name: String(candidate?.name || candidate?.candidate_name || candidate?.full_name || `Reviewed Candidate ${index + 1}`).trim(),
      email: String(candidate?.email || candidate?.candidate_email || "").trim().toLowerCase(),
      fit: Number(candidate?.fit || candidate?.fit_score || candidate?.match_score || candidate?.score || 0),
      location: String(candidate?.location || "").trim(),
      source: String(candidate?.company || candidate?.source || "Sales workspace").trim(),
      notice: String(candidate?.notice || candidate?.notice_period || "").trim(),
      skills: Array.isArray(candidate?.skills) ? candidate.skills.map((skill) => String(skill).trim()).filter(Boolean) : []
    }))
    .filter((candidate) => candidate.name || candidate.email || candidate.candidate_id || candidate.application_id);
}

function noticeDaysFromSnapshot(value) {
  const text = String(value || "").toLowerCase();
  if (!text || text.includes("immediate")) return 0;
  const match = text.match(/\d+/);
  return match ? Number(match[0]) : 30;
}

function applicationRowForId(req, requirement, applicationId) {
  const rows = getApplicationCandidateRows(req, requirement, [applicationId]);
  return rows[0] || null;
}

function ensureApplicationsForReviewedCandidates(req, requirement, snapshots) {
  if (!requirement?.requisition_id || !Array.isArray(snapshots) || !snapshots.length) return [];
  const rows = [];
  const seenApplicationIds = new Set();
  const timestamp = nowIso();

  for (const snapshot of snapshots) {
    let applicationRow = snapshot.application_id ? applicationRowForId(req, requirement, snapshot.application_id) : null;
    if (applicationRow) {
      if (!seenApplicationIds.has(applicationRow.id)) {
        rows.push(applicationRow);
        seenApplicationIds.add(applicationRow.id);
      }
      continue;
    }

    let candidate = null;
    if (snapshot.candidate_id) {
      candidate = one("SELECT * FROM candidates WHERE id = ? AND tenant_id = ?", snapshot.candidate_id, currentTenant(req));
    }
    if (!candidate && snapshot.email) {
      candidate = one("SELECT * FROM candidates WHERE lower(email_normalized) = lower(?) AND tenant_id = ?", snapshot.email, currentTenant(req));
    }
    if (!candidate) {
      const fallbackEmail = snapshot.email || `client-submission-${requirement.id}-${Date.now()}-${snapshot.index}@local.invalid`;
      const skills = snapshot.skills.length ? snapshot.skills : parseJsonValue(parseJson, requirement.required_skills_json, []).slice(0, 5);
      const candidateId = insert("candidates", {
        tenant_id: currentTenant(req),
        full_name: snapshot.name || `Reviewed Candidate ${snapshot.index + 1}`,
        email_normalized: fallbackEmail,
        phone_normalized: null,
        nationality: "Not specified",
        location: snapshot.location || requirement.location || "Location not set",
        work_auth: "GCC work authorized",
        notice_period_days: noticeDaysFromSnapshot(snapshot.notice),
        current_ctc: null,
        expected_ctc: requirement.budget_max || requirement.budget_min || null,
        currency: requirement.currency || "AED",
        skills_json: json(skills),
        languages_json: json(["English"]),
        resume_blob_id: null,
        consent_flag: 1,
        source: snapshot.source || "Sales workspace",
        source_ref: `service-requirement:${requirement.requirement_code || requirement.id}`,
        date_of_birth: null,
        profile_json: json({
          source: "sales_workspace_handoff",
          reviewed_candidate: true,
          requirement_code: requirement.requirement_code,
          original_snapshot: snapshot
        }),
        created_at: timestamp,
        last_activity_at: timestamp
      });
      candidate = one("SELECT * FROM candidates WHERE id = ? AND tenant_id = ?", candidateId, currentTenant(req));
    }

    const existingApplication = one(
      "SELECT * FROM applications WHERE candidate_id = ? AND requisition_id = ? AND tenant_id = ?",
      candidate.id,
      requirement.requisition_id,
      currentTenant(req)
    );
    const applicationId = existingApplication?.id || insert("applications", {
      tenant_id: currentTenant(req),
      candidate_id: candidate.id,
      requisition_id: requirement.requisition_id,
      stage: "Screen",
      score: Math.max(0, Math.min(Number(snapshot.fit || 0), 100)),
      status: "Sales Reviewed",
      knockout_flags_json: json([]),
      matched_skills_json: json(snapshot.skills || []),
      missing_skills_json: json([]),
      source: "Sales workspace",
      referred_by_user_id: actorId(req),
      submitted_at: timestamp,
      updated_at: timestamp
    });
    applicationRow = applicationRowForId(req, requirement, applicationId);
    if (applicationRow && !seenApplicationIds.has(applicationRow.id)) {
      rows.push(applicationRow);
      seenApplicationIds.add(applicationRow.id);
    }
  }

  return rows;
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
        service_clients.metadata_json AS service_client_metadata_json,
        service_clients.client_type AS service_client_type,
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
      reminder_config_json: json({ channels: ["in_app", "email"], before_hours: [24, 4] })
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
      task_id: taskId,
      next_step: outcome.next_step
    });
    const movement = {
      decision: body.decision,
      candidate_name: submittedCandidate.candidate_name,
      from_stage: submittedCandidate.application_stage,
      to_stage: application.stage,
      application_status: application.status,
      candidate_status: candidate.status,
      task_title: `${outcome.task_title}: ${submittedCandidate.candidate_name}`,
      task_type: outcome.task_type,
      next_step: outcome.next_step
    };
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
      task: { id: taskId, title: movement.task_title, task_type: outcome.task_type, related_entity_type: "service_client_submission" },
      movement,
      next_step: outcome.next_step,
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

  function listServiceClients(req) {
    const scope = serviceClientVisibilityScope(req);
    return all(`
      SELECT *
      FROM service_clients
      WHERE tenant_id = ?
        ${scope.sql}
        AND NOT ${clientRegistrationApprovalPredicate("service_clients")}
      ORDER BY updated_at DESC, id DESC
    `, currentTenant(req), ...scope.params)
      .map((row) => clientDto(row, parseJson));
  }

  function listClientRegistrationApprovals(req) {
    if (isRecruiterRole(req) || isSalesRole(req)) return [];
    const scope = salesClientScope(req);
    return all(`
      SELECT *
      FROM service_clients
      WHERE tenant_id = ?
        ${scope.sql}
        AND ${clientRegistrationApprovalPredicate("service_clients")}
      ORDER BY updated_at DESC, id DESC
    `, currentTenant(req), ...scope.params)
      .map((row) => clientDto(row, parseJson));
  }

  function listServiceContracts(req) {
    const scope = serviceClientVisibilityScope(req);
    return all(`
      SELECT service_contracts.*, service_clients.name AS client_name
      FROM service_contracts
      JOIN service_clients ON service_clients.id = service_contracts.service_client_id
      WHERE service_contracts.tenant_id = ?
        ${scope.sql}
        AND NOT ${clientRegistrationApprovalPredicate("service_clients")}
        AND EXISTS (
          SELECT 1
          FROM service_requirements
          WHERE service_requirements.tenant_id = service_contracts.tenant_id
            AND service_requirements.service_contract_id = service_contracts.id
        )
      ORDER BY service_contracts.updated_at DESC, service_contracts.id DESC
    `, currentTenant(req), ...scope.params).map((row) => contractDto(row, parseJson));
  }

  function listServiceRequirements(req) {
    if (isRecruiterRole(req)) {
      const recruiterScope = recruiterAssignmentScope(req, "service_recruiter_assignments");
      return all(`
        SELECT service_requirements.*,
          service_clients.name AS service_client_name,
          service_clients.metadata_json AS service_client_metadata_json,
          service_contracts.contract_code AS contract_code,
          requisitions.req_code AS requisition_code
        FROM service_requirements
        JOIN service_recruiter_assignments
          ON service_recruiter_assignments.service_requirement_id = service_requirements.id
          AND service_recruiter_assignments.tenant_id = service_requirements.tenant_id
        JOIN service_clients ON service_clients.id = service_requirements.service_client_id
        LEFT JOIN service_contracts ON service_contracts.id = service_requirements.service_contract_id
        LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
        WHERE service_requirements.tenant_id = ?
          ${recruiterScope.sql}
          AND service_requirements.status NOT IN ('Pending Client Registration Approval', 'Archived Registration Draft', 'Draft', 'Submitted', 'Sales Review', 'Clarification Required', 'Clarification Response', 'Client Rejection Response', 'On Hold')
        ORDER BY service_requirements.updated_at DESC, service_requirements.id DESC
      `, currentTenant(req), ...recruiterScope.params).map((row) => requirementDto(row, parseJson));
    }
    const scope = salesRequirementScope(req);
    return all(`
      SELECT service_requirements.*,
        service_clients.name AS service_client_name,
        service_clients.metadata_json AS service_client_metadata_json,
        service_contracts.contract_code AS contract_code,
        requisitions.req_code AS requisition_code
      FROM service_requirements
      JOIN service_clients ON service_clients.id = service_requirements.service_client_id
      LEFT JOIN service_contracts ON service_contracts.id = service_requirements.service_contract_id
      LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
      WHERE service_requirements.tenant_id = ?
        ${scope.sql}
        AND service_requirements.status NOT IN ('Pending Client Registration Approval', 'Archived Registration Draft')
      ORDER BY service_requirements.updated_at DESC, service_requirements.id DESC
    `, currentTenant(req), ...scope.params).map((row) => requirementDto(row, parseJson));
  }

  function listServiceAssignmentQueue(req) {
    if (isRecruiterRole(req)) return [];
    const scope = salesRequirementScope(req);
    return all(`
      SELECT service_requirements.*,
        service_clients.name AS service_client_name,
        service_clients.metadata_json AS service_client_metadata_json,
        service_contracts.contract_code AS contract_code,
        requisitions.req_code AS requisition_code
      FROM service_requirements
      JOIN service_clients ON service_clients.id = service_requirements.service_client_id
      LEFT JOIN service_contracts ON service_contracts.id = service_requirements.service_contract_id
      LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
      LEFT JOIN service_recruiter_assignments active_assignment
        ON active_assignment.service_requirement_id = service_requirements.id
        AND active_assignment.tenant_id = service_requirements.tenant_id
        AND active_assignment.status NOT IN ('Returned to Queue','Sales Handoff Ready','Sales Approved','Submitted to Client','Joined','Completed','Closed','Cancelled')
      WHERE service_requirements.tenant_id = ?
        ${scope.sql}
        AND service_requirements.status = 'Approved for Recruitment'
        AND active_assignment.id IS NULL
      ORDER BY service_requirements.priority DESC, service_requirements.target_start_date ASC, service_requirements.updated_at DESC
    `, currentTenant(req), ...scope.params).map((row) => requirementDto(row, parseJson));
  }

  function listServiceAssignments(req, status = "Open") {
    // Assignment ownership is requirement-specific. Do not intersect it with
    // the broader client-account owner: a DM may assign an individual
    // requirement to a different Sales owner or Recruiter.
    const scope = (isSalesRole(req) || isRecruiterRole(req))
      ? { sql: "", params: [] }
      : serviceClientVisibilityScope(req);
    const recruiterScope = recruiterAssignmentScope(req);
    const clientOwnerScope = isSalesRole(req) ? salesClientScope(req) : { sql: "", params: [] };
    const normalizedClientOwnerScope = String(clientOwnerScope.sql || "").trim().replace(/^AND\s*/, "");
    const salesOwnerScope = isSalesRole(req)
      ? {
          sql: `AND (
            service_recruiter_assignments.primary_recruiter_id = ?
            OR (${normalizedClientOwnerScope})
          )`,
          params: [actorId(req), ...clientOwnerScope.params]
        }
      : { sql: "", params: [] };
    return all(`
      SELECT service_recruiter_assignments.*,
        service_requirements.requirement_code,
        service_requirements.title AS requirement_title,
        service_clients.name AS service_client_name,
        service_clients.metadata_json AS service_client_metadata_json,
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
        ${scope.sql}
        ${recruiterScope.sql}
        ${salesOwnerScope.sql}
        AND (
          ? = 'All'
          OR (
            ? = 'Open'
            AND service_recruiter_assignments.status NOT IN (
              'Returned to Queue',
              'Sales Handoff Ready',
              'Sales Approved',
              'Submitted to Client',
              'Joined',
              'Completed',
              'Closed',
              'Cancelled'
            )
          )
          OR service_recruiter_assignments.status = ?
        )
      ORDER BY service_recruiter_assignments.updated_at DESC, service_recruiter_assignments.id DESC
    `, currentTenant(req), ...scope.params, ...recruiterScope.params, ...salesOwnerScope.params, status, status, status).map((row) => assignmentDto(row, parseJson));
  }

  function listServiceAssignmentOptions(req) {
    const tenantIdValue = currentTenant(req);
    const rows = all(`
      SELECT users.id,
        users.full_name,
        users.email,
        users.status,
        (
          SELECT COUNT(*)
          FROM service_recruiter_assignments
          WHERE service_recruiter_assignments.tenant_id = users.tenant_id
            AND service_recruiter_assignments.primary_recruiter_id = users.id
            AND service_recruiter_assignments.status NOT IN ('Returned to Queue','Sales Handoff Ready','Sales Approved','Submitted to Client','Joined','Completed','Closed','Cancelled')
        ) AS active_service_assignments,
        (
          SELECT COUNT(*)
          FROM recruitment_tasks
          WHERE recruitment_tasks.tenant_id = users.tenant_id
            AND recruitment_tasks.assigned_user_id = users.id
            AND recruitment_tasks.status NOT IN ('Completed','Done','Cancelled')
        ) AS open_recruitment_tasks
      FROM users
      WHERE users.tenant_id = ?
        AND users.status = 'active'
      ORDER BY users.full_name ASC
    `, tenantIdValue);
    const roleRows = all(`
      SELECT user_roles.user_id, roles.name
      FROM user_roles
      JOIN users ON users.id = user_roles.user_id
      JOIN roles ON roles.id = user_roles.role_id
      WHERE users.tenant_id = ?
      ORDER BY roles.name ASC
    `, tenantIdValue);
    const rolesByUser = new Map();
    roleRows.forEach((row) => {
      const values = rolesByUser.get(row.user_id) || [];
      values.push(row.name);
      rolesByUser.set(row.user_id, values);
    });
    return rows.map((row) => ({
      id: row.id,
      full_name: row.full_name,
      email: row.email,
      roles: rolesByUser.get(row.id) || [],
      is_current_actor: Number(row.id) === Number(actorId(req)),
      active_service_assignments: Number(row.active_service_assignments || 0),
      open_recruitment_tasks: Number(row.open_recruitment_tasks || 0)
    }));
  }

  function listServiceSubmissions(req) {
    const scope = salesClientSubmissionScope(req);
    const recruiterScope = recruiterAssignmentScope(req, "latest_assignment");
    return all(`
      SELECT service_client_submissions.*,
        service_clients.name AS service_client_name,
        service_clients.metadata_json AS service_client_metadata_json,
        service_clients.primary_contact_name,
        service_clients.primary_contact_email,
        service_requirements.requirement_code,
        service_requirements.title AS requirement_title,
        service_requirements.requisition_id,
        requisitions.req_code AS requisition_code,
        latest_assignment.id AS assignment_id,
        NULL AS assignment_code,
        latest_assignment.status AS assignment_status,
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
      LEFT JOIN service_recruiter_assignments latest_assignment
        ON latest_assignment.id = (
          SELECT service_recruiter_assignments.id
          FROM service_recruiter_assignments
          WHERE service_recruiter_assignments.tenant_id = service_client_submissions.tenant_id
            AND service_recruiter_assignments.service_requirement_id = service_client_submissions.service_requirement_id
          ORDER BY service_recruiter_assignments.updated_at DESC, service_recruiter_assignments.id DESC
          LIMIT 1
        )
      LEFT JOIN users ON users.id = service_client_submissions.submitted_by
      WHERE service_client_submissions.tenant_id = ?
        ${scope.sql}
        ${recruiterScope.sql}
      ORDER BY service_client_submissions.updated_at DESC, service_client_submissions.id DESC
    `, currentTenant(req), ...scope.params, ...recruiterScope.params).map((row) => submissionDto(row, parseJson));
  }

  function listServicePlacements(req) {
    const scope = serviceClientVisibilityScope(req);
    return all(`
      SELECT service_placements.*,
        service_clients.name AS service_client_name,
        service_clients.metadata_json AS service_client_metadata_json,
        service_clients.client_type AS service_client_type,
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
        ${scope.sql}
      ORDER BY service_placements.updated_at DESC, service_placements.id DESC
    `, currentTenant(req), ...scope.params).map((row) => placementDto(row, parseJson));
  }

  function listServiceInvoices(req) {
    const scope = serviceClientVisibilityScope(req);
    return all(`
      SELECT service_invoices.*, users.full_name AS issued_by_name
      FROM service_invoices
      JOIN service_placements ON service_placements.id = service_invoices.service_placement_id
      JOIN service_clients ON service_clients.id = service_placements.service_client_id
      LEFT JOIN users ON users.id = service_invoices.issued_by
      WHERE service_invoices.tenant_id = ?
        ${scope.sql}
      ORDER BY service_invoices.updated_at DESC, service_invoices.id DESC
    `, currentTenant(req), ...scope.params).map((row) => invoiceDto(row, parseJson));
  }

  function listBridgeRequisitions(req) {
    return all(`
      SELECT requisitions.id,
        requisitions.req_code,
        positions.title AS role_title,
        positions.title,
        departments.name AS department,
        (locations.city || ', ' || locations.country) AS location,
        locations.city,
        requisitions.status,
        requisitions.updated_at
      FROM requisitions
      JOIN positions ON positions.id = requisitions.position_id
      JOIN departments ON departments.id = positions.department_id
      JOIN locations ON locations.id = positions.location_id
      WHERE requisitions.tenant_id = ?
      ORDER BY requisitions.updated_at DESC, requisitions.id DESC
    `, currentTenant(req));
  }

  function emptyFoundationRecords() {
    return {
      registrationApprovals: [],
      clients: [],
      contracts: [],
      requirements: [],
      assignmentQueue: [],
      assignments: [],
      submissions: [],
      placements: [],
      invoices: []
    };
  }

  function summaryFromVisibleFoundation(summary = {}, foundationRecords = {}) {
    const clients = foundationRecords.clients || [];
    const requirements = foundationRecords.requirements || [];
    const assignmentQueue = foundationRecords.assignmentQueue || [];
    const assignments = foundationRecords.assignments || [];
    const submissions = foundationRecords.submissions || [];
    const placements = foundationRecords.placements || [];
    const invoices = foundationRecords.invoices || [];
    return {
      ...summary,
      active_clients: clients.filter((client) => client.status === "Active").length,
      open_service_requirements: requirements.filter((requirement) => !["Filled", "Closed", "Fulfilled", "Cancelled", "Pending Client Registration Approval", "Archived Registration Draft"].includes(requirement.status)).length,
      active_service_assignments: assignments.length,
      unassigned_service_requirements: assignmentQueue.length,
      client_submissions: submissions.length,
      client_shortlists: submissions.reduce((total, submission) => total + Number(submission.shortlisted_count || 0), 0),
      placements_ready_for_billing: placements.filter((placement) => placement.status === "Billing Eligible").length,
      open_service_invoices: invoices.filter((invoice) => !["Paid", "Cancelled", "Written Off"].includes(invoice.status)).length
    };
  }

  function recruitmentServicesSnapshot(req, section = "recruitment-services") {
    const foundation_records = emptyFoundationRecords();
    let assignment_options = [];
    let requisitions = [];
    const addRequisitions = () => {
      requisitions = listBridgeRequisitions(req);
    };

    switch (section) {
      case "client-onboarding":
      case "client-registration-approvals":
        foundation_records.registrationApprovals = listClientRegistrationApprovals(req);
        break;
      case "client-accounts":
        foundation_records.clients = listServiceClients(req);
        foundation_records.contracts = listServiceContracts(req);
        assignment_options = listServiceAssignmentOptions(req);
        break;
      case "client-requirements":
        foundation_records.clients = listServiceClients(req);
        foundation_records.contracts = listServiceContracts(req);
        foundation_records.requirements = listServiceRequirements(req);
        addRequisitions();
        break;
      case "service-assignments":
        foundation_records.requirements = listServiceRequirements(req);
        foundation_records.assignmentQueue = listServiceAssignmentQueue(req);
        foundation_records.assignments = listServiceAssignments(req);
        assignment_options = listServiceAssignmentOptions(req);
        addRequisitions();
        break;
      case "client-submissions":
        foundation_records.clients = listServiceClients(req);
        foundation_records.requirements = listServiceRequirements(req);
        foundation_records.submissions = listServiceSubmissions(req);
        addRequisitions();
        break;
      case "placement-finance":
        foundation_records.placements = listServicePlacements(req);
        foundation_records.invoices = listServiceInvoices(req);
        break;
      default:
        foundation_records.registrationApprovals = listClientRegistrationApprovals(req);
        foundation_records.clients = listServiceClients(req);
        foundation_records.contracts = listServiceContracts(req);
        foundation_records.requirements = listServiceRequirements(req);
        foundation_records.assignmentQueue = listServiceAssignmentQueue(req);
        foundation_records.assignments = listServiceAssignments(req);
        foundation_records.submissions = listServiceSubmissions(req);
        foundation_records.placements = listServicePlacements(req);
        foundation_records.invoices = listServiceInvoices(req);
        assignment_options = listServiceAssignmentOptions(req);
        addRequisitions();
        break;
    }

    return { foundation_records, assignment_options, requisitions };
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
    const tenantIdValue = currentTenant(req);
    let payload;
    let foundationPayload = {};
    const canReadFoundation = Boolean(all && one && tenantIdValue);
    const section = String(req.query.section || "recruitment-services");
    try {
      payload = dashboardPayload(recruitmentServicesFlagSnapshot(), { one, tenantIdValue });
    } catch (error) {
      payload = dashboardUnavailablePayload();
      console.error("recruitment-services dashboard summary failed", error);
    }
    try {
      foundationPayload = canReadFoundation ? recruitmentServicesSnapshot(req, section) : {};
    } catch (error) {
      console.error("recruitment-services dashboard foundation failed", error);
      foundationPayload = {
        foundation_records: {
          registrationApprovals: [],
          clients: [],
          contracts: [],
          requirements: [],
          assignmentQueue: [],
          assignments: [],
          submissions: [],
          placements: [],
          invoices: []
        },
        assignment_options: [],
        requisitions: []
      };
    }
    if ((isSalesRole(req) || isRecruiterRole(req)) && section === "recruitment-services" && foundationPayload.foundation_records) {
      payload = {
        ...payload,
        summary: summaryFromVisibleFoundation(payload.summary, foundationPayload.foundation_records)
      };
    }
    const status = payload.fallback_mode === "neon-service-workflow-not-ready" ? 206 : 200;
    res.status(status).json(apiSuccess(req, {
      ...payload,
      ...foundationPayload
    }));
  });

  router.get("/overview", (req, res) => {
    const tenantIdValue = currentTenant(req);
    res.json(apiSuccess(req, dashboardPayload(recruitmentServicesFlagSnapshot(), { one, tenantIdValue })));
  });

  router.get("/approval-policy",
    requireDataLayer,
    requireRole("Admin", "Divisional Manager"),
    async (req, res) => {
      res.json(apiSuccess(req, { policy: readApprovalPolicy(req), defaults: defaultApprovalPolicy }));
    }
  );

  router.patch("/approval-policy",
    requireDataLayer,
    requireRole("Admin"),
    (req, res) => {
      const body = z.object({
        policy: z.record(z.string(), z.record(z.string(), z.array(z.string().trim().min(2)).min(1))).optional()
      }).parse(req.body || {});
      const previous = readApprovalPolicy(req);
      const nextPolicy = writeApprovalPolicy(req, {
        ...previous,
        ...(body.policy || {})
      });
      audit(req, "service_approval_policy", currentTenant(req), "updated", previous, nextPolicy);
      enqueue("service_approval_policy", currentTenant(req), "service.approval_policy.updated", {
        tenant_id: currentTenant(req),
        updated_by: actorId(req),
        policy: nextPolicy
      });
      res.json(apiSuccess(req, { policy: nextPolicy, last_action: { entity: "service_approval_policy", id: currentTenant(req), action: "updated" } }));
    }
  );

  router.get("/clients", requireDataLayer, requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"), (req, res) => {
    res.json(apiSuccess(req, { clients: listServiceClients(req) }));
  });

  router.get("/clients/:id", requireDataLayer, requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"), (req, res) => {
    const row = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", req.params.id, currentTenant(req));
    if (!row) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
    if (!canAccessServiceClient(req, req.params.id)) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
    res.json(apiSuccess(req, { client: clientDto(row, parseJson) }));
  });

  router.get("/clients/:id/prerequisites-page",
    requireDataLayer,
    requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"),
    requireRole("Admin", "Divisional Manager"),
    (req, res) => {
      const row = getClientById(req, req.params.id);
      if (!row) return res.status(404).send("Service client not found.");
      const client = clientDto(row, parseJson);
      const metadata = parseJsonValue(parseJson, row.metadata_json, {});
      const verification = metadata.verification || {};
      sendHtml(res, htmlPage({
        eyebrow: "Prerequisite check",
        title: client.name,
        subtitle: `${client.client_code} - ${client.industry || "Industry not set"} - ${client.region || "Region not set"}`,
        status: client.status || "Active",
        accent: "#059669",
        intro: verification.status === "Verified"
          ? "Prerequisites are verified. The client account is ready for contract, requirement, and delivery workflows."
          : "Prerequisites are available for review. Run verification from the client account card to stamp readiness.",
        facts: [
          { label: "Client type", value: client.client_type },
          { label: "Account owner", value: client.account_owner },
          { label: "Tier", value: client.client_tier },
          { label: "Contact", value: client.primary_contact?.email || client.primary_contact?.name },
          { label: "Verified by", value: verification.verified_by ? `User ${verification.verified_by}` : "" },
          { label: "Verified at", value: verification.verified_at || "" },
          { label: "Reason", value: verification.reason || "" }
        ],
        sections: [
          {
            title: "Operating prerequisites",
            items: (metadata.prerequisites || clientWorkflowBlueprint(client.client_type).prerequisites || []).map((item) => `${item.label || item.key}: ${item.status || "Ready for review"}`)
          },
          {
            title: "Notes",
            body: verification.notes || client.notes || "No exception notes are recorded."
          }
        ]
      }));
    }
  );

  router.post("/clients",
    requireDataLayer,
    requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager"),
    (req, res) => {
      const body = clientCreateSchema.parse(req.body || {});
      const tenantIdValue = currentTenant(req);
      const timestamp = nowIso();
      const metadata = decorateClientMetadata(withSalesOwnership(req, body.metadata), body.client_type);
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
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager"),
    (req, res) => {
      const existing = getClientById(req, req.params.id);
      if (!existing) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
      if (!canAccessServiceClient(req, req.params.id)) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
      const body = clientPatchSchema.parse(req.body || {});
      const currentMetadata = parseJsonValue(parseJson, existing.metadata_json, {});
      const metadata = decorateClientMetadata(withSalesOwnership(req, { ...currentMetadata, ...(body.metadata || {}) }), body.client_type || currentMetadata.client_type);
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
      if (dto.primary_contact?.email) {
        queueClientPortalUpdateEmail(req, {
          client: dto,
          subject: "ACME Global Hub client profile updated",
          lines: [
            `Your client profile for ${dto.name} has been updated by ACME Global Hub.`,
            `Current account status: ${dto.status}.`
          ],
          operation: "service.client_portal.client.updated.email"
        });
      }
      res.json(apiSuccess(req, { client: dto, last_action: { entity: "service_client", id: existing.id, action: "updated" } }));
    }
  );

  router.post("/clients/:id/verify",
    requireDataLayer,
    requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"),
    requirePolicyRole("client", "verify"),
    (req, res) => {
      const existing = getClientById(req, req.params.id);
      if (!existing) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
      if (String(existing.status || "").toLowerCase() === "paused") {
        return res.status(409).json(apiError(
          req,
          "CLIENT_ACCOUNT_SUSPENDED",
          "Reinstate the client account before verifying its setup.",
          { client_id: existing.id, status: existing.status, required_action: "reinstate" }
        ));
      }
      const body = actionNoteSchema.parse(req.body || {});
      const metadata = decorateClientMetadata({
        ...parseJsonValue(parseJson, existing.metadata_json, {}),
        verification: { status: "Verified", reason: body.reason, notes: body.notes, verified_by: actorId(req), verified_at: nowIso(), ...body.metadata }
      });
      update("service_clients", {
        status: existing.status,
        metadata_json: json(metadata),
        updated_at: nowIso()
      }, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
      const dto = clientDto(getClientById(req, existing.id), parseJson);
      audit(req, "service_client", existing.id, "verified", clientDto(existing, parseJson), dto);
      enqueue("service_client", existing.id, "service.client.verified", { client_id: existing.id, client_type: dto.client_type });
      notifyWorkflowDone(req, {
        title: `${dto.client_code} verified`,
        body: `${dto.name} prerequisites have been verified.`,
        destination: "Client approval queue",
        entityType: "service_client",
        entityId: existing.id,
        route: `/app/client-accounts/${existing.id}`
      });
      res.json(apiSuccess(req, { client: dto, last_action: { entity: "service_client", id: existing.id, action: "verified" } }));
    }
  );

  for (const [action, status, eventType] of [
    ["approve", "Active", "approved"],
    ["reject", "Closed", "rejected"],
    ["suspend", "Paused", "suspended"],
    ["reinstate", "Active", "reinstated"]
  ]) {
    router.post(`/clients/:id/${action}`,
      requireDataLayer,
      requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"),
      requirePolicyRole("client", action),
      async (req, res) => {
        if ((action === "suspend" || action === "reinstate") && req.auth?.role !== "Divisional Manager") {
          return res.status(403).json(apiError(
            req,
            action === "suspend" ? "DM_SUSPEND_SCOPE_REQUIRED" : "DM_REINSTATE_SCOPE_REQUIRED",
            action === "suspend"
              ? "Only the Divisional Manager can suspend a client account."
              : "Only the Divisional Manager can reinstate a suspended client account.",
            { required_role: "Divisional Manager", actor_role: req.auth?.role || "Unknown" }
          ));
        }
        const existing = getClientById(req, req.params.id);
        if (!existing) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
        if (action === "approve" && String(existing.status || "").toLowerCase() === "paused") {
          return res.status(409).json(apiError(
            req,
            "CLIENT_ACCOUNT_SUSPENDED",
            "Reinstate the client account before assigning Sales or Recruiter ownership.",
            { client_id: existing.id, status: existing.status, required_action: "reinstate" }
          ));
        }
        const body = actionNoteSchema.parse(req.body || {});
        const currentMetadata = parseJsonValue(parseJson, existing.metadata_json, {});
        const actionMetadata = body.metadata || {};
        const statusMetadata = action === "suspend"
          ? {
              portal_access_status: "Suspended by ACME Global Hub",
              suspended_by_role: "Divisional Manager",
              suspended_by_user_id: actorId(req),
              suspended_at: nowIso()
            }
          : action === "reinstate"
            ? {
                portal_access_status: "Client portal access reinstated",
                reinstated_by_role: "Divisional Manager",
                reinstated_by_user_id: actorId(req),
                reinstated_at: nowIso(),
                suspension_cleared_at: nowIso()
              }
          : action === "approve"
            ? { portal_access_status: "Client portal access active" }
            : action === "reject"
              ? { portal_access_status: "Closed by ACME Global Hub" }
              : {};
        let activationEmail = null;
        const metadata = decorateClientMetadata({
          ...currentMetadata,
          ...statusMetadata,
          ...actionMetadata,
          ...(["suspend", "reinstate"].includes(action) ? {
            verification: {
              status: "Not Verified",
              previous_status: currentMetadata.verification?.status || "Not Verified",
              invalidated_by_action: action,
              invalidated_by_role: "Divisional Manager",
              invalidated_by_user_id: actorId(req),
              invalidated_at: nowIso(),
              reason: action === "suspend"
                ? "Setup verification was revoked when the client account was suspended. Reverification is required after reinstatement."
                : "The reinstated client account requires a fresh setup verification before delivery actions resume."
            }
          } : {}),
          last_client_action: { action, reason: body.reason, notes: body.notes, actor_user_id: actorId(req), acted_at: nowIso(), ...actionMetadata }
        }, currentMetadata.client_type);
        update("service_clients", { status, metadata_json: json(metadata), updated_at: nowIso() }, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
        if (action === "approve") {
          update("service_requirements", {
            status: "Archived Registration Draft",
            updated_at: nowIso()
          }, `
            tenant_id = ?
            AND service_client_id = ?
            AND status = ?
            AND (
              json_extract(risk_summary_json, '$.intake_channel') = 'client_registration'
              OR json_extract(fulfillment_strategy_json, '$.source') = 'client_registration_page'
            )
          `, [currentTenant(req), existing.id, "Pending Client Registration Approval"]);
        }
        const dto = clientDto(getClientById(req, existing.id), parseJson);
        if (action === "approve" && dto.status === "Active") {
          activationEmail = await sendClientActivationEmail(req, dto);
          const refreshedMetadata = decorateClientMetadata({
            ...metadata,
            activation_email: {
              delivery: activationEmail,
              sent_to: dto.primary_contact_email,
              sent_at: nowIso(),
              login_route: "/client-portal/sign-in"
            }
          }, dto.client_type);
          update("service_clients", { metadata_json: json(refreshedMetadata), updated_at: nowIso() }, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
          insert("notifications", {
            tenant_id: currentTenant(req),
            user_id: actorId(req),
            title: `${dto.client_code} activated`,
            body: `${dto.name} is active. Login access is enabled${activationEmail?.sent ? " and the activation email was sent." : "."} Moved to: Active Client / Sales ownership queue.`,
            severity: activationEmail?.sent ? "Info" : "Warning",
            entity_type: "service_client",
            entity_id: existing.id,
            route: `/app/client-accounts/${existing.id}`,
            read_at: null,
            created_at: nowIso()
          });
        }
        audit(req, "service_client", existing.id, eventType, clientDto(existing, parseJson), dto);
        enqueue("service_client", existing.id, `service.client.${eventType}`, { client_id: existing.id, status, actor_user_id: actorId(req), activation_email: activationEmail });
        if (action !== "approve") {
          if (dto.primary_contact?.email) {
            queueClientPortalUpdateEmail(req, {
              client: dto,
              subject: `ACME Global Hub client account ${eventType}`,
              lines: [
                action === "reinstate"
                  ? `Your client account for ${dto.name} has been reinstated by ACME Global Hub.`
                  : `Your client account for ${dto.name} has been ${eventType}.`,
                `Current account status: ${dto.status}.`,
                body.reason ? `Update note: ${body.reason}` : ""
              ],
              operation: `service.client_portal.client.${eventType}.email`
            });
          }
          notifyWorkflowDone(req, {
            title: `${dto.client_code} ${eventType}`,
            body: action === "reinstate"
              ? `${dto.name} client account has been reinstated. Client portal actions are active again.`
              : `${dto.name} client action has been completed.`,
            destination: status,
            entityType: "service_client",
            entityId: existing.id,
            route: `/app/client-accounts/${existing.id}`,
            severity: action === "reject" || action === "suspend" ? "Warning" : "Info"
          });
        }
        res.json(apiSuccess(req, { client: dto, activation_email: activationEmail, last_action: { entity: "service_client", id: existing.id, action: eventType } }));
      }
    );
  }

  router.post("/clients/:id/undo-decision",
    requireDataLayer,
    requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"),
    requirePolicyRole("client", "approve"),
    (req, res) => {
      const existing = getClientById(req, req.params.id);
      if (!existing) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
      const decisionAudit = one(`
        SELECT * FROM audit_logs
        WHERE tenant_id = ? AND entity = 'service_client' AND entity_id = ?
          AND action IN ('approved', 'rejected')
        ORDER BY created_at DESC, id DESC
        LIMIT 1
      `, currentTenant(req), existing.id);
      const decidedAt = Date.parse(decisionAudit?.created_at || "");
      if (!decisionAudit || !Number.isFinite(decidedAt) || Date.now() - decidedAt > 5 * 60 * 1000) {
        return res.status(409).json(apiError(req, "CLIENT_DECISION_UNDO_WINDOW_EXPIRED", "This decision can only be undone within five minutes."));
      }
      const previous = parseJsonValue(parseJson, decisionAudit.before_json, {});
      const timestamp = nowIso();
      update("service_clients", {
        status: previous.status || "Pending Approval",
        metadata_json: json(previous.metadata || parseJsonValue(parseJson, existing.metadata_json, {})),
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
      if (decisionAudit.action === "approved") {
        update("service_requirements", { status: "Pending Client Registration Approval", updated_at: timestamp }, `
          tenant_id = ? AND service_client_id = ? AND status = 'Archived Registration Draft'
        `, [currentTenant(req), existing.id]);
      }
      const dto = clientDto(getClientById(req, existing.id), parseJson);
      audit(req, "service_client", existing.id, "decision.undone", clientDto(existing, parseJson), dto);
      enqueue("service_client", existing.id, "service.client.decision.undone", { client_id: existing.id, status: dto.status });
      res.json(apiSuccess(req, { client: dto, undone_at: timestamp, last_action: { entity: "service_client", id: existing.id, action: "decision.undone" } }));
    }
  );

  for (const [action, status, metadataKey, eventType] of [
    ["commercial-ready", "Active", "commercial_validation", "commercial_ready"],
    ["internal-policy-ready", "Active", "internal_policy_validation", "internal_policy_ready"],
    ["ask-clarification", "Prospect", "clarification_request", "clarification_requested"]
  ]) {
    router.post(`/clients/:id/${action}`,
      requireDataLayer,
      requireWorkstream("SERVICES_CLIENT_PORTAL_ENABLED", "Client portal"),
      requirePolicyRole("client", action),
      async (req, res) => {
        const existing = getClientById(req, req.params.id);
        if (!existing) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found."));
        const body = action === "ask-clarification"
          ? clarificationRequestSchema.parse(req.body || {})
          : actionNoteSchema.parse(req.body || {});
        const currentMetadata = parseJsonValue(parseJson, existing.metadata_json, {});
        const state = action === "ask-clarification" ? "Clarification requested" : "Ready";
        const timestamp = nowIso();
        let clarification = null;
        let clarificationDelivery = null;
        if (action === "commercial-ready") {
          const contracts = all(
            `SELECT *
             FROM service_contracts
             WHERE tenant_id = ? AND service_client_id = ?
               AND EXISTS (
                 SELECT 1
                 FROM service_requirements
                 WHERE service_requirements.tenant_id = service_contracts.tenant_id
                   AND service_requirements.service_contract_id = service_contracts.id
               )
             ORDER BY updated_at DESC, id DESC`,
            currentTenant(req),
            existing.id
          );
          const missing = commercialReadinessIssues(existing, contracts, parseJson);
          if (missing.length) {
            return res.status(409).json(apiError(
              req,
              "CLIENT_COMMERCIAL_NOT_READY",
              "Commercial setup is not ready.",
              {
                missing,
                details: missing,
                client_id: existing.id,
                next_action: "Complete the listed commercial prerequisites, then click Commercial ready again."
              }
            ));
          }
        }
        if (action === "internal-policy-ready") {
          const missing = internalPolicyReadinessIssues(existing, parseJson);
          if (missing.length) {
            return res.status(409).json(apiError(
              req,
              "CLIENT_INTERNAL_POLICY_NOT_READY",
              "Internal policy setup is not ready.",
              {
                missing,
                details: missing,
                client_id: existing.id,
                next_action: "Complete the listed internal policy prerequisites, then click Internal policy ready again."
              }
            ));
          }
        }
        if (action === "ask-clarification") {
          const metadataEmail = body.metadata?.clarification_email || {};
          const recipient = body.email || metadataEmail.to || existing.primary_contact_email || "";
          if (!recipient) {
            return res.status(422).json(apiError(
              req,
              "CLARIFICATION_RECIPIENT_REQUIRED",
              "Add a client email before sending a clarification request."
            ));
          }
          const subject = body.subject || metadataEmail.subject || `${existing.client_code} clarification request`;
          let attachment = body.attachment || metadataEmail.attachment || null;
          try {
            attachment = await storeServiceAttachment(req, attachment, "service_client", existing.id);
          } catch (error) {
            return res.status(error.statusCode || 422).json(apiError(req, "ATTACHMENT_STORAGE_FAILED", error.message));
          }
          clarification = {
            to: recipient,
            subject,
            note: body.notes || metadataEmail.note || body.reason || "Please clarify the client account prerequisites before service delivery continues.",
            attachment,
            delivery_channel: "email",
            delivery_status: "queued",
            prepared_by: actorId(req),
            prepared_at: timestamp
          };
        }
        const metadata = decorateClientMetadata({
          ...currentMetadata,
          [metadataKey]: {
            ...(currentMetadata[metadataKey] || {}),
            state,
            reason: body.reason,
            notes: body.notes,
            email: body.email,
            subject: body.subject,
            attachment: clarification?.attachment || body.attachment || null,
            delivery_status: clarification?.delivery_status,
            actor_user_id: actorId(req),
            acted_at: timestamp,
            ...body.metadata,
            ...(clarification ? { clarification_email: clarification } : {})
          },
          last_client_action: { action, state, reason: body.reason, notes: body.notes, actor_user_id: actorId(req), acted_at: timestamp }
        }, currentMetadata.client_type);
        update("service_clients", { status, metadata_json: json(metadata), updated_at: timestamp }, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
        const dto = clientDto(getClientById(req, existing.id), parseJson);
        audit(req, "service_client", existing.id, eventType, clientDto(existing, parseJson), dto);
        if (clarification) {
          clarificationDelivery = await sendClientPortalUpdateEmail(req, {
            client: { ...existing, primary_contact_email: clarification.to },
            subject: clarification.subject,
            lines: [
              clarification.note,
              `Client: ${existing.name || existing.client_code}.`,
              "Please reply from the client portal so the RMM record is updated with your response."
            ],
            operation: "service.client.clarification.email"
          });
          clarification.delivery_status = clarificationDelivery.sent
            ? "sent"
            : clarificationDelivery.skipped
              ? "skipped"
              : "queued";
          audit(req, "service_client_communication", existing.id, "clarification.email_queued", null, clarification);
          enqueue("service_client", existing.id, "service.client.clarification.email_queued", {
            client_id: existing.id,
            client_code: existing.client_code,
            to: clarification.to,
            subject: clarification.subject,
            note: clarification.note,
            attachment: clarification.attachment,
            actor_user_id: actorId(req),
            queued_at: timestamp
          });
          insert("notifications", {
            tenant_id: currentTenant(req),
            user_id: actorId(req),
            title: `${existing.client_code} clarification queued`,
            body: `Email clarification request queued for ${clarification.to}.`,
            severity: "info",
            route: `/app/client-accounts/${existing.id}`,
            metadata_json: json({ client_id: existing.id, to: clarification.to, subject: clarification.subject, attachment: clarification.attachment }),
            read_at: null,
            created_at: timestamp
          });
        } else {
          enqueue("service_client", existing.id, `service.client.${eventType}`, { client_id: existing.id, status, actor_user_id: actorId(req) });
        }
        res.json(apiSuccess(req, {
          client: dto,
          clarification,
          delivery: clarification ? { channel: "email", status: clarification.delivery_status, email_delivery: clarificationDelivery, outbox_event: "service.client.clarification.email_queued" } : null,
          last_action: { entity: "service_client", id: existing.id, action: eventType }
        }));
      }
    );
  }

  router.get("/contracts", requireDataLayer, requireWorkstream("SERVICES_COMMERCIAL_ENABLED", "Commercial controls"), (req, res) => {
    const rows = all(`
      SELECT service_contracts.*, service_clients.name AS client_name
      FROM service_contracts
      JOIN service_clients ON service_clients.id = service_contracts.service_client_id
      WHERE service_contracts.tenant_id = ?
        AND EXISTS (
          SELECT 1
          FROM service_requirements
          WHERE service_requirements.tenant_id = service_contracts.tenant_id
            AND service_requirements.service_contract_id = service_contracts.id
        )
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
        AND EXISTS (
          SELECT 1
          FROM service_requirements
          WHERE service_requirements.tenant_id = service_contracts.tenant_id
            AND service_requirements.service_contract_id = service_contracts.id
        )
    `, req.params.id, currentTenant(req));
    if (!row) return res.status(404).json(apiError(req, "SERVICE_CONTRACT_NOT_FOUND", "Service contract not found."));
    res.json(apiSuccess(req, { contract: contractDto(row, parseJson) }));
  });

  router.patch("/contracts/:id",
    requireDataLayer,
    requireWorkstream("SERVICES_COMMERCIAL_ENABLED", "Commercial controls"),
    requireRole("Admin", "Divisional Manager"),
    (req, res) => {
      const existing = one("SELECT * FROM service_contracts WHERE id = ? AND tenant_id = ?", req.params.id, currentTenant(req));
      if (!existing) return res.status(404).json(apiError(req, "SERVICE_CONTRACT_NOT_FOUND", "Service contract not found."));
      const body = contractPatchSchema.parse(req.body || {});
      if (body.service_client_id) {
        const client = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", body.service_client_id, currentTenant(req));
        if (!client) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found for contract."));
      }
      const patch = {
        service_client_id: body.service_client_id ?? existing.service_client_id,
        contract_code: body.contract_code ?? existing.contract_code,
        fee_model: body.fee_model ?? existing.fee_model,
        fee_percentage: body.fee_percentage ?? existing.fee_percentage,
        currency: body.currency ? body.currency.toUpperCase() : existing.currency,
        replacement_days: body.replacement_days ?? existing.replacement_days,
        payment_terms_days: body.payment_terms_days ?? existing.payment_terms_days,
        start_date: body.start_date ?? existing.start_date,
        end_date: body.end_date === undefined ? existing.end_date : body.end_date,
        status: body.status ?? existing.status,
        rate_card_json: body.rate_card === undefined ? existing.rate_card_json : json(body.rate_card),
        terms_json: body.terms === undefined ? existing.terms_json : json(body.terms),
        updated_at: nowIso()
      };
      update("service_contracts", patch, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
      const row = one(`
        SELECT service_contracts.*, service_clients.name AS client_name
        FROM service_contracts
        JOIN service_clients ON service_clients.id = service_contracts.service_client_id
        WHERE service_contracts.id = ? AND service_contracts.tenant_id = ?
      `, existing.id, currentTenant(req));
      const dto = contractDto(row, parseJson);
      audit(req, "service_contract", existing.id, "updated", contractDto(existing, parseJson), dto);
      enqueue("service_contract", existing.id, "service.contract.updated", { contract_id: existing.id, service_client_id: dto.service_client_id });
      res.json(apiSuccess(req, { contract: dto, last_action: { entity: "service_contract", id: existing.id, action: "updated" } }));
    }
  );

  router.post("/contracts/:id/send-to-client",
    requireDataLayer,
    requireWorkstream("SERVICES_COMMERCIAL_ENABLED", "Commercial controls"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager"),
    async (req, res) => {
      const body = actionNoteSchema.parse(req.body || {});
      const existing = one(`
        SELECT service_contracts.*, service_clients.name AS client_name,
          service_clients.primary_contact_name,
          service_clients.primary_contact_email
        FROM service_contracts
        JOIN service_clients ON service_clients.id = service_contracts.service_client_id
        WHERE service_contracts.id = ? AND service_contracts.tenant_id = ?
      `, req.params.id, currentTenant(req));
      if (!existing) return res.status(404).json(apiError(req, "SERVICE_CONTRACT_NOT_FOUND", "Service contract not found."));
      const terms = parseJsonValue(parseJson, existing.terms_json, {});
      if (terms.commercially_ready !== true) {
        return res.status(409).json(apiError(
          req,
          "CONTRACT_NOT_READY",
          "Contract is not ready."
        ));
      }
      if (!existing.primary_contact_email) {
        return res.status(422).json(apiError(req, "CONTRACT_CLIENT_EMAIL_REQUIRED", "Add a client contact email before sending the contract for review."));
      }
      const timestamp = nowIso();
      const rateCard = parseJsonValue(parseJson, existing.rate_card_json, {});
      const nextTerms = {
        ...terms,
        client_acceptance: {
          ...(terms.client_acceptance || {}),
          status: "Sent to Client",
          sent_at: timestamp,
          sent_by: actorId(req),
          note: body.notes || body.reason || "Commercial contract sent to client for review."
        }
      };
      update("service_contracts", {
        status: "Sent to Client",
        terms_json: json(nextTerms),
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [existing.id, currentTenant(req)]);
      const sideEffectErrors = [];
      try {
        audit(req, "service_contract", existing.id, "sent_to_client", contractDto(existing, parseJson), {
          contract_id: existing.id,
          status: "Sent to Client",
          client_email: existing.primary_contact_email
        });
      } catch (error) {
        sideEffectErrors.push({ effect: "audit", error: error.code || error.message || "audit_failed" });
      }
      try {
        enqueue("service_contract", existing.id, "service.contract.sent_to_client", {
          contract_id: existing.id,
          contract_code: existing.contract_code,
          client_id: existing.service_client_id,
          to: existing.primary_contact_email
        });
      } catch (error) {
        sideEffectErrors.push({ effect: "outbox", error: error.code || error.message || "outbox_failed" });
      }
      let emailDelivery;
      try {
        emailDelivery = await sendEmail({
          to: existing.primary_contact_email,
          subject: `${existing.contract_code} commercial contract ready for review`,
          text: [
            `Hi ${existing.primary_contact_name || existing.client_name || "there"},`,
            "",
            `ACME Global Hub has sent ${existing.contract_code} for your review.`,
            `Fee model: ${existing.fee_model}. Fee: ${existing.fee_percentage}%. Payment terms: ${existing.payment_terms_days} days. Replacement: ${existing.replacement_days} days.`,
            body.notes || body.reason || "Please log in to the client dashboard and accept the contract or request changes.",
            "",
            "ACME Global Hub"
          ].join("\n"),
          html: `
            <p>Hi ${htmlEscape(existing.primary_contact_name || existing.client_name || "there")},</p>
            <p>ACME Global Hub has sent <strong>${htmlEscape(existing.contract_code)}</strong> for your review.</p>
            <p><strong>Fee model:</strong> ${htmlEscape(existing.fee_model)}<br />
            <strong>Fee:</strong> ${htmlEscape(existing.fee_percentage)}%<br />
            <strong>Payment terms:</strong> ${htmlEscape(existing.payment_terms_days)} days<br />
            <strong>Replacement:</strong> ${htmlEscape(existing.replacement_days)} days</p>
            <p>${htmlEscape(body.notes || body.reason || "Please log in to the client dashboard and accept the contract or request changes.")}</p>
            <p>ACME Global Hub</p>
          `
        });
      } catch (error) {
        emailDelivery = {
          sent: false,
          skipped: false,
          provider: "email",
          error: error.code || error.message?.slice(0, 160) || "email_delivery_failed"
        };
      }
      try {
        insert("notifications", {
          tenant_id: currentTenant(req),
          user_id: actorId(req),
          title: `${existing.contract_code} sent to client`,
          body: `${existing.client_name || "Client"} can now review and accept the commercial contract in the client dashboard.`,
          severity: "Info",
          entity_type: "service_contract",
          entity_id: existing.id,
          route: `/app/client-accounts/${existing.service_client_id}`,
          read_at: null,
          created_at: timestamp
        });
      } catch (error) {
        sideEffectErrors.push({ effect: "notification", error: error.code || error.message || "notification_failed" });
      }
      const row = one(`
        SELECT service_contracts.*, service_clients.name AS client_name
        FROM service_contracts
        JOIN service_clients ON service_clients.id = service_contracts.service_client_id
        WHERE service_contracts.id = ? AND service_contracts.tenant_id = ?
      `, existing.id, currentTenant(req));
      res.json(apiSuccess(req, {
        contract: contractDto(row, parseJson),
        email_delivery: emailDelivery,
        side_effect_warnings: sideEffectErrors,
        last_action: { entity: "service_contract", id: existing.id, action: "sent_to_client" },
        review_packet: { rate_card: rateCard, terms: nextTerms }
      }));
    }
  );

  router.post("/contracts",
    requireDataLayer,
    requireWorkstream("SERVICES_COMMERCIAL_ENABLED", "Commercial controls"),
    requireRole("Admin", "Divisional Manager"),
    (req, res) => res.status(409).json(apiError(
      req,
      "STANDALONE_SERVICE_CONTRACTS_DISABLED",
      "Contracts are created automatically from client requirements so every contract is linked to a requisition or requirement."
    ))
  );

  router.get("/requirements", requireDataLayer, requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"), (req, res) => {
    // Reconcile records approved before automatic internal-requisition creation
    // was introduced. The helper is idempotent and leaves already-linked
    // requirements untouched.
    listServiceRequirements(req)
      .filter((requirement) => (
        String(requirement.status || "").toLowerCase() === "approved for recruitment"
        && !requirement.requisition_id
      ))
      .forEach((requirement) => {
        ensureInternalRequisitionForApprovedRequirement(
          req,
          getRequirementById(req, requirement.id),
          "Reconciled an approved client requirement with its internal RMM requisition."
        );
      });
    res.json(apiSuccess(req, { requirements: listServiceRequirements(req) }));
  });

  router.get("/requirements/:id", requireDataLayer, requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"), (req, res) => {
    const row = one(`
      SELECT service_requirements.*,
        service_clients.name AS service_client_name,
        service_clients.metadata_json AS service_client_metadata_json,
        service_contracts.contract_code AS contract_code,
        requisitions.req_code AS requisition_code
      FROM service_requirements
      JOIN service_clients ON service_clients.id = service_requirements.service_client_id
      LEFT JOIN service_contracts ON service_contracts.id = service_requirements.service_contract_id
      LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
      WHERE service_requirements.id = ? AND service_requirements.tenant_id = ?
    `, req.params.id, currentTenant(req));
    if (!row) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
    if (!canAccessServiceRequirement(req, req.params.id)) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
    res.json(apiSuccess(req, { requirement: requirementDto(row, parseJson) }));
  });

  router.get("/requirements/:id/analysis-page",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "Divisional Manager"),
    (req, res) => {
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).send("Service requirement not found.");
      const dto = requirementDto(requirement, parseJson);
      const risk = parseJsonValue(parseJson, requirement.risk_summary_json, {});
      const analysis = risk.requirement_analysis || {};
      const skills = parseJsonValue(parseJson, requirement.required_skills_json, []);
      sendHtml(res, htmlPage({
        eyebrow: "Demand analysis",
        title: dto.title || dto.requirement_code,
        subtitle: `${dto.requirement_code} - ${dto.service_client_name || "Client"} - ${dto.location || "Location not set"}`,
        status: dto.status || "Analyzed",
        accent: "#2563eb",
        intro: analysis.recommended_next_step || (dto.requisition_id ? "Assign recruiter and start delivery." : "Link or create a requisition before assignment."),
        facts: [
          { label: "Client", value: dto.service_client_name },
          { label: "Priority", value: dto.priority },
          { label: "Headcount", value: dto.headcount },
          { label: "Budget", value: dto.budget_min || dto.budget_max ? `${dto.currency || "AED"} ${dto.budget_min || 0} - ${dto.budget_max || 0}` : "" },
          { label: "Linked requisition", value: dto.requisition_code || (dto.requisition_id ? `#${dto.requisition_id}` : "Not linked") },
          { label: "Sourcing feasibility", value: analysis.sourcing_feasibility || (skills.length >= 3 ? "strong" : "needs-more-signal") },
          { label: "Duplicate risk", value: analysis.duplicate_demand_risk || (dto.requisition_id ? "controlled-by-linked-requisition" : "review-before-sourcing") },
          { label: "Analyzed at", value: analysis.analyzed_at || "" }
        ],
        sections: [
          {
            title: "Required skills",
            items: skills.length ? skills : ["No required skills were captured yet."]
          },
          {
            title: "Analysis notes",
            body: analysis.notes || analysis.reason || "Analysis is generated from client demand, linked requisition state, required skills, and sourcing readiness."
          }
        ]
      }));
    }
  );

  router.patch("/requirements/:id",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "Divisional Manager"),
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
    requirePolicyRole("requirement", "submit"),
    (req, res) => {
      const body = actionNoteSchema.parse(req.body || {});
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const updatedRequirement = addRequirementEvent(req, requirement, "Submitted", "submitted", body.reason || "Client requirement submitted for sales review.", body.metadata);
      notifyWorkflowDone(req, {
        title: `${requirement.requirement_code} submitted`,
        body: `${requirement.title || "Requirement"} has been submitted for review.`,
        destination: "Submitted / Sales Review queue",
        entityType: "service_requirement",
        entityId: requirement.id,
        route: `/app/client-requirements/${requirement.id}`
      });
      res.json(apiSuccess(req, { requirement: updatedRequirement, last_action: { entity: "service_requirement", id: requirement.id, action: "submitted" } }));
    }
  );

  router.post("/requirements/:id/sales-approve",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager"),
    (req, res) => {
      const body = actionNoteSchema.parse(req.body || {});
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const status = String(requirement.status || "").toLowerCase();
      if (isSalesRole(req) && status !== "approved for recruitment") {
        return res.status(409).json(apiError(
          req,
          "WAIT_FOR_DM_APPROVAL",
          "Wait for DM approval before Sales can approve this requisition.",
          { requirement_id: requirement.id, current_status: requirement.status }
        ));
      }
      let updatedRequirement = addRequirementEvent(req, requirement, "Approved for Recruitment", "sales_approved", body.reason || "Sales and commercial readiness approved.", body.metadata);
      let internalRequisition = null;
      const linked = ensureInternalRequisitionForApprovedRequirement(req, getRequirementById(req, requirement.id), body.reason);
      updatedRequirement = linked.requirement;
      internalRequisition = linked.requisition;
      notifyWorkflowDone(req, {
        title: `${requirement.requirement_code} approved`,
        body: `${requirement.title || "Requirement"} approval is complete.${internalRequisition?.reqCode ? ` Internal requisition ${internalRequisition.reqCode} has now been created.` : ""}`,
        destination: "Ready for recruiter assignment",
        entityType: "service_requirement",
        entityId: requirement.id,
        route: `/app/service-assignments`
      });
      res.json(apiSuccess(req, {
        requirement: updatedRequirement,
        requisition: internalRequisition ? {
          id: internalRequisition.requisitionId,
          req_code: internalRequisition.reqCode,
          status: "Pending Approval"
        } : null,
        last_action: { entity: "service_requirement", id: requirement.id, action: "sales_approved" }
      }));
    }
  );

  router.post("/requirements/:id/clarification",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requirePolicyRole("requirement", "clarification"),
    async (req, res) => {
      const body = clarificationRequestSchema.parse(req.body || {});
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const client = getClientById(req, requirement.service_client_id);
      const metadataEmail = body.metadata?.clarification_email || {};
      const recipient = body.email || metadataEmail.to || client?.primary_contact_email || "";
      if (!recipient) {
        return res.status(422).json(apiError(
          req,
          "CLARIFICATION_RECIPIENT_REQUIRED",
          "Add a client email before sending a clarification request."
        ));
      }
      const subject = body.subject || metadataEmail.subject || `${requirement.requirement_code} clarification request`;
      let attachment = body.attachment || metadataEmail.attachment || null;
      try {
        attachment = await storeServiceAttachment(req, attachment, "service_requirement", requirement.id);
      } catch (error) {
        return res.status(error.statusCode || 422).json(apiError(req, "ATTACHMENT_STORAGE_FAILED", error.message));
      }
      const timestamp = nowIso();
      const clarification = {
        to: recipient,
        subject,
        note: body.notes || metadataEmail.note || body.reason || "Please clarify the requirement scope before delivery assignment.",
        attachment,
        delivery_channel: "email",
        delivery_status: "pending",
        prepared_by: actorId(req),
        prepared_by_role: currentRole(req),
        prepared_by_name: actorProfile(req).name || currentRole(req),
        prepared_at: timestamp
      };
      const updatedRequirement = addRequirementEvent(
        req,
        requirement,
        "Clarification Required",
        "clarification_requested",
        body.reason || "Clarification requested before delivery assignment.",
        {
          ...body.metadata,
          clarification_email: clarification
        }
      );
      audit(req, "service_requirement_communication", requirement.id, "clarification.email_requested", null, clarification);
      enqueue("service_requirement", requirement.id, "service.requirement.clarification.email_queued", {
        requirement_id: requirement.id,
        requirement_code: requirement.requirement_code,
        service_client_id: requirement.service_client_id,
        to: recipient,
        subject,
        note: clarification.note,
        attachment,
        actor_user_id: actorId(req),
        actor_role: currentRole(req),
        queued_at: timestamp
      });
      const emailDelivery = await sendClientPortalUpdateEmail(req, {
        client: { ...client, primary_contact_email: recipient },
        subject,
        lines: [
          `${requirement.requirement_code} - ${requirement.title || "Requirement"} needs clarification before ACME Global Hub can continue.`,
          `Requested by: ${actorProfile(req).name || currentRole(req)}.`,
          clarification.note,
          "Please open your client dashboard and reply from the Clarifications queue."
        ],
        operation: "service.requirement.clarification.client_email"
      });
      const deliveredClarification = {
        ...clarification,
        delivery_status: emailDelivery.sent ? "sent" : emailDelivery.skipped ? "skipped" : emailDelivery.error ? "failed" : "queued",
        delivery_result: emailDelivery
      };
      insert("notifications", {
        tenant_id: currentTenant(req),
        user_id: actorId(req),
        title: `${requirement.requirement_code} clarification sent to client`,
        body: `Clarification request is visible in the client dashboard and email delivery is ${deliveredClarification.delivery_status} for ${recipient}.`,
        severity: emailDelivery.sent ? "Success" : "Info",
        route: `/app/client-requirements/${requirement.id}`,
        metadata_json: json({ requirement_id: requirement.id, to: recipient, subject, attachment, delivery: emailDelivery }),
        read_at: null,
        created_at: timestamp
      });
      res.json(apiSuccess(req, {
        requirement: updatedRequirement,
        clarification: deliveredClarification,
        delivery: { channel: "email", status: deliveredClarification.delivery_status, email_delivery: emailDelivery, outbox_event: "service.requirement.clarification.email_queued" },
        last_action: { entity: "service_requirement", id: requirement.id, action: "clarification_requested" }
      }));
    }
  );

  function handleRequirementAnalyze(req, res) {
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
    return res.json(apiSuccess(req, { requirement: updatedRequirement, analysis, last_action: { entity: "service_requirement", id: requirement.id, action: "analyzed" } }));
  }

  router.post("/requirements/:id/analyze",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requirePolicyRole("requirement", "analyze"),
    handleRequirementAnalyze
  );

  router.post("/requirements/:id/review",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requirePolicyRole("requirement", "review"),
    async (req, res) => {
      const body = requirementReviewSchema.parse(req.body || {});
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const client = getClientById(req, requirement.service_client_id);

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
      const nextRisk = {
        ...previousRisk,
        dm_review: review
      };
      if (body.decision === "Approve") {
        nextRisk.sales_approval_queue = {
          status: "Waiting for Sales approval",
          source: "dm_review",
          routed_at: timestamp,
          reviewed_by: actorId(req)
        };
      }

      update("service_requirements", {
        status: nextStatus,
        risk_summary_json: json(nextRisk),
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);

      const eventId = insert("service_requirement_events", {
        tenant_id: currentTenant(req),
        service_requirement_id: requirement.id,
        previous_status: requirement.status,
        new_status: nextStatus,
        event_type: `dm_review.${body.decision.toLowerCase().replace(/\s+/g, "_")}`,
        reason: body.reason,
        actor_user_id: actorId(req),
        correlation_id: req.correlationId || null,
        metadata_json: json(review),
        created_at: timestamp
      });

      let updatedRequirement = requirementDto(getRequirementById(req, requirement.id), parseJson);
      let internalRequisition = null;
      if (body.decision === "Approve") {
        const linked = ensureInternalRequisitionForApprovedRequirement(
          req,
          getRequirementById(req, requirement.id),
          body.reason || "DM approved the client requirement for internal recruitment."
        );
        updatedRequirement = linked.requirement;
        internalRequisition = linked.requisition;
      }
      audit(req, "service_requirement", requirement.id, "dm_review.completed", requirementDto(requirement, parseJson), updatedRequirement);
      audit(req, "service_requirement_event", eventId, "created", null, { event_id: eventId, decision: body.decision, new_status: nextStatus });
      enqueue("service_requirement", requirement.id, "service.requirement.dm_review", {
        requirement_id: requirement.id,
        decision: body.decision,
        status: nextStatus,
        reviewed_by: actorId(req)
      });
      notifyWorkflowDone(req, {
        title: body.decision === "Approve"
          ? `${requirement.requirement_code} approved by DM`
          : `${requirement.requirement_code} DM review completed`,
        body: body.decision === "Approve"
          ? `Requisition ${requirement.requirement_code} has been approved by DM.${internalRequisition?.reqCode ? ` Matching internal requisition ${internalRequisition.reqCode} was created automatically.` : " Its matching internal requisition is linked."}`
          : `${requirement.title || "Requirement"} was ${body.decision.toLowerCase()} by DM.`,
        destination: nextStatus === "Approved for Recruitment" ? "Sales approval queue" : nextStatus,
        entityType: "service_requirement",
        entityId: requirement.id,
        route: `/app/client-requirements/${requirement.id}`,
        severity: body.decision === "Approve" ? "Success" : "Info"
      });
      let emailDelivery = null;
      if (body.decision === "Reject" || nextStatus === "Clarification Required") {
        emailDelivery = await sendClientPortalUpdateEmail(req, {
          client,
          subject: body.decision === "Reject"
            ? `${requirement.requirement_code} update from ACME Global Hub`
            : `${requirement.requirement_code} clarification needed`,
          lines: body.decision === "Reject"
            ? [
              `${requirement.requirement_code} - ${requirement.title || "Requirement"} was not approved in its current form.`,
              body.reason || "The RMM team needs the requirement to be revised before it can continue.",
              "Please open your client dashboard to review the rejection queue and reply if you want ACME Global Hub to reconsider it."
            ]
            : [
              `${requirement.requirement_code} - ${requirement.title || "Requirement"} needs clarification before it can continue.`,
              body.reason || body.notes || "Please provide the missing details requested by the RMM team.",
              "Please open your client dashboard and reply from the Clarifications queue."
            ],
          operation: body.decision === "Reject"
            ? "service.requirement.rejected.client_email"
            : "service.requirement.review_clarification.client_email"
        });
      }

      res.json(apiSuccess(req, {
        requirement: updatedRequirement,
        requisition: internalRequisition ? {
          id: internalRequisition.requisitionId,
          req_code: internalRequisition.reqCode,
          status: "Pending Approval"
        } : updatedRequirement.requisition_id ? {
          id: updatedRequirement.requisition_id,
          req_code: updatedRequirement.requisition_code,
          status: "Linked"
        } : null,
        review,
        email_delivery: emailDelivery,
        last_action: { entity: "service_requirement", id: requirement.id, action: "dm_review.completed" }
      }));
    }
  );

  router.post("/requirements",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager"),
    (req, res) => {
      const body = requirementCreateSchema.parse(req.body || {});
      const tenantIdValue = currentTenant(req);
      const client = one("SELECT * FROM service_clients WHERE id = ? AND tenant_id = ?", body.service_client_id, tenantIdValue);
      if (!client) return res.status(404).json(apiError(req, "SERVICE_CLIENT_NOT_FOUND", "Service client not found for requirement."));
      let contract = null;
      if (body.service_contract_id) {
        contract = one("SELECT * FROM service_contracts WHERE id = ? AND tenant_id = ? AND service_client_id = ?", body.service_contract_id, tenantIdValue, body.service_client_id);
        if (!contract) return res.status(404).json(apiError(req, "SERVICE_CONTRACT_NOT_FOUND", "Service contract not found for requirement."));
      }
      let requisition = null;
      if (body.requisition_id) {
        requisition = one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", body.requisition_id, tenantIdValue);
        if (!requisition) return res.status(404).json(apiError(req, "REQUISITION_NOT_FOUND", "Linked requisition not found."));
      }
      const timestamp = nowIso();
      const createdContract = contract
        ? null
        : createContractForRequirement(req, { tenantIdValue, client, body, requisition });
      contract = contract || createdContract;
      const requirementCode = body.requirement_code || nextCode(one, tenantIdValue, "service_requirements", "SVC-REQ");
      const requirementId = insert("service_requirements", {
        tenant_id: tenantIdValue,
        service_client_id: body.service_client_id,
        service_contract_id: contract.id,
        requisition_id: body.requisition_id || null,
        requirement_code: requirementCode,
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
      if (createdContract) {
        const terms = parseJsonValue(parseJson, createdContract.terms_json, {});
        update("service_contracts", {
          terms_json: json({
            ...terms,
            linked_service_requirement_id: requirementId,
            linked_requirement_code: requirementCode
          }),
          updated_at: timestamp
        }, "id = ? AND tenant_id = ?", [createdContract.id, tenantIdValue]);
      }
      const row = one(`
        SELECT service_requirements.*,
          service_clients.name AS service_client_name,
        service_clients.metadata_json AS service_client_metadata_json,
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
    requireRole("Admin", "Divisional Manager"),
    (req, res) => {
      const rows = all(`
        SELECT service_requirements.*,
          service_clients.name AS service_client_name,
        service_clients.metadata_json AS service_client_metadata_json,
          service_contracts.contract_code AS contract_code,
          requisitions.req_code AS requisition_code
        FROM service_requirements
        JOIN service_clients ON service_clients.id = service_requirements.service_client_id
        LEFT JOIN service_contracts ON service_contracts.id = service_requirements.service_contract_id
        LEFT JOIN requisitions ON requisitions.id = service_requirements.requisition_id
        LEFT JOIN service_recruiter_assignments active_assignment
          ON active_assignment.service_requirement_id = service_requirements.id
          AND active_assignment.tenant_id = service_requirements.tenant_id
          AND active_assignment.status NOT IN ('Returned to Queue','Sales Handoff Ready','Sales Approved','Submitted to Client','Joined','Completed','Closed','Cancelled')
        WHERE service_requirements.tenant_id = ?
          AND service_requirements.status = 'Approved for Recruitment'
          AND active_assignment.id IS NULL
        ORDER BY service_requirements.priority DESC, service_requirements.target_start_date ASC, service_requirements.updated_at DESC
      `, currentTenant(req));
      res.json(apiSuccess(req, {
        requirements: rows.map((row) => requirementDto(row, parseJson)),
        queue_policy: "Approved service requirements without an active recruiter assignment appear here. Link an internal requisition before assigning delivery."
      }));
    }
  );

  router.get("/assignments",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"),
    async (req, res) => {
      const status = req.query.status || "Open";
      res.json(apiSuccess(req, { assignments: listServiceAssignments(req, status) }));
    }
  );

  router.post("/requirements/:id/review/undo",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requirePolicyRole("requirement", "review"),
    (req, res) => {
      const requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      const decisionAudit = one(`
        SELECT * FROM audit_logs
        WHERE tenant_id = ? AND entity = 'service_requirement' AND entity_id = ?
          AND action = 'dm_review.completed'
        ORDER BY created_at DESC, id DESC
        LIMIT 1
      `, currentTenant(req), requirement.id);
      const decidedAt = Date.parse(decisionAudit?.created_at || "");
      if (!decisionAudit || !Number.isFinite(decidedAt) || Date.now() - decidedAt > 5 * 60 * 1000) {
        return res.status(409).json(apiError(req, "REQUIREMENT_REVIEW_UNDO_WINDOW_EXPIRED", "This decision can only be undone within five minutes."));
      }
      const previous = parseJsonValue(parseJson, decisionAudit.before_json, {});
      const timestamp = nowIso();
      update("service_requirements", {
        status: previous.status || "DM Review",
        risk_summary_json: json(previous.risk_summary || {}),
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);
      const eventId = insert("service_requirement_events", {
        tenant_id: currentTenant(req),
        service_requirement_id: requirement.id,
        previous_status: requirement.status,
        new_status: previous.status || "DM Review",
        event_type: "dm_review.undone",
        reason: "Divisional Manager undid the approval decision within the five-minute review window.",
        actor_user_id: actorId(req),
        correlation_id: req.correlationId || null,
        metadata_json: json({ undone_audit_id: decisionAudit.id }),
        created_at: timestamp
      });
      const updatedRequirement = requirementDto(getRequirementById(req, requirement.id), parseJson);
      audit(req, "service_requirement", requirement.id, "dm_review.undone", requirementDto(requirement, parseJson), updatedRequirement);
      audit(req, "service_requirement_event", eventId, "created", null, { event_id: eventId, action: "dm_review.undone" });
      enqueue("service_requirement", requirement.id, "service.requirement.dm_review.undone", { requirement_id: requirement.id, status: updatedRequirement.status });
      res.json(apiSuccess(req, { requirement: updatedRequirement, undone_at: timestamp, last_action: { entity: "service_requirement", id: requirement.id, action: "dm_review.undone" } }));
    }
  );

  router.patch("/assignments/:id",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requirePolicyRole("requirement", "assign"),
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

  router.post("/assignments/:id/return-to-queue",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requirePolicyRole("requirement", "assign"),
    (req, res) => {
      const body = actionNoteSchema.parse(req.body || {});
      const assignment = getAssignmentById(req, req.params.id);
      if (!assignment) return res.status(404).json(apiError(req, "SERVICE_ASSIGNMENT_NOT_FOUND", "Service assignment not found."));
      const returnableStatuses = new Set(["active", "accepted", "recruitment started", "clarification requested", "replacement required"]);
      if (!returnableStatuses.has(String(assignment.status || "").toLowerCase())) {
        return res.status(409).json(apiError(req, "SERVICE_ASSIGNMENT_NOT_ACTIVE", "Only an open service assignment can be moved back to the assignment queue."));
      }

      const requirement = getRequirementById(req, assignment.service_requirement_id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "The linked service requirement was not found."));

      const timestamp = nowIso();
      const previousAssignment = assignmentDto(assignment, parseJson);
      const previousRequirement = requirementDto(requirement, parseJson);
      const reason = body.reason || "Delivery manager returned the requirement to the waiting-for-assignment queue.";
      const nextRequirementStatus = "Approved for Recruitment";

      update("service_recruiter_assignments", {
        status: "Returned to Queue",
        recommendation_json: json({
          ...(parseJson(assignment.recommendation_json, {}) || {}),
          returned_to_queue: {
            reason,
            actor_user_id: actorId(req),
            at: timestamp,
            metadata: body.metadata || {}
          }
        }),
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [assignment.id, currentTenant(req)]);
      update("service_requirements", {
        status: nextRequirementStatus,
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);
      update("recruitment_tasks", {
        status: "Cancelled",
        completed_at: timestamp,
        updated_at: timestamp
      }, "tenant_id = ? AND related_entity_type = 'service_requirement' AND related_entity_id = ? AND assigned_user_id = ? AND status NOT IN ('Completed','Done','Cancelled')", [
        currentTenant(req),
        requirement.id,
        assignment.primary_recruiter_id
      ]);
      update("planner_events", {
        status: "Cancelled",
        updated_at: timestamp
      }, "tenant_id = ? AND source_type = 'service_assignment' AND source_id = ?", [
        currentTenant(req),
        `assignment:${assignment.id}`
      ]);

      const eventId = insert("service_requirement_events", {
        tenant_id: currentTenant(req),
        service_requirement_id: requirement.id,
        previous_status: requirement.status,
        new_status: nextRequirementStatus,
        event_type: "assignment_returned_to_queue",
        reason,
        actor_user_id: actorId(req),
        correlation_id: req.correlationId || null,
        metadata_json: json({
          assignment_id: assignment.id,
          previous_recruiter_id: assignment.primary_recruiter_id,
          ...(body.metadata || {})
        }),
        created_at: timestamp
      });

      const updatedAssignment = assignmentDto(getAssignmentById(req, assignment.id), parseJson);
      const updatedRequirement = requirementDto(getRequirementById(req, requirement.id), parseJson);
      audit(req, "service_recruiter_assignment", assignment.id, "returned_to_queue", previousAssignment, updatedAssignment);
      audit(req, "service_requirement", requirement.id, "status.changed", previousRequirement, updatedRequirement);
      audit(req, "service_requirement_event", eventId, "created", null, { event_id: eventId, new_status: nextRequirementStatus });
      enqueue("service_recruiter_assignment", assignment.id, "service.assignment.returned_to_queue", {
        assignment_id: assignment.id,
        service_requirement_id: requirement.id,
        previous_recruiter_id: assignment.primary_recruiter_id,
        status: updatedAssignment.status
      });
      enqueue("service_requirement", requirement.id, "service.requirement.assignment_queue.restored", {
        requirement_id: requirement.id,
        assignment_id: assignment.id,
        status: updatedRequirement.status
      });

      res.json(apiSuccess(req, {
        assignment: updatedAssignment,
        requirement: updatedRequirement,
        last_action: { entity: "service_recruiter_assignment", id: assignment.id, action: "returned_to_queue" }
      }));
    }
  );

  router.post("/assignments/:id/workflow/:action",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"),
    async (req, res) => {
      const action = String(req.params.action || "").trim();
      const allowedActions = new Set(["accept", "start-recruitment", "raise-query", "submit-to-sales", "mark-joined", "replacement-required", "schedule-interviews"]);
      if (!allowedActions.has(action)) {
        return res.status(404).json(apiError(req, "SERVICE_ASSIGNMENT_ACTION_NOT_FOUND", "Unknown service assignment action."));
      }

      const body = assignmentWorkflowActionSchema.parse({ ...(req.body || {}), action });
      const workflowMetadata = body.metadata || {};
      const isSalesWorkspaceHandoff = action === "submit-to-sales"
        && (isSalesRole(req)
          || String(workflowMetadata.handoff_actor_role || "").toLowerCase().includes("sales")
          || String(workflowMetadata.target_status || "").toLowerCase() === "sales approved");
      const handoffSubmissionStatus = isSalesWorkspaceHandoff ? "Sales Approved" : "Sales Handoff Ready";
      const handoffAssignmentStatus = isSalesWorkspaceHandoff ? "Sales Approved" : "Sales Handoff Ready";
      const handoffRequirementStatus = isSalesWorkspaceHandoff ? "Sales Approved" : "Sales Handoff Ready";
      const assignment = getAssignmentById(req, req.params.id);
      if (!assignment) return res.status(404).json(apiError(req, "SERVICE_ASSIGNMENT_NOT_FOUND", "Service assignment not found."));
      if (isRecruiterRole(req)) {
        const currentActorId = Number(actorId(req));
        const ownsAssignment = [assignment.primary_recruiter_id, assignment.sourcer_id, assignment.secondary_recruiter_id]
          .filter(Boolean)
          .some((id) => Number(id) === currentActorId);
        if (!ownsAssignment) {
          return res.status(403).json(apiError(req, "SERVICE_ASSIGNMENT_NOT_ASSIGNED", "Recruiters can only work on assignments allocated to them."));
        }
      }
      if (isSalesRole(req) && Number(assignment.primary_recruiter_id) !== Number(actorId(req))) {
        return res.status(403).json(apiError(
          req,
          "SERVICE_ASSIGNMENT_NOT_ASSIGNED",
          "Sales can only open the recruiter workspace for assignments they explicitly assigned to themselves."
        ));
      }

      const timestamp = nowIso();
      const previous = assignmentDto(assignment, parseJson);
      const statusByAction = {
        accept: "Accepted",
        "start-recruitment": "Recruitment Started",
        "raise-query": "Clarification Requested",
        "submit-to-sales": handoffAssignmentStatus,
        "mark-joined": "Joined",
        "replacement-required": "Replacement Required",
        "schedule-interviews": "Recruitment Started"
      };
      const eventByAction = {
        accept: "assignment_accepted",
        "start-recruitment": "recruitment_started",
        "raise-query": "recruiter_query_raised",
        "submit-to-sales": "profiles_submitted_to_sales",
        "mark-joined": "joining_confirmed",
        "replacement-required": "replacement_required",
        "schedule-interviews": "interviews_scheduled"
      };
      const nextStatus = statusByAction[action];
      const recommendation = {
        ...(parseJson(assignment.recommendation_json, {}) || {}),
        recruiter_workflow: {
          action,
          reason: body.reason || "",
          notes: body.notes || "",
          metadata: body.metadata || {},
          actor_user_id: actorId(req),
          updated_at: timestamp
        }
      };

      const updateAssignmentStatus = () => update("service_recruiter_assignments", {
        status: nextStatus,
        recommendation_json: json(recommendation),
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [assignment.id, currentTenant(req)]);

      const requirement = getRequirementById(req, assignment.service_requirement_id);
      if (action !== "schedule-interviews") updateAssignmentStatus();
      if (requirement && action !== "schedule-interviews") {
        const requirementStatusByAction = {
          accept: "Recruiter Accepted",
          "start-recruitment": "Recruitment Started",
          "raise-query": "Clarification Required",
          "submit-to-sales": handoffRequirementStatus,
          "mark-joined": "Joined",
          "replacement-required": "Replacement Required",
          "schedule-interviews": "Interview Requested"
        };
        const nextRequirementStatus = requirementStatusByAction[action] || requirement.status;
        update("service_requirements", {
          status: nextRequirementStatus,
          updated_at: timestamp
        }, "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);
        insert("service_requirement_events", {
          tenant_id: currentTenant(req),
          service_requirement_id: requirement.id,
          previous_status: requirement.status,
          new_status: nextRequirementStatus,
          event_type: eventByAction[action],
          reason: body.reason || `Recruiter workflow action: ${action}`,
          actor_user_id: actorId(req),
          correlation_id: req.correlationId || null,
          metadata_json: json({
            assignment_id: assignment.id,
            action,
            notes: body.notes || "",
            ...(body.metadata || {})
          }),
          created_at: timestamp
        });
        if (action === "raise-query") {
          const salesOwner = defaultSalesOwner(req);
          insert("notifications", {
            tenant_id: currentTenant(req),
            user_id: salesOwner?.id || null,
            title: `${assignment.requirement_code || requirement.requirement_code || "Requirement"} needs Sales clarification`,
            body: `${assignment.requirement_title || requirement.title || "A recruiter assignment"} was sent back by Recruiter for Sales clarification. Moved to: Client Requirements / Clarification Required queue.`,
            severity: "Warning",
            entity_type: "service_requirement",
            entity_id: requirement.id,
            route: `/app/client-requirements/${requirement.id}`,
            read_at: null,
            created_at: timestamp
          });
        }
      }

      let handoffSubmission = null;
      if (action === "submit-to-sales") {
        const handoffMetadata = body.metadata || {};
        let submissionId = handoffMetadata.submission_id ? Number(handoffMetadata.submission_id) : null;
        if (!submissionId && isSalesWorkspaceHandoff && requirement) {
          const pendingSalesHandoff = one(`
            SELECT id
            FROM service_client_submissions
            WHERE tenant_id = ?
              AND service_requirement_id = ?
              AND status IN ('Sales Handoff Ready', 'Recruiter Approved Submission', 'Submitted to Sales', 'Sales Review')
            ORDER BY updated_at DESC, id DESC
            LIMIT 1
          `, currentTenant(req), requirement.id);
          submissionId = pendingSalesHandoff?.id ? Number(pendingSalesHandoff.id) : null;
        }
        let createdSubmissionId = null;

        if (submissionId) {
          const existingSubmission = one(
            "SELECT * FROM service_client_submissions WHERE id = ? AND tenant_id = ? AND service_requirement_id = ?",
            submissionId,
            currentTenant(req),
            requirement?.id || 0
          );
          if (!existingSubmission) {
            return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Submission not found for this assignment requirement."));
          }
          update("service_client_submissions", {
            status: handoffSubmissionStatus,
            updated_at: timestamp
          }, "id = ? AND tenant_id = ?", [submissionId, currentTenant(req)]);
          createdSubmissionId = submissionId;
        } else if (requirement) {
          if (!requirement.requisition_id) {
            return res.status(409).json(apiError(
              req,
              "REQUISITION_LINK_REQUIRED",
              "The service requirement must be linked to an internal requisition before creating a Sales handoff submission."
            ));
          }
          const candidateIds = normalizeNumericIds(handoffMetadata.candidate_ids || handoffMetadata.candidate_id);
          const applicationIds = normalizeNumericIds(handoffMetadata.application_ids || []);
          const candidateEmails = normalizeEmailValues(handoffMetadata.candidate_emails || handoffMetadata.candidate_email || []);
          const reviewedSnapshots = reviewedCandidateSnapshots(handoffMetadata);
          let applicationRows = [];
          const ensuredRows = reviewedSnapshots.length ? ensureApplicationsForReviewedCandidates(req, requirement, reviewedSnapshots) : [];
          const mergeApplicationRows = (rows = []) => {
            const byId = new Map([...(applicationRows || []), ...(rows || [])].filter(Boolean).map((row) => [Number(row.id), row]));
            applicationRows = Array.from(byId.values());
          };
          if (ensuredRows.length) mergeApplicationRows(ensuredRows);
          if (applicationIds.length) {
            applicationRows = getApplicationCandidateRows(req, requirement, applicationIds);
            if (ensuredRows.length) mergeApplicationRows(ensuredRows);
            if (applicationRows.length !== applicationIds.length && !ensuredRows.length && !isSalesWorkspaceHandoff) {
              return res.status(409).json(apiError(
                req,
                "SERVICE_SUBMISSION_APPLICATION_MISSING",
                "All selected applications must exist and belong to the linked requisition before handoff to Sales."
              ));
            }
          } else if (candidateIds.length) {
            applicationRows = getApplicationsForCandidateIds(req, requirement, candidateIds);
            if (ensuredRows.length) mergeApplicationRows(ensuredRows);
            if (applicationRows.length !== candidateIds.length && !ensuredRows.length && !isSalesWorkspaceHandoff) {
              return res.status(409).json(apiError(
                req,
                "SERVICE_SUBMISSION_CANDIDATE_MISSING",
                "All selected candidates must have a matching application for this requisition before handoff to Sales."
              ));
            }
          } else if (candidateEmails.length) {
            applicationRows = getApplicationsForCandidateEmails(req, requirement, candidateEmails);
            if (ensuredRows.length) mergeApplicationRows(ensuredRows);
            if (applicationRows.length !== candidateEmails.length && !ensuredRows.length && !isSalesWorkspaceHandoff) {
              return res.status(409).json(apiError(
                req,
                "SERVICE_SUBMISSION_CANDIDATE_EMAIL_MISSING",
                "All selected candidates must have a matching application for this requisition before handoff to Sales."
              ));
            }
          } else if (ensuredRows.length) {
            applicationRows = ensuredRows;
          } else if (!isSalesWorkspaceHandoff) {
            return res.status(409).json(apiError(
              req,
              "SERVICE_SUBMISSION_NO_SELECTED_CANDIDATES",
              "Select at least one reviewed candidate and retry submission to Sales."
            ));
          }

          if (isSalesWorkspaceHandoff) {
            const bridgedRows = ensuredRows.length ? ensuredRows : ensureApplicationsForReviewedCandidates(req, requirement, reviewedSnapshots);
            const byId = new Map(applicationRows.map((row) => [row.id, row]));
            bridgedRows.forEach((row) => byId.set(row.id, row));
            applicationRows = Array.from(byId.values());
          }

          if (!applicationRows.length && isSalesWorkspaceHandoff) {
            applicationRows = getTopApplicationsForRequirement(req, requirement, handoffMetadata.candidate_count || 3);
          }

          if (!applicationRows.length) {
            return res.status(409).json(apiError(
              req,
              "SERVICE_SUBMISSION_NO_RESOLVED_APPLICATIONS",
              "No candidate applications are available on the linked requisition for this Client Submissions packet."
            ));
          }
          const client = getClientById(req, requirement.service_client_id);
          const createdCode = nextCode(one, currentTenant(req), "service_client_submissions", "SVC-SUB");
          const submissionTitle = isSalesWorkspaceHandoff
            ? `Sales approved: ${requirement.title || requirement.requirement_code}`
            : `Recruiter handoff: ${requirement.title || requirement.requirement_code}`;
          const handoffComments = body.notes || handoffMetadata.notes || `Sales handoff packet for ${requirement.requirement_code || "service requirement"}.`;
          const createdId = insert("service_client_submissions", {
            tenant_id: currentTenant(req),
            service_requirement_id: requirement.id,
            service_client_id: requirement.service_client_id,
            submission_code: createdCode,
            title: submissionTitle,
            status: handoffSubmissionStatus,
            recruiter_comments: handoffComments,
            masking_policy_json: json({
              hide_contact: true,
              expose_resume: true,
              source: "assignment_workflow.submit-to-sales",
              handoff_channel: "sales_review",
              handoff_actor_role: workflowMetadata.handoff_actor_role || (isSalesWorkspaceHandoff ? "Sales - Business Development Manager" : "Recruiter"),
              target_status: handoffSubmissionStatus,
              client_id: requirement.service_client_id,
              ...(handoffMetadata.masking_policy || {})
            }),
            submitted_by: actorId(req),
            submitted_at: timestamp,
            created_at: timestamp,
            updated_at: timestamp
          });

          const candidateIdsAdded = [];
          const candidateRows = [];
          for (const application of applicationRows) {
            candidateIdsAdded.push(application.candidate_id);
            candidateRows.push({
              tenant_id: currentTenant(req),
              service_client_submission_id: createdId,
              application_id: application.id,
              candidate_id: application.candidate_id,
              suitability_score: Number(application.score || 0),
              status: "Submitted",
              profile_snapshot_json: json(maskedSubmissionProfile(application, requirement, parseJson)),
              recruiter_comments: handoffComments,
              submitted_at: timestamp,
              updated_at: timestamp
            });
            update("applications", { status: "Submitted to Sales", updated_at: timestamp }, "id = ? AND tenant_id = ?", [application.id, currentTenant(req)]);
            insert("application_events", {
              application_id: application.id,
              event_type: "submitted_to_sales",
              from_stage: application.stage || null,
              to_stage: application.stage || null,
              actor_user_id: actorId(req),
              notes: handoffComments,
              created_at: timestamp
            });
          }
          if (!candidateRows.length) {
            return res.status(409).json(apiError(
              req,
              "SERVICE_SUBMISSION_CANDIDATES_EMPTY",
              "No candidate/application payload resolved for Sales handoff submission."
            ));
          }
          candidateRows.forEach((candidateRow) => {
            insert("service_submission_candidates", candidateRow);
          });
          insert("service_requirement_events", {
            tenant_id: currentTenant(req),
            service_requirement_id: requirement.id,
            previous_status: requirement.status,
            new_status: handoffRequirementStatus,
            event_type: "client_submission_created",
            reason: handoffComments,
            actor_user_id: actorId(req),
            correlation_id: req.correlationId || null,
            metadata_json: json({
              assignment_id: assignment.id,
              submission_id: createdId,
              requisition_id: requirement.requisition_id,
              application_ids: applicationRows.map((application) => application.id),
              candidate_ids: candidateIdsAdded
            }),
            created_at: timestamp
          });
          const created = getSubmissionById(req, createdId);
          audit(req, "service_client_submission", createdId, "created", null, {
            ...(created ? submissionDto(created, parseJson) : {}),
            source: "assignment_workflow.submit-to-sales",
            handoff_actor_role: workflowMetadata.handoff_actor_role || (isSalesWorkspaceHandoff ? "Sales - Business Development Manager" : "Recruiter"),
            assignment_id: assignment.id
          });
          enqueue("service_client_submission", createdId, "service.client_submission.created", {
            submission_id: createdId,
            requirement_id: requirement.id,
            requisition_id: requirement.requisition_id,
            application_ids: applicationRows.map((application) => application.id),
            candidate_ids: candidateIdsAdded,
            submitted_by: actorId(req),
            handoff_actor_role: workflowMetadata.handoff_actor_role || (isSalesWorkspaceHandoff ? "Sales - Business Development Manager" : "Recruiter"),
            status: handoffSubmissionStatus,
            source: "assignment_workflow.submit-to-sales"
          });
          createdSubmissionId = createdId;
        }

        if (createdSubmissionId) {
          const updated = getSubmissionById(req, createdSubmissionId);
          handoffSubmission = updated ? submissionDto(updated, parseJson) : null;
          audit(req, "service_client_submission", createdSubmissionId, "recruiter_handoff", null, {
            ...(updated ? submissionDto(updated, parseJson) : {}),
            assignment_id: assignment.id,
            action: isSalesWorkspaceHandoff ? "sales_moved_to_client_submissions" : "submit_to_sales"
          });
        }
      }

      if (action === "schedule-interviews") {
        if (!requirement) {
          return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found for this assignment."));
        }
        const schedulePayload = body.interviewDate || body.interview_date || "";
        if (!schedulePayload.trim()) {
          return res.status(422).json(apiError(req, "INTERVIEW_SCHEDULE_DATE_REQUIRED", "Interview date and time is required before scheduling interviews."));
        }
        const scheduleStart = new Date(schedulePayload);
        if (Number.isNaN(scheduleStart.getTime())) {
          return res.status(422).json(apiError(req, "INTERVIEW_SCHEDULE_DATE_INVALID", "Interview date is invalid. Use a valid date/time."));
        }
        if (!requirement.requisition_id) {
          return res.status(409).json(apiError(
            req,
            "REQUISITION_LINK_REQUIRED",
            "The service requirement must be linked to an internal requisition before scheduling interviews."
          ));
        }
        try {
          new Intl.DateTimeFormat("en", { timeZone: body.timezone });
        } catch {
          return res.status(422).json(apiError(req, "INTERVIEW_TIMEZONE_INVALID", "Select a valid interview time zone."));
        }
        const candidateIds = normalizeNumericIds([...body.candidate_ids, ...(Array.isArray(workflowMetadata.candidate_ids) ? workflowMetadata.candidate_ids : [])]);
        const applicationIds = normalizeNumericIds([...body.application_ids, ...(Array.isArray(workflowMetadata.application_ids) ? workflowMetadata.application_ids : [])]);
        if (!applicationIds.length && !candidateIds.length) {
          return res.status(422).json(apiError(req, "SERVICE_ASSIGNMENT_INTERVIEW_NO_SELECTION", "Select at least one reviewed application before scheduling interviews."));
        }
        const namedApplications = applicationIds.length ? getApplicationCandidateRows(req, requirement, applicationIds) : [];
        const candidateApplications = candidateIds.length ? getApplicationsForCandidateIds(req, requirement, candidateIds) : [];
        const applicationRows = [...new Map([...namedApplications, ...candidateApplications].map((application) => [application.id, application])).values()]
          .sort((left, right) => left.id - right.id);
        if (namedApplications.length !== applicationIds.length || candidateApplications.length !== candidateIds.length
          || applicationRows.some((row) => ["Removed", "Rejected", "Withdrawn", "Closed", "Client Rejected", "Hired", "Joined"].includes(row.status))) {
          return res.status(409).json(apiError(req, "INTERVIEW_CANDIDATES_MISSING", "Select active applications from this requisition before scheduling interviews."));
        }

        const interviewMode = body.interviewMode || body.interview_mode || "Teams";
        const interviewStart = scheduleStart.toISOString();
        const interviewEnd = new Date(scheduleStart.getTime() + body.duration_minutes * 60_000).toISOString();
        const panelistIds = normalizeNumericIds(body.panelist_user_ids || []);
        const slots = transaction(() => {
          const scheduled = applicationRows.map((application) => {
            one("SELECT id FROM applications WHERE id = ? AND tenant_id = ? FOR UPDATE", application.id, currentTenant(req));
            const existing = one("SELECT id FROM interviews WHERE application_id = ? AND scheduled_start = ? AND outcome = 'Scheduled' ORDER BY id LIMIT 1", application.id, interviewStart);
            if (existing) return { application, interviewId: existing.id, reused: true };

            const interviewId = insert("interviews", {
              application_id: application.id,
              type: "Client Interview",
              scheduled_start: interviewStart,
              scheduled_end: interviewEnd,
              mode: interviewMode,
              location: body.location || (interviewMode === "Teams" ? "Microsoft Teams" : interviewMode),
              timezone: body.timezone,
              outcome: "Scheduled",
              meeting_link: body.meeting_link || null,
              created_at: timestamp
            });
            panelistIds.forEach((userId) => {
              insert("interview_panelists", { interview_id: interviewId, user_id: userId, role_label: "Panelist" });
            });
            if (application.stage !== "Interview") {
              update("applications", { stage: "Interview", updated_at: timestamp }, "id = ? AND tenant_id = ?", [application.id, currentTenant(req)]);
            }
            return { application, interviewId, reused: false };
          });
          if (scheduled.some((slot) => !slot.reused)) {
            updateAssignmentStatus();
            update("service_requirements", { status: "Interview Requested", updated_at: timestamp },
              "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);
          }
          return scheduled;
        });

        const createdInterviews = [];
        const scheduledInterviews = [];
        for (const { application, interviewId, reused } of slots) {
          const record = { interview_id: interviewId, application_id: application.id, candidate_id: application.candidate_id,
            candidate_name: application.full_name, scheduled_start: interviewStart };
          if (reused) {
            scheduledInterviews.push({ ...record, existing: true });
            continue;
          }
          const emailDelivery = await sendCandidateInterviewInviteEmail(req, {
            candidate: application,
            requirement,
            assignment,
            mode: interviewMode,
            interview: {
              id: interviewId,
              scheduled_start: interviewStart,
              scheduled_end: interviewEnd,
              meeting_link: body.meeting_link || null
            }
          });
          const { message: inviteEmailMessage = null, ...emailDeliveryStatus } = emailDelivery || {};
          const deliveredRecord = { ...record, email_delivery: emailDeliveryStatus };
          createdInterviews.push(deliveredRecord);
          scheduledInterviews.push(deliveredRecord);
          enqueue("interview", interviewId, "interview.invite.requested", {
            interviewId,
            provider: "Graph",
            assignment_id: assignment.id,
            candidate_id: application.candidate_id,
            candidate_email: application.email_normalized || null,
            email_delivery: emailDeliveryStatus
          });
          if (inviteEmailMessage?.to) {
            enqueue(
              "interview",
              interviewId,
              emailDeliveryStatus.sent ? "interview.candidate_invite.email_sent" : "interview.candidate_invite.email_queued",
              {
                interview_id: interviewId,
                assignment_id: assignment.id,
                candidate_id: application.candidate_id,
                to: inviteEmailMessage.to,
                subject: inviteEmailMessage.subject,
                text: inviteEmailMessage.text,
                html: inviteEmailMessage.html,
                delivery: emailDeliveryStatus
              }
            );
          }
        }

        if (!createdInterviews.length) {
          return res.json(apiSuccess(req, {
            assignment: previous,
            scheduled_interviews: scheduledInterviews
          }));
        }

        insert("notifications", {
          tenant_id: currentTenant(req),
          user_id: actorId(req),
          title: `Interview schedule created - ${requirement.requirement_code || assignment.requirement_code || assignment.requirement_title || "Requirement"}`,
          body: `Interview slots were added for ${createdInterviews.length} profile${createdInterviews.length === 1 ? "" : "s"} under ${requirement.requirement_code || "the linked requirement"}. Moved to: Scheduled interview queue.`,
          severity: "Info",
          entity_type: "service_recruiter_assignment",
          entity_id: assignment.id,
          route: "/app/interviews",
          created_at: nowIso()
        });
        insert("service_requirement_events", {
          tenant_id: currentTenant(req),
          service_requirement_id: requirement.id,
          previous_status: requirement.status,
          new_status: "Interview Requested",
          event_type: "interviews_scheduled",
          reason: body.reason || `Interviews scheduled for ${createdInterviews.length} profiles.`,
          actor_user_id: actorId(req),
          correlation_id: req.correlationId || null,
          metadata_json: json({
            assignment_id: assignment.id,
            interviews: createdInterviews,
            interview_date: interviewStart,
            interview_mode: interviewMode,
            panelists: panelistIds
          }),
          created_at: nowIso()
        });
        enqueue("service_requirement", requirement.id, "service.requirement.interviews_scheduled", {
          requirement_id: requirement.id,
          assignment_id: assignment.id,
          count: createdInterviews.length,
          interview_date: interviewStart,
          interview_mode: interviewMode,
          candidate_ids: createdInterviews.map((item) => item.candidate_id)
        });
        const client = clientForRequirement(req, requirement);
        if (client?.primary_contact_email) {
          queueClientPortalUpdateEmail(req, {
            client,
            subject: `${requirement.requirement_code || "Requirement"} interview reminder`,
            lines: [
              `Interview slots have been scheduled for ${createdInterviews.length} profile${createdInterviews.length === 1 ? "" : "s"}.`,
              `Requirement: ${requirement.requirement_code || assignment.requirement_code || "Requirement"} - ${requirement.title || assignment.requirement_title || ""}.`,
              `Scheduled time: ${interviewStart}.`,
              `Mode: ${interviewMode}.`,
              "This has also been added to the RMM scheduled interview queue."
            ],
            operation: "service.client_portal.interview.reminder.email"
          });
          queueClientEmailReminders(req, {
            client,
            relatedEntityType: "service_recruiter_assignment",
            relatedEntityId: assignment.id,
            remindFor: interviewStart,
            subject: `${requirement.requirement_code || "Requirement"} interview reminder`,
            title: `${requirement.requirement_code || "Requirement"} interview reminder`,
            message: `Reminder: ${createdInterviews.length} profile${createdInterviews.length === 1 ? "" : "s"} are scheduled for interview on ${interviewStart}.`,
            link: "/client-portal/sign-in",
            beforeHours: [24, 4]
          });
        }

        const updated = assignmentDto(getAssignmentById(req, assignment.id), parseJson);
        audit(req, "service_recruiter_assignment", assignment.id, "interviews_scheduled", previous, updated);
        res.json(apiSuccess(req, {
          assignment: updated,
          last_action: { entity: "service_recruiter_assignment", id: assignment.id, action: "interviews_scheduled" },
          scheduled_interviews: scheduledInterviews
        }));
        return;
      }

      const updated = assignmentDto(getAssignmentById(req, assignment.id), parseJson);
      audit(req, "service_recruiter_assignment", assignment.id, eventByAction[action], previous, updated);
      enqueue("service_recruiter_assignment", assignment.id, `service.assignment.${eventByAction[action]}`, {
        assignment_id: assignment.id,
        service_requirement_id: assignment.service_requirement_id,
        action,
        primary_recruiter_id: assignment.primary_recruiter_id
      });
      notifyWorkflowDone(req, {
        title: `${assignment.requirement_code || "Assignment"} ${labelForAssignmentWorkflow(req, action, workflowMetadata)}`,
        body: `${assignment.requirement_title || assignment.requirement_code || "Assignment"} workflow action is complete.`,
        destination: action === "submit-to-sales" ? "Client Submissions queue" : nextStatus,
        entityType: "service_recruiter_assignment",
        entityId: assignment.id,
        route: action === "submit-to-sales" ? "/app/client-submissions" : `/app/service-assignments/${assignment.id}`
      });
      res.json(apiSuccess(req, {
        assignment: updated,
        submission: handoffSubmission,
        last_action: {
          entity: "service_recruiter_assignment",
          id: assignment.id,
          action: eventByAction[action],
          submission_code: handoffSubmission?.submission_code || null
        }
      }));
    }
  );

  router.post("/assignments/:id/client-submissions",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"),
    (req, res) => {
      const note = actionNoteSchema.parse(req.body || {});
      const assignment = getAssignmentById(req, req.params.id);
      if (!assignment) {
        return res.status(404).json(apiError(req, "SERVICE_ASSIGNMENT_NOT_FOUND", "Service assignment not found."));
      }
      if (isSalesRole(req) && Number(assignment.primary_recruiter_id) !== Number(actorId(req))) {
        return res.status(403).json(apiError(req, "SERVICE_ASSIGNMENT_NOT_ASSIGNED", "Sales can only move work assigned to them."));
      }
      const requirement = getRequirementById(req, assignment.service_requirement_id);
      if (!requirement) {
        return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found for this assignment."));
      }
      if (!requirement.requisition_id) {
        return res.status(409).json(apiError(req, "REQUISITION_LINK_REQUIRED", "Link this service requirement to a requisition before moving it to Client Submissions."));
      }

      const timestamp = nowIso();
      const metadata = note.metadata || {};
      const applicationIds = normalizeNumericIds(metadata.application_ids);
      const snapshots = reviewedCandidateSnapshots(metadata);
      let applicationRows = applicationIds.length
        ? getApplicationCandidateRows(req, requirement, applicationIds)
        : ensureApplicationsForReviewedCandidates(req, requirement, snapshots);
      if (applicationIds.length && applicationRows.length !== applicationIds.length) {
        return res.status(409).json(apiError(req, "SERVICE_SUBMISSION_APPLICATION_MISSING", "Selected applications must belong to this requisition."));
      }
      if (!applicationRows.length) {
        applicationRows = getTopApplicationsForRequirement(req, requirement, metadata.candidate_count || 3);
      }
      if (!applicationRows.length) {
        applicationRows = ensureApplicationsForReviewedCandidates(req, requirement, [{
          name: `${requirement.title || requirement.requirement_code} reviewed profile`,
          email: `client-submission-${requirement.id}-${Date.now()}@local.invalid`,
          fit: 80,
          location: requirement.location || "",
          source: "Sales workspace",
          notice: "Immediate",
          skills: parseJsonValue(parseJson, requirement.required_skills_json, []).slice(0, 5)
        }]);
      }
      if (!applicationRows.length) {
        return res.status(409).json(apiError(req, "CLIENT_SUBMISSION_CREATE_FAILED", "Could not create candidate/application records for this Client Submissions packet."));
      }

      const submissionCode = nextCode(one, currentTenant(req), "service_client_submissions", "SVC-SUB");
      const comments = note.notes || `Moved from assignment ${assignment.requirement_code || assignment.id} to Client Submissions.`;
      const submissionId = insert("service_client_submissions", {
        tenant_id: currentTenant(req),
        service_requirement_id: requirement.id,
        service_client_id: requirement.service_client_id,
        submission_code: submissionCode,
        title: `Sales approved: ${requirement.title || requirement.requirement_code}`,
        status: "Sales Approved",
        recruiter_comments: comments,
        masking_policy_json: json({
          hide_contact: true,
          expose_resume: true,
          source: "assignment_direct.client-submissions",
          handoff_channel: "client_submissions",
          handoff_actor_role: currentRole(req),
          target_status: "Sales Approved",
          assignment_id: assignment.id,
          client_id: requirement.service_client_id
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
          suitability_score: Number(application.score || 0),
          status: "Sales Approved",
          profile_snapshot_json: json(maskedSubmissionProfile(application, requirement, parseJson)),
          recruiter_comments: comments,
          submitted_at: timestamp,
          updated_at: timestamp
        });
        update("applications", { status: "Submitted to Client Submissions", updated_at: timestamp }, "id = ? AND tenant_id = ?", [application.id, currentTenant(req)]);
      }

      update("service_recruiter_assignments", {
        status: "Moved to Client Submissions",
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [assignment.id, currentTenant(req)]);
      update("service_requirements", {
        status: "Sales Approved",
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [requirement.id, currentTenant(req)]);
      insert("service_requirement_events", {
        tenant_id: currentTenant(req),
        service_requirement_id: requirement.id,
        previous_status: requirement.status,
        new_status: "Sales Approved",
        event_type: "moved_to_client_submissions",
        reason: note.reason || "Moved directly to Client Submissions from Sales workspace.",
        actor_user_id: actorId(req),
        correlation_id: req.correlationId || null,
        metadata_json: json({
          assignment_id: assignment.id,
          submission_id: submissionId,
          requisition_id: requirement.requisition_id,
          application_ids: applicationRows.map((application) => application.id),
          candidate_ids: candidateIds
        }),
        created_at: timestamp
      });
      enqueue("service_client_submission", submissionId, "service.client_submission.moved_to_client_submissions", {
        submission_id: submissionId,
        requirement_id: requirement.id,
        assignment_id: assignment.id,
        candidate_ids: candidateIds
      });
      notifyWorkflowDone(req, {
        title: `${requirement.requirement_code || assignment.requirement_code || "Assignment"} moved to Client Submissions`,
        body: `${requirement.title || "Reviewed packet"} was moved to Client Submissions with ${candidateIds.length} profile${candidateIds.length === 1 ? "" : "s"}.`,
        destination: "Client Submissions queue",
        entityType: "service_client_submission",
        entityId: submissionId,
        route: "/app/client-submissions",
        severity: "Success"
      });
      const client = clientForRequirement(req, requirement);
      if (client?.primary_contact_email) {
        queueClientPortalUpdateEmail(req, {
          client,
          subject: `${requirement.requirement_code || "Requirement"} shortlist preparation update`,
          lines: [
            `${requirement.title || requirement.requirement_code || "Your requirement"} has moved into client-submission preparation.`,
            `${candidateIds.length} reviewed profile${candidateIds.length === 1 ? "" : "s"} are being prepared for client review.`,
            "You will receive the profile packet link when it is submitted to your client portal."
          ],
          operation: "service.client_portal.requirement.client_submissions.email"
        });
      }

      const submission = getSubmissionById(req, submissionId);
      res.status(201).json(apiSuccess(req, {
        submission: submissionDto(submission, parseJson),
        candidates: getSubmissionCandidates(req, submissionId).map((candidate) => submissionCandidateDto(candidate, parseJson)),
        last_action: {
          entity: "service_client_submission",
          id: submissionId,
          action: "moved_to_client_submissions",
          submission_code: submission?.submission_code || submissionCode
        }
      }));
    }
  );

  router.post("/assignments/:id/reassign",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requirePolicyRole("requirement", "assign"),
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
    requireRole("Admin", "Divisional Manager"),
    (req, res) => {
      const tenantIdValue = currentTenant(req);
      const rows = all(`
        SELECT users.id,
          users.full_name,
          users.email,
          users.status,
          (
            SELECT COUNT(*)
            FROM service_recruiter_assignments
            WHERE service_recruiter_assignments.tenant_id = users.tenant_id
              AND service_recruiter_assignments.primary_recruiter_id = users.id
              AND service_recruiter_assignments.status NOT IN ('Returned to Queue','Sales Handoff Ready','Sales Approved','Submitted to Client','Joined','Completed','Closed','Cancelled')
          ) AS active_service_assignments,
          (
            SELECT COUNT(*)
            FROM recruitment_tasks
            WHERE recruitment_tasks.tenant_id = users.tenant_id
              AND recruitment_tasks.assigned_user_id = users.id
              AND recruitment_tasks.status NOT IN ('Completed','Done','Cancelled')
          ) AS open_recruitment_tasks
        FROM users
        WHERE users.tenant_id = ?
          AND users.status = 'active'
        ORDER BY users.full_name ASC
      `, tenantIdValue);
      const roleRows = all(`
        SELECT user_roles.user_id, roles.name
        FROM user_roles
        JOIN users ON users.id = user_roles.user_id
        JOIN roles ON roles.id = user_roles.role_id
        WHERE users.tenant_id = ?
        ORDER BY roles.name ASC
      `, tenantIdValue);
      const rolesByUser = new Map();
      roleRows.forEach((row) => {
        const values = rolesByUser.get(row.user_id) || [];
        values.push(row.name);
        rolesByUser.set(row.user_id, values);
      });

      res.json(apiSuccess(req, {
        users: rows.map((row) => ({
          id: row.id,
          full_name: row.full_name,
          email: row.email,
          roles: rolesByUser.get(row.id) || [],
          active_service_assignments: Number(row.active_service_assignments || 0),
          open_recruitment_tasks: Number(row.open_recruitment_tasks || 0)
        }))
      }));
    }
  );

  router.get("/requirements/:id/assignment",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requireRole("Admin", "Divisional Manager"),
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
    requirePolicyRole("requirement", "assign"),
    (req, res) => {
      const body = assignmentCreateSchema.parse(req.body || {});
      let requirement = getRequirementById(req, req.params.id);
      if (!requirement) return res.status(404).json(apiError(req, "SERVICE_REQUIREMENT_NOT_FOUND", "Service requirement not found."));
      if (!requirement.requisition_id) {
        const linked = ensureInternalRequisitionForApprovedRequirement(
          req,
          requirement,
          "Created the matching internal requisition automatically before delivery assignment."
        );
        requirement = getRequirementById(req, linked.requirement.id);
        if (!requirement?.requisition_id) {
          return res.status(409).json(apiError(
            req,
            "INTERNAL_REQUISITION_CREATION_REQUIRED",
            "The matching internal requisition could not be created automatically."
          ));
        }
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
        reminder_config_json: json({ channels: ["in_app", "email"], before_hours: [48, 24, 4] })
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
      const assignmentRecipientIds = [...new Set([
        body.primary_recruiter_id,
        body.sourcer_id || null,
        body.secondary_recruiter_id || null
      ].filter(Boolean))];
      assignmentRecipientIds.forEach((userId) => {
        insert("notifications", {
          tenant_id: currentTenant(req),
          user_id: userId,
          title: `${requirement.requirement_code} assigned to you`,
          body: `${requirement.title} has been assigned to you for recruitment delivery. Target closure: ${targetClosureDate}.`,
          severity: "High",
          entity_type: "service_requirement",
          entity_id: requirement.id,
          route: `/app/service-assignments/${assignmentId}`,
          read_at: null,
          created_at: timestamp
        });
      });
      const client = clientForRequirement(req, requirement);
      if (client?.primary_contact_email) {
        queueClientPortalUpdateEmail(req, {
          client,
          subject: `${requirement.requirement_code || "Requirement"} moved to recruiter delivery`,
          lines: [
            `${requirement.title || requirement.requirement_code || "Your requirement"} has been assigned to the ACME Global Hub recruitment team.`,
            `Current status: ${nextStatus}.`,
            `Target date: ${targetClosureDate}.`
          ],
          operation: "service.client_portal.requirement.assigned.email"
        });
      }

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
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager"),
    (req, res) => {
      const rows = listServiceSubmissions(req);
      res.json(apiSuccess(req, { submissions: rows }));
    }
  );

  router.get("/submissions/:id",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"),
    (req, res) => {
      const submission = getSubmissionById(req, req.params.id);
      if (!submission) return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Client submission batch not found."));
      if (!canAccessServiceSubmission(req, req.params.id)) {
        return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Client submission batch not found."));
      }
      if (isRecruiterRole(req)) {
        const assignment = submission.assignment_id ? getAssignmentById(req, submission.assignment_id) : null;
        const currentActorId = Number(actorId(req));
        const ownsAssignment = assignment && [assignment.primary_recruiter_id, assignment.sourcer_id, assignment.secondary_recruiter_id]
          .filter(Boolean)
          .some((id) => Number(id) === currentActorId);
        if (!ownsAssignment) {
          return res.status(403).json(apiError(
            req,
            "SERVICE_SUBMISSION_NOT_ASSIGNED",
            "Recruiters can only open submission packets linked to their own assignments."
          ));
        }
      }
      const candidates = getSubmissionCandidates(req, submission.id);
      const attachedApplicationIds = new Set(candidates.map((candidate) => Number(candidate.application_id)).filter(Boolean));
      const suitableCandidates = getTopApplicationsForRequirement(req, submission, 12)
        .map((row) => ({
          ...sourceCandidateDto(row, submission, parseJson),
          attached: attachedApplicationIds.has(Number(row.id))
        }));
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
        suitable_candidates: suitableCandidates,
        decisions: decisions.map((row) => clientDecisionDto(row, parseJson))
      }));
    }
  );

  router.post("/submissions/:id/candidates",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"),
    (req, res) => {
      const body = clientSubmissionCandidateAddSchema.parse(req.body || {});
      const submission = getSubmissionById(req, req.params.id);
      if (!submission) return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Client submission batch not found."));
      if (!submission.requisition_id) {
        return res.status(409).json(apiError(req, "SUBMISSION_REQUISITION_LINK_REQUIRED", "This submission is not linked to a requisition, so suitable profiles cannot be attached."));
      }
      if (isRecruiterRole(req)) {
        const assignment = submission.assignment_id ? getAssignmentById(req, submission.assignment_id) : null;
        const currentActorId = Number(actorId(req));
        const ownsAssignment = assignment && [assignment.primary_recruiter_id, assignment.sourcer_id, assignment.secondary_recruiter_id]
          .filter(Boolean)
          .some((id) => Number(id) === currentActorId);
        if (!ownsAssignment) {
          return res.status(403).json(apiError(
            req,
            "SERVICE_SUBMISSION_NOT_ASSIGNED",
            "Recruiters can only add candidates to submission packets linked to their own assignments."
          ));
        }
      }

      const application = applicationRowForId(req, submission, body.application_id);
      if (!application) {
        return res.status(404).json(apiError(req, "SOURCE_APPLICATION_NOT_FOUND", "The selected candidate application does not belong to this requisition."));
      }
      const existing = one(`
        SELECT *
        FROM service_submission_candidates
        WHERE tenant_id = ?
          AND service_client_submission_id = ?
          AND application_id = ?
      `, currentTenant(req), submission.id, application.id);
      if (existing) {
        return res.json(apiSuccess(req, {
          submission: submissionDto(submission, parseJson),
          candidate: submissionCandidateDto({
            ...existing,
            candidate_name: application.full_name,
            requisition_code: submission.requisition_code
          }, parseJson),
          already_attached: true,
          last_action: { entity: "service_submission_candidate", id: existing.id, action: "already_attached" }
        }));
      }

      const insertedId = insert("service_submission_candidates", {
        tenant_id: currentTenant(req),
        service_client_submission_id: submission.id,
        application_id: application.id,
        candidate_id: application.candidate_id,
        suitability_score: Number(application.score || 0),
        status: "Recruiter Added",
        profile_snapshot_json: json(maskedSubmissionProfile(application, submission, parseJson)),
        recruiter_comments: body.notes || `Added ${application.full_name} from suitable candidate queue.`,
        submitted_at: nowIso(),
        updated_at: nowIso()
      });
      update("service_client_submissions", { updated_at: nowIso() }, "id = ? AND tenant_id = ?", [submission.id, currentTenant(req)]);
      insert("application_events", {
        tenant_id: currentTenant(req),
        application_id: application.id,
        previous_stage: application.stage,
        new_stage: application.stage,
        previous_status: application.status,
        new_status: "Added to Sales Handoff",
        reason: body.notes || `Added to ${submission.submission_code} from suitable candidate queue.`,
        actor_user_id: actorId(req),
        created_at: nowIso()
      });
      audit(req, "service_client_submission", submission.id, "candidate_added", submissionDto(submission, parseJson), {
        application_id: application.id,
        candidate_id: application.candidate_id,
        candidate_name: application.full_name
      });
      enqueue("service_client_submission", submission.id, "service.client_submission.candidate_added", {
        title: `${application.full_name} added to ${submission.submission_code}`,
        body: `${application.full_name} was sourced from the matched requisition queue and attached to the Sales handoff packet.`,
        actorUserId: actorId(req),
        targetRoles: ["Recruiter", "Sales - Business Development Manager", "Divisional Manager", "Admin"],
        entityType: "service_client_submission",
        entityId: submission.id
      });

      const added = one(`
        SELECT service_submission_candidates.*,
          candidates.full_name AS candidate_name,
          requisitions.req_code AS requisition_code
        FROM service_submission_candidates
        JOIN candidates ON candidates.id = service_submission_candidates.candidate_id
        LEFT JOIN applications ON applications.id = service_submission_candidates.application_id
        LEFT JOIN requisitions ON requisitions.id = applications.requisition_id
        WHERE service_submission_candidates.id = ?
          AND service_submission_candidates.tenant_id = ?
      `, insertedId, currentTenant(req));

      res.status(201).json(apiSuccess(req, {
        submission: submissionDto(getSubmissionById(req, submission.id), parseJson),
        candidate: submissionCandidateDto(added, parseJson),
        last_action: { entity: "service_submission_candidate", id: insertedId, action: "attached_to_submission" }
      }));
    }
  );

  router.post("/submissions",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "Divisional Manager"),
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
    requireRole("Admin", "Divisional Manager"),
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
        reminder_config_json: json({ channels: ["in_app", "email"], before_hours: [24, 4] })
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
      notifyWorkflowDone(req, {
        title: `${submission.submission_code} decision recorded`,
        body: `${submittedCandidate.candidate_name} was marked ${body.decision}.`,
        destination: outcome.application_status || outcome.candidate_status || "Candidate follow-up queue",
        entityType: "service_client_submission",
        entityId: submission.id,
        route: `/app/client-submissions/${submission.id}`,
        severity: body.decision === "Reject" ? "Warning" : "Info"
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

  router.post("/submissions/:id/submit-to-sales",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"),
    (req, res) => {
      const note = actionNoteSchema.parse(req.body || {});
      const submission = getSubmissionById(req, req.params.id);
      if (!submission) {
        return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Client submission batch not found."));
      }
      if (String(submission.status || "").toLowerCase() === "sales approved") {
        return res.status(409).json(apiError(
          req,
          "SERVICE_SUBMISSION_ALREADY_FORWARDED",
          "This batch is already approved for client forwarding.",
          { submission_id: submission.id, current_status: submission.status }
        ));
      }
      if (String(submission.status || "").toLowerCase() === "recruiter approved submission") {
        const existing = getSubmissionById(req, submission.id);
        return res.json(apiSuccess(req, {
          submission: submissionDto(existing, parseJson),
          candidates: getSubmissionCandidates(req, submission.id).map((row) => submissionCandidateDto(row, parseJson)),
          last_action: { entity: "service_client_submission", id: submission.id, action: "already_submitted_to_sales" }
        }));
      }

      if (isRecruiterRole(req)) {
        if (!submission.assignment_id) {
          return res.status(409).json(apiError(
            req,
            "ACTIVE_ASSIGNMENT_REQUIRED",
            "A recruiter can only submit batches linked to an active recruiter assignment.",
            { submission_id: submission.id }
          ));
        }
        const assignment = getAssignmentById(req, submission.assignment_id);
        if (!assignment) {
          return res.status(404).json(apiError(
            req,
            "SERVICE_ASSIGNMENT_NOT_FOUND",
            "Linked recruiter assignment was not found for this submission.",
            { submission_id: submission.id, assignment_id: submission.assignment_id }
          ));
        }
        const actor = Number(actorId(req));
        const ownsAssignment = [assignment.primary_recruiter_id, assignment.sourcer_id, assignment.secondary_recruiter_id]
          .filter(Boolean)
          .some((id) => Number(id) === actor);
        if (!ownsAssignment) {
          return res.status(403).json(apiError(
            req,
            "SERVICE_ASSIGNMENT_NOT_ASSIGNED",
            "Recruiters can only submit batches from assignments they own.",
            { submission_id: submission.id, assignment_id: assignment.id }
          ));
        }
      }

      const candidates = getSubmissionCandidates(req, submission.id);
      if (!candidates.length) {
        return res.status(409).json(apiError(
          req,
          "SERVICE_SUBMISSION_EMPTY",
          "Select and include at least one candidate before submitting this packet to Sales.",
          { submission_id: submission.id }
        ));
      }

      const timestamp = nowIso();
      const tenantIdValue = currentTenant(req);
      update("service_client_submissions", {
        status: "Recruiter Approved Submission",
        updated_at: timestamp,
        submitted_by: submission.submitted_by || actorId(req),
        submitted_at: timestamp,
        masking_policy_json: json({
          ...(parseJson(submission.masking_policy_json, {}) || {}),
          source: "submission.submit-to-sales",
          last_submitted_to_sales_at: timestamp
        })
      }, "id = ? AND tenant_id = ?", [submission.id, tenantIdValue]);

      const requirement = getRequirementById(req, submission.service_requirement_id);
      if (requirement) {
        const nextRequirementStatus = "Sales Review";
        update("service_requirements", {
          status: nextRequirementStatus,
          updated_at: timestamp
        }, "id = ? AND tenant_id = ?", [requirement.id, tenantIdValue]);
        insert("service_requirement_events", {
          tenant_id: tenantIdValue,
          service_requirement_id: requirement.id,
          previous_status: requirement.status,
          new_status: nextRequirementStatus,
          event_type: "profiles_submitted_to_sales",
          reason: note.reason || "Recruiter approval and handoff to Sales review.",
          actor_user_id: actorId(req),
          correlation_id: req.correlationId || null,
          metadata_json: json({
            submission_id: submission.id,
            assignment_id: submission.assignment_id,
            candidate_ids: candidates.map((candidate) => candidate.candidate_id),
            application_ids: candidates.map((candidate) => candidate.application_id),
            total_candidates: candidates.length,
            source: "service_services_dashboard"
          }),
          created_at: timestamp
        });
      }

      if (submission.assignment_id) {
        const assignment = getAssignmentById(req, submission.assignment_id);
        if (assignment) {
          update("service_recruiter_assignments", {
            status: "Submitted to Sales",
            updated_at: timestamp
          }, "id = ? AND tenant_id = ?", [submission.assignment_id, tenantIdValue]);
          audit(req, "service_recruiter_assignment", submission.assignment_id, "submitted_to_sales", {
            submission_id: submission.id
          });
        }
      }

      const updated = getSubmissionById(req, submission.id);
      const updatedCandidates = getSubmissionCandidates(req, submission.id);
      audit(req, "service_client_submission", submission.id, "submitted_to_sales", submissionDto(submission, parseJson), {
        ...submissionDto(updated, parseJson),
        candidates: updatedCandidates.length,
        notes: note.notes || ""
      });
      enqueue("service_client_submission", submission.id, "service.client_submission.submitted_to_sales", {
        submission_id: submission.id,
        service_requirement_id: submission.service_requirement_id,
        service_client_id: submission.service_client_id,
        requirement_code: submission.requirement_code,
        client_name: submission.service_client_name,
        candidates: updatedCandidates.map((candidate) => ({
          candidate_id: candidate.candidate_id,
          application_id: candidate.application_id
        }))
      });
      notifyWorkflowDone(req, {
        title: `${submission.submission_code} submitted to Sales`,
        body: `${updatedCandidates.length} profile${updatedCandidates.length === 1 ? "" : "s"} were submitted for Sales review.`,
        destination: "Sales handoff queue",
        entityType: "service_client_submission",
        entityId: submission.id,
        route: `/app/client-submissions/${submission.id}`
      });
      res.json(apiSuccess(req, {
        submission: submissionDto(updated, parseJson),
        candidates: updatedCandidates.map((candidate) => submissionCandidateDto(candidate, parseJson)),
        last_action: { entity: "service_client_submission", id: submission.id, action: "submitted_to_sales" }
      }));
    }
  );

  router.post("/requirements/:id/analyze-demand",
    requireDataLayer,
    requireWorkstream("SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED", "Requirement intelligence"),
    requirePolicyRole("requirement", "analyze"),
    handleRequirementAnalyze
  );

  router.post("/submissions/:id/submit-to-client",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager"),
    async (req, res) => {
      const note = actionNoteSchema.parse(req.body || {});
      const submission = getSubmissionById(req, req.params.id);
      if (!submission) {
        return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Client submission batch not found."));
      }
      if (!submissionMatchesClient(one, submission) || submission.service_client_status !== "Active") {
        return res.status(409).json(apiError(req, "SERVICE_SUBMISSION_CLIENT_INVALID", "The packet must go to the active client that raised the requisition."));
      }
      const submissionStatus = String(submission.status || "").toLowerCase();
      if (isSalesRole(req) && !["recruiter approved submission", "sales approved", "submitted to sales", "sales review"].includes(submissionStatus)) {
        return res.status(409).json(apiError(
          req,
          "WAIT_FOR_SALES_APPROVAL",
          "A recruiter-approved or sales-approved packet is required before submitting this packet to the client.",
          { submission_id: submission.id, current_status: submission.status }
        ));
      }
      const candidates = getSubmissionCandidates(req, submission.id);
      if (!candidates.length) {
        return res.status(409).json(apiError(req, "SERVICE_SUBMISSION_EMPTY", "Add at least one candidate before submitting this packet to the client."));
      }

      const timestamp = nowIso();
      const portalToken = crypto.randomBytes(32).toString("base64url");
      const portalPacket = {
        portal_packet_id: `CLP-${submission.submission_code}`,
        portal_route: `/client-portal/submissions/${submission.id}`,
        portal_token: portalToken,
        client_name: submission.service_client_name,
        requirement_code: submission.requirement_code,
        candidate_count: candidates.length,
        submitted_at: timestamp,
        expires_at: new Date(Date.now() + (7 * 24 * 60 * 60 * 1000)).toISOString()
      };
      const baseUrl = process.env.RMM_PUBLIC_BASE_URL
        || process.env.PUBLIC_APP_URL
        || req.get("origin")
        || process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        || `${req.protocol}://${req.get("host")}`;
      const portalUrl = `${baseUrl}${portalPacket.portal_route}#token=${encodeURIComponent(portalPacket.portal_token)}`;
      const recipient = String(submission.primary_contact_email || "").trim();
      if (req.body?.email && String(req.body.email).trim().toLowerCase() !== recipient.toLowerCase()) {
        return res.status(409).json(apiError(req, "SERVICE_SUBMISSION_RECIPIENT_INVALID", "The packet can only be emailed to the requisition client's primary contact."));
      }
      const recipientSource = recipient ? "client_primary_contact" : null;

      update("service_client_submissions", {
        status: "Client Review",
        submitted_by: actorId(req),
        submitted_at: timestamp,
        recruiter_comments: note.notes || submission.recruiter_comments || "Submitted to client portal for review.",
        masking_policy_json: json({
          ...(parseJson(submission.masking_policy_json, {}) || {}),
          client_portal_packet: portalPacket,
          last_submitted_to_client_at: timestamp
        }),
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [submission.id, currentTenant(req)]);
      update("service_submission_candidates", {
        status: "Submitted to Client",
        submitted_at: timestamp,
        updated_at: timestamp
      }, "service_client_submission_id = ? AND tenant_id = ?", [submission.id, currentTenant(req)]);

      const updatedSubmission = getSubmissionById(req, submission.id);
      const updatedCandidates = getSubmissionCandidates(req, submission.id);
      let emailDelivery = { sent: false, skipped: true, reason: "not_attempted" };
      const emailStarted = Date.now();
      try {
        emailDelivery = recipient ? await sendEmail({
          to: recipient,
          subject: `${submission.service_client_name || "Client"} shortlist packet - ${submission.requirement_code || submission.submission_code}`,
          text: [
            `Hello ${submission.primary_contact_name || submission.service_client_name || "Client"},`,
            "",
            `ACME Global Hub has submitted ${candidates.length} profile${candidates.length === 1 ? "" : "s"} for your review.`,
            `Requirement: ${submission.requirement_code || "Requirement"}${submission.requirement_title ? ` - ${submission.requirement_title}` : ""}`,
            `Packet: ${portalPacket.portal_packet_id}`,
            "",
            `Open the client portal packet: ${portalUrl}`,
            "",
            "Please review each profile and record your decision in the portal.",
            "",
            "ACME Global Hub Recruitment Services"
          ].join("\n"),
          html: `
            <p>Hello ${htmlEscape(submission.primary_contact_name || submission.service_client_name || "Client")},</p>
            <p>ACME Global Hub has submitted <strong>${candidates.length}</strong> profile${candidates.length === 1 ? "" : "s"} for your review.</p>
            <p><strong>Requirement:</strong> ${htmlEscape(submission.requirement_code || "Requirement")}${submission.requirement_title ? ` - ${htmlEscape(submission.requirement_title)}` : ""}<br />
            <strong>Packet:</strong> ${htmlEscape(portalPacket.portal_packet_id)}</p>
            <p><a href="${htmlEscape(portalUrl)}">Open the client portal packet</a></p>
            <p>Please review each profile and record your decision in the portal.</p>
            <p>ACME Global Hub Recruitment Services</p>
          `
        }) : { sent: false, skipped: true, reason: "missing_client_email" };
        providerCallLog(req, {
          provider_key: "smtp-email",
          operation: "service.client_portal.submit_to_client",
          status: emailDelivery.sent ? "sent" : emailDelivery.skipped ? "skipped" : "failed",
          latency_ms: Date.now() - emailStarted,
          error_code: emailDelivery.reason || emailDelivery.error || null
        });
      } catch (error) {
        emailDelivery = { sent: false, skipped: false, error: error.message?.slice(0, 160) || "email_failed" };
        providerCallLog(req, {
          provider_key: "smtp-email",
          operation: "service.client_portal.submit_to_client",
          status: "failed",
          latency_ms: Date.now() - emailStarted,
          error_code: error.code || error.message?.slice(0, 80) || "smtp_failed"
        });
      }
      audit(req, "service_client_submission", submission.id, "submitted_to_client_portal", submissionDto(submission, parseJson), {
        ...submissionDto(updatedSubmission, parseJson),
        client_portal_packet: portalPacket,
        email_delivery: emailDelivery,
        email_to: recipient,
        email_recipient_source: recipientSource
      });
      enqueue("service_client_submission", submission.id, "service.client_portal.submission_packet_ready", {
        submission_id: submission.id,
        requirement_id: submission.service_requirement_id,
        client_id: submission.service_client_id,
        portal_packet: portalPacket,
        portal_url: portalUrl,
        email_to: recipient,
        email_recipient_source: recipientSource,
        email_delivery: emailDelivery,
        candidates: updatedCandidates.map((candidate) => ({
          candidate_id: candidate.candidate_id,
          application_id: candidate.application_id,
          candidate_name: candidate.candidate_name,
          suitability_score: candidate.suitability_score
        }))
      });
      notifyWorkflowDone(req, {
        title: `${submission.submission_code} submitted to client`,
        body: `${updatedCandidates.length} profile${updatedCandidates.length === 1 ? "" : "s"} were sent to ${submission.service_client_name || "the client"}.`,
        destination: "Client Review portal queue",
        entityType: "service_client_submission",
        entityId: submission.id,
        route: `/app/client-submissions/${submission.id}`,
        severity: emailDelivery?.sent ? "Info" : "Warning"
      });
      res.json(apiSuccess(req, {
        submission: submissionDto(updatedSubmission, parseJson),
        candidates: updatedCandidates.map((row) => submissionCandidateDto(row, parseJson)),
        client_portal_packet: portalPacket,
        portal_url: portalUrl,
        email_to: recipient,
        email_recipient_source: recipientSource,
        email_delivery: emailDelivery,
        last_action: { entity: "service_client_submission", id: submission.id, action: "submitted_to_client_portal" }
      }));
    }
  );

  router.post("/submissions/:id/sales-approve",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager"),
    (req, res) => {
      const note = actionNoteSchema.parse(req.body || {});
      const submission = getSubmissionById(req, req.params.id);
      if (!submission) {
        return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Client submission batch not found."));
      }
      if (isSalesRole(req) && String(submission.status || "").toLowerCase() !== "recruiter approved submission") {
        return res.status(409).json(apiError(
          req,
          "WAIT_FOR_RECRUITER_APPROVAL",
          "Submit the packet from recruiter first, then approve it from Sales.",
          { submission_id: submission.id, current_status: submission.status }
        ));
      }

      const timestamp = nowIso();
      const previous = submissionDto(submission, parseJson);
      update("service_client_submissions", {
        status: "Sales Approved",
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [submission.id, currentTenant(req)]);
      const updated = getSubmissionById(req, submission.id);
      audit(req, "service_client_submission", submission.id, "sales_approved", previous, submissionDto(updated, parseJson));
      enqueue("service_client_submission", submission.id, "service.client_submission.sales_approved", {
        submission_id: submission.id,
        service_requirement_id: updated.service_requirement_id,
        service_client_id: updated.service_client_id,
        reason: note.reason || "Sales approved the recruiter handoff submission for client forwarding.",
        metadata: {
          source: "recruitment_services_ui",
          action: "sales_approve",
          notes: note.notes || "Sales approval completed from the Sales module."
        }
      });
      notifyWorkflowDone(req, {
        title: `${submission.submission_code} Sales approved`,
        body: `${submission.title || "Submission packet"} is approved for client forwarding.`,
        destination: "Ready to submit to client",
        entityType: "service_client_submission",
        entityId: submission.id,
        route: `/app/client-submissions/${submission.id}`,
        severity: "Success"
      });
      res.json(apiSuccess(req, {
        submission: submissionDto(updated, parseJson),
        last_action: { entity: "service_client_submission", id: submission.id, action: "sales_approved" }
      }));
    }
  );

  router.post("/submissions/:id/return-to-recruiter",
    requireDataLayer,
    requireWorkstream("SERVICES_SOURCING_ENABLED", "Sourcing and delivery"),
    requireRole("Admin", "Divisional Manager", "Sales - Business Development Manager"),
    (req, res) => {
      const note = actionNoteSchema.parse(req.body || {});
      const submission = getSubmissionById(req, req.params.id);
      if (!submission) {
        return res.status(404).json(apiError(req, "SERVICE_SUBMISSION_NOT_FOUND", "Client submission batch not found."));
      }
      if (!["recruiter approved submission", "submitted to sales", "sales review"].includes(String(submission.status || "").toLowerCase())) {
        return res.status(409).json(apiError(
          req,
          "RECRUITER_APPROVED_SUBMISSION_REQUIRED",
          "Only recruiter-approved submissions can be returned to recruiter for improvement.",
          { submission_id: submission.id, current_status: submission.status }
        ));
      }

      const timestamp = nowIso();
      const previous = submissionDto(submission, parseJson);
      const previousPolicy = parseJsonValue(parseJson, submission.masking_policy_json, {});
      update("service_client_submissions", {
        status: "Recruiter Improvement Requested",
        masking_policy_json: json({
          ...previousPolicy,
          sales_return: {
            reason: note.reason || "Sales requested recruiter improvement before client submission.",
            notes: note.notes || "",
            metadata: note.metadata || {},
            returned_by: actorId(req),
            returned_at: timestamp
          }
        }),
        updated_at: timestamp
      }, "id = ? AND tenant_id = ?", [submission.id, currentTenant(req)]);

      if (submission.assignment_id) {
        update("service_recruiter_assignments", {
          status: "Recruitment Started",
          updated_at: timestamp
        }, "id = ? AND tenant_id = ?", [submission.assignment_id, currentTenant(req)]);
      }
      if (submission.service_requirement_id) {
        update("service_requirements", {
          status: "Recruiter Improvement Requested",
          updated_at: timestamp
        }, "id = ? AND tenant_id = ?", [submission.service_requirement_id, currentTenant(req)]);
        insert("service_requirement_events", {
          tenant_id: currentTenant(req),
          service_requirement_id: submission.service_requirement_id,
          previous_status: submission.requirement_status || "Sales Review",
          new_status: "Recruiter Improvement Requested",
          event_type: "sales_returned_to_recruiter",
          reason: note.reason || "Sales requested recruiter improvement before client submission.",
          actor_user_id: actorId(req),
          correlation_id: req.correlationId || null,
          metadata_json: json({
            submission_id: submission.id,
            assignment_id: submission.assignment_id || null,
            notes: note.notes || "",
            ...(note.metadata || {})
          }),
          created_at: timestamp
        });
      }

      const updated = getSubmissionById(req, submission.id);
      const updatedCandidates = getSubmissionCandidates(req, submission.id);
      audit(req, "service_client_submission", submission.id, "returned_to_recruiter", previous, submissionDto(updated, parseJson));
      enqueue("service_client_submission", submission.id, "service.client_submission.returned_to_recruiter", {
        submission_id: submission.id,
        service_requirement_id: submission.service_requirement_id,
        assignment_id: submission.assignment_id || null,
        reason: note.reason || "Sales requested recruiter improvement before client submission.",
        returned_by: actorId(req)
      });
      notifyWorkflowDone(req, {
        title: `${submission.submission_code} returned to recruiter`,
        body: `${submission.title || "Submission packet"} needs recruiter improvement before client forwarding.`,
        destination: "Recruiter Improvement Requested queue",
        entityType: "service_client_submission",
        entityId: submission.id,
        route: `/app/client-submissions/${submission.id}`,
        severity: "Warning"
      });
      res.json(apiSuccess(req, {
        submission: submissionDto(updated, parseJson),
        candidates: updatedCandidates.map((candidate) => submissionCandidateDto(candidate, parseJson)),
        last_action: { entity: "service_client_submission", id: submission.id, action: "returned_to_recruiter" }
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
      requireRole("Admin", "Divisional Manager"),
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
    requireRole("Admin", "Divisional Manager"),
    (req, res) => {
      const rows = all(`
        SELECT service_placements.*,
          service_clients.name AS service_client_name,
        service_clients.metadata_json AS service_client_metadata_json,
          service_clients.client_type AS service_client_type,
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
    requireRole("Admin", "Divisional Manager"),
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
    requireRole("Admin", "Divisional Manager"),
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
    requireRole("Admin", "Divisional Manager"),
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
      notifyWorkflowDone(req, {
        title: `${placement.placement_code} joining confirmed`,
        body: `${placement.candidate_name || "Candidate"} joining has been confirmed.`,
        destination: "Billing Eligible queue",
        entityType: "service_placement",
        entityId: placement.id,
        route: `/app/placement-finance`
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
    requireRole("Admin", "Divisional Manager"),
    (req, res) => {
      const result = createBillingInstructionFromPlacement(req, req.params.id, req.body || {});
      if (result.error) return res.status(result.status).json(result.error);
      res.status(result.status).json(apiSuccess(req, result.body));
    }
  );

  router.post("/placements/:id/billing-instructions",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requireRole("Admin", "Divisional Manager"),
    (req, res) => {
      const body = billingInstructionCreateSchema.parse(req.body || {});
      const tenantIdValue = currentTenant(req);
      const placement = getPlacementById(req, req.params.id);
      if (!placement) return res.status(404).json(apiError(req, "SERVICE_PLACEMENT_NOT_FOUND", "Service placement not found for billing instruction."));
      const feeCalculation = getFeeCalculationByPlacement(req, placement.id);
      if (!feeCalculation) return res.status(409).json(apiError(req, "FEE_CALCULATION_REQUIRED", "A fee calculation is required before billing instruction."));
      const existing = one("SELECT * FROM service_billing_instructions WHERE tenant_id = ? AND service_placement_id = ?", tenantIdValue, placement.id);
      if (existing) {
        return res.json(apiSuccess(req, {
          billing_instruction: billingInstructionDto(getBillingInstructionById(req, existing.id), parseJson),
          placement: placementDto(placement, parseJson),
          fee_calculation: feeCalculation ? feeCalculationDto(feeCalculation, parseJson) : null,
          last_action: { entity: "service_billing_instruction", id: existing.id, action: "already_exists" }
        }));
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
      notifyWorkflowDone(req, {
        title: `${billingPayload.instruction_code} billing instruction created`,
        body: `${placement.placement_code} billing instruction has been approved.`,
        destination: "Billing Initiated / invoice queue",
        entityType: "service_billing_instruction",
        entityId: billingInstructionId,
        route: "/app/placement-finance"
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
    requireRole("Admin", "Divisional Manager"),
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
    requirePolicyRole("finance", "billing_instruction"),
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
      requirePolicyRole("finance", "billing_instruction"),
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
        notifyWorkflowDone(req, {
          title: `${billingInstruction.instruction_code} ${action}`,
          body: `Billing instruction workflow action has been completed.`,
          destination: status,
          entityType: "service_billing_instruction",
          entityId: billingInstruction.id,
          route: "/app/placement-finance"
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
    requirePolicyRole("finance", "invoice"),
    (req, res) => {
      const result = createInvoiceFromBillingInstruction(req, req.params.id, req.body || {});
      if (result.error) return res.status(result.status).json(result.error);
      res.status(result.status).json(apiSuccess(req, result.body));
    }
  );

  router.post("/billing-instructions/:id/invoices",
    requireDataLayer,
    requireWorkstream("SERVICES_FINANCE_ENABLED", "Placement finance"),
    requirePolicyRole("finance", "invoice"),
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
      notifyWorkflowDone(req, {
        title: `${invoiceNumber} issued`,
        body: `Invoice was issued for ${formatMoney(totalAmount, billingInstruction.currency)}.`,
        destination: "Service invoices / collections queue",
        entityType: "service_invoice",
        entityId: invoiceId,
        route: "/app/placement-finance"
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
    requireRole("Admin", "Divisional Manager"),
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
    requirePolicyRole("finance", "invoice"),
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
      requirePolicyRole("finance", "invoice"),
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
        notifyWorkflowDone(req, {
          title: `${invoice.invoice_number} ${action}`,
          body: `Invoice workflow action has been completed.`,
          destination: status,
          entityType: "service_invoice",
          entityId: invoice.id,
          route: "/app/placement-finance"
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
    requirePolicyRole("finance", "payment"),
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
      notifyWorkflowDone(req, {
        title: `${invoice.invoice_number} payment recorded`,
        body: `${formatMoney(body.amount, invoice.currency)} payment was allocated.`,
        destination: nextStatus === "Paid" ? "Paid / closed" : "Partially Paid / collections follow-up",
        entityType: "service_invoice",
        entityId: invoice.id,
        route: "/app/placement-finance",
        severity: nextStatus === "Paid" ? "Success" : "Info"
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
      requirePolicyRole("finance", "collections"),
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
    requirePolicyRole("finance", "payment"),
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
    requireRole("Admin", "Divisional Manager"),
    (req, res) => {
      const result = recordInvoicePayment(req, req.params.id, req.body || {});
      if (result.error) return res.status(result.status).json(result.error);
      res.status(result.status).json(apiSuccess(req, result.body));
    }
  );

  router.get("/collections",
    requireDataLayer,
    requireWorkstream("SERVICES_COLLECTIONS_ENABLED", "Collections"),
    requireRole("Admin", "Divisional Manager"),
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
    requireRole("Admin", "Divisional Manager"),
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
