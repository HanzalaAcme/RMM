import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import express from "express";
import { z } from "zod";
import mammoth from "mammoth";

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
    /(?:^|\n)[ \t]*(?:Technical Skills|Core Skills|Skills|Skill Set|Technologies|Programming Languages|Programming Skills)[ \t]*[:：–—-]?[ \t]*([\s\S]{0,1000}?)(?=\n[ \t]*(?:Internship(?:s| Experience)?|Work Experience|Professional Experience|Experience|Certifications|Education|Summary|Projects|Employment)\b|$)/i
  ]);
  const sectionSkills = section
    .replace(/\b(?:programming(?: languages)?|languages|core skills|web(?: technologies)?|frontend|front-end|backend|back-end|databases|tools|frameworks)\s*[:：]\s*/gi, ",")
    .split(/[,;|•\n]/)
    .map((skill) => skill.trim())
    .filter((skill) => skill.length < 80 && (skill.length > 1 || /^C$/i.test(skill)));

  const technicalSkills = text.match(/(?<![\p{L}\p{N}_+#])(?:Python|JavaScript|Java|C\+\+|HTML(?:5)?|CSS(?:3)?)(?![\p{L}\p{N}_+#])/giu) || [];
  const standaloneC = /(?:[,;|][ \t]*C[ \t]*(?=[,;|]|$)|\bC[ \t]*[,;/][ \t]*C\+\+)/im.test(text) ? ["C"] : [];
  const haystack = text.toLowerCase();
  const dictionarySkills = uniqueList([...requiredSkills, ...commonResumeSkills])
    .filter((skill) => haystack.includes(String(skill).toLowerCase()));
  const skills = new Map();
  for (const skill of [...sectionSkills, ...technicalSkills, ...standaloneC, ...dictionarySkills]) {
    const key = skill.toLowerCase();
    if (!skills.has(key)) skills.set(key, skill);
  }
  return [...skills.values()].slice(0, 18);
}

function inferResumeLocation(text) {
  const labels = "(?:current[ \\t]+(?:location|address|city|residence)|present[ \\t]+address|residential[ \\t]+address|contact[ \\t]+address|location|address|city|based[ \\t]+in)";
  const labelled = firstMatch(text, [
    new RegExp(`(?:^|[\\n|•·])[ \\t]*${labels}[ \\t]*[:：–—-][ \\t]*(?:\\n[ \\t]*)?([^\\n|•·]{2,160})`, "i"),
    new RegExp(`(?:^|\\n)[ \\t]*${labels}[ \\t]*\\n[ \\t]*([^\\n|•·]{2,160})`, "i"),
    /(?:^|\n)[ \t]*(?:current[ \t]+location|location|address|city)[ \t]+([^\n|•·]{2,160})/i,
    /(?:^|\n)[ \t]*(?:currently[ \t]+)?based[ \t]+in[ \t]+([^\n|•·]{2,160})/i
  ]);
  if (labelled && !/[@]|https?:|^(?:email|phone|mobile|experience|skills|education|summary)\b/i.test(labelled)) {
    return labelled;
  }

  const lines = text.split("\n").slice(0, 14);
  const sectionStart = lines.findIndex((line) => /^(?:professional summary|summary|profile summary|objective|(?:work|professional) experience|experience|employment(?: history)?|education|(?:technical )?skills|projects|certifications)\b/i.test(line));
  const header = sectionStart < 0 ? lines : lines.slice(0, sectionStart);
  const contact = header.findIndex((line) => /@|\+?\d[\d .()-]{7,}\d/.test(line));
  const contactLines = contact < 0 ? header : header.slice(Math.max(0, contact - 2), contact + 4);
  const region = /^(?:(?:[\p{L}\p{M}.'’ -]+,\s*){1,2})?(?:India|Pakistan|Bangladesh|Sri Lanka|Nepal|Philippines|United Arab Emirates|UAE|Saudi Arabia|KSA|Qatar|Oman|Bahrain|Kuwait|United Kingdom|UK|United States|USA|Canada|Australia|Singapore)$/iu;
  const cityAndRegion = /^(?:[\p{L}\p{M}.'’ -]{2,45},\s*){1,2}(?:[A-Z]{2}|[\p{Lu}][\p{L}\p{M}.'’ -]{2,32})(?:\s+\d{4,10})?$/u;
  const gccCity = /^(?:Abu Dhabi|Dubai|Doha|Riyadh|Jeddah|Sharjah)$/i;

  for (const line of contactLines) {
    for (const part of line.split(/[|•·]/)) {
      const value = part.trim();
      if (region.test(value) || gccCity.test(value) || (contact >= 0 && cityAndRegion.test(value))) return value;
    }
  }
  return "";
}

function inferCurrentCompany(text) {
  const labelled = firstMatch(text, [
    /^(?:current[ \t]+)?(?:company(?: name)?|employer(?: name)?|organi[sz]ation(?: name)?)[ \t]*(?:[:：–—-][ \t]*|\n[ \t]*)([^\n]{2,120})/im
  ]);
  const companyName = /^([\p{L}\p{N}][\p{L}\p{M}\p{N} &().’\x27/-]{1,100}?[ \t]+(?:pvt\.?[ \t]+ltd\.?|private[ \t]+limited|llp\.?|llc\.?|inc\.?|limited|ltd\.?))(?=[ \t]*(?:,|$))/iu;
  if (labelled && !/^(?:n\/?a|none|not (?:available|specified|applicable)|[-–—])$/i.test(labelled)) {
    return labelled.match(companyName)?.[1] || labelled;
  }

  const workHistory = firstMatch(text, [
    /^(?:(?:professional|work|employment)[ \t]+experience|employment history|work history|experience)[ \t]*[:：]?[ \t]*\n([\s\S]+?)(?=\n[ \t]*(?:education|technical skills|skills|projects|certifications|internships?)(?:[ \t]+experience)?[ \t]*(?:[:：]|\n|$)|(?![\s\S]))/im
  ]);
  const current = firstMatch(workHistory, [
    /^.{2,100}?[ \t]+(?:at|@)[ \t]+([^\n|]{2,120}?)(?=[ \t]*(?:\||,|\n|[–—])[ \t]*(?:[A-Za-z]{3,9}[ \t]+)?(?:19|20)\d{2}[ \t]*[-–—][ \t]*(?:present|current|now|ongoing)\b)/im,
    /^.{2,100}?\|[ \t]*([^\n|]{2,120}?)[ \t]*(?:\||\n)[ \t]*(?:[A-Za-z]{3,9}[ \t]+)?(?:19|20)\d{2}[ \t]*[-–—][ \t]*(?:present|current|now|ongoing)\b/im
  ]);
  if (current) return current.match(companyName)?.[1] || current;

  const employerText = workHistory || text;
  if (/\b(?:19|20)\d{2}[ \t]*[-–—][ \t]*(?:[\p{L}]{3,9}[ \t]+)?(?:19|20)\d{2}\b/iu.test(employerText)) return "";
  const candidates = uniqueList(employerText.split("\n").map((line) => line.trim().match(companyName)?.[1] || ""));
  return candidates.length === 1 ? candidates[0] : "";
}

function linkedInProfileUrl(value) {
  const candidate = value.trim();
  if (!candidate) return "";
  const url = URL.parse(/^https?:\/\//i.test(candidate) ? candidate : "https://" + candidate);
  return url && ["https:", "http:"].includes(url.protocol)
    && /(^|\.)linkedin\.com$/i.test(url.hostname)
    && /^\/(?:in|pub)\/[^/]+/i.test(url.pathname)
    && !url.username && !url.password
    ? url.href
    : "";
}

const candidateProfileType = z.enum(["Candidate", "Specialist", "Consultant", "Contractor", "Executive", "Intern / Graduate", "Future talent"]);
const candidateLinkedInUrl = z.string().trim().max(500)
  .refine((value) => !value || Boolean(linkedInProfileUrl(value)), "Enter a personal LinkedIn profile URL.")
  .transform(linkedInProfileUrl);

const candidateProfilePatch = z.strictObject({
  full_name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().max(254).email().or(z.literal("")).optional(),
  phone: z.string().trim().max(40).regex(/^(?:\+?[\d(). \-]*\d[\d(). \-]*|)$/).optional(),
  nationality: z.string().trim().max(80).optional(),
  location: z.string().trim().min(2).max(120).optional(),
  work_auth: z.string().trim().min(2).max(120).optional(),
  notice_period_days: z.number().int().min(0).max(365).optional(),
  current_ctc: z.number().int().min(0).max(2147483647).nullable().optional(),
  expected_ctc: z.number().int().min(0).max(2147483647).nullable().optional(),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/).transform((value) => value.toUpperCase()).optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(100).optional(),
  languages: z.array(z.string().trim().min(1).max(40)).max(40).optional(),
  source: z.string().trim().min(2).max(80).optional(),
  source_ref: z.string().trim().max(160).optional(),
  profile_type: candidateProfileType.optional(),
  linkedin_url: candidateLinkedInUrl.optional(),
  current_company: z.string().trim().max(120).optional(),
  current_designation: z.string().trim().max(120).optional(),
  experience_years: z.number().min(0).max(60).nullable().optional(),
  certifications: z.array(z.string().trim().min(1).max(120)).max(60).optional(),
  summary: z.string().trim().max(1200).optional()
}).refine((value) => Object.keys(value).length > 0, "Include at least one profile field.");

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
  const currentCompany = inferCurrentCompany(cleaned);
  const currentDesignation = firstSectionLine(cleaned, ["Current Designation", "Designation", "Current Role", "Role", "Title"]);
  const location = inferResumeLocation(cleaned);
  const workAuth = firstSectionLine(cleaned, ["Work Authorization", "Work Authorisation", "Visa Status"]);
  const certificationText = cleaned.match(
    /^(?:Certifications|Certificates)[ \t]*(?:[:：–—-][ \t]*|\n)([\s\S]*?)(?=\n(?:Additional Details|Education|(?:Work |Professional )?Experience|(?:Professional )?Summary|Projects|(?:Technical )?Skills|Languages|References|Awards|Interests)\b|(?![\s\S]))/im
  )?.[1] || "";
  const delimiter = certificationText.includes(";") ? /[;|•]/ : /[;|•\n]/;
  const certifications = uniqueList(certificationText.split(delimiter).map((item) => item.replace(/\s+/g, " ")))
    .filter((item) => item.length <= 120).slice(0, 8);
  const summary = firstSectionLine(cleaned, ["Summary", "Profile Summary", "Professional Summary"])
    || cleaned.split("\n").find((line) => line.length > 80 && line.length < 300)
    || "";

  const inferredName = inferCandidateName(cleaned, fileName);
  return {
    full_name: inferredName,
    email,
    phone,
    location,
    work_auth: workAuth,
    languages: uniqueList(firstSectionLine(cleaned, ["Languages", "Languages Spoken"]).split(/[,;|]/)),
    notice_period_days: notice,
    current_ctc: currentCtc,
    expected_ctc: expectedCtc,
    linkedin_url: linkedInProfileUrl(firstMatch(cleaned, [
      /(?:^|[\s<(])((?:https?:\/\/)?(?:[a-z0-9-]+\.)?linkedin\.com\/(?:in|pub)\/[a-z0-9_%/-]+)(?=$|[\s),.>;|?])/i
    ])),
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
    const role = roleFromReq(req);
    const directoryContactEmail = ["Divisional Manager", "Sales - Business Development Manager"].includes(role);
    const candidates = candidateRows(role, { limit, offset, directoryContactEmail });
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

  router.get("/candidates/archived", requireStaff, requireRole("Admin", "TA Lead"), (req, res) => {
    const { q, offset } = z.object({
      q: z.string().trim().max(150).default(""),
      offset: z.coerce.number().int().min(0).default(0)
    }).parse(req.query);
    const limit = 25;
    const rows = all(`
      SELECT id, full_name, location, source, directory_archived_at
      FROM candidates
      WHERE tenant_id = ? AND directory_archived_at IS NOT NULL
        AND (lower(full_name) LIKE ? OR lower(email_normalized) LIKE ?)
      ORDER BY directory_archived_at DESC, id DESC
      LIMIT ? OFFSET ?
    `, tenantId(), `%${q.toLowerCase()}%`, `%${q.toLowerCase()}%`, limit + 1, offset);
    res.json({ candidates: rows.slice(0, limit), pagination: { limit, offset, has_more: rows.length > limit } });
  });

  router.patch("/candidates/:id/directory-status", requireStaff, requireRole("Admin", "TA Lead"), (req, res) => {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const { archived } = z.strictObject({ archived: z.boolean() }).parse(req.body);
    const tenant = tenantId();
    const current = one("SELECT id, directory_archived_at FROM candidates WHERE id = ? AND tenant_id = ?", id, tenant);
    if (!current) return res.status(404).json({ error: { message: "Candidate profile not found." } });
    if (Boolean(current.directory_archived_at) === archived) return res.json(current);

    const directory_archived_at = archived ? nowIso() : null;
    const saved = update("candidates", { directory_archived_at },
      "id = ? AND tenant_id = ? AND COALESCE(directory_archived_at, '') = ?", [id, tenant, current.directory_archived_at || ""]);
    if (!Number(saved?.changes)) return res.status(409).json({ error: { message: "The directory status changed. Reload the profile and try again." } });
    audit(req, "Candidate", id, archived ? "candidate.directory.archived" : "candidate.directory.restored",
      { directory_archived_at: current.directory_archived_at }, { directory_archived_at });
    res.json({ id, directory_archived_at });
  });

  router.patch("/candidates/:id/profile", requireStaff, requireRole("Admin", "TA Lead", "Recruiter"), (req, res) => {
    const fail = (status, message) => res.status(status).json({ error: { message } });
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const parsed = candidateProfilePatch.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const label = {
        linkedin_url: "LinkedIn URL", experience_years: "Total experience",
        current_ctc: "Current CTC", expected_ctc: "Expected CTC", work_auth: "Work authorization"
      }[issue.path[0]] || String(issue.path[0] || "").replaceAll("_", " ");
      return fail(400, label ? `${label.charAt(0).toUpperCase()}${label.slice(1)}. ${issue.message}` : issue.message);
    }
    const body = parsed.data;
    const tenant = tenantId();
    const candidate = one("SELECT * FROM candidates WHERE id = ? AND tenant_id = ?", id, tenant);
    if (!candidate) return fail(404, "Candidate profile not found.");

    const profile = parseJson(candidate.profile_json, {});
    const patch = {};
    const before = {};
    const after = {};
    for (const [field, normalize] of [
      ["email", (value) => value.toLowerCase()],
      ["phone", (value) => value.replace(/\D/g, "")]
    ]) {
      if (body[field] === undefined) continue;
      const column = field + "_normalized";
      const value = normalize(body[field]) || null;
      if (candidate[column] === value) continue;
      if (value && one("SELECT id FROM candidates WHERE tenant_id = ? AND id <> ? AND " + column + " = ? LIMIT 1", tenant, id, value)) {
        return fail(409, "Another candidate already uses this " + (field === "phone" ? "phone number." : "email."));
      }
      patch[column] = value;
      before[field] = candidate[column];
      after[field] = value;
    }
    for (const field of [
      "full_name", "nationality", "location", "work_auth", "notice_period_days",
      "current_ctc", "expected_ctc", "currency", "source", "source_ref"
    ]) {
      if (body[field] === undefined) continue;
      const value = field === "nationality" ? body[field] || "Not specified"
        : field === "source_ref" ? body[field] || null
        : body[field];
      if (candidate[field] === value) continue;
      patch[field] = value;
      before[field] = candidate[field];
      after[field] = value;
    }
    for (const field of ["skills", "languages"]) {
      if (body[field] === undefined) continue;
      const column = field + "_json";
      const previous = parseJson(candidate[column], []);
      const value = [...new Set(body[field])];
      if (json(previous) === json(value)) continue;
      patch[column] = json(value);
      before[field] = previous;
      after[field] = value;
    }

    const nextProfile = { ...profile };
    for (const [field, aliases] of [
      ["current_company", ["currentCompany", "company", "employer"]],
      ["current_designation", ["currentDesignation", "designation", "job_title", "title"]],
      ["experience_years", ["experienceYears", "total_experience", "experience"]],
      ["linkedin_url", ["linkedinUrl", "linkedin"]],
      ["profile_type", []], ["certifications", []], ["summary", []]
    ]) {
      if (body[field] === undefined) continue;
      const previous = profile[field] ?? aliases.map((key) => profile[key]).find((value) => value != null && String(value).trim());
      const value = Array.isArray(body[field]) ? [...new Set(body[field])] : body[field];
      if (json(previous) === json(value) && aliases.every((key) => !Object.hasOwn(profile, key) || json(profile[key]) === json(value))) continue;
      nextProfile[field] = value;
      for (const alias of aliases) {
        if (Object.hasOwn(nextProfile, alias)) nextProfile[alias] = value;
      }
      before[field] = previous ?? null;
      after[field] = value;
      patch.profile_json = json(nextProfile);
    }
    if (!Object.keys(patch).length) return res.json(candidateDto(candidate, roleFromReq(req)));

    patch.last_activity_at = nowIso();
    let saved;
    try {
      saved = update("candidates", patch,
        "id = ? AND tenant_id = ? AND last_activity_at = ? AND profile_json = ? AND COALESCE(email_normalized, '') = ? AND COALESCE(phone_normalized, '') = ?",
        [id, tenant, candidate.last_activity_at, candidate.profile_json, candidate.email_normalized || "", candidate.phone_normalized || ""]);
    } catch (error) {
      if (error.code === "23505" || error.code === "SQLITE_CONSTRAINT_UNIQUE" || error.errcode === 2067) {
        return fail(409, "Another candidate already uses this email.");
      }
      throw error;
    }
    if (!Number(saved?.changes)) {
      return fail(409, "The candidate profile changed. Reload it before editing again.");
    }
    audit(req, "Candidate", id, "candidate.profile.updated", before, after);
    res.json(candidateDto({ ...candidate, ...patch }, roleFromReq(req)));
  });

  router.post("/candidates", requireStaff, (req, res) => {
    const body = z.object({
      profile_type: candidateProfileType.optional().default("Candidate"),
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
      linkedin_url: candidateLinkedInUrl.optional(),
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
      linkedin_url: body.linkedin_url || "",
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
        return res.status(400).json({ error: "Upload a PDF, DOC, or DOCX résumé to parse." });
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
      let normalizedText = "";
      let extractionError = null;
      try {
        normalizedText = await extractResumeText(req.file);
      } catch (error) {
        extractionError = error;
      }
      const quality = textQuality(normalizedText);
      const usableText = quality.usable ? normalizedText : "";
      const partialText = !usableText
        && normalizedText.length >= 40
        && quality.printableRatio >= 0.62
        && quality.alphaRatio >= 0.2
          ? normalizedText
          : "";
      const detectedText = usableText || partialText;
      const parsed = detectedText
        ? parseResumeText(detectedText, req.file.originalname, requiredSkills)
        : { resume_file_name: req.file.originalname };
      const parsingProvider = extractionError ? null : "local-text";
      const extractedFieldCount = Object.entries(parsed)
        .filter(([key, value]) => !["resume_file_name", "extracted_text_preview", "field_confidence"].includes(key) && (
          Array.isArray(value) ? value.length : value !== null && value !== undefined && value !== ""
        )).length;
      audit(req, "Candidate", 0, "resume.parsed", null, {
        file_name: req.file.originalname,
        requisition_id: requisitionId || null,
        extracted_fields: extractedFieldCount,
        provider: parsingProvider,
        extraction_error: extractionError?.code || extractionError?.name || null,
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
        confidence: !extractedFieldCount ? "needs_ai_ocr" : !usableText ? "low" : extractedFieldCount >= 7 ? "high" : extractedFieldCount >= 4 ? "medium" : "low",
        extracted_fields: extractedFieldCount,
        provider: parsingProvider,
        text_quality: quality,
        warning: extractionError || !extractedFieldCount
          ? "The CV was attached, but no readable details were found. Try a PDF with selectable text or a DOCX file, or enter details manually."
          : !usableText
            ? "Only some CV details could be read. Review the prefilled fields and enter any missing details."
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
