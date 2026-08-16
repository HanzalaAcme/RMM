import { insert, json } from "./db.js";

const t = (day, time = "09:00:00") => `2026-05-${String(day).padStart(2, "0")}T${time}.000Z`;
const roleNames = ["Admin", "Divisional Manager", "Sales - Business Development Manager", "Recruiter"];
const approvalRouteRoles = ["Divisional Manager", "Sales - Business Development Manager", "Recruiter"];
const roleCode = (role) => ({
  Admin: "admin",
  "Divisional Manager": "divisional_manager",
  "Sales - Business Development Manager": "sales_business_development_manager",
  Recruiter: "recruiter"
}[role] || role.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""));

export function ensureRoleCatalog(db) {
  for (const role of roleNames) {
    const code = roleCode(role);
    const existing = db.prepare("SELECT id FROM roles WHERE code = ?").get(code);
    if (!existing) {
      insert(db, "roles", { code, name: role });
    }
  }
}

export function seedDatabase(db) {
  db.exec("BEGIN");
  try {
    const tenantId = insert(db, "tenants", {
      code: "acme-global",
      name: "ACME Global",
      region: "GCC/MEA",
      retention_months: 24,
      created_at: t(1)
    });

    const companyId = insert(db, "companies", {
      tenant_id: tenantId,
      name: "ACME Global Holding",
      country: "United Arab Emirates",
      default_currency: "AED"
    });

    const departmentIds = {
      technology: insert(db, "departments", {
        company_id: companyId,
        name: "Technology",
        cost_center: "GCC-TECH-410"
      }),
      finance: insert(db, "departments", {
        company_id: companyId,
        name: "Finance Transformation",
        cost_center: "GCC-FIN-220"
      }),
      sales: insert(db, "departments", {
        company_id: companyId,
        name: "Enterprise Sales",
        cost_center: "GCC-SALES-180"
      }),
      people: insert(db, "departments", {
        company_id: companyId,
        name: "People Operations",
        cost_center: "GCC-HR-100"
      })
    };

    const locationIds = {
      dubai: insert(db, "locations", {
        company_id: companyId,
        city: "Dubai",
        country: "UAE",
        timezone: "Asia/Dubai",
        supports_arabic: 1
      }),
      riyadh: insert(db, "locations", {
        company_id: companyId,
        city: "Riyadh",
        country: "Saudi Arabia",
        timezone: "Asia/Riyadh",
        supports_arabic: 1
      }),
      doha: insert(db, "locations", {
        company_id: companyId,
        city: "Doha",
        country: "Qatar",
        timezone: "Asia/Qatar",
        supports_arabic: 1
      })
    };

    ensureRoleCatalog(db);
    const roles = roleNames
      .reduce((acc, role) => {
        acc[role] = db.prepare("SELECT id FROM roles WHERE code = ?").get(roleCode(role)).id;
        return acc;
      }, {});

    const users = {
      amina: insert(db, "users", {
        tenant_id: tenantId,
        full_name: "Amina Hassan",
        email: "amina.hassan@acme.example",
        external_subject: "cognito|amina.hassan",
        status: "active",
        avatar_initials: "AH"
      }),
      omar: insert(db, "users", {
        tenant_id: tenantId,
        full_name: "Omar Siddiqui",
        email: "omar.siddiqui@acme.example",
        external_subject: "cognito|omar.siddiqui",
        status: "active",
        avatar_initials: "OS"
      }),
      leila: insert(db, "users", {
        tenant_id: tenantId,
        full_name: "Leila Mansour",
        email: "leila.mansour@acme.example",
        external_subject: "cognito|leila.mansour",
        status: "active",
        avatar_initials: "LM"
      }),
      faisal: insert(db, "users", {
        tenant_id: tenantId,
        full_name: "Faisal Al-Karim",
        email: "faisal.alkarim@acme.example",
        external_subject: "cognito|faisal.alkarim",
        status: "active",
        avatar_initials: "FA"
      }),
      priya: insert(db, "users", {
        tenant_id: tenantId,
        full_name: "Priya Menon",
        email: "priya.menon@acme.example",
        external_subject: "cognito|priya.menon",
        status: "active",
        avatar_initials: "PM"
      }),
      nora: insert(db, "users", {
        tenant_id: tenantId,
        full_name: "Nora Haddad",
        email: "nora.haddad@acme.example",
        external_subject: "cognito|nora.haddad",
        status: "active",
        avatar_initials: "NH"
      })
    };

    [
      [users.amina, roles.Admin],
      [users.omar, roles.Recruiter],
      [users.leila, roles["Sales - Business Development Manager"]],
      [users.faisal, roles["Sales - Business Development Manager"]],
      [users.priya, roles.Recruiter],
      [users.nora, roles["Sales - Business Development Manager"]]
    ].forEach(([user_id, role_id]) => insert(db, "user_roles", { user_id, role_id }));

    Object.values(users).forEach((userId) => {
      insert(db, "tenant_users", {
        tenant_id: tenantId,
        user_id: userId,
        company_id: companyId,
        country_scope: json(["UAE", "Saudi Arabia", "Qatar"]),
        status: "active",
        created_at: t(1)
      });
    });

    const positions = {
      erp: insert(db, "positions", {
        tenant_id: tenantId,
        company_id: companyId,
        department_id: departmentIds.finance,
        location_id: locationIds.dubai,
        title: "ERP Finance Lead",
        grade: "G8",
        band: "Leadership",
        reports_to_user_id: users.leila,
        budget_min: 42000,
        budget_max: 52000,
        currency: "AED",
        headcount: 1,
        status: "Approved",
        created_at: t(2)
      }),
      data: insert(db, "positions", {
        tenant_id: tenantId,
        company_id: companyId,
        department_id: departmentIds.technology,
        location_id: locationIds.riyadh,
        title: "Azure Data Engineer",
        grade: "G6",
        band: "Professional",
        reports_to_user_id: users.nora,
        budget_min: 28000,
        budget_max: 36000,
        currency: "SAR",
        headcount: 2,
        status: "Approved",
        created_at: t(3)
      }),
      sales: insert(db, "positions", {
        tenant_id: tenantId,
        company_id: companyId,
        department_id: departmentIds.sales,
        location_id: locationIds.riyadh,
        title: "Enterprise Sales Director",
        grade: "G9",
        band: "Executive",
        reports_to_user_id: users.leila,
        budget_min: 52000,
        budget_max: 65000,
        currency: "SAR",
        headcount: 1,
        status: "Approved",
        created_at: t(4)
      }),
      d365: insert(db, "positions", {
        tenant_id: tenantId,
        company_id: companyId,
        department_id: departmentIds.technology,
        location_id: locationIds.doha,
        title: "D365 FO Functional Consultant",
        grade: "G7",
        band: "Professional",
        reports_to_user_id: users.nora,
        budget_min: 31000,
        budget_max: 42000,
        currency: "QAR",
        headcount: 1,
        status: "Approved",
        created_at: t(5)
      })
    };

    const reqs = [
      {
        key: "erp",
        position_id: positions.erp,
        req_code: "REQ-2026-041",
        hm: users.leila,
        recruiter: users.omar,
        openings: 1,
        target: "2026-06-22",
        currency: "AED",
        budget_min: 42000,
        budget_max: 52000,
        employment_type: "Permanent",
        work_mode: "Hybrid",
        sla_days: 35,
        status: "Open",
        route: approvalRouteRoles,
        skills: ["D365 Finance", "IFRS", "GCC tax", "Arabic stakeholder management"],
        nice: ["Power BI", "Shared services rollout"],
        jd: "Lead ERP finance process design, controls, and GCC rollout governance."
      },
      {
        key: "data",
        position_id: positions.data,
        req_code: "REQ-2026-052",
        hm: users.nora,
        recruiter: users.omar,
        openings: 2,
        target: "2026-07-01",
        currency: "SAR",
        budget_min: 28000,
        budget_max: 36000,
        employment_type: "Permanent",
        work_mode: "Onsite",
        sla_days: 30,
        status: "Open",
        route: approvalRouteRoles,
        skills: ["Azure Data Factory", "Databricks", "SQL", "Data modeling"],
        nice: ["Arabic", "Power BI semantic models"],
        jd: "Build governed data pipelines for HR, finance, and customer analytics."
      },
      {
        key: "sales",
        position_id: positions.sales,
        req_code: "REQ-2026-060",
        hm: users.leila,
        recruiter: users.amina,
        openings: 1,
        target: "2026-06-15",
        currency: "SAR",
        budget_min: 52000,
        budget_max: 65000,
        employment_type: "Permanent",
        work_mode: "Hybrid",
        sla_days: 28,
        status: "Pending Approval",
        route: approvalRouteRoles,
        skills: ["Enterprise SaaS sales", "KSA public sector", "Forecasting", "Arabic"],
        nice: ["HR technology", "Partner channel"],
        jd: "Own strategic enterprise accounts and country revenue expansion."
      },
      {
        key: "d365",
        position_id: positions.d365,
        req_code: "REQ-2026-063",
        hm: users.nora,
        recruiter: users.omar,
        openings: 1,
        target: "2026-07-12",
        currency: "QAR",
        budget_min: 31000,
        budget_max: 42000,
        employment_type: "Contract",
        work_mode: "Remote",
        sla_days: 40,
        status: "Open",
        route: approvalRouteRoles,
        skills: ["D365 FO", "Procure-to-pay", "Arabic documentation", "UAT"],
        nice: ["Qatar localization", "Training delivery"],
        jd: "Configure D365 FO procurement and finance localization for Qatar rollout."
      }
    ];

    const reqIds = {};
    for (const req of reqs) {
      const id = insert(db, "requisitions", {
        tenant_id: tenantId,
        position_id: req.position_id,
        hiring_manager_id: req.hm,
        recruiter_id: req.recruiter,
        req_code: req.req_code,
        openings: req.openings,
        filled_openings: 0,
        target_start_date: req.target,
        budget_min: req.budget_min,
        budget_max: req.budget_max,
        currency: req.currency,
        employment_type: req.employment_type,
        work_mode: req.work_mode,
        sla_days: req.sla_days,
        status: req.status,
        approval_route: json(req.route),
        required_skills_json: json(req.skills),
        nice_to_have_json: json(req.nice),
        jd_summary: req.jd,
        created_at: t(8),
        updated_at: t(17)
      });
      reqIds[req.key] = id;

      req.route.forEach((step, index) => {
        const approver = step === "Sales - Business Development Manager" ? users.faisal : step === "Divisional Manager" ? req.hm : users.omar;
        const pending = req.status === "Pending Approval" && index > 0;
        insert(db, "requisition_approvals", {
          requisition_id: id,
          step_order: index + 1,
          approver_role: step,
          approver_user_id: approver,
          status: pending ? "Pending" : "Approved",
          decision_at: pending ? null : t(9 + index, "11:30:00"),
          comments: pending ? "Awaiting decision" : `${step} approved within policy.`
        });
      });

      ["Career Site", "Internal Jobs", "LinkedIn", "Bayt", "Agencies"].forEach((channel, index) => {
        insert(db, "job_postings", {
          requisition_id: id,
          channel,
          locale: index === 1 ? "ar-AE" : "en",
          url: `https://careers.acme.example/jobs/${req.req_code.toLowerCase()}?src=${channel.toLowerCase().replaceAll(" ", "-")}`,
          status: req.status === "Pending Approval" ? "Draft" : "Published",
          source_tag: `${req.req_code}:${channel.toLowerCase().replaceAll(" ", "_")}`,
          posted_at: req.status === "Pending Approval" ? null : t(10 + index, "08:15:00")
        });
      });
    }

    const candidates = [
      {
        key: "mariam",
        full_name: "Mariam Al Fahim",
        email: "mariam.alfahim@example.com",
        phone: "+971501112233",
        nationality: "UAE",
        location: "Dubai",
        work_auth: "UAE citizen",
        notice: 30,
        current: 41000,
        expected: 50000,
        currency: "AED",
        skills: ["D365 Finance", "IFRS", "GCC tax", "Arabic stakeholder management", "Power BI"],
        languages: ["Arabic", "English"],
        source: "LinkedIn",
        ref: "utm-linkedin-erp",
        dob: "1988-02-14"
      },
      {
        key: "rahul",
        full_name: "Rahul Iyer",
        email: "rahul.iyer@example.com",
        phone: "+966551234567",
        nationality: "India",
        location: "Riyadh",
        work_auth: "Transferable Iqama",
        notice: 45,
        current: 26000,
        expected: 34000,
        currency: "SAR",
        skills: ["Azure Data Factory", "Databricks", "SQL", "Python", "Data modeling"],
        languages: ["English", "Hindi"],
        source: "Career Site",
        ref: "career-apply",
        dob: "1992-07-21"
      },
      {
        key: "sara",
        full_name: "Sara Khan",
        email: "sara.khan@example.com",
        phone: "+97433112244",
        nationality: "Pakistan",
        location: "Doha",
        work_auth: "Qatar resident",
        notice: 15,
        current: 30000,
        expected: 39000,
        currency: "QAR",
        skills: ["D365 FO", "Procure-to-pay", "UAT", "Training delivery", "Arabic documentation"],
        languages: ["English", "Arabic", "Urdu"],
        source: "Agency",
        ref: "talentbridge-qatar",
        dob: "1990-11-03"
      },
      {
        key: "khalid",
        full_name: "Khalid Al Nasser",
        email: "khalid.alnasser@example.com",
        phone: "+966555667788",
        nationality: "Saudi Arabia",
        location: "Riyadh",
        work_auth: "Saudi citizen",
        notice: 60,
        current: 50000,
        expected: 68000,
        currency: "SAR",
        skills: ["Enterprise SaaS sales", "KSA public sector", "Forecasting", "Arabic", "Partner channel"],
        languages: ["Arabic", "English"],
        source: "Referral",
        ref: "emp-os-442",
        dob: "1984-05-18"
      },
      {
        key: "natalie",
        full_name: "Natalie Costa",
        email: "natalie.costa@example.com",
        phone: "+971559998877",
        nationality: "Portugal",
        location: "Dubai",
        work_auth: "UAE Golden Visa",
        notice: 30,
        current: 43000,
        expected: 55000,
        currency: "AED",
        skills: ["D365 Finance", "Shared services rollout", "IFRS", "Controls"],
        languages: ["English", "Portuguese"],
        source: "GulfTalent",
        ref: "gulf-erp-203",
        dob: "1986-09-09"
      }
    ];

    const candidateIds = {};
    for (const candidate of candidates) {
      const id = insert(db, "candidates", {
        tenant_id: tenantId,
        full_name: candidate.full_name,
        email_normalized: candidate.email.toLowerCase(),
        phone_normalized: candidate.phone.replace(/\D/g, ""),
        nationality: candidate.nationality,
        location: candidate.location,
        work_auth: candidate.work_auth,
        notice_period_days: candidate.notice,
        current_ctc: candidate.current,
        expected_ctc: candidate.expected,
        currency: candidate.currency,
        skills_json: json(candidate.skills),
        languages_json: json(candidate.languages),
        resume_blob_id: `blob/resumes/${candidate.key}.pdf`,
        consent_flag: 1,
        source: candidate.source,
        source_ref: candidate.ref,
        date_of_birth: candidate.dob,
        profile_json: json({
          education: ["Bachelor degree"],
          experience_years: candidate.key === "khalid" ? 14 : 9,
          talent_pools: candidate.skills.includes("D365 FO") ? ["D365-FO", "GCC ERP"] : ["GCC Talent"]
        }),
        created_at: t(11),
        last_activity_at: t(18)
      });
      candidateIds[candidate.key] = id;
      insert(db, "candidate_identities", {
        tenant_id: tenantId,
        candidate_id: id,
        provider: "cognito-client-dev",
        subject: `external|${candidate.email.toLowerCase()}`,
        email_normalized: candidate.email.toLowerCase(),
        status: "active",
        otp_hash: null,
        otp_expires_at: null,
        failed_attempts: 0,
        locked_until: null,
        last_login_at: null,
        consent_required: 0,
        created_at: t(11)
      });
      insert(db, "candidate_consents", {
        candidate_id: id,
        consent_type: "Recruitment Processing",
        version: "2026.1",
        status: "Granted",
        captured_at: t(11),
        expires_at: "2028-05-11T09:00:00.000Z"
      });
      insert(db, "candidate_documents", {
        candidate_id: id,
        category: "Resume",
        blob_id: `blob/resumes/${candidate.key}.pdf`,
        file_name: `${candidate.full_name.replaceAll(" ", "_")}_CV.pdf`,
        status: "Verified",
        created_at: t(11)
      });
    }

    const applications = [
      ["mariam", "erp", "Offer", 92, "Active", ["Gulf tax missing advanced detail"], ["D365 Finance", "IFRS", "GCC tax"], ["Shared services rollout"]],
      ["natalie", "erp", "Interview", 84, "Active", [], ["D365 Finance", "IFRS"], ["Arabic stakeholder management"]],
      ["rahul", "data", "Interview", 89, "Active", [], ["Azure Data Factory", "Databricks", "SQL", "Data modeling"], ["Arabic"]],
      ["sara", "d365", "Screening", 87, "Active", [], ["D365 FO", "Procure-to-pay", "UAT"], ["Qatar localization"]],
      ["khalid", "sales", "HM Review", 81, "Active", ["Expected salary above band"], ["Enterprise SaaS sales", "KSA public sector", "Arabic"], ["HR technology"]]
    ];

    const applicationIds = {};
    applications.forEach(([candidateKey, reqKey, stage, score, status, flags, matched, missing], index) => {
      const id = insert(db, "applications", {
        tenant_id: tenantId,
        candidate_id: candidateIds[candidateKey],
        requisition_id: reqIds[reqKey],
        stage,
        score,
        status,
        knockout_flags_json: json(flags),
        matched_skills_json: json(matched),
        missing_skills_json: json(missing),
        source: candidates.find((candidate) => candidate.key === candidateKey).source,
        referred_by_user_id: candidateKey === "khalid" ? users.omar : null,
        submitted_at: t(12 + index, "10:00:00"),
        updated_at: t(18, "15:00:00")
      });
      applicationIds[candidateKey] = id;
      ["Applied", "Screening"].forEach((toStage, stageIndex) => {
        insert(db, "application_events", {
          application_id: id,
          event_type: "stage.changed",
          from_stage: stageIndex === 0 ? null : "Applied",
          to_stage: toStage,
          actor_user_id: users.omar,
          notes: stageIndex === 0 ? "Candidate intake completed with consent." : "Weighted screen completed.",
          created_at: t(12 + index, stageIndex === 0 ? "10:05:00" : "14:30:00")
        });
      });
      if (!["Applied", "Screening"].includes(stage)) {
        insert(db, "application_events", {
          application_id: id,
          event_type: "stage.changed",
          from_stage: "Screening",
          to_stage: stage,
          actor_user_id: users.leila,
          notes: `Moved to ${stage} after divisional review.`,
          created_at: t(17, "13:00:00")
        });
      }
    });

    const interviewId = insert(db, "interviews", {
      application_id: applicationIds.rahul,
      type: "Technical panel",
      scheduled_start: "2026-05-24T09:00:00.000Z",
      scheduled_end: "2026-05-24T10:00:00.000Z",
      mode: "Teams",
      location: "Microsoft Teams",
      timezone: "Asia/Riyadh",
      outcome: "Scheduled",
      meeting_link: "https://teams.microsoft.example/rmm/rahul-iyer",
      created_at: t(18)
    });
    insert(db, "interview_panelists", { interview_id: interviewId, user_id: users.priya, role_label: "Technical interviewer" });
    insert(db, "interview_panelists", { interview_id: interviewId, user_id: users.nora, role_label: "Hiring manager" });

    const erpInterviewId = insert(db, "interviews", {
      application_id: applicationIds.natalie,
      type: "Leadership panel",
      scheduled_start: "2026-05-25T08:00:00.000Z",
      scheduled_end: "2026-05-25T09:00:00.000Z",
      mode: "Teams",
      location: "Microsoft Teams",
      timezone: "Asia/Dubai",
      outcome: "Feedback due",
      meeting_link: "https://teams.microsoft.example/rmm/natalie-costa",
      created_at: t(18)
    });
    insert(db, "interview_panelists", { interview_id: erpInterviewId, user_id: users.priya, role_label: "Functional interviewer" });
    insert(db, "scorecards", {
      interview_id: erpInterviewId,
      submitted_by_user_id: users.priya,
      criteria_json: json({ technical: 4, behavioral: 4, culture: 5 }),
      overall: 4,
      comments: "Strong controls and rollout experience; validate Arabic stakeholder coverage.",
      submitted_at: t(19, "12:00:00")
    });

    insert(db, "assessments", {
      application_id: applicationIds.rahul,
      provider: "Codility-like",
      provider_ref: "asm-rahul-001",
      type: "Data engineering",
      score: 86,
      status: "Passed",
      completed_at: t(17)
    });
    insert(db, "assessments", {
      application_id: applicationIds.sara,
      provider: "LanguageLab",
      provider_ref: "asm-sara-019",
      type: "Arabic business writing",
      score: 78,
      status: "Passed",
      completed_at: t(18)
    });

    const offerId = insert(db, "offers", {
      application_id: applicationIds.mariam,
      grade: "G8",
      base_amount: 53500,
      allowances_json: json({ housing: 9000, transport: 2500, mobile: 500, annual_ticket: 7000 }),
      benefits_json: json({ medical: "Family", leave_days: 25, schooling: "Not applicable" }),
      variable_pay: 75000,
      currency: "AED",
      variance_percent: 2.9,
      status: "Pending Approval",
      letter_blob_id: "blob/offers/mariam-al-fahim-draft.docx",
      expiry_date: "2026-05-29",
      created_at: t(18, "09:45:00")
    });
    insert(db, "offer_approvals", {
      offer_id: offerId,
      approver_role: "Recruiter",
      approver_user_id: users.amina,
      status: "Approved",
      decision_at: t(18, "13:20:00"),
      comments: "Within approved grade exception."
    });
    insert(db, "offer_approvals", {
      offer_id: offerId,
      approver_role: "Sales - Business Development Manager",
      approver_user_id: users.faisal,
      status: "Pending",
      decision_at: null,
      comments: "Variance review required before issue."
    });

    [
      ["mariam", applicationIds.mariam, "Background", "Employment verification", "Vendor", "2026-05-27", "Pending"],
      ["mariam", applicationIds.mariam, "Medical", "Medical appointment booking", "Recruiter", "2026-05-30", "Pending"],
      ["mariam", applicationIds.mariam, "Visa", "Work permit document checklist", "PRO", "2026-06-03", "Blocked"],
      ["mariam", applicationIds.mariam, "IT", "Laptop and access request", "IT", "2026-06-10", "Not Started"]
    ].forEach(([candidateKey, applicationId, category, title, owner, due, status]) => {
      insert(db, "preboarding_tasks", {
        candidate_id: candidateIds[candidateKey],
        application_id: applicationId,
        category,
        title,
        owner_role: owner,
        due_date: due,
        status,
        attachments_json: json([])
      });
    });

    const agencyId = insert(db, "agencies", {
      tenant_id: tenantId,
      name: "TalentBridge Gulf",
      contract_type: "Preferred supplier",
      fee_model: "12% first-year base",
      sla_hours: 72,
      active: 1,
      contacts_json: json([{ name: "Huda Salem", email: "huda@talentbridge.example" }])
    });
    insert(db, "agency_submissions", {
      agency_id: agencyId,
      requisition_id: reqIds.d365,
      candidate_id: candidateIds.sara,
      submitted_at: t(14),
      status: "Shortlisted",
      feedback: "Strong functional profile; assess localization depth."
    });
    insert(db, "invoices", {
      agency_id: agencyId,
      candidate_id: candidateIds.sara,
      requisition_id: reqIds.d365,
      amount: 0,
      currency: "QAR",
      status: "Pending hire",
      guarantee_until: null
    });

    [
      ["Requisition", reqIds.erp, "created", users.leila, { status: "Open" }],
      ["Application", applicationIds.mariam, "stage.changed", users.omar, { stage: "Offer" }],
      ["Offer", offerId, "submitted_for_approval", users.omar, { variance_percent: 2.9 }],
      ["Candidate", candidateIds.rahul, "consent.captured", users.omar, { consent: "Recruitment Processing" }]
    ].forEach(([entity, entityId, action, actor, after], index) => {
      insert(db, "audit_logs", {
        tenant_id: tenantId,
        entity,
        entity_id: entityId,
        action,
        actor_user_id: actor,
        before_json: null,
        after_json: json(after),
        ip_address: `10.20.0.${20 + index}`,
        created_at: t(16 + index)
      });
    });

    insert(db, "webhook_receipts", {
      provider: "assessment",
      event_id: "assessment.completed.asm-rahul-001",
      payload_hash: "seeded-assessment-hash",
      received_at: t(17, "16:00:00")
    });
    insert(db, "outbox_events", {
      aggregate_type: "interview",
      aggregate_id: interviewId,
      event_type: "interview.invite.requested",
      dispatch_key: "interview.invite.rahul.2026-05-24",
      payload_json: json({ provider: "Graph", application_id: applicationIds.rahul }),
      status: "pending",
      attempts: 0,
      available_at: t(20),
      last_error: null,
      created_at: t(18)
    });

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function ensureDemoAgencies(db) {
  const tenant = db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get();
  if (!tenant) return;
  const tenantId = tenant.id;
  const existingCount = db.prepare("SELECT COUNT(*) AS count FROM agencies WHERE tenant_id = ?").get(tenantId).count;
  if (existingCount >= 6) return;

  const requisitions = db.prepare(`
    SELECT r.id, r.req_code
    FROM requisitions r
    WHERE r.tenant_id = ?
    ORDER BY r.id
  `).all(tenantId);
  const candidates = db.prepare(`
    SELECT id, full_name
    FROM candidates
    WHERE tenant_id = ?
    ORDER BY id
  `).all(tenantId);
  const user = db.prepare("SELECT id FROM users WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenantId);
  if (!requisitions.length || !candidates.length) return;

  const demoAgencies = [
    ["Bayt Enterprise Partners", "Portal partner", "Success fee 10%", 48, "maya@bayt-partners.example"],
    ["LinkedIn RPO Desk", "Sourcing partner", "Monthly retainer", 36, "rpo@linkedin-desk.example"],
    ["Gulf Executive Search", "Executive search", "18% first-year base", 96, "noura@gulfexec.example"],
    ["Naukri GCC Connect", "Contingent supplier", "8% accepted offer", 72, "ops@naukrigcc.example"],
    ["Hays Middle East", "Preferred supplier", "14% first-year base", 60, "salma@hays-me.example"],
    ["Robert Walters MEA", "Specialist search", "15% first-year base", 72, "gcc@robertwalters.example"]
  ];

  for (const [index, [name, contractType, feeModel, slaHours, email]] of demoAgencies.entries()) {
    const existing = db.prepare("SELECT id FROM agencies WHERE tenant_id = ? AND name = ?").get(tenantId, name);
    if (existing) continue;
    const agencyId = insert(db, "agencies", {
      tenant_id: tenantId,
      name,
      contract_type: contractType,
      fee_model: feeModel,
      sla_hours: slaHours,
      active: 1,
      contacts_json: json([{ name: `${name} Contact`, email }])
    });
    const requisition = requisitions[index % requisitions.length];
    const candidate = candidates[index % candidates.length];
    insert(db, "agency_requisition_assignments", {
      tenant_id: tenantId,
      agency_id: agencyId,
      requisition_id: requisition.id,
      assigned_by_user_id: user?.id || null,
      assigned_at: t(18 + index, "11:00:00"),
      status: "Active",
      notes: `Demo assignment for ${requisition.req_code}`
    });
    insert(db, "agency_submissions", {
      agency_id: agencyId,
      requisition_id: requisition.id,
      candidate_id: candidate.id,
      submitted_at: t(18 + index, "12:00:00"),
      status: index % 3 === 0 ? "Shortlisted" : index % 3 === 1 ? "Interview" : "Submitted",
      feedback: "Demo supplier profile for workflow testing."
    });
    insert(db, "invoices", {
      agency_id: agencyId,
      candidate_id: candidate.id,
      requisition_id: requisition.id,
      amount: index % 2 === 0 ? 0 : 15000 + index * 1250,
      currency: "AED",
      status: index % 2 === 0 ? "Pending hire" : "Pending review",
      guarantee_until: null
    });
  }
}

function plannerDate(offsetDays, time = "09:00:00") {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${time}.000Z`;
}

function plannerAddMinutes(value, minutes) {
  return new Date(new Date(value).getTime() + minutes * 60000).toISOString();
}

export function ensureDemoPlanner(db) {
  const tenant = db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get();
  if (!tenant) return;
  const tenantId = tenant.id;
  const taskCount = db.prepare("SELECT COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ?").get(tenantId).count;
  const meetingCount = db.prepare("SELECT COUNT(*) AS count FROM planner_meetings WHERE tenant_id = ?").get(tenantId).count;
  if (taskCount >= 8 && meetingCount >= 4) return;

  const users = db.prepare(`
    SELECT u.id, u.full_name, u.email, r.name AS role_name
    FROM users u
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id
    WHERE u.tenant_id = ?
    ORDER BY u.id
  `).all(tenantId);
  const recruiter = users.find((user) => user.role_name === "Recruiter") || users[0];
  const hm = users.find((user) => user.role_name === "Divisional Manager") || users[1] || recruiter;
  const interviewer = users.find((user) => user.role_name === "Recruiter") || users[2] || recruiter;
  const requisitions = db.prepare(`
    SELECT r.id, r.req_code, p.title
    FROM requisitions r
    JOIN positions p ON p.id = r.position_id
    WHERE r.tenant_id = ?
    ORDER BY r.id
  `).all(tenantId);
  const applications = db.prepare(`
    SELECT a.id, a.candidate_id, a.requisition_id, c.full_name, c.email_normalized, r.req_code, p.title AS role_title
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE a.tenant_id = ?
    ORDER BY a.score DESC, a.id
  `).all(tenantId);
  if (!users.length || !requisitions.length || !applications.length) return;

  const existingTasks = db.prepare("SELECT COUNT(*) AS count FROM recruitment_tasks WHERE tenant_id = ?").get(tenantId).count;
  if (existingTasks === 0) {
    const taskRows = [
      ["Chase recruiter scorecard feedback", "Interview feedback", "High", "Not started", recruiter?.id, plannerDate(-1, "10:00:00"), "application", applications[0]?.id, "Feedback has crossed the SLA target. Send a reminder and confirm decision owner."],
      ["Prepare shortlist review pack", "Candidate follow-up", "Critical", "In progress", recruiter?.id, plannerDate(0, "12:00:00"), "requisition", requisitions[0]?.id, "Compile top CVs, salary risk, and interview availability for the hiring manager."],
      ["Confirm interview panel availability", "Interview scheduling", "High", "Not started", interviewer?.id, plannerDate(1, "11:00:00"), "application", applications[1]?.id, "Check panel calendar windows and attach suggested slots."],
      ["Review offer compensation variance", "Offer approval", "Normal", "Not started", hm?.id, plannerDate(2, "09:30:00"), "requisition", requisitions[1]?.id, "Sales-BDM review before offer approval is routed."],
      ["Send agency SLA follow-up", "Agency follow-up", "Normal", "Not started", recruiter?.id, plannerDate(3, "14:00:00"), "requisition", requisitions[2]?.id, "Request qualified submissions and update supplier notes."],
      ["Validate pre-boarding document evidence", "Document verification", "High", "Blocked", recruiter?.id, plannerDate(-2, "09:00:00"), "candidate", applications[2]?.candidate_id, "Candidate evidence is incomplete; confirm owner and document status."],
      ["Publish refreshed job copy", "Job-posting review", "Normal", "Completed", recruiter?.id, plannerDate(-3, "16:00:00"), "requisition", requisitions[3]?.id || requisitions[0]?.id, "JD copy optimized and channel tags cleaned."],
      ["Check duplicate candidate review", "Compliance review", "Low", "Not started", recruiter?.id, plannerDate(4, "13:30:00"), "candidate", applications[3]?.candidate_id || applications[0]?.candidate_id, "Manual review required before outreach."],
      ["Schedule divisional approval huddle", "Requisition approval", "High", "Not started", hm?.id, plannerDate(5, "10:00:00"), "requisition", requisitions[4]?.id || requisitions[0]?.id, "Approval route has aging steps; align Divisional Manager, Sales-BDM, and Recruiter."],
      ["Close completed joining checklist", "Preboarding activity", "Low", "Completed", recruiter?.id, plannerDate(-4, "15:30:00"), "application", applications[4]?.id || applications[0]?.id, "Checklist evidence reviewed and ready for audit."]
    ];
    for (const [title, taskType, priority, status, assignedUserId, dueAt, relatedType, relatedId, description] of taskRows) {
      insert(db, "recruitment_tasks", {
        tenant_id: tenantId,
        created_by: recruiter?.id || null,
        created_at: plannerDate(-6, "08:00:00"),
        updated_at: plannerDate(-1, "08:00:00"),
        title,
        description,
        task_type: taskType,
        priority,
        status,
        assigned_user_id: assignedUserId || null,
        due_at: dueAt,
        completed_at: status === "Completed" ? plannerDate(-1, "17:00:00") : null,
        related_entity_type: relatedType,
        related_entity_id: relatedId || null,
        reminder_config_json: json({ channels: ["email"], before_hours: [24, 4] })
      });
    }
  }

  const existingMeetings = db.prepare("SELECT COUNT(*) AS count FROM planner_meetings WHERE tenant_id = ?").get(tenantId).count;
  if (existingMeetings === 0) {
    const meetingRows = [
      ["Shortlist calibration", "Hiring manager sync", plannerDate(0, "10:30:00"), 45, applications[0]],
      ["Technical interview planning", "Interview planning", plannerDate(1, "12:00:00"), 60, applications[1]],
      ["Offer approval huddle", "Offer review", plannerDate(2, "15:00:00"), 45, applications[2]],
      ["Agency quality review", "Supplier sync", plannerDate(3, "11:30:00"), 30, applications[3] || applications[0]],
      ["Pre-boarding blocker review", "Joining readiness", plannerDate(4, "09:30:00"), 45, applications[4] || applications[0]]
    ];
    for (const [title, meetingType, startAt, duration, application] of meetingRows) {
      const meetingId = insert(db, "planner_meetings", {
        tenant_id: tenantId,
        created_by: recruiter?.id || null,
        created_at: plannerDate(-2, "09:00:00"),
        updated_at: plannerDate(-2, "09:00:00"),
        title,
        meeting_type: meetingType,
        start_at: startAt,
        end_at: plannerAddMinutes(startAt, duration),
        timezone: "Asia/Dubai",
        organizer_user_id: recruiter?.id || null,
        candidate_id: application?.candidate_id || null,
        requisition_id: application?.requisition_id || null,
        application_id: application?.id || null,
        location: "Teams",
        meeting_url: null,
        agenda: `${title} for ${application?.full_name || "candidate"} - ${application?.req_code || "open requisition"}.`,
        status: "Scheduled",
        provider_mode: "local",
        external_event_id: null
      });
      db.prepare("UPDATE planner_meetings SET meeting_url = ? WHERE id = ?").run(`https://teams.microsoft.com/l/meetup-join/rmm-planner-${meetingId}`, meetingId);
      [
        { user_id: recruiter?.id, name: recruiter?.full_name, email: recruiter?.email, role: "Organizer", status: "Accepted" },
        { user_id: hm?.id, name: hm?.full_name, email: hm?.email, role: "Divisional Manager", status: "Invited" },
        { user_id: interviewer?.id, name: interviewer?.full_name, email: interviewer?.email, role: "Panelist", status: "Invited" },
        { candidate_id: application?.candidate_id, name: application?.full_name, email: application?.email_normalized, role: "Candidate", status: "Invited" }
      ].filter((participant) => participant.name).forEach((participant) => {
        insert(db, "planner_meeting_participants", {
          tenant_id: tenantId,
          created_by: recruiter?.id || null,
          created_at: plannerDate(-2, "09:00:00"),
          updated_at: plannerDate(-2, "09:00:00"),
          meeting_id: meetingId,
          user_id: participant.user_id || null,
          candidate_id: participant.candidate_id || null,
          participant_name: participant.name,
          email: participant.email || null,
          role: participant.role,
          status: participant.status
        });
      });
    }
  }

  const manualEventCount = db.prepare("SELECT COUNT(*) AS count FROM planner_events WHERE tenant_id = ? AND source_type = 'manual'").get(tenantId).count;
  if (manualEventCount === 0) {
    [
      ["Recruiter capacity review", "Planner checkpoint", plannerDate(0, "16:00:00"), "Capacity"],
      ["Leadership hiring readout", "Executive update", plannerDate(6, "12:00:00"), "Leadership"],
      ["Monthly source quality review", "Analytics review", plannerDate(8, "10:00:00"), "Analytics"]
    ].forEach(([title, description, startAt, eventType], index) => {
      insert(db, "planner_events", {
        tenant_id: tenantId,
        created_by: recruiter?.id || null,
        created_at: plannerDate(-1, "08:00:00"),
        updated_at: plannerDate(-1, "08:00:00"),
        title,
        description,
        event_type: eventType,
        start_at: startAt,
        end_at: plannerDate(index === 0 ? 0 : index === 1 ? 6 : 8, index === 0 ? "16:45:00" : index === 1 ? "12:45:00" : "10:45:00"),
        all_day: 0,
        timezone: "Asia/Dubai",
        assigned_user_id: recruiter?.id || null,
        related_entity_type: "requisition",
        related_entity_id: requisitions[index % requisitions.length]?.id || null,
        status: "Scheduled",
        location: "Recruitment command room",
        meeting_url: null,
        source_type: "manual",
        source_id: `demo-manual-${index + 1}`
      });
    });
  }

  const reminderCount = db.prepare("SELECT COUNT(*) AS count FROM planner_reminders WHERE tenant_id = ?").get(tenantId).count;
  if (reminderCount === 0) {
    db.prepare("SELECT id, title, due_at FROM recruitment_tasks WHERE tenant_id = ? AND due_at IS NOT NULL ORDER BY due_at LIMIT 5").all(tenantId).forEach((task) => {
      insert(db, "planner_reminders", {
        tenant_id: tenantId,
        created_by: recruiter?.id || null,
        created_at: plannerDate(-1, "08:00:00"),
        updated_at: plannerDate(-1, "08:00:00"),
        reminder_type: "Task due",
        related_entity_type: "planner_task",
        related_entity_id: task.id,
        remind_at: plannerDate(0, "08:00:00"),
        channel: "email",
        status: "Pending",
        payload_json: json({ title: task.title, due_at: task.due_at })
      });
    });
  }
}

export function ensureAuthSeed(db) {
  ensureRoleCatalog(db);
  const tenant = db.prepare("SELECT id FROM tenants WHERE code = ?").get("acme-global");
  if (!tenant) return;

  const company = db.prepare("SELECT id FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
  const tenantUserCount = db.prepare("SELECT COUNT(*) AS count FROM tenant_users WHERE tenant_id = ?").get(tenant.id).count;
  if (tenantUserCount === 0) {
    const users = db.prepare("SELECT id FROM users WHERE tenant_id = ?").all(tenant.id);
    for (const user of users) {
      insert(db, "tenant_users", {
        tenant_id: tenant.id,
        user_id: user.id,
        company_id: company?.id || null,
        country_scope: json(["UAE", "Saudi Arabia", "Qatar"]),
        status: "active",
        created_at: new Date().toISOString()
      });
    }
  }

  const identityCount = db.prepare("SELECT COUNT(*) AS count FROM candidate_identities WHERE tenant_id = ?").get(tenant.id).count;
  if (identityCount === 0) {
    const candidates = db.prepare("SELECT id, email_normalized FROM candidates WHERE tenant_id = ? AND email_normalized IS NOT NULL").all(tenant.id);
    for (const candidate of candidates) {
      insert(db, "candidate_identities", {
        tenant_id: tenant.id,
        candidate_id: candidate.id,
        provider: "cognito-client-dev",
        subject: `external|${candidate.email_normalized}`,
        email_normalized: candidate.email_normalized,
        status: "active",
        otp_hash: null,
        otp_expires_at: null,
        failed_attempts: 0,
        locked_until: null,
        last_login_at: null,
        consent_required: 0,
        created_at: new Date().toISOString()
      });
    }
  }

  const flagCount = db.prepare("SELECT COUNT(*) AS count FROM feature_flags WHERE tenant_id = ?").get(tenant.id).count;
  if (flagCount === 0) {
    [
      ["recommendations.rules_ranker", 1, { rollout: "all recruiters", source: "App Configuration target" }],
      ["recommendations.semantic_match", 0, { rollout: "P1 gated", provider: "Amazon Bedrock" }],
      ["jobboards.linkedin", 0, { rollout: "commercial contract required" }],
      ["jobboards.bayt", 0, { rollout: "commercial contract required" }],
      ["jobboards.gulftalent", 0, { rollout: "commercial contract required" }],
      ["jobboards.naukrigulf", 0, { rollout: "commercial contract required" }],
      ["messaging.sms", 0, { rollout: "country consent gate" }],
      ["messaging.whatsapp", 0, { rollout: "country consent gate" }],
      ["esign.adobe", 0, { rollout: "secondary e-signature provider" }],
      ["screening.assessments", 0, { rollout: "assessment vendor contract required" }],
      ["screening.background_checks", 0, { rollout: "background-check vendor contract required" }],
      ["analytics.powerbi", 0, { rollout: "Power BI workspace required" }]
    ].forEach(([flag_name, enabled, targeting]) => insert(db, "feature_flags", {
      tenant_id: tenant.id,
      flag_name,
      enabled,
      targeting_json: json(targeting),
      created_at: new Date().toISOString()
    }));
  }

  const integrationCount = db.prepare("SELECT COUNT(*) AS count FROM integration_providers WHERE tenant_id = ?").get(tenant.id).count;
  if (integrationCount === 0) {
    [
      ["aws-cognito", "Amazon Cognito", "Identity", "P0", "Adapter ready", null, "IWorkforceIdentityProvider"],
      ["aws-cognito-client", "Amazon Cognito Client Users", "Identity", "P0", "Adapter ready", null, "IExternalIdentityProvider"],
      ["aws-s3", "Amazon S3 Documents", "Documents", "P0", "Contract pending", null, "IDocumentStorageProvider"],
      ["aws-sqs", "Amazon SQS Outbox", "Queue", "P0", "Local outbox active", null, "IMessageBus"],
      ["eventbridge-scheduler", "Amazon EventBridge Scheduler", "Scheduling", "P0", "Contract pending", null, "ISchedulerProvider"],
      ["entra", "Microsoft Entra ID", "Identity", "P0", "Contract pending", null, "IWorkforceIdentityProvider"],
      ["external-id", "Microsoft Entra External ID", "Identity", "P0", "Contract pending", null, "IExternalIdentityProvider"],
      ["graph-mail", "Microsoft Graph Mail", "Messaging", "P0", "Contract pending", null, "IGraphMailProvider"],
      ["graph-calendar", "Microsoft Graph Calendar", "Scheduling", "P0", "Contract pending", null, "IGraphCalendarProvider"],
      ["graph-teams", "Microsoft Graph Teams", "Scheduling", "P0", "Contract pending", null, "IGraphTeamsProvider"],
      ["sharepoint", "Microsoft SharePoint", "Documents", "P1", "Contract pending", null, "ISharePointRepositoryProvider"],
      ["amazon-bedrock", "Amazon Bedrock", "AI", "P0", "Interface ready", "recommendations.semantic_match", "IAiGenerationProvider"],
      ["rds-postgres", "Amazon RDS PostgreSQL", "Database", "P0", "Contract pending", null, "IRelationalDatabaseProvider"],
      ["linkedin", "LinkedIn Job Posting", "Job Board", "P1", "Feature gated", "jobboards.linkedin", "IJobBoardProvider"],
      ["bayt", "Bayt", "Job Board", "P1", "Feature gated", "jobboards.bayt", "IJobBoardProvider"],
      ["gulftalent", "GulfTalent", "Job Board", "P1", "Feature gated", "jobboards.gulftalent", "IJobBoardProvider"],
      ["naukrigulf", "NaukriGulf", "Job Board", "P1", "Feature gated", "jobboards.naukrigulf", "IJobBoardProvider"],
      ["docusign", "DocuSign", "E-signature", "P1", "Contract pending", null, "IESignProvider"],
      ["adobe-sign", "Adobe Sign", "E-signature", "P2", "Stub adapter", "esign.adobe", "IESignProvider"],
      ["smtp", "SMTP/SendGrid", "Messaging", "P0", "Adapter ready", null, "IEmailProvider"],
      ["twilio-sms", "Twilio SMS", "Messaging", "P1", "Feature gated", "messaging.sms", "ISmsProvider"],
      ["twilio-whatsapp", "Twilio WhatsApp", "Messaging", "P1", "Feature gated", "messaging.whatsapp", "IWhatsAppProvider"],
      ["assessment", "Assessment Provider", "Assessment", "P1", "Contract pending", "screening.assessments", "IAssessmentProvider"],
      ["background-check", "Background Check Provider", "Screening", "P1", "Contract pending", "screening.background_checks", "IBackgroundCheckProvider"],
    ].forEach(([providerKey, providerName, category, priority, status, featureFlag, adapterContract]) => {
      db.prepare(`
        INSERT INTO integration_providers (
          tenant_id, provider_key, provider_name, category, priority, status,
          feature_flag, adapter_contract, last_checked_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (tenant_id, provider_key) DO NOTHING
      `).run(
        tenant.id,
        providerKey,
        providerName,
        category,
        priority,
        status,
        featureFlag,
        adapterContract,
        new Date().toISOString()
      );
    });
  }

  const modelCount = db.prepare("SELECT COUNT(*) AS count FROM model_registry WHERE tenant_id = ?").get(tenant.id).count;
  if (modelCount === 0) {
    insert(db, "model_registry", {
      tenant_id: tenant.id,
      model_name: "rules-ranker",
      model_version: "2026.05-rules-v1",
      is_active: 1,
      mode: "deterministic",
      thresholds_json: json({ minimum_score: 55, hard_filter: true, semantic_match_enabled: false }),
      created_at: new Date().toISOString()
    });
  }
}
