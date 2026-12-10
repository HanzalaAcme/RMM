import assert from "node:assert/strict";
import PDFDocument from "pdfkit";
import { TextractDocumentProvider } from "../../server/providers/ai/aws-ai.providers.js";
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

const locationCases = [
  ["Aisha Rahman\naisha@example.com | Bengaluru, Karnataka, India\nWork Experience\nExample employer, Dubai", "Bengaluru, Karnataka, India"],
  ["Aisha Rahman\nPresent Address:\nKochi, Kerala\nEducation", "Kochi, Kerala"],
  ["Aisha Rahman\naisha@example.com | Based in: Pune, India | +91 98765 43210", "Pune, India"],
  ["Aisha Rahman\nHyderabad\naisha@example.com\nProfessional Summary\nWorked in Dubai and Doha", ""],
  ["Aisha Rahman\naisha@example.com\nWork Experience\nExample employer, Dubai", ""]
];
for (const [resume, expected] of locationCases) {
  assert.equal(parseResumeText(resume, "resume.pdf").location, expected);
}

const programmingSkills = ["Python", "Java", "C", "C++", "HTML", "CSS", "JavaScript"];
for (const resume of [
  "Technical Skills:\nProgramming Languages: Python, Java, C, C++\nWeb: HTML, CSS, JavaScript\nEducation\nExample degree",
  "Python, Java, C, C++ Web: HTML, CSS, JavaScript"
]) {
  const skills = parseResumeText(resume, "sample.pdf").skills;
  for (const skill of programmingSkills) assert.ok(skills.includes(skill), `Missing parsed skill: ${skill}`);
}
const webOnly = parseResumeText("Built web applications using JavaScript and CSS.", "sample.pdf").skills;
assert.ok(webOnly.includes("JavaScript"));
assert.ok(!webOnly.includes("Java"));
assert.ok(!webOnly.includes("C"));

const skillsBeforeInternship = parseResumeText(
  "Technical Skills:\nPython, Java, C++\nWeb: HTML, CSS, JavaScript Core Skills: OOP\nINTERNSHIP EXPERIENCE\nPython Development Intern — Example Company\nOptimized application logic and\nimproved execution speed.",
  "sample.pdf"
).skills;
assert.deepEqual(skillsBeforeInternship, ["Python", "Java", "C++", "HTML", "CSS", "JavaScript", "OOP"]);

assert.equal(parseResumeText("Current Organisation: Acme Labs", "resume.pdf").current_company, "Acme Labs");
assert.equal(parseResumeText("WORK EXPERIENCE\nSoftware Engineer at Acme Labs\n2023 – Present\nEDUCATION\nBSc", "resume.pdf").current_company, "Acme Labs");
assert.equal(parseResumeText("WORK EXPERIENCE\nDeveloper | Acme Labs | 2023 – Present", "resume.pdf").current_company, "Acme Labs");
assert.equal(parseResumeText("WORK EXPERIENCE\nDeveloper at Former Employer\n2020 – 2023\nINTERNSHIP EXPERIENCE\nIntern at Other Company\n2024 – Present", "resume.pdf").current_company, "");

assert.equal(parseResumeText("Nexora Digital Solutions Pvt. Ltd., Hyderabad", "resume.pdf").current_company, "Nexora Digital Solutions Pvt. Ltd.");
assert.equal(parseResumeText("Current Company: NA\nWORK EXPERIENCE\nNexora Digital Solutions Pvt. Ltd., Hyderabad", "resume.pdf").current_company, "Nexora Digital Solutions Pvt. Ltd.");
assert.equal(parseResumeText("WORK EXPERIENCE\nFormer Employer Pvt. Ltd., Hyderabad\n2020 – 2023", "resume.pdf").current_company, "");

assert.equal(
  parseResumeText("PROFESSIONAL EXPERIENCE\nSenior Software Developer | Nexora Digital Solutions Pvt. Ltd., Hyderabad\nJanuary 2024 - Present", "resume.pdf").current_company,
  "Nexora Digital Solutions Pvt. Ltd."
);

const withLinkedIn = parseResumeText("Current Company: Nexora Digital Solutions Pvt. Ltd.\nLinkedIn: www.linkedin.com/in/qa-candidate", "resume.pdf");
assert.equal(withLinkedIn.linkedin_url, "https://www.linkedin.com/in/qa-candidate");
assert.equal(withLinkedIn.current_company, "Nexora Digital Solutions Pvt. Ltd.");
assert.equal(parseResumeText("LinkedIn: https://www.linkedin.com/company/nexora", "resume.pdf").linkedin_url, "");

assert.deepEqual(parseResumeText("CERTIFICATIONS\nAWS Cloud; Python Developer\nCertification; Scrum Certified\nADDITIONAL DETAILS\nOther text", "resume.pdf").certifications, ["AWS Cloud", "Python Developer Certification", "Scrum Certified"]);
assert.deepEqual(parseResumeText("CERTIFICATES\nFirst certificate\nSecond certificate", "resume.pdf").certifications, ["First certificate", "Second certificate"]);

const pdf = await createResumePdf();
const awsEnv = { TEXTRACT_ENABLED: "true", AWS_REGION: "us-east-1", TEXTRACT_RESUME_BUCKET: "qa-textract-resumes" };
const textractLines = [
  "Aisha Rahman", "aisha.rahman@example.com | +971 50 123 4567",
  "Current Location: Dubai, UAE", "Current Company: Example Talent Solutions",
  "Current Designation: Senior Recruitment Specialist", "Total Experience: 8 years",
  "Notice Period: 30 days", "Technical Skills", "Recruitment, LinkedIn Recruiter, Workday"
];
const steps = [];
const provider = new TextractDocumentProvider({
  env: awsEnv,
  client: { async send(command) {
    const name = command.constructor.name;
    steps.push(name);
    if (name === "StartDocumentTextDetectionCommand") return { JobId: "qa-resume" };
    const secondPage = command.input.NextToken;
    return {
      JobStatus: "SUCCEEDED",
      NextToken: secondPage ? undefined : "page-2",
      Blocks: (secondPage ? textractLines.slice(6) : textractLines.slice(0, 6))
        .map((Text) => ({ BlockType: "LINE", Text, Page: secondPage ? 2 : 1 }))
    };
  } },
  s3Client: { async send(command) { steps.push(command.constructor.name); } }
});
const extracted = await extractResumeText({ originalname: "aisha-rahman.pdf", buffer: pdf });
const { text: textractText } = await provider.extractText({ bytes: pdf, pdf: true });
assert.match(textractText, /Workday/);
assert.deepEqual(steps, ["PutObjectCommand", "StartDocumentTextDetectionCommand", "GetDocumentTextDetectionCommand", "GetDocumentTextDetectionCommand", "DeleteObjectCommand"]);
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

const singlePageProvider = new TextractDocumentProvider({
  env: awsEnv,
  client: { async send(command) {
    if (command.constructor.name === "StartDocumentTextDetectionCommand") return { JobId: "single-page" };
    return { JobStatus: "SUCCEEDED", Blocks: [{ BlockType: "LINE", Text: "Full Name: QA Candidate" }] };
  } },
  s3Client: { async send() {} }
});
const { text: onePage } = await singlePageProvider.extractText({ bytes: pdf, pdf: true });
assert.equal(parseResumeText(onePage, "single-page.pdf").full_name, "QA Candidate");
const noBucketProvider = new TextractDocumentProvider({ env: { ...awsEnv, TEXTRACT_RESUME_BUCKET: "" } });
await assert.rejects(noBucketProvider.extractText({ bytes: pdf, pdf: true }), { code: "TEXTRACT_RESUME_BUCKET_REQUIRED" });

console.log("Resume extraction and parsing regression checks passed");
