from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak

OUT = Path(r"C:\Users\Zain Abdul Hai\Documents\Recruitment model\output\pdf\ACME_AWS_Low_Cost_Serverless_RDS_PostgreSQL_BOQ.pdf")
OUT.parent.mkdir(parents=True, exist_ok=True)

NAVY = colors.HexColor("#10254A"); BLUE = colors.HexColor("#1F63E9")
PALE = colors.HexColor("#EEF4FF"); LINE = colors.HexColor("#C9D6EA")
INK = colors.HexColor("#172033"); MUTED = colors.HexColor("#5E6D85"); GREEN = colors.HexColor("#16805B")

s = getSampleStyleSheet()
s.add(ParagraphStyle(name="TitleX", parent=s["Title"], fontName="Helvetica-Bold", fontSize=21, leading=24, textColor=NAVY, spaceAfter=3))
s.add(ParagraphStyle(name="H1X", parent=s["Heading1"], fontName="Helvetica-Bold", fontSize=15, leading=18, textColor=NAVY, spaceBefore=4, spaceAfter=8))
s.add(ParagraphStyle(name="H2X", parent=s["Heading2"], fontName="Helvetica-Bold", fontSize=11, leading=14, textColor=NAVY, spaceBefore=6, spaceAfter=5))
s.add(ParagraphStyle(name="BodyX", parent=s["BodyText"], fontSize=8.5, leading=12, textColor=INK))
s.add(ParagraphStyle(name="SmallX", parent=s["BodyText"], fontSize=7.2, leading=9.5, textColor=MUTED))
s.add(ParagraphStyle(name="CellX", parent=s["BodyText"], fontSize=7.0, leading=9.0, textColor=INK))
s.add(ParagraphStyle(name="CellSmallX", parent=s["BodyText"], fontSize=6.5, leading=8.2, textColor=MUTED))
s.add(ParagraphStyle(name="HeadX", parent=s["BodyText"], fontName="Helvetica-Bold", fontSize=6.9, leading=8.8, textColor=colors.white))
s.add(ParagraphStyle(name="MoneyX", parent=s["Normal"], fontName="Helvetica-Bold", fontSize=18, leading=20, textColor=GREEN, alignment=TA_RIGHT))

def P(x, style="CellX"): return Paragraph(x, s[style])

items = [
 (1,"Amazon API Gateway — HTTP API",0,1.20,"1 million HTTP API requests/month at an approximate $1.00 per million, plus a small Bahrain-region allowance. HTTP API is selected instead of the more expensive REST API."),
 (2,"AWS Lambda",0,2.73,"3 million invocations/month, 1.5 GB memory, 120 ms average duration. AWS public example calculation: 540,000 GB-seconds less 400,000 free-tier GB-seconds, plus 2 million billable requests after the free tier."),
 (3,"Amazon RDS for PostgreSQL",0,34.82,"db.t3.small, 2 vCPU / 2 GB, 50 GB storage, Single-AZ, On-Demand. The existing PostgreSQL model remains compatible. No Aurora and no DynamoDB."),
 (4,"Amazon RDS Proxy",0,21.90,"2 database vCPUs x 730 hours x assumed $0.015/vCPU-hour. Proxy pools Lambda connections and prevents invocation bursts from exhausting PostgreSQL connections. Validate the exact me-south-1 rate."),
 (5,"NAT Gateway",0,35.09,"1 NAT gateway for private Lambda outbound access to external providers. This is the largest fixed networking cost; data-processing charges may add to this amount."),
 (6,"AWS WAF",0,20.00,"2 Web ACLs and 5 rules per ACL, consistent with the supplied pre-sales allowance. Request-based charges vary."),
 (7,"Amazon S3",0,2.30,"100 GB for CVs, job descriptions and supporting documents, with a small request allowance."),
 (8,"Amazon SES",0,1.14,"Approximately 250 transactional emails/day. Large attachments and high data transfer are excluded."),
 (9,"SQS, SNS and EventBridge",0,3.00,"Durable asynchronous jobs, dead-letter queues, notifications and schedules. This prevents long-running work from blocking API requests."),
 (10,"Amazon CloudFront",0,3.00,"Low-volume CDN allowance for the static frontend and public assets."),
 (11,"Amazon Route 53",0,0.90,"One hosted zone and low-volume DNS queries. Domain registration is excluded."),
 (12,"AWS Certificate Manager",0,0.00,"Public ACM certificates attached to supported AWS endpoints; no recurring certificate fee."),
 (13,"AWS Secrets Manager",0,4.00,"Database and integration credentials, secret retrieval calls and rotation allowance."),
 (14,"AWS KMS",0,2.00,"Customer-managed encryption keys and low-volume cryptographic requests."),
 (15,"Amazon CloudWatch",0,12.00,"Lambda/API logs, metrics, alarms, dashboards and short production retention."),
 (16,"Identity allowance",0,5.00,"Cognito or Microsoft 365 federation integration allowance. Microsoft licensing itself is excluded."),
 (17,"AWS security services",0,20.00,"GuardDuty, Security Hub and Inspector baseline allowance. Usage and finding volume may change the cost."),
 (18,"Document malware scanning",0,10.00,"Quarantine and serverless scanning allowance for uploaded CVs and supporting files."),
 (19,"Backup and restore allowance",0,5.00,"RDS/S3 retention beyond included baselines and periodic restore testing."),
 (20,"Internet data transfer out",0,9.00,"100 GB/month, following the supplied pre-sales assumption."),
 (21,"AWS support allowance",0,20.03,"Retains the supplied workbook allowance. Confirm the chosen AWS Support plan before procurement."),
]
monthly=round(sum(x[3] for x in items),2); annual=round(monthly*12,2)
standard=246.46; saving=round(standard-monthly,2); saving_pct=round(saving/standard*100,1)

def footer(canvas, doc):
 canvas.saveState(); canvas.setStrokeColor(LINE); canvas.line(18*mm,14*mm,192*mm,14*mm)
 canvas.setFont("Helvetica",7); canvas.setFillColor(MUTED)
 canvas.drawString(18*mm,9*mm,"ACME Global Hub | Budgetary estimate | USD | Middle East (Bahrain)")
 canvas.drawRightString(192*mm,9*mm,f"Page {doc.page}"); canvas.restoreState()

def boq(rows):
 data=[[P("#","HeadX"),P("SERVICE / BOM ITEM","HeadX"),P("UPFRONT<br/>USD","HeadX"),P("MONTHLY<br/>USD","HeadX"),P("CONFIGURATION AND CALCULATION","HeadX")]]
 for n,name,u,m,basis in rows:
  data.append([P(str(n)),P("<b>"+name+"</b>"),P(f"{u:,.2f}"),P(f"{m:,.2f}"),P(basis,"CellSmallX")])
 t=Table(data,colWidths=[9*mm,42*mm,20*mm,22*mm,79*mm],repeatRows=1)
 t.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),NAVY),("GRID",(0,0),(-1,-1),.45,LINE),("VALIGN",(0,0),(-1,-1),"TOP"),("ALIGN",(2,1),(3,-1),"RIGHT"),("ALIGN",(0,0),(0,-1),"CENTER"),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F7F9FC")]),("LEFTPADDING",(0,0),(-1,-1),4),("RIGHTPADDING",(0,0),(-1,-1),4),("TOPPADDING",(0,0),(-1,-1),5),("BOTTOMPADDING",(0,0),(-1,-1),5)]))
 return t

doc=SimpleDocTemplate(str(OUT),pagesize=A4,rightMargin=18*mm,leftMargin=18*mm,topMargin=16*mm,bottomMargin=20*mm,title="ACME Low-Cost Serverless RDS PostgreSQL BOM and BOQ")
story=[]
meta=Table([[P("<b>ACME GLOBAL HUB</b>","H2X"),P("BUDGETARY BILL","SmallX")],[P("Low-Cost Serverless Production","TitleX"),P("BOQ-ACME-RMM-SLS-20260810","BodyX")],[P("API Gateway + Lambda + RDS for PostgreSQL","SmallX"),P("Issued: 10 Aug 2026<br/>Region: Middle East (Bahrain)<br/>Currency: USD","SmallX")]],colWidths=[118*mm,54*mm])
meta.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),PALE),("BOX",(0,0),(-1,-1),.8,BLUE),("VALIGN",(0,0),(-1,-1),"TOP"),("ALIGN",(1,0),(1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),10),("RIGHTPADDING",(0,0),(-1,-1),10),("TOPPADDING",(0,0),(-1,-1),8),("BOTTOMPADDING",(0,0),(-1,-1),8)]))
story += [meta,Spacer(1,7*mm)]
summary=Table([[P("UPFRONT","SmallX"),P("MONTHLY ESTIMATE","SmallX"),P("ANNUAL ESTIMATE","SmallX")],[P("$0.00","MoneyX"),P(f"${monthly:,.2f}","MoneyX"),P(f"${annual:,.2f}","MoneyX")]],colWidths=[57.3*mm]*3)
summary.setStyle(TableStyle([("BOX",(0,0),(-1,-1),.6,LINE),("INNERGRID",(0,0),(-1,-1),.4,LINE),("BACKGROUND",(0,0),(-1,0),colors.HexColor("#F7F9FC")),("ALIGN",(0,0),(-1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),8),("RIGHTPADDING",(0,0),(-1,-1),8),("TOPPADDING",(0,0),(-1,-1),7),("BOTTOMPADDING",(0,0),(-1,-1),7)]))
story += [summary,Spacer(1,5*mm),P("Selected architecture","H1X"),P("This is the cheapest credible serverless-compute alternative that preserves the existing PostgreSQL application model. API Gateway accepts HTTPS requests, Lambda runs the Node.js API only when invoked, RDS Proxy absorbs connection bursts, and Amazon RDS for PostgreSQL remains the authoritative relational database. The frontend is delivered through S3/CloudFront. Long-running work is placed on SQS and processed asynchronously.","BodyX"),Spacer(1,5*mm),P("Bill of Quantities and Bill of Materials","H1X"),boq(items[:10]),PageBreak()]
story += [P("Bill of Quantities and Bill of Materials — continued","H1X"),boq(items[10:]),Spacer(1,5*mm)]
tot=Table([[P("TOTAL UPFRONT","BodyX"),P("$0.00","MoneyX")],[P("TOTAL MONTHLY ESTIMATE","BodyX"),P(f"${monthly:,.2f}","MoneyX")],[P("TOTAL ANNUAL ESTIMATE","BodyX"),P(f"${annual:,.2f}","MoneyX")]],colWidths=[105*mm,67*mm])
tot.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),PALE),("BOX",(0,0),(-1,-1),.8,BLUE),("INNERGRID",(0,0),(-1,-1),.4,LINE),("ALIGN",(1,0),(1,-1),"RIGHT"),("LEFTPADDING",(0,0),(-1,-1),9),("RIGHTPADDING",(0,0),(-1,-1),9),("TOPPADDING",(0,0),(-1,-1),7),("BOTTOMPADDING",(0,0),(-1,-1),7)]))
story += [tot,Spacer(1,4*mm),P("Estimated saving against the standard-production bill","H2X"),P(f"The serverless-compute option is estimated at <b>${monthly:,.2f}/month</b>, compared with <b>${standard:,.2f}/month</b> for the Fargate design: a budgetary saving of <b>${saving:,.2f}/month ({saving_pct:.1f}%)</b>. It removes Fargate, ECR and the Application Load Balancer, then adds API Gateway, Lambda and RDS Proxy.","BodyX"),PageBreak()]

story += [P("Detailed design explanation","H1X"),P("1. Request path and frontend","H2X"),P("Users load the React/Vite frontend from CloudFront. CloudFront retrieves static files from a private S3 origin. API requests go to an API Gateway HTTP API protected by AWS WAF. HTTP API is chosen because it provides the required routing, authentication integration and Lambda invocation at a lower price than API Gateway REST API. TLS certificates are issued by ACM and DNS is managed by Route 53.","BodyX"),P("2. Application compute","H2X"),P("The existing Node.js API is packaged into focused Lambda handlers or a compatible server adapter. Lambda has no continuously running application task: AWS charges for requests and execution duration. The estimate uses the published AWS example of three million monthly requests, 1.5 GB memory and 120 ms average execution time. Large file uploads should go directly from the browser to S3 by pre-signed URL; sending CV files through API Gateway or Lambda would increase cost, latency and payload-limit risk.","BodyX"),P("3. PostgreSQL remains unchanged in principle","H2X"),P("Amazon RDS for PostgreSQL remains the sole transactional database. No Aurora and no DynamoDB are included. Existing SQL tables, relationships, indexes, migrations and role-based workflow queries can remain PostgreSQL-compatible. The database is not serverless: its instance runs continuously, so its monthly cost does not fall to zero when the application is idle.","BodyX"),P("4. Why RDS Proxy is included","H2X"),P("Lambda can create many concurrent execution environments. If each environment opens its own PostgreSQL connection, a small db.t3.small instance can exhaust its connection limit and slow or reject requests. RDS Proxy maintains a controlled pool of reusable database connections. Lambda reserved concurrency must also be capped, transactions kept short, and application code must release clients reliably. Removing the proxy would reduce the bill, but would make the design materially less safe for production traffic bursts.","BodyX"),P("5. Asynchronous workflow processing","H2X"),P("Email delivery, CV parsing, malware scans, document processing, scheduled reminders and notification fan-out should not execute inside an interactive API request. API Lambda functions write compact jobs to SQS. Worker Lambda functions process them with retries; failed jobs move to dead-letter queues. EventBridge handles scheduled tasks, while SNS supports fan-out notifications. This design improves responsiveness and contains failures.","BodyX"),P("6. Network model and the NAT cost","H2X"),P("RDS and RDS Proxy stay in private subnets. Lambda functions that connect to them are attached to the VPC. When those functions must reach public endpoints or third-party providers, they use a NAT gateway. NAT is therefore retained in the cheapest credible general-purpose design. If every external integration can be moved to AWS-native private endpoints or separated into non-VPC functions, NAT may be reduced; however, several interface endpoints can collectively cost more than one NAT gateway at this scale.","BodyX"),Spacer(1,3*mm),P("Official pricing references","H2X"),P("AWS Pricing Calculator: https://calculator.aws/ | Lambda: https://aws.amazon.com/lambda/pricing/ | API Gateway: https://aws.amazon.com/api-gateway/pricing/ | RDS PostgreSQL: https://aws.amazon.com/rds/postgresql/pricing/ | RDS Proxy: https://aws.amazon.com/rds/proxy/pricing/ | WAF: https://aws.amazon.com/waf/pricing/", "SmallX"),PageBreak()]

story += [P("Security, reliability and operational detail","H1X"),P("Security controls","H2X")]
for x in ["WAF filters common web attacks before requests reach the API.","RDS, RDS Proxy and Lambda database access use security groups with least-privilege rules; the database is not publicly reachable.","Secrets Manager stores database and provider credentials; KMS encrypts secrets, database storage, object storage and logs.","S3 uses blocked public access, private CloudFront origin access, versioning, lifecycle rules, upload quarantine and malware scanning.","CloudWatch records structured application logs, errors, latency, throttles, queue age and database symptoms. GuardDuty, Security Hub and Inspector provide the baseline security allowance."]:
 story += [P("• "+x,"BodyX"),Spacer(1,1.2*mm)]
story += [P("Reliability limitations of the cheapest option","H2X"),P("The estimate deliberately retains the supplied Single-AZ db.t3.small RDS baseline. That is inexpensive but is not high availability: an Availability Zone problem, database maintenance event or instance failure can interrupt service. A production go-live requiring an availability SLA should price Multi-AZ RDS, higher backup retention and tested disaster recovery. Lambda and API Gateway are highly managed, but they cannot compensate for a single-instance database failure.","BodyX"),P("Cost sensitivity","H2X")]
sens=[("API requests","API Gateway and Lambda rise with request count, duration and memory. Slow SQL increases both Lambda duration and database load."),("Database","RDS and RDS Proxy are fixed baseline costs. Increasing instance vCPU also increases proxy cost."),("Networking","NAT gateway hours are fixed; processed GB adds variable charges. Internet egress grows with downloads."),("Logs and security","Verbose logs, long retention, WAF request volume, malware scans and security-event volume can exceed allowances."),("Support","The $20.03 figure is copied as an allowance from the supplied sheet, not a guaranteed AWS Support-plan price.")]
data=[[P("COST DRIVER","HeadX"),P("EFFECT","HeadX")]]+[[P(a),P(b,"CellSmallX")] for a,b in sens]
t=Table(data,colWidths=[45*mm,127*mm]); t.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),NAVY),("GRID",(0,0),(-1,-1),.45,LINE),("VALIGN",(0,0),(-1,-1),"TOP"),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F7F9FC")]),("LEFTPADDING",(0,0),(-1,-1),6),("RIGHTPADDING",(0,0),(-1,-1),6),("TOPPADDING",(0,0),(-1,-1),6),("BOTTOMPADDING",(0,0),(-1,-1),6)]))
story += [t,Spacer(1,5*mm),P("Implementation requirements before migration","H2X")]
for x in ["Refactor the API so handlers are stateless; store no session or uploaded file on local disk.","Use secure cookies or token-based sessions compatible with multiple Lambda execution environments.","Use pre-signed S3 uploads and downloads with authorization checks for CV access.","Add idempotency keys to mutation endpoints and queue jobs to prevent duplicate workflow actions.","Set Lambda reserved concurrency based on RDS capacity; monitor proxy borrow latency and database connections.","Test all four employee roles, super-admin maintenance access, client access and candidate document permissions.","Load-test cold starts, login, candidate search, handoff, interviews, document processing and exports.","Validate all line items in AWS Pricing Calculator for me-south-1 and obtain AWS partner/pre-sales approval."]:
 story += [P("• "+x,"BodyX"),Spacer(1,1.1*mm)]
story += [Spacer(1,3*mm),P("Commercial assumptions and exclusions","H2X"),P("One production environment; low-to-moderate office usage; 100 GB S3 storage; 100 GB monthly internet egress; approximately 250 emails/day; three million API/Lambda invocations; 120 ms average Lambda duration; Single-AZ RDS PostgreSQL. Taxes, migration labour, source-code refactoring, penetration testing, Microsoft 365 licences, domain registration, third-party AI/document services and disaster-recovery infrastructure are excluded. Prices are budgetary allowances rather than an AWS quotation.","BodyX")]

doc.build(story,onFirstPage=footer,onLaterPages=footer)
print(OUT); print(f"monthly={monthly:.2f} annual={annual:.2f} saving={saving:.2f}")
