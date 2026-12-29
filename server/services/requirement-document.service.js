import path from "node:path";

export const requirementAttachmentLimits = {
  count: 2, file_bytes: 4 * 1024 * 1024, total_bytes: 4 * 1024 * 1024
};

const formats = {
  ".pdf": { type: "application/pdf", magic: Buffer.from("%PDF-") },
  ".doc": { type: "application/msword", magic: Buffer.from("d0cf11e0a1b11ae1", "hex") },
  ".docx": { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: Buffer.from("504b0304", "hex") },
  ".txt": { type: "text/plain" }
};

function decodeText(buffer) {
  const littleEndian = buffer.subarray(0, 2).equals(Buffer.from([255, 254]));
  const bigEndian = buffer.subarray(0, 2).equals(Buffer.from([254, 255]));
  const text = new TextDecoder(littleEndian ? "utf-16le" : bigEndian ? "utf-16be" : "utf-8", { fatal: true }).decode(buffer);
  if (/[\u0000-\u0008\u000b\u000e-\u001f]/.test(text)) throw new Error("Invalid text document");
  return text;
}

export function requirementDocumentType(name, buffer) {
  const format = formats[path.extname(name).toLowerCase()];
  if (!format || !buffer.length) return null;
  if (format.magic) return buffer.subarray(0, format.magic.length).equals(format.magic) ? format.type : null;
  try {
    return decodeText(buffer).trim() ? format.type : null;
  } catch {
    return null;
  }
}

export async function extractRequirementDocument(name, buffer) {
  if (!requirementDocumentType(name, buffer)) throw new Error("Unsupported or invalid JD file");
  switch (path.extname(name).toLowerCase()) {
    case ".pdf": {
      try {
        const { PDFParse } = await import("pdf-parse");
        const parser = new PDFParse({ data: Uint8Array.from(buffer) });
        try {
          const { text } = await parser.getText({ first: 25, pageJoiner: "\n" });
          return text;
        } finally {
          await parser.destroy();
        }
      } catch (error) {
        if (error.name === "PasswordException") throw error;
        console.warn(JSON.stringify({ event: "jd.pdf_fallback", error_type: error.name, code: error.code }));
        const { default: PDFParser } = await import("pdf2json");
        const parser = new PDFParser(null, true);
        return new Promise((resolve, reject) => {
          parser.once("pdfParser_dataError", ({ parserError }) => reject(new Error(String(parserError?.message || parserError))));
          parser.once("pdfParser_dataReady", () => {
            try { resolve(parser.getRawTextContent().replace(/^[- ]+Page \(\d+\) Break[- ]+$/gmi, "")); }
            catch (failure) { reject(failure); }
          });
          parser.parseBuffer(buffer, 0);
        });
      }
    }
    case ".docx": {
      const { default: mammoth } = await import("mammoth");
      return (await mammoth.extractRawText({ buffer })).value;
    }
    case ".doc": {
      const { default: WordExtractor } = await import("word-extractor");
      return (await new WordExtractor().extract(buffer)).getBody();
    }
    default: return decodeText(buffer);
  }
}

const headings = {
  title: "role title|job title|position title|position|role",
  department: "department|business unit|division",
  location: "location|job location|work location",
  experience: "(?:total |minimum |required )?experience(?: required| level| \\(years\\))?",
  required_skills: "required skills|technical skills|must[- ]haves?|mandatory skills|required qualifications",
  nice_to_have: "preferred skills|nice[- ]to[- ]haves?|desirable skills|preferred qualifications",
  headcount: "openings|headcount|vacancies|number of (?:openings|positions|vacancies)",
  budget: "budget(?: range)?|salary(?: range)?|compensation(?: range)?",
  budget_min: "budget min(?:imum)?|minimum salary",
  budget_max: "budget max(?:imum)?|maximum salary",
  employment_type: "employment(?: type)?|contract type|job type",
  jd_summary: "jd summary|summary|(?:job |role )?overview|job description|responsibilities|duties",
  other: "about us|benefits|how to apply|contact|education|reports to|work mode|requirements|qualifications"
};
const headingMatchers = Object.entries(headings).map(([field, label]) => [
  field, new RegExp("^(?:" + label + ")(?:\\s*[:–—-]\\s*(.*))?$", "i")
]);
const employmentTypes = [
  [/\b(?:fixed[- ]term|temporary)\b/i, "Fixed-term"],
  [/\bconsult(?:ing|ant|ancy)\b/i, "Consulting"],
  [/\bcontract(?:or)?\b/i, "Contract"],
  [/\bpermanent\b/i, "Permanent"],
  [/\bfull[- ]time\b/i, "Full-time"],
  [/\bpart[- ]time\b/i, "Part-time"]
];

function integer(value) {
  const parsed = Number(value?.replace(/[,\s]/g, ""));
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function skills(lines) {
  return [...new Set(lines.flatMap((line) => line.replace(/^(?:[-•*]|\d+[.)])\s*/, "").split(/[,;|]/))
    .map((skill) => skill.trim()).filter((skill) => skill && skill.length <= 180))].slice(0, 40);
}

export function parseRequirementDocument(text) {
  const lines = text.slice(0, 60_000).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.join(" ").length < 20 || !lines.some((line) => /\p{L}{3}/u.test(line))) throw new Error("The JD contains no readable text");
  const sections = {};
  const intro = [];
  let section = null;
  for (const line of lines) {
    const heading = headingMatchers.find(([, matcher]) => matcher.test(line));
    if (heading) {
      section = heading[0];
      sections[section] ??= [];
      const value = line.match(heading[1])[1];
      if (value) sections[section].push(value);
    } else if (section) {
      sections[section].push(line);
    } else {
      intro.push(line);
    }
  }
  const first = (field, limit) => sections[field]?.[0]?.slice(0, limit);
  const budgetText = sections.budget?.join(" ") || "";
  const amounts = budgetText.match(/\b\d+(?:,\d{3})*\b/g) || [];
  const explicitMin = sections.budget_min?.[0]?.match(/\b\d+(?:,\d{3})*\b/)?.[0];
  const explicitMax = sections.budget_max?.[0]?.match(/\b\d+(?:,\d{3})*\b/)?.[0];
  const range = budgetText.match(/\b(\d+(?:,\d{3})*)\s*(?:[-–—]|\bto\b)\s*(?:(?:AED|SAR|QAR|KWD|BHD|OMR|USD|EUR|GBP|INR)\s*)?(\d+(?:,\d{3})*)\b/i);
  const shorthand = /\d(?:\.\d+)?\s*[kKmM]\b|\d[.,]\d{1,2}(?!\d)/.test([budgetText, ...sections.budget_min || [], ...sections.budget_max || []].join(" "));
  const min = shorthand ? undefined : integer(explicitMin || range?.[1] || (amounts.length === 1 && /^\s*(?:from|min)/i.test(budgetText) ? amounts[0] : undefined));
  const max = shorthand ? undefined : integer(explicitMax || range?.[2] || (amounts.length === 1 && /^\s*(?:up to|max)/i.test(budgetText) ? amounts[0] : undefined));
  const currency = [budgetText, ...sections.budget_min || [], ...sections.budget_max || []].join(" ").match(/\b(?:AED|SAR|QAR|KWD|BHD|OMR|USD|EUR|GBP|INR)\b/i)?.[0].toUpperCase();
  const headcount = integer(sections.headcount?.[0]?.match(/^\d+(?=\s*(?:\p{L}|$))/u)?.[0]);
  const introTitle = (intro[0] || sections.jd_summary?.[0] || "").match(/^(?=.{4,90}$)[\p{L}\d &/(),-]*\b(?:engineer|developer|manager|analyst|consultant|specialist|lead|designer|director|architect|officer|recruiter)\b[\p{L}\d &/(),-]*$/iu)?.[0];
  const summary = (sections.jd_summary?.length ? sections.jd_summary : lines).join("\n").slice(0, 1200).trim();
  return Object.fromEntries(Object.entries({
    title: first("title", 255) || introTitle,
    department: first("department", 128),
    location: first("location", 128),
    experience: first("experience", 128),
    required_skills: skills(sections.required_skills || []).join(", "),
    nice_to_have: skills(sections.nice_to_have || []).join(", "),
    headcount: headcount > 0 && headcount <= 500 ? headcount : undefined,
    budget_min: min !== undefined && (max === undefined || max > min) ? min : undefined,
    budget_max: max !== undefined && (min === undefined || max > min) ? max : undefined,
    currency,
    employment_type: employmentTypes.find(([match]) => match.test(first("employment_type", 64) || ""))?.[1],
    jd_summary: summary
  }).filter(([, value]) => value !== undefined && value !== ""));
}
