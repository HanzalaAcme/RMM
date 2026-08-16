from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

OUT = Path(r"C:\Users\Zain Abdul Hai\Documents\Recruitment model\output\pdf\ACME_Serverless_vs_Normal_One_Page.pdf")
OUT.parent.mkdir(parents=True, exist_ok=True)

NAVY = colors.HexColor("#10254A")
BLUE = colors.HexColor("#1F63E9")
PALE = colors.HexColor("#EEF4FF")
LINE = colors.HexColor("#C9D6EA")
INK = colors.HexColor("#172033")
MUTED = colors.HexColor("#5E6D85")
GREEN = colors.HexColor("#16805B")

s = getSampleStyleSheet()
s.add(ParagraphStyle(name="TitleX", parent=s["Title"], fontName="Helvetica-Bold", fontSize=20, leading=23, textColor=NAVY, spaceAfter=3))
s.add(ParagraphStyle(name="SubX", parent=s["BodyText"], fontSize=8.2, leading=10.5, textColor=MUTED))
s.add(ParagraphStyle(name="H2X", parent=s["Heading2"], fontName="Helvetica-Bold", fontSize=10.5, leading=13, textColor=NAVY, spaceBefore=5, spaceAfter=4))
s.add(ParagraphStyle(name="BodyX", parent=s["BodyText"], fontSize=7.7, leading=10.2, textColor=INK))
s.add(ParagraphStyle(name="CellX", parent=s["BodyText"], fontSize=6.8, leading=8.3, textColor=INK))
s.add(ParagraphStyle(name="HeadX", parent=s["BodyText"], fontName="Helvetica-Bold", fontSize=6.9, leading=8.4, textColor=colors.white))
s.add(ParagraphStyle(name="MoneyX", parent=s["BodyText"], fontName="Helvetica-Bold", fontSize=12.5, leading=14, textColor=GREEN))

def P(text, style="CellX"):
    return Paragraph(text, s[style])

doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=15*mm, rightMargin=15*mm, topMargin=13*mm, bottomMargin=13*mm, title="ACME Serverless vs Normal Production")
story = []

header = Table([
    [P("<b>ACME GLOBAL HUB</b>", "H2X"), P("ARCHITECTURE COMPARISON", "SubX")],
    [P("Serverless vs Normal Production", "TitleX"), P("AWS Middle East (Bahrain)<br/>Currency: USD", "SubX")],
], colWidths=[125*mm, 55*mm])
header.setStyle(TableStyle([
    ("BACKGROUND", (0,0), (-1,-1), PALE), ("BOX", (0,0), (-1,-1), 0.8, BLUE),
    ("VALIGN", (0,0), (-1,-1), "TOP"), ("ALIGN", (1,0), (1,-1), "RIGHT"),
    ("LEFTPADDING", (0,0), (-1,-1), 9), ("RIGHTPADDING", (0,0), (-1,-1), 9),
    ("TOPPADDING", (0,0), (-1,-1), 7), ("BOTTOMPADDING", (0,0), (-1,-1), 7),
]))
story += [header, Spacer(1, 4*mm), P("The main difference is how the application backend runs. Both options still use Amazon RDS for PostgreSQL.", "BodyX"), Spacer(1, 3*mm)]

rows = [
    ("Backend", "ECS/Fargate container runs continuously", "Lambda runs only when requests or jobs occur"),
    ("API entry", "Application Load Balancer", "API Gateway HTTP API"),
    ("Database", "RDS PostgreSQL", "Same RDS PostgreSQL"),
    ("DB connections", "Application manages a normal connection pool", "RDS Proxy controls Lambda’s many short-lived connections"),
    ("Billing", "Compute is charged continuously", "Lambda is charged by requests and execution time"),
    ("Scaling", "Fargate tasks must be scaled", "Lambda scales automatically per request"),
    ("Idle cost", "Backend compute continues costing money", "Lambda compute approaches zero while idle"),
    ("Startup behaviour", "Container is generally already running", "Lambda may experience occasional cold starts"),
    ("Long-running jobs", "Easier inside containers", "Must usually be divided or moved to queues/workers"),
    ("Migration effort", "Closest to the current Node.js application", "Requires backend refactoring and more testing"),
    ("Estimated monthly cost", "$246.46", "$213.11"),
    ("Estimated annual cost", "$2,957.52", "$2,557.32"),
]
data = [[P("AREA", "HeadX"), P("NORMAL PRODUCTION", "HeadX"), P("SERVERLESS ALTERNATIVE", "HeadX")]]
for a, b, c in rows:
    style = "MoneyX" if "cost" in a else "CellX"
    data.append([P("<b>"+a+"</b>"), P(b, style), P(c, style)])
table = Table(data, colWidths=[37*mm, 71.5*mm, 71.5*mm], repeatRows=1)
table.setStyle(TableStyle([
    ("BACKGROUND", (0,0), (-1,0), NAVY), ("GRID", (0,0), (-1,-1), 0.45, LINE),
    ("VALIGN", (0,0), (-1,-1), "TOP"), ("ROWBACKGROUNDS", (0,1), (-1,-1), [colors.white, colors.HexColor("#F7F9FC")]),
    ("LEFTPADDING", (0,0), (-1,-1), 5), ("RIGHTPADDING", (0,0), (-1,-1), 5),
    ("TOPPADDING", (0,0), (-1,-1), 4), ("BOTTOMPADDING", (0,0), (-1,-1), 4),
]))
story += [table, Spacer(1, 3.5*mm)]

story += [P("Why serverless only saves $33.35 per month", "H2X")]
story += [P("• RDS PostgreSQL runs continuously. &nbsp;&nbsp; • NAT Gateway has a fixed hourly cost. &nbsp;&nbsp; • WAF, monitoring, security, storage, email and support remain necessary. &nbsp;&nbsp; • Serverless requires RDS Proxy to protect PostgreSQL from excessive Lambda connections.", "BodyX"), Spacer(1, 2.5*mm)]

rec = Table([
    [P("RECOMMENDATION", "HeadX")],
    [P("Normal production is simpler, more predictable and easier to migrate. Serverless is better when traffic is intermittent or highly variable, but it requires more application changes and careful connection, timeout, queue and concurrency management.<br/><br/><b>For the current RMM system, begin with the normal Fargate design unless the AWS team is prepared to refactor and thoroughly load-test the backend. The serverless saving is relatively small compared with its migration complexity.</b>", "BodyX")]
], colWidths=[180*mm])
rec.setStyle(TableStyle([
    ("BACKGROUND", (0,0), (-1,0), NAVY), ("BACKGROUND", (0,1), (-1,1), PALE),
    ("BOX", (0,0), (-1,-1), 0.8, BLUE), ("LEFTPADDING", (0,0), (-1,-1), 8),
    ("RIGHTPADDING", (0,0), (-1,-1), 8), ("TOPPADDING", (0,0), (-1,-1), 6),
    ("BOTTOMPADDING", (0,0), (-1,-1), 6),
]))
story.append(rec)

doc.build(story)
print(OUT)
