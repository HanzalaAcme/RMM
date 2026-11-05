import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import express from "express";
import mammoth from "mammoth";
import OpenAI from "openai";
import { z } from "zod";
import { bedrockConfig, resumeBedrockEnvironment } from "../ai/bedrock-config.js";
import { openAiConfig } from "../ai/openai-config.js";
import { createBedrockAiProvider } from "../providers/ai/bedrock.provider.js";
import { createTextractProvider } from "../providers/ai/aws-ai.providers.js";

const commonResumeSkills = [
  "SQL", "Power BI", "D365 FO", "Procure-to-pay", "UAT", "Arabic documentation",
  "REST APIs", "Service Bus", "Node.js", "Vendor governance", "Process mapping",
  "Executive reporting", "Payroll", "GCC labor law", "Data migration", "Jira",
  "MS Excel", "Business Analysis", "Requirement Gathering", "Stakeholder management",
  "SaaS adoption", "Python", "Azure", "Finance Transformation", "HR reporting"
];

export function cleanExtractedText(text = "") {
  return String(text)
    .normalize("NFKC")
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, "")
    .replace(/[ﬁﬂ]/g, (value) => value === "ﬁ" ? "fi" : "fl")
    .replace(/\u00a0/g, " ")
    .replace(/\u0000/g, " ")
    .replace(/[•▪◦●◆◇■□►▸]/g, "\n• ")
    .replace(/([A-Za-z])-[ \t]*\n[ \t]*([a-z])/g, "$1$2")
    .replace(/[ \t]+/g, " ")
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeResumeLayout(text = "") {
  const cleaned = cleanExtractedText(text)
    .replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gim, "")
    .replace(/^\s*page\s+\d+(?:\s+of\s+\d+)?\s*$/gim, "");
  const lines = cleaned.split("\n").map((line) => line.trim()).filter(Boolean);
  const frequency = new Map();
  lines.forEach((line) => {
    const key = line.toLowerCase();
    if (line.length <= 100) frequency.set(key, (frequency.get(key) || 0) + 1);
  });
  return lines
    .filter((line) => (frequency.get(line.toLowerCase()) || 0) < 3)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function resumeExtractionScore(text = "") {
  const normalized = normalizeResumeLayout(text);
  const quality = textQuality(normalized);
  const lines = normalized.split("\n").filter(Boolean);
  const contactSignals = [
    /[A-Z0-9._%+-]+\s*@\s*[A-Z0-9.-]+\s*\.\s*[A-Z]{2,}/i,
    /\+?\d[\d\s().-]{7,}\d/,
    /\blinkedin(?:\.com|\s*[:/])/i
  ].filter((pattern) => pattern.test(normalized)).length;
  const sectionSignals = [
    /\b(?:professional\s+)?summary\b/i,
    /\b(?:work\s+)?experience\b/i,
    /\bskills?\b/i,
    /\beducation\b/i,
    /\bcertifications?\b/i
  ].filter((pattern) => pattern.test(normalized)).length;
  const veryLongLines = lines.filter((line) => line.length > 240).length;
  const replacementCharacters = (normalized.match(/�/g) || []).length;
  return (quality.usable ? 100 : 0)
    + Math.min(quality.length / 80, 35)
    + contactSignals * 18
    + sectionSignals * 10
    + Math.min(lines.length, 50) * 0.4
    - veryLongLines * 8
    - replacementCharacters * 4;
}

function firstMatch(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].trim().replace(/\s{2,}/g, " ");
  }
  return "";
}

function firstSectionLine(text, labels) {
  const escaped = labels.map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return firstMatch(text, [
    new RegExp(`(?:^|\\n)\\s*(?:${escaped})\\s*[:\\-]?\\s*([^\\n]{2,160})`, "i")
  ]);
}

function parseNumber(value) {
  if (!value) return null;
  const numeric = String(value).replace(/[^\d.]/g, "");
  return numeric ? Number(numeric) : null;
}

function uniqueList(items) {
  return [...new Set(items.map((item) => String(item).trim()).filter(Boolean))];
}

function textQuality(text = "") {
  const cleaned = cleanExtractedText(text);
  const letters = (cleaned.match(/[A-Za-z]/g) || []).length;
  const digits = (cleaned.match(/\d/g) || []).length;
  const spaces = (cleaned.match(/\s/g) || []).length;
  const printable = (cleaned.match(/[\x20-\x7E\u00A0-\u024F]/g) || []).length;
  const total = Math.max(cleaned.length, 1);
  const words = cleaned.match(/[A-Za-z][A-Za-z.'-]{2,}/g) || [];
  const longWords = words.filter((word) => word.length >= 18).length;
  const resumeSignals = [
    /\bemail\b/i,
    /\bphone|mobile|contact\b/i,
    /\bexperience|employment|work history|professional summary\b/i,
    /\bskills?|technical skills?|core competencies\b/i,
    /\beducation|certification|qualification\b/i,
    /\blinkedin|github|portfolio\b/i,
    /\baddress|location|current location\b/i,
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i
  ].filter((pattern) => pattern.test(cleaned)).length;
  const alphaRatio = letters / total;
  const printableRatio = printable / total;
  const wordDensity = words.length / Math.max(total / 100, 1);
  const longWordRatio = longWords / Math.max(words.length, 1);
  const symbolNoiseRatio = (total - letters - digits - spaces) / total;
  const usable = cleaned.length >= 80
    && printableRatio >= 0.82
    && alphaRatio >= 0.35
    && wordDensity >= 3
    && longWordRatio <= 0.12
    && symbolNoiseRatio <= 0.28
    && resumeSignals >= 1;
  return {
    usable,
    length: cleaned.length,
    resumeSignals,
    alphaRatio,
    printableRatio,
    wordDensity,
    longWordRatio,
    symbolNoiseRatio
  };
}

function normalizeComparableName(value = "") {
  return String(value)
    .toLowerCase()
    .replace(/\.(pdf|docx?|rtf|txt)$/i, "")
    .replace(/resume|cv|curriculum|vitae|profile|copy|final|updated|latest/gi, "")
    .replace(/[^a-z]+/g, " ")
    .trim();
}

function looksLikeFileName(value = "", fileName = "") {
  if (!value || !fileName) return false;
  const valueKey = normalizeComparableName(value);
  const fileKey = normalizeComparableName(path.basename(fileName || "", path.extname(fileName || "")));
  return Boolean(valueKey && fileKey && (valueKey === fileKey || fileKey.includes(valueKey) || valueKey.includes(fileKey)));
}

function cleanupNameCandidate(value = "") {
  return String(value)
    .replace(/^(candidate|full\s*name|name)\s*[:\-]\s*/i, "")
    .replace(/^(resume|cv|curriculum\s+vitae)\s*(of|for)?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function inferCandidateNameFromFileName(fileName = "") {
  const base = path.basename(String(fileName), path.extname(String(fileName)))
    .replace(/(?:^|[\s_.-])(resume|cv|curriculum|vitae|profile|copy|final|updated|latest)(?=$|[\s_.-])/gi, " ")
    .replace(/[_.-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = base.split(" ").filter(Boolean);
  if (words.length < 2 || words.length > 6 || words.some((word) => !/^[\p{L}\p{M}.'â€™-]{2,}$/u.test(word))) return "";
  return words.map((word) => word.charAt(0).toLocaleUpperCase() + word.slice(1).toLocaleLowerCase()).join(" ");
}

function inferCandidateName(text, fileName) {
  const resumeFor = firstMatch(text, [
    /(?:^|\n)\s*(?:[A-Za-z]+\s+)?(?:resume|cv|curriculum\s+vitae)\s+(?:for|of)\s+([A-Za-z][A-Za-z0-9.' -]{2,80})(?:\n|$)/i
  ]);
  const resumeForName = cleanupNameCandidate(resumeFor);
  if (resumeForName) return resumeForName;

  const labelled = firstSectionLine(text, ["Full Name", "Candidate Name", "Name"]);
  const labelledName = cleanupNameCandidate(labelled);
  if (labelledName && !/@/.test(labelledName)) return labelledName;
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const candidates = [];
  for (const [index, rawLine] of lines.slice(0, 24).entries()) {
    const line = cleanupNameCandidate(rawLine);
    const words = line.split(/\s+/).filter(Boolean);
    if (
      line.length >= 3
      && line.length <= 80
      && !/@/.test(line)
      && !/\d/.test(line)
      && !/(resume|curriculum|profile|summary|experience|skills|email|phone|mobile|address|linkedin|github|portfolio|education|certification|objective|target role|location|engineer|developer|manager|consultant|specialist|analyst|director|accountant|\.pdf|\.doc)/i.test(line)
      && /^[\p{L}][\p{L}\p{M}.'’ -]{2,}$/u.test(line)
      && words.length >= 2
      && words.length <= 6
    ) {
      const nearby = lines.slice(index + 1, index + 5).join(" ");
      let score = 60 - index * 2;
      if (/^[\p{Lu}][\p{L}\p{M}.'’]*(?:\s+[\p{Lu}][\p{L}\p{M}.'’]*)+$/u.test(line)) score += 16;
      if (/@|\+?\d[\d\s().-]{7,}/.test(nearby)) score += 18;
      if (words.length >= 2 && words.length <= 4) score += 8;
      if (looksLikeFileName(line, fileName)) score -= 8;
      candidates.push({ line, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  if (candidates[0]?.score >= 55) return candidates[0].line;
  const email = firstMatch(text, [/\b([A-Z0-9._%+-]+)@[A-Z0-9.-]+\.[A-Z]{2,}\b/i]);
  const emailWords = String(email || "").split(/[._-]+/).filter((word) => /^[A-Za-z]{2,}$/.test(word));
  if (emailWords.length >= 2 && emailWords.length <= 4) return emailWords.map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase()).join(" ");
  return "";
}

function inferSkills(text, requiredSkills = []) {
  const section = firstMatch(text, [
    /(?:^|\n)\s*(?:Skills|Technical Skills|Core Skills|Skill Set)\s*[:\-]?\s*([\s\S]{0,500}?)(?:\n\s*(?:Experience|Certifications|Education|Summary|Projects|Employment)\b|$)/i
  ]);
  const sectionSkills = section
    ? section.split(/[,;|•\n]/).map((skill) => skill.trim()).filter((skill) => skill.length > 1 && skill.length < 80)
    : [];
  const haystack = text.toLowerCase();
  const dictionarySkills = uniqueList([...requiredSkills, ...commonResumeSkills])
    .filter((skill) => haystack.includes(String(skill).toLowerCase()));
  return uniqueList([...dictionarySkills, ...sectionSkills]).slice(0, 18);
}

export function parseResumeText(text, fileName, requiredSkills = []) {
  const cleaned = normalizeResumeLayout(text);
  const contactNormalized = cleaned
    .replace(/\s*@\s*/g, "@")
    .replace(/(?<=[A-Za-z0-9])\s*\.\s*(?=[A-Za-z0-9])/g, ".");
  const email = firstMatch(contactNormalized, [/\b([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\b/i]);
  const phone = firstMatch(cleaned, [/(\+?\d[\d\s().-]{7,}\d)/]);
  const experience = parseNumber(firstMatch(cleaned, [
    /(?:experience|total experience)\D{0,30}(\d+(?:\.\d+)?)\+?\s*(?:years|yrs|year)/i,
    /(\d+(?:\.\d+)?)\+?\s*(?:years|yrs)\s+(?:of\s+)?experience/i
  ]));
  const notice = parseNumber(firstMatch(cleaned, [
    /notice(?:\s*period)?\D{0,30}(\d{1,3})\s*(?:days?|d)?/i
  ]));
  const currentCtc = parseNumber(firstMatch(cleaned, [
    /current\s*ctc\D{0,30}([\d,]+(?:\.\d+)?)/i,
    /current\s*salary\D{0,30}([\d,]+(?:\.\d+)?)/i
  ]));
  const expectedCtc = parseNumber(firstMatch(cleaned, [
    /expected\s*ctc\D{0,30}([\d,]+(?:\.\d+)?)/i,
    /expected\s*salary\D{0,30}([\d,]+(?:\.\d+)?)/i
  ]));
  const currentCompany = firstSectionLine(cleaned, ["Current Company", "Company", "Employer", "Current Employer"]);
  const currentDesignation = firstSectionLine(cleaned, ["Current Designation", "Designation", "Current Role", "Role", "Title"]);
  const location = firstSectionLine(cleaned, ["Location", "Current Location", "City", "Address"])
    || firstMatch(cleaned, [/\b(Abu Dhabi|Dubai|Doha|Riyadh|Jeddah|Sharjah|Qatar|UAE|Saudi Arabia)\b/i]);
  const workAuth = firstSectionLine(cleaned, ["Work Authorization", "Work Authorisation", "Visa Status"])
    || (/\b(UAE|GCC|Qatar|Saudi)\b/i.test(cleaned) ? "GCC work authorized" : "");
  const certificationsSection = firstMatch(cleaned, [
    /(?:^|\n)\s*(?:Certifications|Certificates)\s*[:\-]?\s*([\s\S]{0,350}?)(?:\n\s*(?:Education|Experience|Summary|Projects|Skills)\b|$)/i
  ]);
  const certifications = uniqueList(certificationsSection.split(/[,;|•\n]/)).slice(0, 8);
  const summary = firstSectionLine(cleaned, ["Summary", "Profile Summary", "Professional Summary"])
    || cleaned.split("\n").find((line) => line.length > 80 && line.length < 300)
    || `Resume parsed from ${fileName}. Review extracted fields before adding this profile.`;

  const inferredName = inferCandidateName(cleaned, fileName);
  return {
    full_name: inferredName,
    email,
    phone,
    location,
    work_auth: workAuth,
    notice_period_days: notice,
    current_ctc: currentCtc,
    expected_ctc: expectedCtc,
    current_company: currentCompany,
    current_designation: currentDesignation,
    experience_years: experience,
    skills: inferSkills(cleaned, requiredSkills),
    certifications,
    summary: summary.slice(0, 900),
    resume_file_name: fileName,
    extracted_text_preview: cleaned.slice(0, 1200),
    field_confidence: {
      full_name: inferredName ? 0.84 : 0,
      email: email ? 0.98 : 0,
      phone: phone ? 0.9 : 0
    }
  };
}

function mergeParsedResume(deterministic, enhanced, fileName, requiredSkills = []) {
  const base = deterministic || fallbackParsedResume(fileName, requiredSkills);
  if (!enhanced) return base;
  const preferSource = (key) => base[key] !== null && base[key] !== undefined && base[key] !== "" ? base[key] : enhanced[key];
  return {
    ...base,
    full_name: preferSource("full_name") || "",
    email: preferSource("email") || "",
    phone: preferSource("phone") || "",
    location: preferSource("location") || "",
    work_auth: preferSource("work_auth") || "",
    notice_period_days: preferSource("notice_period_days") ?? null,
    current_ctc: preferSource("current_ctc") ?? null,
    expected_ctc: preferSource("expected_ctc") ?? null,
    current_company: preferSource("current_company") || "",
    current_designation: preferSource("current_designation") || "",
    experience_years: preferSource("experience_years") ?? null,
    skills: uniqueList([...(base.skills || []), ...(enhanced.skills || [])]).slice(0, 18),
    certifications: uniqueList([...(base.certifications || []), ...(enhanced.certifications || [])]).slice(0, 8),
    summary: base.summary && !base.summary.startsWith("Resume parsed from") ? base.summary : enhanced.summary || base.summary,
    resume_file_name: fileName,
    extracted_text_preview: base.extracted_text_preview || enhanced.extracted_text_preview || "",
    field_confidence: { ...(enhanced.field_confidence || {}), ...(base.field_confidence || {}) },
    field_sources: { ...(enhanced.field_sources || {}), ...(base.field_sources || {}) }
  };
}

function fallbackParsedResume(fileName, requiredSkills = []) {
  return {
    full_name: "",
    email: "",
    phone: "",
    location: "",
    work_auth: "",
    notice_period_days: null,
    current_ctc: null,
    expected_ctc: null,
    current_company: "",
    current_designation: "",
    experience_years: null,
    skills: uniqueList(requiredSkills).slice(0, 12),
    certifications: [],
    summary: `Resume uploaded as ${fileName || "candidate resume"}, but readable candidate text could not be extracted. Review the attachment and enter the missing fields manually.`,
    resume_file_name: fileName,
    extracted_text_preview: ""
  };
}

function normalizeAiParsedResume(parsed = {}, fileName, requiredSkills = [], sourceText = "") {
  const fallback = fallbackParsedResume(fileName, requiredSkills);
  const candidateName = cleanupNameCandidate(parsed.full_name || parsed.name || "");
  const candidateNameKey = normalizeComparableName(candidateName);
  const sourceNameKey = normalizeComparableName(sourceText);
  return {
    full_name: candidateName && (!looksLikeFileName(candidateName, fileName) || sourceNameKey.includes(candidateNameKey)) ? candidateName : fallback.full_name,
    email: parsed.email || fallback.email,
    phone: parsed.phone || fallback.phone,
    location: parsed.location || fallback.location,
    work_auth: parsed.work_auth || parsed.work_authorization || fallback.work_auth,
    notice_period_days: parsed.notice_period_days ?? parsed.notice_days ?? fallback.notice_period_days,
    current_ctc: parsed.current_ctc ?? fallback.current_ctc,
    expected_ctc: parsed.expected_ctc ?? fallback.expected_ctc,
    current_company: parsed.current_company || fallback.current_company,
    current_designation: parsed.current_designation || parsed.current_role || parsed.title || fallback.current_designation,
    experience_years: parsed.experience_years ?? parsed.total_experience_years ?? fallback.experience_years,
    skills: uniqueList([...(Array.isArray(parsed.skills) ? parsed.skills : []), ...requiredSkills]).slice(0, 18),
    certifications: uniqueList(Array.isArray(parsed.certifications) ? parsed.certifications : []).slice(0, 8),
    summary: String(parsed.summary || fallback.summary).slice(0, 900),
    resume_file_name: fileName,
    extracted_text_preview: cleanExtractedText(sourceText).slice(0, 1200)
  };
}

function extractOpenAiText(response) {
  if (response.output_text) return response.output_text;
  return (response.output || [])
    .flatMap((item) => item.content || [])
    .map((item) => item.text || "")
    .filter(Boolean)
    .join("\n")
    .trim();
}

async function aiNormalizeResumeText({ text, fileName, requiredSkills = [] }) {
  const resumeEnv = resumeBedrockEnvironment(process.env);
  const bedrock = bedrockConfig(resumeEnv);
  if (bedrock.configured && text?.trim()) {
    const provider = createBedrockAiProvider({ env: resumeEnv });
    const result = await provider.generateJson({
      system: "Extract candidate resume fields into strict JSON using only the resume_text content. Do not infer the candidate name or any other field from file_name. Return only JSON with keys: full_name, email, phone, location, work_auth, notice_period_days, current_ctc, expected_ctc, current_company, current_designation, experience_years, skills, certifications, summary. Use null for unknown numbers and empty strings/arrays for unknown text/list fields.",
      payload: {
        file_name: fileName,
        required_skills: requiredSkills,
        resume_text: text.slice(0, 16000)
      }
    });
    return {
      parsed: normalizeAiParsedResume(result.parsed, fileName, requiredSkills, text),
      provider: "bedrock",
      model: result.model,
      usage: result.usage,
      requestId: result.requestId
    };
  }
  const config = openAiConfig(process.env);
  if (!config.configured || !text?.trim()) return null;
  const client = new OpenAI({
    apiKey: config.apiKey,
    project: config.projectId,
    organization: config.organizationId,
    timeout: config.timeoutMs
  });
  const response = await client.responses.create({
    model: config.fastModel,
    store: false,
    input: [
      {
        role: "system",
        content: "Extract candidate resume fields into strict JSON using only the resume_text content. Do not infer the candidate name or any other field from file_name. Return only JSON with keys: full_name, email, phone, location, work_auth, notice_period_days, current_ctc, expected_ctc, current_company, current_designation, experience_years, skills, certifications, summary. Use null for unknown numbers and empty strings/arrays for unknown text/list fields."
      },
      {
        role: "user",
        content: JSON.stringify({
          file_name: fileName,
          required_skills: requiredSkills,
          resume_text: text.slice(0, 16000)
        })
      }
    ]
  });
  const output = extractOpenAiText(response);
  if (!output) return null;
  const jsonText = output.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
  return {
    parsed: normalizeAiParsedResume(JSON.parse(jsonText), fileName, requiredSkills, text),
    provider: "openai",
    model: config.fastModel,
    usage: response.usage || {},
    requestId: response.id || null
  };
}

function printableTextFromBuffer(buffer) {
  const variants = [
    buffer.toString("utf8"),
    buffer.toString("latin1"),
    buffer.toString("utf16le")
  ];
  const cleaned = variants
    .map((value) => cleanExtractedText(value
      .replace(/\\r/g, "\n")
      .replace(/\\n/g, "\n")
      .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u024F]+/g, " ")))
    .filter((value) => value.length > 40)
    .sort((a, b) => b.length - a.length);
  return cleaned[0] || "";
}

function aiRequiredResume(fileName, requiredSkills = [], reason = "resume_text_not_readable") {
  const fileNameCandidate = inferCandidateNameFromFileName(fileName);
  return {
    ...fallbackParsedResume(fileName, requiredSkills),
    full_name: fileNameCandidate,
    summary: `The uploaded CV could not be read as clean resume text (${reason}). Use an AI/OCR document parser or upload a text-based PDF/DOCX, then review the extracted fields.`,
    parse_blocked_reason: reason,
    field_confidence: {
      full_name: fileNameCandidate ? 0.58 : 0,
      email: 0,
      phone: 0
    },
    field_sources: fileNameCandidate ? { full_name: "file_name_requires_review" } : {}
  };
}

export async function extractResumeText(file) {
  const extension = path.extname(file.originalname || "").toLowerCase();
  const buffer = file.buffer || await readFile(file.path);
  if (extension === ".pdf") {
    try {
      const { PDFParse } = await import("pdf-parse");
      const parser = new PDFParse({ data: buffer });
      try {
        const variants = [];
        for (const options of [
          { lineEnforce: true, lineThreshold: 4.6, cellSeparator: " ", cellThreshold: 7, pageJoiner: "\n" },
          { lineEnforce: true, lineThreshold: 2.4, cellSeparator: "\t", cellThreshold: 4, pageJoiner: "\n" },
          { lineEnforce: true, lineThreshold: 7, cellSeparator: " ", cellThreshold: 12, pageJoiner: "\n" }
        ]) {
          variants.push(await parser.getText(options));
        }
        return variants
          .map((result) => normalizeResumeLayout(result.text || ""))
          .sort((a, b) => resumeExtractionScore(b) - resumeExtractionScore(a))[0] || "";
      } finally {
        await parser.destroy?.();
      }
    } catch (error) {
      const roughText = printableTextFromBuffer(buffer);
      if (textQuality(roughText).usable && resumeExtractionScore(roughText) >= 140) return normalizeResumeLayout(roughText);
      throw error;
    }
  }
  if (extension === ".docx") {
    const parsed = await mammoth.extractRawText({ buffer });
    return normalizeResumeLayout(parsed.value || "");
  }
  return printableTextFromBuffer(buffer);
}

export function createCandidatesRouter({
  all,
  one,
  insert,
  update,
  json,
  nowIso,
  audit,
  candidateRows,
  roleFromReq,
  tenantId,
  actorId,
  requireStaff,
  requireRole,
  normalizeText,
  candidateDto,
  upload,
  parseJson,
  documentStorage,
  validateUploadedDocument
}) {
  const router = express.Router();

  router.get("/candidates", requireStaff, requireRole("Admin", "TA Lead", "Divisional Manager", "Sales - Business Development Manager", "Recruiter", "Hiring Manager"), (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const candidates = candidateRows(roleFromReq(req), { limit, offset });
    res.json({
      candidates,
      pagination: { limit, offset, has_more: candidates.length === limit },
      duplicate_policy: {
        exact_email_or_phone: "Block and review merge",
        probable_name_match: "Manual review",
        protected_fields_excluded: ["age", "gender", "religion", "marital_status", "photo"]
      }
    });
  });

  router.post("/candidates", requireStaff, (req, res) => {
    const body = z.object({
      profile_type: z.enum(["Candidate", "Specialist", "Consultant", "Contractor", "Executive", "Intern / Graduate", "Future talent"]).optional().default("Candidate"),
      intake_context: z.enum(["shared_profile_intake", "candidate_directory"]).optional().default("candidate_directory"),
      full_name: z.string().trim().min(2).max(120),
      email: z.string().trim().email().optional().or(z.literal("")),
      phone: z.string().trim().max(40).optional().or(z.literal("")),
      nationality: z.string().trim().max(80).optional().default("Not specified"),
      location: z.string().trim().min(2).max(120),
      work_auth: z.string().trim().min(2).max(120),
      notice_period_days: z.coerce.number().int().min(0).max(365).optional().default(30),
      current_ctc: z.coerce.number().int().min(0).optional().nullable(),
      expected_ctc: z.coerce.number().int().min(0).optional().nullable(),
      currency: z.string().trim().min(3).max(3).optional().default("AED"),
      skills: z.array(z.string().trim().min(1).max(80)).optional().default([]),
      languages: z.array(z.string().trim().min(1).max(40)).optional().default(["English"]),
      source: z.string().trim().min(2).max(80).optional().default("Recruiter upload"),
      source_ref: z.string().trim().max(160).optional().or(z.literal("")),
      resume_file_name: z.string().trim().max(220).optional().or(z.literal("")),
      pending_upload_id: z.coerce.number().int().positive().optional().nullable(),
      current_company: z.string().trim().max(120).optional().or(z.literal("")),
      current_designation: z.string().trim().max(120).optional().or(z.literal("")),
      experience_years: z.coerce.number().min(0).max(60).optional().nullable(),
      certifications: z.array(z.string().trim().min(1).max(120)).optional().default([]),
      summary: z.string().trim().max(1200).optional().or(z.literal(""))
    }).parse(req.body || {});

    const normalizedEmail = body.email ? body.email.toLowerCase() : null;
    const normalizedPhone = body.phone ? body.phone.replace(/\D/g, "") : null;
    if (normalizedEmail) {
      const duplicate = one("SELECT * FROM candidates WHERE tenant_id = ? AND email_normalized = ?", tenantId(), normalizedEmail);
      if (duplicate) {
        return res.status(409).json({
          error: "A candidate with this email already exists.",
          candidate: candidateDto(duplicate, roleFromReq(req))
        });
      }
    }

    const pendingUpload = body.pending_upload_id
      ? one(`
          SELECT *
          FROM document_metadata
          WHERE id = ?
            AND tenant_id = ?
            AND uploaded_by_user_id = ?
            AND candidate_id IS NULL
            AND entity_type = 'PendingCandidateUpload'
            AND category = 'Resume'
          LIMIT 1
        `, body.pending_upload_id, tenantId(), actorId(req))
      : null;
    if (body.pending_upload_id && !pendingUpload) {
      return res.status(409).json({ error: "The uploaded CV is no longer available. Upload it again before saving the candidate." });
    }
    if (pendingUpload?.checksum) {
      const resumeDuplicate = one(`
        SELECT c.*
        FROM document_metadata dm
        JOIN candidates c ON c.id = dm.candidate_id AND c.tenant_id = dm.tenant_id
        WHERE dm.tenant_id = ?
          AND dm.category = 'Resume'
          AND dm.checksum = ?
          AND dm.candidate_id IS NOT NULL
        ORDER BY dm.created_at DESC
        LIMIT 1
      `, tenantId(), pendingUpload.checksum);
      if (resumeDuplicate) {
        return res.status(409).json({
          error: "This CV already belongs to an existing candidate. Open the existing profile and attach it to the new requisition instead.",
          code: "DUPLICATE_RESUME",
          candidate: candidateDto(resumeDuplicate, roleFromReq(req))
        });
      }
    }

    const timestamp = nowIso();
    const resumeBlobId = pendingUpload
      ? `${pendingUpload.storage_provider}://${pendingUpload.storage_path}`
      : null;
    const profile = {
      profile_type: body.profile_type,
      current_company: body.current_company || "",
      current_designation: body.current_designation || "",
      experience_years: body.experience_years ?? null,
      certifications: body.certifications || [],
      summary: body.summary || "",
      resume_file_name: body.resume_file_name || "",
      created_from: body.intake_context
    };
    const candidateId = insert("candidates", {
      tenant_id: tenantId(),
      full_name: body.full_name,
      email_normalized: normalizedEmail,
      phone_normalized: normalizedPhone,
      nationality: body.nationality || "Not specified",
      location: body.location,
      work_auth: body.work_auth,
      notice_period_days: body.notice_period_days,
      current_ctc: body.current_ctc || null,
      expected_ctc: body.expected_ctc || null,
      currency: body.currency.toUpperCase(),
      skills_json: json(body.skills || []),
      languages_json: json(body.languages || ["English"]),
      resume_blob_id: resumeBlobId,
      consent_flag: 1,
      source: body.source || "Recruiter upload",
      source_ref: body.source_ref || body.resume_file_name || null,
      date_of_birth: null,
      profile_json: json(profile),
      created_at: timestamp,
      last_activity_at: timestamp
    });
    if (pendingUpload) {
      insert("candidate_documents", {
        candidate_id: candidateId,
        category: "Resume",
        blob_id: resumeBlobId,
        file_name: pendingUpload.file_name,
        status: "Received",
        created_at: timestamp
      });
      update("document_metadata", {
        candidate_id: candidateId,
        entity_type: "Candidate",
        entity_id: candidateId,
        retention_policy: "tenant_default"
      }, "id = ? AND tenant_id = ? AND uploaded_by_user_id = ?", [
        pendingUpload.id,
        tenantId(),
        actorId(req)
      ]);
    }
    const candidate = one("SELECT * FROM candidates WHERE id = ? AND tenant_id = ?", candidateId, tenantId());
    audit(req, "Candidate", candidateId, "candidate.created", null, {
      candidate_id: candidateId,
      full_name: body.full_name,
      source: body.source || "Recruiter upload",
      created_by: actorId(req)
    });
    res.status(201).json({ candidate: candidateDto(candidate, roleFromReq(req)) });
  });

  router.post("/candidates/parse-resume", requireStaff, upload.single("resume"), async (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Upload a PDF, DOC, or DOCX resume to parse." });
      }
      const uploadValidation = validateUploadedDocument(req.file);
      if (!uploadValidation.valid) {
        return res.status(uploadValidation.code === "UPLOAD_REQUIRED" ? 400 : 415).json({
          error: uploadValidation.message,
          code: uploadValidation.code
        });
      }
      const requisitionId = Number(req.body?.requisition_id || 0);
      const requisition = requisitionId
        ? one("SELECT * FROM requisitions WHERE id = ? AND tenant_id = ?", requisitionId, tenantId())
        : null;
      const requiredSkills = requisition?.required_skills_json ? parseJson(requisition.required_skills_json, []) : [];
      let text = "";
      let extractionError = null;
      try {
        text = await extractResumeText(req.file);
      } catch (error) {
        extractionError = error;
      }
      const cleanedText = cleanExtractedText(text);
      let quality = textQuality(cleanedText);
      let documentProvider = null;
      if (!quality.usable) {
        try {
          const textract = createTextractProvider({ env: process.env });
          if (textract) {
            const buffer = req.file.buffer || await readFile(req.file.path);
            const ocr = await textract.extractText({ bytes: buffer });
            const ocrText = cleanExtractedText(ocr.text);
            const ocrQuality = textQuality(ocrText);
            if (ocrQuality.usable || ocrQuality.length > quality.length) {
              text = ocrText;
              quality = ocrQuality;
              documentProvider = ocr.provider;
            }
            audit(req, "Candidate", 0, "resume.ocr_completed", null, {
              file_name: req.file.originalname,
              requisition_id: requisitionId || null,
              provider: ocr.provider,
              request_id: ocr.requestId,
              pages: ocr.pages,
              line_count: ocr.lineCount,
              usable: ocrQuality.usable
            });
          }
        } catch (error) {
          audit(req, "Candidate", 0, "resume.ocr_failed", null, {
            file_name: req.file.originalname,
            requisition_id: requisitionId || null,
            provider: "amazon-textract",
            error: error.code || error.message?.slice(0, 180) || "Textract OCR failed"
          });
        }
      }
      const normalizedText = cleanExtractedText(text);
      const usableText = quality.usable ? normalizedText : "";
      const partialText = !usableText
        && normalizedText.length >= 40
        && quality.printableRatio >= 0.62
        && quality.alphaRatio >= 0.2
          ? normalizedText
          : "";
      let aiParsed = null;
      let aiProvider = null;
      if (usableText) {
        try {
          const aiResult = await aiNormalizeResumeText({ text: usableText, fileName: req.file.originalname, requiredSkills });
          aiParsed = aiResult?.parsed || null;
          aiProvider = aiResult?.provider || null;
        } catch (error) {
          audit(req, "Candidate", 0, "resume.ai_parse_failed", null, {
            file_name: req.file.originalname,
            requisition_id: requisitionId || null,
            error: error.message?.slice(0, 180) || "AI parse failed"
          });
        }
      }
      const config = openAiConfig(process.env);
      const bedrock = bedrockConfig(process.env);
      const blockedReason = extractionError
        ? "document_text_extraction_failed"
        : normalizedText && !quality.usable
          ? "extracted_text_failed_quality_gate"
          : !cleanedText
            ? "no_extractable_text"
            : "";
      const deterministicText = usableText || partialText;
      const deterministicParsed = deterministicText
        ? parseResumeText(deterministicText, req.file.originalname, requiredSkills)
        : null;
      const fileNameCandidate = inferCandidateNameFromFileName(req.file.originalname);
      if (deterministicParsed && !deterministicParsed.full_name && fileNameCandidate) {
        deterministicParsed.full_name = fileNameCandidate;
        deterministicParsed.field_confidence = { ...(deterministicParsed.field_confidence || {}), full_name: 0.58 };
        deterministicParsed.field_sources = { ...(deterministicParsed.field_sources || {}), full_name: "file_name_requires_review" };
      }
      const parsed = deterministicParsed || aiParsed
        ? mergeParsedResume(deterministicParsed, aiParsed, req.file.originalname, requiredSkills)
        : aiRequiredResume(req.file.originalname, requiredSkills, blockedReason || "no_extractable_text");
      const extractedFieldCount = Object.entries(parsed)
        .filter(([key, value]) => !["resume_file_name", "extracted_text_preview", "parse_blocked_reason"].includes(key) && (
          Array.isArray(value) ? value.length : value !== null && value !== undefined && value !== ""
        )).length;
      audit(req, "Candidate", 0, "resume.parsed", null, {
        file_name: req.file.originalname,
        requisition_id: requisitionId || null,
        extracted_fields: extractedFieldCount,
          provider: aiParsed ? aiProvider : documentProvider || (usableText ? "local-text" : partialText ? "local-partial-text" : "filename-assisted-review"),
        extraction_error: extractionError?.message?.slice(0, 180) || null,
        text_quality: quality
      });
      const storedDocument = await documentStorage.putObject({
        localPath: req.file.path,
        tenantId: tenantId(),
        category: "Resume",
        fileName: req.file.originalname
      });
      const pendingUploadId = insert("document_metadata", {
        tenant_id: tenantId(),
        candidate_id: null,
        entity_type: "PendingCandidateUpload",
        entity_id: null,
        category: "Resume",
        file_name: req.file.originalname,
        file_type: req.file.mimetype || "application/octet-stream",
        storage_provider: storedDocument.provider,
        storage_path: storedDocument.storagePath,
        checksum: storedDocument.checksum,
        uploaded_by_user_id: actorId(req),
        uploaded_by_candidate_id: null,
        retention_policy: "pending_candidate_upload",
        created_at: nowIso()
      });
      res.json({
        parsed,
        pending_upload_id: pendingUploadId,
        confidence: aiParsed ? "high" : usableText ? extractedFieldCount >= 7 ? "high" : extractedFieldCount >= 4 ? "medium" : "low" : partialText ? "low" : "needs_ai_ocr",
        extracted_fields: extractedFieldCount,
        provider: aiParsed ? aiProvider : documentProvider || (usableText ? "local-text" : partialText ? "local-partial-text" : "filename-assisted-review"),
        text_quality: quality,
        ai_configured: bedrock.configured || config.configured,
        ai_provider_preference: bedrock.configured ? "bedrock" : config.configured ? "openai" : "local",
        warning: !usableText
          ? bedrock.configured || config.configured
            ? "The CV text could not be read cleanly. Upload a text-based PDF/DOCX or an OCR-readable file; fields were left blank to avoid random output."
            : partialText
              ? "Only part of the CV text could be recovered. Reliable fields were prefilled and must be reviewed before saving; no production AI/OCR provider is configured."
              : fileNameCandidate
                ? "The PDF has no clean extractable text. The candidate name was cautiously prefilled from the filename and must be reviewed; other fields require an OCR-readable CV or configured AI/OCR provider."
                : "No production AI/OCR provider is configured and the CV text could not be read cleanly. Unreliable fields were left blank instead of using random characters."
          : extractionError
            ? "Resume text extraction was partial; review parsed fields before saving."
            : undefined
      });
    } catch (error) {
      next(error);
    } finally {
      if (req.file?.path) unlink(req.file.path).catch(() => {});
    }
  });

  router.post("/candidates/detect-duplicates", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
    const body = z.object({
      candidate_id: z.coerce.number().optional(),
      full_name: z.string().min(2),
      email: z.string().email().optional().or(z.literal("")),
      phone: z.string().optional().or(z.literal(""))
      ,pending_upload_id: z.coerce.number().int().positive().optional().nullable()
    }).parse(req.body);
    const normalizedEmail = body.email ? body.email.toLowerCase() : null;
    const normalizedPhone = body.phone ? body.phone.replace(/\D/g, "") : null;
    const stopTokens = new Set(["al", "bin", "bint", "ibn", "the", "mr", "mrs", "ms"]);
    const nameTokens = normalizeText(body.full_name)
      .split(/\s+/)
      .filter((token) => token.length > 1 && !stopTokens.has(token));
    const tokens = new Set(nameTokens);
    const queryNumericTokens = nameTokens.filter((token) => /^\d+$/.test(token));
    const candidates = all("SELECT * FROM candidates WHERE tenant_id = ?", tenantId())
      .filter((candidate) => Number(candidate.id) !== Number(body.candidate_id || 0));
    const pendingDocument = body.pending_upload_id
      ? one("SELECT checksum FROM document_metadata WHERE id = ? AND tenant_id = ?", body.pending_upload_id, tenantId())
      : null;
    const resumeCandidateIds = pendingDocument?.checksum
      ? new Set(all("SELECT candidate_id FROM document_metadata WHERE tenant_id = ? AND category = 'Resume' AND checksum = ? AND candidate_id IS NOT NULL", tenantId(), pendingDocument.checksum).map((row) => Number(row.candidate_id)))
      : new Set();
    const matches = candidates.map((candidate) => {
      const candidateNameTokens = normalizeText(candidate.full_name)
        .split(/\s+/)
        .filter((token) => token.length > 1 && !stopTokens.has(token));
      const candidateTokens = new Set(candidateNameTokens);
      const candidateNumericTokens = candidateNameTokens.filter((token) => /^\d+$/.test(token));
      const conflictingNumericName = queryNumericTokens.length
        && candidateNumericTokens.length
        && !queryNumericTokens.some((token) => candidateNumericTokens.includes(token));
      const overlap = [...tokens].filter((token) => candidateTokens.has(token)).length;
      const overlapRatio = overlap / Math.max(1, Math.min(tokens.size, candidateTokens.size));
      const reasons = [];
      let score = 0;
      if (normalizedEmail && candidate.email_normalized === normalizedEmail) reasons.push("email");
      if (normalizedPhone && candidate.phone_normalized === normalizedPhone) reasons.push("phone");
      if (resumeCandidateIds.has(Number(candidate.id))) reasons.push("identical CV file");
      if (reasons.includes("email")) score += 98;
      if (reasons.includes("phone")) score += 95;
      if (reasons.includes("identical CV file")) score += 99;
      if (!conflictingNumericName && overlap >= 2 && overlapRatio >= 0.8) {
        reasons.push("strong name similarity");
        score += Math.round(overlapRatio * 70);
      } else if (!conflictingNumericName && overlap >= 2 && overlapRatio >= 0.6) {
        reasons.push("possible name similarity");
        score += Math.round(overlapRatio * 55);
      }
      return { candidate, reasons, score };
    }).filter((item) => item.reasons.length > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((item) => ({
        candidate: candidateDto(item.candidate, roleFromReq(req)),
        reasons: item.reasons,
        confidence: Math.min(99, Math.max(35, item.score))
      }));
    audit(req, "Candidate", 0, "duplicate.checked", null, { full_name: body.full_name, matches: matches.length });
    res.json({
      matches,
      policy: matches.some((match) => match.reasons.includes("email") || match.reasons.includes("phone") || match.reasons.includes("identical CV file"))
        ? "Block and review merge"
        : matches.length
          ? "Manual review"
          : "Clear to create"
    });
  });

  router.post("/candidates/bulk-availability", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
    const body = z.object({
      candidate_ids: z.array(z.coerce.number().int().positive()).min(1).max(100),
      availability: z.enum(["Available", "On Hold", "Do Not Contact"])
    }).parse(req.body || {});
    const changed = [];
    body.candidate_ids.forEach((candidateId) => {
      const candidate = one("SELECT * FROM candidates WHERE id = ? AND tenant_id = ?", candidateId, tenantId());
      if (!candidate) return;
      const profile = parseJson(candidate.profile_json, {});
      update("candidates", {
        profile_json: json({ ...profile, availability_status: body.availability }),
        last_activity_at: nowIso()
      }, "id = ? AND tenant_id = ?", [candidateId, tenantId()]);
      audit(req, "Candidate", candidateId, "candidate.availability.bulk_updated", { availability_status: profile.availability_status || "Available" }, { availability_status: body.availability });
      changed.push(candidateId);
    });
    res.json({ updated: changed.length, candidate_ids: changed, availability: body.availability });
  });

  return router;
}
