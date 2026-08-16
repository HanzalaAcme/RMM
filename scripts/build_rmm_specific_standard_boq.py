from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak

OUT = Path(r"C:\Users\Zain Abdul Hai\Documents\Recruitment model\output\pdf\ACME_RMM_Specific_AWS_Standard_Production_BOQ.pdf")
OUT.parent.mkdir(parents=True, exist_ok=True)
NAVY=colors.HexColor("#10254A"); BLUE=colors.HexColor("#1F63E9"); PALE=colors.HexColor("#EEF4FF")
LINE=colors.HexColor("#C9D6EA"); INK=colors.HexColor("#172033"); MUTED=colors.HexColor("#5E6D85"); GREEN=colors.HexColor("#16805B")
s=getSampleStyleSheet()
s.add(ParagraphStyle(name="TX",parent=s["Title"],fontName="Helvetica-Bold",fontSize=21,leading=24,textColor=NAVY))
s.add(ParagraphStyle(name="H1X",parent=s["Heading1"],fontName="Helvetica-Bold",fontSize=15,leading=18,textColor=NAVY,spaceBefore=4,spaceAfter=8))
s.add(ParagraphStyle(name="H2X",parent=s["Heading2"],fontName="Helvetica-Bold",fontSize=11,leading=14,textColor=NAVY,spaceBefore=6,spaceAfter=5))
s.add(ParagraphStyle(name="BX",parent=s["BodyText"],fontSize=8.4,leading=11.5,textColor=INK))
s.add(ParagraphStyle(name="SX",parent=s["BodyText"],fontSize=7.1,leading=9.3,textColor=MUTED))
s.add(ParagraphStyle(name="CX",parent=s["BodyText"],fontSize=6.9,leading=8.8,textColor=INK))
s.add(ParagraphStyle(name="CSX",parent=s["BodyText"],fontSize=6.35,leading=8,textColor=MUTED))
s.add(ParagraphStyle(name="HX",parent=s["BodyText"],fontName="Helvetica-Bold",fontSize=6.8,leading=8.5,textColor=colors.white))
s.add(ParagraphStyle(name="MX",parent=s["BodyText"],fontName="Helvetica-Bold",fontSize=18,leading=20,textColor=GREEN))
def P(x,style="CX"): return Paragraph(x,s[style])

items=[
(1,"ECS on AWS Fargate",95.00,"2 production tasks across 2 AZs; each approximately 0.5 vCPU/1 GB, Linux/ARM where compatible, 730 hours. Supports rolling deployment and one-task failure without taking RMM offline."),
(2,"Amazon RDS for PostgreSQL",180.00,"Multi-AZ db.t4g.medium-class budget, 100 GB gp3, automated backups and normal I/O allowance. Sized for transactional workflows, search, audit, authentication and reporting. No Aurora."),
(3,"Application Load Balancer",25.00,"1 public HTTPS ALB, health checks and baseline LCU usage routing traffic to both Fargate tasks."),
(4,"VPC, NAT and network processing",83.00,"Public/private subnets across 2 AZs, 2 NAT gateways for AZ-resilient outbound access plus a small processed-data allowance. VPC, subnets, routes and security groups themselves have no hourly charge."),
(5,"Amazon ECR",1.00,"Approximately 10 GB of retained container images with lifecycle cleanup."),
(6,"Amazon S3 document storage",6.00,"250 GB encrypted storage for CVs, job descriptions, contracts, consent evidence, exports and quarantine objects, including a request allowance."),
(7,"CloudFront and internet delivery",15.00,"Static frontend delivery, authorised document downloads and approximately 100 GB/month internet egress."),
(8,"AWS WAF",18.00,"1 production Web ACL, approximately 8 managed/custom rules and low-to-moderate request volume."),
(9,"Route 53 and ACM",0.50,"1 hosted zone and low-volume DNS. Public ACM certificates are $0 when used with supported AWS services; domain registration excluded."),
(10,"Amazon SES",3.00,"Approximately 15,000 transactional emails/month for registration, approvals, password recovery, interviews, offers and notifications."),
(11,"SQS, SNS and EventBridge",5.00,"Workflow queues and dead-letter queues for email, document processing and notifications; scheduled reminders and event fan-out."),
(12,"Secrets Manager",5.00,"Database, SMTP, AI-provider and external integration secrets with rotation/API-call allowance."),
(13,"AWS KMS",3.00,"Customer-managed keys and cryptographic requests for RDS, S3, secrets, logs and backup encryption."),
(14,"CloudWatch and X-Ray",30.00,"Application/API logs, dashboards, alarms, metrics, tracing and approximately 30-day operational retention."),
(15,"CloudTrail and AWS Config",15.00,"Management-event audit trail, configuration recording and baseline compliance evaluation."),
(16,"GuardDuty, Security Hub and Inspector",35.00,"Threat detection, security-posture aggregation and container/dependency scanning allowance."),
(17,"AWS Backup and restore testing",15.00,"Retention allowance for RDS/S3 recovery plus periodic restore-test storage and operations."),
(18,"Identity service allowance",5.00,"Cognito/client identity or Microsoft Entra ID federation integration allowance. Microsoft 365 licences are excluded."),
(19,"Amazon Bedrock",30.00,"Approximately 10,000 monthly AI actions for CV summaries, match explanations, recruiter assistance and operational briefs using an economical on-demand text model. Actual tokens and model determine cost."),
(20,"Amazon Textract",5.00,"Approximately 3,000 CV pages/month using Detect Document Text OCR. Structured Forms/Tables analysis is not required for ordinary CV text extraction and would cost more."),
(21,"Amazon Comprehend",10.00,"Allowance for entity/language/key-phrase analysis where deterministic extraction is insufficient. Can be disabled if Bedrock handles the same use case."),
(22,"Amazon Transcribe",12.00,"Approximately 500 minutes/month of screening/interview transcription. Telephony provider charges are excluded."),
(23,"Document malware scanning",20.00,"Event-driven scanning and quarantine workflow for uploaded CVs and client documents, including compute/signature allowance."),
(24,"AWS Support",100.00,"Budget placeholder for a production support plan. Final amount must follow the chosen AWS support tier and monthly AWS spend."),
(25,"Miscellaneous requests/data",10.00,"Small allowance for S3 requests, log export, cross-service data processing and minor usage variance not material enough for separate lines."),
]
monthly=round(sum(x[2] for x in items),2); annual=round(monthly*12,2)
ai_item_numbers={19,20,21,22}
ai_items=[x for x in items if x[0] in ai_item_numbers]
ai_monthly=round(sum(x[2] for x in ai_items),2); ai_annual=round(ai_monthly*12,2)
non_ai_monthly=round(monthly-ai_monthly,2)

def footer(c,d):
 c.saveState(); c.setStrokeColor(LINE); c.line(18*mm,14*mm,192*mm,14*mm); c.setFont("Helvetica",7); c.setFillColor(MUTED)
 c.drawString(18*mm,9*mm,"ACME Global Hub | RMM-specific production estimate | USD | Middle East (Bahrain)"); c.drawRightString(192*mm,9*mm,f"Page {d.page}"); c.restoreState()

def boq(rows):
 data=[[P("#","HX"),P("RMM SERVICE / BOM ITEM","HX"),P("MONTHLY USD","HX"),P("RMM-SPECIFIC CONFIGURATION AND CALCULATION BASIS","HX")]]
 for n,name,cost,basis in rows: data.append([P(str(n)),P("<b>"+name+"</b>"),P(f"{cost:,.2f}"),P(basis,"CSX")])
 t=Table(data,colWidths=[9*mm,47*mm,24*mm,92*mm],repeatRows=1)
 t.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),NAVY),("GRID",(0,0),(-1,-1),.45,LINE),("VALIGN",(0,0),(-1,-1),"TOP"),("ALIGN",(2,1),(2,-1),"RIGHT"),("ALIGN",(0,0),(0,-1),"CENTER"),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F7F9FC")]),("LEFTPADDING",(0,0),(-1,-1),4),("RIGHTPADDING",(0,0),(-1,-1),4),("TOPPADDING",(0,0),(-1,-1),5),("BOTTOMPADDING",(0,0),(-1,-1),5)])); return t

doc=SimpleDocTemplate(str(OUT),pagesize=A4,leftMargin=18*mm,rightMargin=18*mm,topMargin=15*mm,bottomMargin=20*mm,title="ACME RMM Specific AWS Standard Production BOQ")
story=[]
head=Table([[P("<b>ACME GLOBAL HUB</b>","H2X"),P("BUDGETARY BILL","SX")],[P("RMM-Specific AWS Production","TX"),P("BOQ-ACME-RMM-20260810","BX")],[P("Standard production — not website infrastructure","SX"),P("Region: Middle East (Bahrain)<br/>Currency: USD<br/>Pricing: On-Demand budget","SX")]],colWidths=[118*mm,54*mm])
head.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),PALE),("BOX",(0,0),(-1,-1),.8,BLUE),("VALIGN",(0,0),(-1,-1),"TOP"),("ALIGN",(1,0),(1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),10),("RIGHTPADDING",(0,0),(-1,-1),10),("TOPPADDING",(0,0),(-1,-1),8),("BOTTOMPADDING",(0,0),(-1,-1),8)]))
story += [head,Spacer(1,6*mm)]
summary=Table([[P("FULL RMM / MONTH","SX"),P("AI-ONLY / MONTH","SX"),P("FULL RMM / YEAR","SX")],[P(f"${monthly:,.2f}","MX"),P(f"${ai_monthly:,.2f}","MX"),P(f"${annual:,.2f}","MX")]],colWidths=[57.3*mm]*3)
summary.setStyle(TableStyle([("BOX",(0,0),(-1,-1),.6,LINE),("INNERGRID",(0,0),(-1,-1),.4,LINE),("BACKGROUND",(0,0),(-1,0),colors.HexColor("#F7F9FC")),("ALIGN",(0,0),(-1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),8),("RIGHTPADDING",(0,0),(-1,-1),8),("TOPPADDING",(0,0),(-1,-1),7),("BOTTOMPADDING",(0,0),(-1,-1),7)]))
story += [summary,Spacer(1,5*mm),P("Section 1 — Full RMM production bill, including AI","H1X"),P("This estimate is sized for the Recruitment Management Module itself—not copied from the ACME website worksheet. It covers the employee and client portals, four staff-role workflows, Super Admin maintenance access, PostgreSQL transactional data, CV and contract documents, email and scheduled workflows, production monitoring and security, backup/restore capability, and the AWS AI adapters used for document extraction, matching, summarisation and transcription.","BX"),Spacer(1,4*mm),P("Complete Bill of Quantities and Materials","H1X"),boq(items[:11]),PageBreak()]
story += [P("Section 1 — Complete bill continued","H1X"),boq(items[11:21]),PageBreak(),P("Section 1 — Complete bill: AI and operations","H1X"),boq(items[21:]),Spacer(1,6*mm)]
tot=Table([[P("TOTAL UPFRONT","BX"),P("$0.00","MX")],[P("TOTAL MONTHLY ESTIMATE","BX"),P(f"${monthly:,.2f}","MX")],[P("TOTAL ANNUAL ESTIMATE","BX"),P(f"${annual:,.2f}","MX")]],colWidths=[105*mm,67*mm])
tot.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),PALE),("BOX",(0,0),(-1,-1),.8,BLUE),("INNERGRID",(0,0),(-1,-1),.4,LINE),("ALIGN",(1,0),(1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),9),("RIGHTPADDING",(0,0),(-1,-1),9),("TOPPADDING",(0,0),(-1,-1),7),("BOTTOMPADDING",(0,0),(-1,-1),7)]))
story += [tot,Spacer(1,5*mm),P("Why this is higher than the earlier $220.36 estimate","H2X"),P("The website worksheet assumed one small Fargate task, Single-AZ PostgreSQL, one NAT gateway, only 100 GB of storage and a small set of perimeter services. It also contained an unrelated WordPress EC2 line. The RMM-specific bill uses two application tasks, Multi-AZ PostgreSQL, two-AZ private networking, larger document storage, authentication and messaging, operational monitoring, audit/compliance controls, malware scanning, backups and the AI workload. Those are the main reasons the RMM estimate is approximately $726.50/month rather than the website-style $220.36/month.","BX"),PageBreak()]

story += [P("Section 2 — AI-only BOM and cost","H1X"),P("This section isolates only the AWS AI services represented by the RMM integration layer. It is already included within the complete $726.50 monthly production total in Section 1; do not add it a second time.","BX"),Spacer(1,4*mm),boq(ai_items),Spacer(1,6*mm)]
ai_tot=Table([[P("NON-AI RMM INFRASTRUCTURE / MONTH","BX"),P(f"${non_ai_monthly:,.2f}","MX")],[P("AI-ONLY SUBTOTAL / MONTH","BX"),P(f"${ai_monthly:,.2f}","MX")],[P("AI-ONLY SUBTOTAL / YEAR","BX"),P(f"${ai_annual:,.2f}","MX")],[P("FULL RMM INCLUDING AI / MONTH","BX"),P(f"${monthly:,.2f}","MX")]],colWidths=[105*mm,67*mm])
ai_tot.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),PALE),("BOX",(0,0),(-1,-1),.8,BLUE),("INNERGRID",(0,0),(-1,-1),.4,LINE),("ALIGN",(1,0),(1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),9),("RIGHTPADDING",(0,0),(-1,-1),9),("TOPPADDING",(0,0),(-1,-1),7),("BOTTOMPADDING",(0,0),(-1,-1),7)]))
story += [ai_tot,Spacer(1,5*mm),P("AI calculation assumptions","H2X"),P("Bedrock: approximately 10,000 on-demand text-model actions for summaries, match explanations and operating briefs. Textract: approximately 3,000 CV pages using plain OCR, not the higher-priced Forms/Tables features. Comprehend: limited entity, language and key-phrase analysis. Transcribe: approximately 500 recorded screening/interview minutes. These are usage-based services, so model choice, tokens, pages and audio minutes directly change the subtotal.","BX"),PageBreak()]

story += [P("RMM workload and sizing assumptions","H1X")]
ass=[
"Approximately 100 internal/client users, with normal office-hour traffic and occasional workflow bursts.",
"Up to 10,000 active/historical candidate records and approximately 1,000 new CVs per month at three pages each.",
"Approximately 15,000 transactional emails, 10,000 Bedrock-assisted actions and 500 transcription minutes per month.",
"One production environment. Development, staging, training and disaster-recovery environments are excluded.",
"Two Fargate tasks and Multi-AZ RDS are chosen because a single task and Single-AZ database do not provide suitable production continuity.",
"PostgreSQL is the only application database. Aurora and DynamoDB are not included.",
"Bedrock uses on-demand inference; no provisioned model throughput and no SageMaker endpoint are required for the current RMM adapters.",
"AI remains advisory: recruiter override, protected-attribute exclusion and no automatic rejection must remain enforced.",
]
for x in ass: story += [P("• "+x,"BX"),Spacer(1,1.3*mm)]
story += [Spacer(1,3*mm),P("What is intentionally excluded","H2X")]
for x in ["WordPress or the ACME public website.","Aurora, DynamoDB, EKS, EC2 application servers and SageMaker model hosting.","Microsoft 365 licences, Twilio/telephony charges, DocuSign charges and other third-party subscriptions.","Migration labour, infrastructure-as-code implementation, penetration testing, user training and taxes.","A second AWS region for disaster recovery and separate non-production environments."]:
 story += [P("• "+x,"BX"),Spacer(1,1.2*mm)]
story += [Spacer(1,3*mm),P("Important pricing note","H2X"),P("These are engineering budget allowances based on the RMM workload assumptions, not an AWS quotation. Bahrain service prices, AI model availability, tokens, document pages, log volume, security events and support-plan rules must be validated in AWS Pricing Calculator and with the AWS account team before purchase. Reserved commitments can be considered only after actual production utilisation is measured.","BX"),Spacer(1,3*mm),P("Official pricing references","H2X"),P("AWS Pricing Calculator: https://calculator.aws/ | Fargate: https://aws.amazon.com/fargate/pricing/ | RDS PostgreSQL: https://aws.amazon.com/rds/postgresql/pricing/ | Bedrock: https://aws.amazon.com/bedrock/pricing/ | Textract: https://aws.amazon.com/textract/pricing/", "SX")]
doc.build(story,onFirstPage=footer,onLaterPages=footer)
print(OUT); print(f"monthly={monthly:.2f} annual={annual:.2f}")
