from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_RIGHT, TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether
)


OUT = Path(r"C:\Users\Zain Abdul Hai\Documents\Recruitment model\output\pdf\ACME_AWS_Standard_Production_RDS_PostgreSQL_BOQ.pdf")
OUT.parent.mkdir(parents=True, exist_ok=True)

NAVY = colors.HexColor("#10254A")
BLUE = colors.HexColor("#1F63E9")
PALE = colors.HexColor("#EEF4FF")
LINE = colors.HexColor("#C9D6EA")
INK = colors.HexColor("#172033")
MUTED = colors.HexColor("#5E6D85")
GREEN = colors.HexColor("#16805B")

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name="BillTitle", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=22, leading=25, textColor=NAVY, alignment=TA_LEFT, spaceAfter=3))
styles.add(ParagraphStyle(name="Sub", parent=styles["Normal"], fontSize=9, leading=12, textColor=MUTED))
styles.add(ParagraphStyle(name="H1x", parent=styles["Heading1"], fontName="Helvetica-Bold", fontSize=15, leading=18, textColor=NAVY, spaceBefore=4, spaceAfter=8))
styles.add(ParagraphStyle(name="H2x", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=11, leading=14, textColor=NAVY, spaceBefore=5, spaceAfter=5))
styles.add(ParagraphStyle(name="Bodyx", parent=styles["BodyText"], fontSize=8.5, leading=12, textColor=INK))
styles.add(ParagraphStyle(name="Smallx", parent=styles["BodyText"], fontSize=7.2, leading=9.5, textColor=MUTED))
styles.add(ParagraphStyle(name="Money", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=18, leading=20, textColor=GREEN, alignment=TA_RIGHT))
styles.add(ParagraphStyle(name="Cell", parent=styles["BodyText"], fontSize=7.1, leading=9.2, textColor=INK))
styles.add(ParagraphStyle(name="CellSmall", parent=styles["BodyText"], fontSize=6.6, leading=8.3, textColor=MUTED))
styles.add(ParagraphStyle(name="HeaderCell", parent=styles["BodyText"], fontName="Helvetica-Bold", fontSize=7.1, leading=9.2, textColor=colors.white))


items = [
    (1, "ECS on AWS Fargate", 0, 35.55, "1 Linux x86 task, 2 GB RAM, 20 GB ephemeral storage, 730 task-hours. Reference BOQ baseline."),
    (2, "Amazon RDS for PostgreSQL", 0, 34.82, "db.t3.small, 2 vCPU / 2 GB, 50 GB storage, Single-AZ, On-Demand. PostgreSQL only; no Aurora."),
    (3, "Amazon ECR", 0, 5.00, "50 GB/month container image storage and routine image pulls."),
    (4, "Application Load Balancer", 0, 18.63, "1 ALB and baseline LCU allowance for HTTPS application traffic."),
    (5, "AWS WAF", 0, 20.00, "2 Web ACLs and 5 managed/custom rules per ACL; request-volume variance excluded."),
    (6, "Amazon S3", 0, 2.30, "100 GB CV, job-description and supporting-document storage; request charges included as a small allowance."),
    (7, "NAT Gateway", 0, 35.09, "1 gateway at 730 hours; data-processing variance excluded. Required for private workload outbound access."),
    (8, "Amazon SES", 0, 1.14, "Approximately 250 transactional emails/day; attachments and high data transfer excluded."),
    (9, "SQS, SNS and EventBridge", 0, 3.00, "Budget allowance for durable workflow queues, dead-letter queues, notifications and scheduled jobs."),
    (10, "CloudFront", 0, 3.00, "Low-volume CDN allowance for the web application and static assets."),
    (11, "Route 53", 0, 0.90, "1 hosted zone plus low-volume DNS queries. Domain registration excluded."),
    (12, "AWS Certificate Manager", 0, 0.00, "Public ACM certificates used with integrated AWS services; no recurring certificate charge."),
    (13, "Secrets Manager", 0, 4.00, "Allowance for database, API and integration secrets plus rotation/API calls."),
    (14, "AWS KMS", 0, 2.00, "Customer-managed keys and a low request volume for application and storage encryption."),
    (15, "CloudWatch", 0, 12.00, "Application/API logs, infrastructure metrics, alarms and a short production log-retention allowance."),
    (16, "Identity / Cognito allowance", 0, 5.00, "Budget allowance for workforce/client identity. Microsoft 365 federation licensing is excluded."),
    (17, "Security services", 0, 20.00, "GuardDuty, Security Hub and Inspector baseline allowance; actual event and scan volume varies."),
    (18, "Document malware scanning", 0, 10.00, "Quarantine and scan allowance for uploaded CVs and supporting files."),
    (19, "Backup and restore allowance", 0, 5.00, "RDS/S3 backup retention beyond included baseline and periodic restore-test allowance."),
    (20, "Data transfer out", 0, 9.00, "100 GB/month internet egress, following the supplied pre-sales assumption."),
    (21, "AWS support allowance", 0, 20.03, "Retains the supplied BOQ support allowance; confirm the selected AWS Support plan before ordering."),
]

monthly_total = round(sum(x[3] for x in items), 2)
upfront_total = round(sum(x[2] for x in items), 2)
annual_total = round(monthly_total * 12, 2)
presales_monthly = 220.36
presales_annual = round(presales_monthly * 12, 2)
delta_monthly = round(monthly_total - presales_monthly, 2)


def P(text, style="Cell"):
    return Paragraph(text, styles[style])


def footer(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(LINE)
    canvas.line(18 * mm, 14 * mm, 192 * mm, 14 * mm)
    canvas.setFont("Helvetica", 7)
    canvas.setFillColor(MUTED)
    canvas.drawString(18 * mm, 9 * mm, "ACME Global Hub | Budgetary estimate | USD | Middle East (Bahrain)")
    canvas.drawRightString(192 * mm, 9 * mm, f"Page {doc.page}")
    canvas.restoreState()


def item_table(rows):
    data = [[P("#", "HeaderCell"), P("SERVICE / BOM ITEM", "HeaderCell"), P("UPFRONT<br/>USD", "HeaderCell"), P("MONTHLY<br/>USD", "HeaderCell"), P("CONFIGURATION & COST BASIS", "HeaderCell")]]
    for n, name, upfront, monthly, basis in rows:
        data.append([
            P(str(n)), P(f"<b>{name}</b>"), P(f"{upfront:,.2f}"), P(f"{monthly:,.2f}"), P(basis, "CellSmall")
        ])
    t = Table(data, colWidths=[9*mm, 42*mm, 20*mm, 22*mm, 79*mm], repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,0), NAVY), ("TEXTCOLOR", (0,0), (-1,0), colors.white),
        ("FONTNAME", (0,0), (-1,0), "Helvetica-Bold"),
        ("VALIGN", (0,0), (-1,-1), "TOP"),
        ("ALIGN", (2,1), (3,-1), "RIGHT"),
        ("ALIGN", (0,0), (0,-1), "CENTER"),
        ("GRID", (0,0), (-1,-1), 0.45, LINE),
        ("ROWBACKGROUNDS", (0,1), (-1,-1), [colors.white, colors.HexColor("#F7F9FC")]),
        ("LEFTPADDING", (0,0), (-1,-1), 4), ("RIGHTPADDING", (0,0), (-1,-1), 4),
        ("TOPPADDING", (0,0), (-1,-1), 5), ("BOTTOMPADDING", (0,0), (-1,-1), 5),
    ]))
    return t


doc = SimpleDocTemplate(str(OUT), pagesize=A4, rightMargin=18*mm, leftMargin=18*mm, topMargin=16*mm, bottomMargin=20*mm, title="ACME AWS Standard Production RDS PostgreSQL BOM and BOQ")
story = []

# Invoice-style cover and bill metadata
meta = Table([
    [P("<b>ACME GLOBAL HUB</b>", "H2x"), P("BUDGETARY BILL", "Sub")],
    [P("AWS Standard Production", "BillTitle"), P("BOQ-ACME-RMM-STD-20260810", "Bodyx")],
    [P("ECS/Fargate + Amazon RDS for PostgreSQL", "Sub"), P("Issued: 10 Aug 2026<br/>Region: Middle East (Bahrain)<br/>Currency: USD", "Smallx")],
], colWidths=[118*mm, 54*mm])
meta.setStyle(TableStyle([
    ("BACKGROUND", (0,0), (-1,-1), PALE), ("BOX", (0,0), (-1,-1), 0.8, BLUE),
    ("VALIGN", (0,0), (-1,-1), "TOP"), ("ALIGN", (1,0), (1,-1), "RIGHT"),
    ("LEFTPADDING", (0,0), (-1,-1), 10), ("RIGHTPADDING", (0,0), (-1,-1), 10),
    ("TOPPADDING", (0,0), (-1,-1), 8), ("BOTTOMPADDING", (0,0), (-1,-1), 8),
]))
story += [meta, Spacer(1, 7*mm)]

summary = Table([
    [P("UPFRONT", "Smallx"), P("MONTHLY ESTIMATE", "Smallx"), P("ANNUAL ESTIMATE", "Smallx")],
    [P(f"${upfront_total:,.2f}", "Money"), P(f"${monthly_total:,.2f}", "Money"), P(f"${annual_total:,.2f}", "Money")]
], colWidths=[57.3*mm]*3)
summary.setStyle(TableStyle([
    ("BOX", (0,0), (-1,-1), 0.6, LINE), ("INNERGRID", (0,0), (-1,-1), 0.4, LINE),
    ("BACKGROUND", (0,0), (-1,0), colors.HexColor("#F7F9FC")),
    ("ALIGN", (0,0), (-1,-1), "RIGHT"), ("VALIGN", (0,0), (-1,-1), "MIDDLE"),
    ("LEFTPADDING", (0,0), (-1,-1), 8), ("RIGHTPADDING", (0,0), (-1,-1), 8),
    ("TOPPADDING", (0,0), (-1,-1), 7), ("BOTTOMPADDING", (0,0), (-1,-1), 7),
]))
story += [summary, Spacer(1, 6*mm), P("Bill of Quantities and Bill of Materials", "H1x"), item_table(items[:11]), PageBreak()]

story += [P("Bill of Quantities and Bill of Materials — continued", "H1x"), item_table(items[11:]), Spacer(1, 6*mm)]
totals = Table([
    [P("TOTAL UPFRONT", "Bodyx"), P(f"${upfront_total:,.2f}", "Money")],
    [P("TOTAL MONTHLY ESTIMATE", "Bodyx"), P(f"${monthly_total:,.2f}", "Money")],
    [P("TOTAL ANNUAL ESTIMATE", "Bodyx"), P(f"${annual_total:,.2f}", "Money")],
], colWidths=[105*mm, 67*mm])
totals.setStyle(TableStyle([
    ("BACKGROUND", (0,0), (-1,-1), PALE), ("BOX", (0,0), (-1,-1), 0.8, BLUE),
    ("INNERGRID", (0,0), (-1,-1), 0.4, LINE), ("ALIGN", (1,0), (1,-1), "RIGHT"),
    ("VALIGN", (0,0), (-1,-1), "MIDDLE"), ("LEFTPADDING", (0,0), (-1,-1), 9),
    ("RIGHTPADDING", (0,0), (-1,-1), 9), ("TOPPADDING", (0,0), (-1,-1), 7),
    ("BOTTOMPADDING", (0,0), (-1,-1), 7),
]))
story += [totals, Spacer(1, 4*mm), P("Commercial note", "H2x"), P("This is a budgetary AWS infrastructure estimate, not an AWS quotation. Taxes, implementation labour, migration, third-party licences, Microsoft 365 licensing, domain registration, and usage above the stated assumptions are excluded. Final pricing must be validated in AWS Pricing Calculator for me-south-1 before purchase.", "Bodyx"), PageBreak()]

story += [P("Why the pre-sales total is lower", "H1x")]
recon = Table([
    [P("RECONCILIATION", "HeaderCell"), P("MONTHLY USD", "HeaderCell"), P("EXPLANATION", "HeaderCell")],
    [P("Pre-sales workbook total"), P(f"${presales_monthly:,.2f}"), P("The supplied sheet totals 13 lines, including a separate WordPress EC2 instance, but omits several production controls needed by the RMM application.", "CellSmall")],
    [P("Remove unrelated WordPress EC2"), P("($36.80)"), P("The WordPress website instance is not part of this RMM production bill.", "CellSmall")],
    [P("Add omitted RMM production services"), P("$62.90"), P("CloudFront, Route 53, Secrets Manager, KMS, CloudWatch, identity allowance, security services, malware scanning, backup/restore testing, and durable event queues.", "CellSmall")],
    [P("Revised standard-production total"), P(f"${monthly_total:,.2f}"), P(f"Net difference versus the supplied pre-sales total: ${delta_monthly:,.2f}/month (${delta_monthly/presales_monthly*100:.1f}%).", "CellSmall")],
], colWidths=[55*mm, 30*mm, 87*mm])
recon.setStyle(TableStyle([
    ("BACKGROUND", (0,0), (-1,0), NAVY), ("TEXTCOLOR", (0,0), (-1,0), colors.white),
    ("FONTNAME", (0,0), (-1,0), "Helvetica-Bold"), ("GRID", (0,0), (-1,-1), 0.5, LINE),
    ("ROWBACKGROUNDS", (0,1), (-1,-1), [colors.white, colors.HexColor("#F7F9FC")]),
    ("VALIGN", (0,0), (-1,-1), "TOP"), ("ALIGN", (1,1), (1,-1), "RIGHT"),
    ("LEFTPADDING", (0,0), (-1,-1), 6), ("RIGHTPADDING", (0,0), (-1,-1), 6),
    ("TOPPADDING", (0,0), (-1,-1), 7), ("BOTTOMPADDING", (0,0), (-1,-1), 7),
]))
story += [recon, Spacer(1, 5*mm)]

story += [P("What made the pre-sales number smaller", "H2x")]
for text in [
    "It priced a lean, low-volume baseline: one Fargate task, one Single-AZ db.t3.small database, one NAT gateway and only 100 GB/month of data transfer.",
    "It did not budget production observability, secret storage and rotation, key management, identity, DNS/CDN, document malware scanning, durable queues, or the core AWS security services.",
    "It included WordPress EC2, which lowers neither RMM cost nor risk; that line belongs to the public website and was removed from this application bill.",
    "Its support and WAF figures are allowances. Both can vary with the selected AWS Support plan, request volume and number of enabled rules.",
]:
    story.append(P("• " + text, "Bodyx"))
    story.append(Spacer(1, 1.5*mm))

story += [Spacer(1, 3*mm), P("Standard-production assumptions", "H2x")]
assumptions = [
    "Single production environment; development and disaster-recovery environments are excluded.",
    "One Fargate task and Single-AZ RDS PostgreSQL match the supplied sizing; this is not a high-availability design.",
    "Low-to-moderate office usage, 100 GB object storage, 100 GB internet egress, and roughly 250 emails/day.",
    "No Aurora and no DynamoDB. All relational application data remains on Amazon RDS for PostgreSQL.",
    "No serverless alternative is included in this bill, as requested.",
]
for text in assumptions:
    story.append(P("• " + text, "Bodyx"))
    story.append(Spacer(1, 1.2*mm))

story += [Spacer(1, 3*mm), P("Pricing references", "H2x"), P("AWS Pricing Calculator: https://calculator.aws/ &nbsp;&nbsp;|&nbsp;&nbsp; RDS PostgreSQL: https://aws.amazon.com/rds/postgresql/pricing/ &nbsp;&nbsp;|&nbsp;&nbsp; Fargate: https://aws.amazon.com/fargate/pricing/ &nbsp;&nbsp;|&nbsp;&nbsp; WAF: https://aws.amazon.com/waf/pricing/", "Smallx")]

doc.build(story, onFirstPage=footer, onLaterPages=footer)
print(OUT)
print(f"monthly={monthly_total:.2f} annual={annual_total:.2f} delta={delta_monthly:.2f}")
