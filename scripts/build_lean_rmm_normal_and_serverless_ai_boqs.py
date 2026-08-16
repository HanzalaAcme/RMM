from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak

OUT_DIR=Path(r"C:\Users\Zain Abdul Hai\Documents\Recruitment model\output\pdf"); OUT_DIR.mkdir(parents=True,exist_ok=True)
NAVY=colors.HexColor("#10254A"); BLUE=colors.HexColor("#1F63E9"); PALE=colors.HexColor("#EEF4FF"); LINE=colors.HexColor("#C9D6EA"); INK=colors.HexColor("#172033"); MUTED=colors.HexColor("#5E6D85"); GREEN=colors.HexColor("#16805B")
s=getSampleStyleSheet()
s.add(ParagraphStyle(name="TX",parent=s["Title"],fontName="Helvetica-Bold",fontSize=20,leading=23,textColor=NAVY))
s.add(ParagraphStyle(name="H1X",parent=s["Heading1"],fontName="Helvetica-Bold",fontSize=15,leading=18,textColor=NAVY,spaceBefore=4,spaceAfter=8))
s.add(ParagraphStyle(name="H2X",parent=s["Heading2"],fontName="Helvetica-Bold",fontSize=11,leading=14,textColor=NAVY,spaceBefore=5,spaceAfter=5))
s.add(ParagraphStyle(name="BX",parent=s["BodyText"],fontSize=8.3,leading=11.2,textColor=INK))
s.add(ParagraphStyle(name="SX",parent=s["BodyText"],fontSize=7,leading=9.2,textColor=MUTED))
s.add(ParagraphStyle(name="CX",parent=s["BodyText"],fontSize=6.8,leading=8.6,textColor=INK))
s.add(ParagraphStyle(name="CS",parent=s["BodyText"],fontSize=6.25,leading=7.9,textColor=MUTED))
s.add(ParagraphStyle(name="HX",parent=s["BodyText"],fontName="Helvetica-Bold",fontSize=6.7,leading=8.3,textColor=colors.white))
s.add(ParagraphStyle(name="MX",parent=s["BodyText"],fontName="Helvetica-Bold",fontSize=17,leading=19,textColor=GREEN))
def P(x,style="CX"): return Paragraph(x,s[style])

shared=[
("AWS WAF",20.00,"RMM API and portal Web ACLs with a baseline managed/custom rule allowance."),
("Amazon S3",2.30,"100 GB encrypted RMM storage for CVs, job descriptions, consent evidence and supporting documents."),
("Amazon SES",1.14,"Approximately 250 RMM transactional emails/day for access, approvals, interviews and offers."),
("SQS, SNS and EventBridge",3.00,"RMM workflow queues, dead-letter handling, notifications and scheduled reminders."),
("CloudFront",3.00,"Low-volume delivery of the RMM frontend and authorised static assets."),
("Route 53",0.90,"One hosted zone and low-volume RMM DNS traffic; domain registration excluded."),
("AWS Certificate Manager",0.00,"Public TLS certificates on supported AWS endpoints."),
("Secrets Manager",4.00,"PostgreSQL, email, AI and external-integration secrets plus calls/rotation allowance."),
("AWS KMS",2.00,"Encryption keys and low-volume cryptographic requests for RMM data."),
("CloudWatch",12.00,"RMM application logs, metrics, alarms and short operational retention."),
("Identity allowance",5.00,"Client identity or Microsoft 365 federation integration allowance; licences excluded."),
("Security services",20.00,"GuardDuty, Security Hub and Inspector baseline allowance."),
("Document malware scanning",10.00,"Event-driven quarantine and scanning for CVs and client documents."),
("Backup and restore",5.00,"Additional RDS/S3 retention and periodic restore-test allowance."),
("Internet data transfer",9.00,"Approximately 100 GB/month of RMM internet egress."),
("AWS support allowance",20.03,"Lean support allowance retained for this low-cost rollout; confirm the actual plan."),
]

normal_unique=[
("ECS on AWS Fargate",35.55,"One continuously running lean RMM API task, Linux/x86, 2 GB memory and 20 GB ephemeral storage."),
("Amazon RDS for PostgreSQL",34.82,"Single-AZ db.t3.small-class PostgreSQL with 50 GB storage. No Aurora and no DynamoDB."),
("Amazon ECR",5.00,"Container image repository and retention allowance for the RMM API."),
("Application Load Balancer",18.63,"One HTTPS ALB routing RMM API traffic to the Fargate task."),
("NAT Gateway",35.09,"One gateway for private RMM API outbound access; data-processing variance excluded."),
]
serverless_unique=[
("API Gateway HTTP API",1.20,"Approximately one million monthly RMM API requests using the lower-cost HTTP API."),
("AWS Lambda",2.73,"Approximately three million invocations, 1.5 GB and 120 ms average duration, following the published AWS example."),
("Amazon RDS for PostgreSQL",34.82,"Single-AZ db.t3.small-class PostgreSQL with 50 GB storage. No Aurora and no DynamoDB."),
("Amazon RDS Proxy",21.90,"Connection pooling for Lambda against the small PostgreSQL instance; assumed 2 vCPU x 730 hours x $0.015."),
("NAT Gateway",35.09,"One gateway for private Lambda outbound access to RMM external providers."),
]
ai=[
("Amazon Bedrock",30.00,"Approximately 10,000 monthly RMM actions for CV summaries, match explanations, recruiter assistance and operating briefs using an economical on-demand text model."),
("Amazon Textract",5.00,"Approximately 3,000 CV pages/month using Detect Document Text OCR; Forms/Tables analysis is excluded."),
("Amazon Comprehend",10.00,"Limited entity, language and key-phrase extraction. Can be disabled if Bedrock covers the same workflow."),
("Amazon Transcribe",12.00,"Approximately 500 screening/interview audio minutes/month; telephony charges excluded."),
]

def footer(c,d):
 c.saveState(); c.setStrokeColor(LINE); c.line(18*mm,14*mm,192*mm,14*mm); c.setFont("Helvetica",7); c.setFillColor(MUTED)
 c.drawString(18*mm,9*mm,"ACME Global Hub | Lean RMM production estimate | USD | Middle East (Bahrain)"); c.drawRightString(192*mm,9*mm,f"Page {d.page}"); c.restoreState()

def table(rows,start=1):
 data=[[P("#","HX"),P("RMM SERVICE / BOM ITEM","HX"),P("MONTHLY USD","HX"),P("RMM-SPECIFIC COST BASIS","HX")]]
 for i,(name,cost,basis) in enumerate(rows,start): data.append([P(str(i)),P("<b>"+name+"</b>"),P(f"{cost:,.2f}"),P(basis,"CS")])
 t=Table(data,colWidths=[9*mm,48*mm,24*mm,91*mm],repeatRows=1)
 t.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),NAVY),("GRID",(0,0),(-1,-1),.45,LINE),("VALIGN",(0,0),(-1,-1),"TOP"),("ALIGN",(2,1),(2,-1),"RIGHT"),("ALIGN",(0,0),(0,-1),"CENTER"),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F7F9FC")]),("LEFTPADDING",(0,0),(-1,-1),4),("RIGHTPADDING",(0,0),(-1,-1),4),("TOPPADDING",(0,0),(-1,-1),5),("BOTTOMPADDING",(0,0),(-1,-1),5)])); return t

def totals(rows): return round(sum(x[1] for x in rows),2)

def build(filename,title,subtitle,unique,base_expected,architecture_text,limitations):
 core=unique+shared; core_total=totals(core)
 assert abs(core_total-base_expected)<0.01,(core_total,base_expected)
 ai_total=totals(ai); full=round(core_total+ai_total,2); annual=round(full*12,2)
 doc=SimpleDocTemplate(str(OUT_DIR/filename),pagesize=A4,leftMargin=18*mm,rightMargin=18*mm,topMargin=15*mm,bottomMargin=20*mm,title=title)
 story=[]
 head=Table([[P("<b>ACME GLOBAL HUB</b>","H2X"),P("RMM BUDGETARY BILL","SX")],[P(title,"TX"),P("Region: Middle East (Bahrain)<br/>Currency: USD","SX")],[P(subtitle,"SX"),P("Lean rollout / On-Demand budget","SX")]],colWidths=[118*mm,54*mm])
 head.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),PALE),("BOX",(0,0),(-1,-1),.8,BLUE),("VALIGN",(0,0),(-1,-1),"TOP"),("ALIGN",(1,0),(1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),10),("RIGHTPADDING",(0,0),(-1,-1),10),("TOPPADDING",(0,0),(-1,-1),8),("BOTTOMPADDING",(0,0),(-1,-1),8)]))
 summary=Table([[P("CORE RMM / MONTH","SX"),P("AI-ONLY / MONTH","SX"),P("FULL RMM / MONTH","SX")],[P(f"${core_total:,.2f}","MX"),P(f"${ai_total:,.2f}","MX"),P(f"${full:,.2f}","MX")]],colWidths=[57.3*mm]*3)
 summary.setStyle(TableStyle([("BOX",(0,0),(-1,-1),.6,LINE),("INNERGRID",(0,0),(-1,-1),.4,LINE),("BACKGROUND",(0,0),(-1,0),colors.HexColor("#F7F9FC")),("ALIGN",(0,0),(-1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),8),("RIGHTPADDING",(0,0),(-1,-1),8),("TOPPADDING",(0,0),(-1,-1),7),("BOTTOMPADDING",(0,0),(-1,-1),7)]))
 story += [head,Spacer(1,6*mm),summary,Spacer(1,5*mm),P("RMM sizing basis","H1X"),P(architecture_text,"BX"),Spacer(1,4*mm),P("Section 1 — Full RMM BOM including AI","H1X"),table(core[:11]),PageBreak(),P("Section 1 — Full RMM BOM continued","H1X"),table(core[11:]+ai,12),Spacer(1,5*mm)]
 totalbox=Table([[P("CORE RMM INFRASTRUCTURE / MONTH","BX"),P(f"${core_total:,.2f}","MX")],[P("AI SERVICES / MONTH","BX"),P(f"${ai_total:,.2f}","MX")],[P("FULL RMM INCLUDING AI / MONTH","BX"),P(f"${full:,.2f}","MX")],[P("FULL RMM INCLUDING AI / YEAR","BX"),P(f"${annual:,.2f}","MX")]],colWidths=[105*mm,67*mm])
 totalbox.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),PALE),("BOX",(0,0),(-1,-1),.8,BLUE),("INNERGRID",(0,0),(-1,-1),.4,LINE),("ALIGN",(1,0),(1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),9),("RIGHTPADDING",(0,0),(-1,-1),9),("TOPPADDING",(0,0),(-1,-1),7),("BOTTOMPADDING",(0,0),(-1,-1),7)]))
 story += [totalbox,PageBreak(),P("Section 2 — AI-only BOM","H1X"),P("These AI charges are already included in the full RMM total. This section isolates them for review; do not add them twice.","BX"),Spacer(1,4*mm),table(ai),Spacer(1,5*mm)]
 aibox=Table([[P("AI-ONLY / MONTH","BX"),P(f"${ai_total:,.2f}","MX")],[P("AI-ONLY / YEAR","BX"),P(f"${ai_total*12:,.2f}","MX")]],colWidths=[105*mm,67*mm])
 aibox.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),PALE),("BOX",(0,0),(-1,-1),.8,BLUE),("INNERGRID",(0,0),(-1,-1),.4,LINE),("ALIGN",(1,0),(1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),9),("RIGHTPADDING",(0,0),(-1,-1),9),("TOPPADDING",(0,0),(-1,-1),7),("BOTTOMPADDING",(0,0),(-1,-1),7)]))
 story += [aibox,Spacer(1,5*mm),P("Operational limitation","H2X"),P(limitations,"BX"),P("Assumptions and exclusions","H2X"),P("Approximately 100 users, 1,000 CVs/3,000 pages per month, 10,000 Bedrock actions, 500 transcription minutes, 100 GB documents and 100 GB monthly egress. One production environment only. No Aurora, DynamoDB, WordPress, SageMaker endpoint, Microsoft licensing, telephony, third-party subscriptions, migration labour, taxes, staging or disaster-recovery region.","BX"),Spacer(1,3*mm),P("Pricing must be validated for me-south-1 in AWS Pricing Calculator before purchase. AI model, token, page, audio, log and network usage are variable.","SX")]
 doc.build(story,onFirstPage=footer,onLaterPages=footer)
 print(f"{OUT_DIR/filename}|core={core_total:.2f}|ai={ai_total:.2f}|full={full:.2f}")

build("ACME_RMM_Lean_Normal_Production_With_AI_BOQ.pdf","Lean Normal RMM + AI","ECS/Fargate + RDS PostgreSQL",normal_unique,246.46,"It preserves the current container-style Node.js API, uses one continuously running Fargate task and one Single-AZ RDS PostgreSQL instance, and includes the RMM portal, workflow, document, security and AI services.","All normal RMM functions and AI workflows can operate, but one Fargate task and Single-AZ PostgreSQL create downtime risk during task, database or Availability Zone failure. This is suitable for a controlled rollout or cost-sensitive pilot, not high availability.")
build("ACME_RMM_Lean_Serverless_Production_With_AI_BOQ.pdf","Lean Serverless RMM + AI","API Gateway + Lambda + RDS PostgreSQL",serverless_unique,213.11,"It replaces the continuously running application container and load balancer with API Gateway HTTP API and Lambda while retaining RDS PostgreSQL. RDS Proxy is included to protect PostgreSQL from Lambda connection bursts.","All normal RMM functions and AI workflows can operate after the backend is refactored for stateless Lambda execution. Single-AZ PostgreSQL remains a failure point, and cold starts, timeouts, queue design and database concurrency require load testing.")
