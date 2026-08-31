import assert from "node:assert/strict";
import PDFDocument from "pdfkit";
import { extractResumeText, parseResumeText } from "../../server/routes/candidates.routes.js";

function createResumePdf() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const document = new PDFDocument({ size: "A4", margin: 48 });
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
    document.fontSize(20).text("Aisha Rahman");
    document.fontSize(10).text("aisha.rahman@example.com  |  +971 50 123 4567");
    document.moveDown().fontSize(12).text("Professional Summary");
    document.fontSize(10).text("Senior recruitment specialist with eight years of GCC talent acquisition experience.");
    document.moveDown().fontSize(12).text("Current Location: Dubai, UAE");
    document.text("Current Company: Example Talent Solutions");
    document.text("Current Designation: Senior Recruitment Specialist");
    document.text("Total Experience: 8 years");
    document.text("Notice Period: 30 days");
    document.moveDown().fontSize(12).text("Technical Skills");
    document.fontSize(10).text("Recruitment, LinkedIn Recruiter, Workday, Stakeholder management");
    document.moveDown().fontSize(12).text("Certifications");
    document.fontSize(10).text("SHRM-CP");
    document.end();
  });
}

const noisyText = `
PAGE 1 OF 2
Full Name: Aisha Rahman
Email: aisha.rahman @ example . com
Phone: +971 50 123 4567
Current Location: Dubai, UAE
Professional Summary
Recruitment specialist with eight years of GCC experience.
Skills: Recruitment • LinkedIn Recruiter • Workday
PAGE 1 OF 2
PAGE 1 OF 2
`;
const normalized = parseResumeText(noisyText, "aisha-rahman.pdf", ["Workday"]);
assert.equal(normalized.full_name, "Aisha Rahman");
assert.equal(normalized.email, "aisha.rahman@example.com");
assert.match(normalized.phone, /971 50 123 4567/);
assert.equal(normalized.location, "Dubai, UAE");
assert.ok(normalized.skills.some((skill) => skill.toLowerCase() === "workday"));

const pdf = await createResumePdf();
const extracted = await extractResumeText({
  originalname: "aisha-rahman.pdf",
  buffer: pdf
});
const parsed = parseResumeText(extracted, "aisha-rahman.pdf", ["LinkedIn Recruiter", "Workday"]);
assert.equal(parsed.full_name, "Aisha Rahman");
assert.equal(parsed.email, "aisha.rahman@example.com");
assert.match(parsed.phone, /971 50 123 4567/);
assert.equal(parsed.location, "Dubai, UAE");
assert.equal(parsed.current_company, "Example Talent Solutions");
assert.equal(parsed.current_designation, "Senior Recruitment Specialist");
assert.equal(parsed.experience_years, 8);
assert.equal(parsed.notice_period_days, 30);
assert.ok(parsed.skills.includes("Workday"));

console.log("Resume extraction and parsing regression checks passed");
