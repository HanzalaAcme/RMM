import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowDown, ArrowRight, BriefcaseBusiness, Building2, CalendarClock, Check, ChevronDown,
  ClipboardList, FileCheck2, ListChecks, Mail, MessagesSquare, ShieldCheck, UsersRound
} from "lucide-react";
import { portalPaths } from "./routes.js";
import heroArt from "./rmm-portal-glass.webp";
import heroArtMobile from "./rmm-portal-glass-mobile.webp";
import "./portal-landing.css";

const previewViews = [
  {
    label: "Requisitions", compactLabel: "Requests", icon: ClipboardList, status: "In review", title: "Cloud Integration Engineer",
    description: "Technology · Dubai · 2 openings",
    rows: [["Request submitted", "Role, skills, budget and target start captured"], ["ACME review", "Scope and delivery priorities under review"], ["Recruitment", "Starts after approval and assignment"]]
  },
  {
    label: "Shortlists", icon: UsersRound, status: "Ready for review", title: "Cloud Integration Engineer",
    description: "Candidate shortlist",
    rows: [["Candidate profile", "Review experience and supporting documents"], ["Your feedback", "Shortlist, hold, decline, or request more profiles"], ["Next step", "Request an interview for a suitable candidate"]]
  },
  {
    label: "Interviews", icon: CalendarClock, status: "Scheduled", title: "Cloud Integration Engineer",
    description: "Technical interview",
    rows: [["Interview details", "See the confirmed date, time and format"], ["Candidate review", "Refer back to the submitted profile"], ["Hiring progress", "Follow the outcome on the same requirement"]]
  }
];

const stages = [
  {
    label: "Register", icon: Building2, title: "Register your company",
    text: "Enter your business contact and company details. ACME Global Hub reviews the registration before activating your workspace.",
    handoff: "ACME Global Hub confirms your company’s access.",
    steps: ["Enter your business contact", "Complete the company profile", "Check your approval status"]
  },
  {
    label: "Request", icon: ClipboardList, title: "Submit a hiring request",
    text: "Describe the role, headcount, skills, location, budget and target start. Your request goes to the Divisional Manager for review.",
    handoff: "The recruitment team takes over after approval and assignment.",
    steps: ["Set the role and hiring criteria", "Submit for review", "Reply if the team needs clarification"]
  },
  {
    label: "Review", icon: UsersRound, title: "Review candidates",
    text: "Compare profiles, share feedback, request interviews or ask for more candidates. Your responses stay with the requisition.",
    handoff: "The delivery team follows up on your shortlist decisions.",
    steps: ["Review submitted profiles", "Send your decision or feedback", "Request an interview when ready"]
  },
  {
    label: "Track", icon: FileCheck2, title: "Follow the outcome",
    text: "See interview progress and follow offers, placement and invoices when those stages apply to your engagement.",
    handoff: "The requisition remains the reference for later hiring stages.",
    steps: ["Check interview progress", "Follow the hiring decision", "Review placement and billing updates where applicable"]
  }
];

const preparation = [
  { title: "Company registration", items: ["Business email and primary contact", "Company name, sector and location"] },
  { title: "First hiring request", items: ["Role title, headcount and required skills", "Work location, budget and target start date"] }
];

const questions = [
  ["What is RMM?", "The Recruitment Management Module is ACME Global Hub’s platform for managing hiring requests and delivery. The client portal is where your team submits requirements, reviews candidates and follows progress."],
  ["Can I submit a request before my account is approved?", "Your company needs an approved account before you can submit a hiring request. Once access is active, sign in and open Requested Requisitions."],
  ["What happens after I submit a requirement?", "It goes to the Divisional Manager for review. The team may approve it or ask for clarification. Approved work is assigned to the recruitment team for delivery."],
  ["What if a shortlist does not meet our needs?", "You can hold or decline a candidate, ask for clarification, request more profiles, or request an interview for a candidate you want to meet."],
  ["Can I manage multiple hiring requests?", "Yes. Use the same company workspace to submit and follow separate requisitions. Each one keeps its own hiring criteria, shortlist and decisions."]
];

const easeOut = [0.22, 1, 0.36, 1];

function Reveal({ children, className, delay = 0 }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduceMotion ? false : { y: 18, opacity: 0.72 }}
      whileInView={{ y: 0, opacity: 1 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: reduceMotion ? 0 : 0.65, delay: reduceMotion ? 0 : delay, ease: easeOut }}
    >
      {children}
    </motion.div>
  );
}

function WorkspacePreview() {
  const [active, setActive] = useState(0);
  const reduceMotion = useReducedMotion();
  const preview = previewViews[active];
  return (
    <div className="rmm-preview">
      <div className="rmm-preview-header">
        <span><span className="rmm-preview-mark"><BriefcaseBusiness size={17} aria-hidden="true" /></span> Client workspace</span>
        <small>Sample data</small>
      </div>
      <div className="rmm-preview-nav" role="group" aria-label="Explore the sample workspace">
        {previewViews.map(({ label, compactLabel, icon: Icon }, index) => (
          <button key={label} type="button" aria-pressed={index === active} onClick={() => setActive(index)}>
            {index === active && <motion.span className="rmm-preview-selection" layoutId={reduceMotion ? undefined : "rmm-preview-selection"} transition={{ type: "spring", stiffness: 410, damping: 34 }} />}
            <span>
              <Icon size={16} aria-hidden="true" />
              {compactLabel ? <><span className="rmm-preview-full-label">{label}</span><span className="rmm-preview-compact-label">{compactLabel}</span></> : label}
            </span>
          </button>
        ))}
      </div>
      <div className="rmm-preview-content" aria-live="polite">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div
            key={preview.label}
            className="rmm-preview-body"
            data-view={active}
            initial={reduceMotion ? false : { opacity: 0, y: 9 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: reduceMotion ? 0 : 0.28, ease: easeOut }}
          >
            <div className="rmm-preview-record">
              <div><strong>{preview.title}</strong><p>{preview.description}</p></div>
              <span className="rmm-preview-status">{preview.status}</span>
            </div>
            <dl>
              {preview.rows.map(([label, value], index) => (
                <motion.div
                  key={label}
                  initial={reduceMotion ? false : { opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.3, delay: reduceMotion ? 0 : index * 0.055, ease: easeOut }}
                >
                  <dt><span aria-hidden="true" />{label}</dt><dd>{value}</dd>
                </motion.div>
              ))}
            </dl>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function HiringJourney() {
  const [active, setActive] = useState(0);
  const reduceMotion = useReducedMotion();
  const stage = stages[active];
  const Icon = stage.icon;

  return (
    <section className="rmm-landing-wrap rmm-section rmm-journey" id="workflow" aria-labelledby="workflow-title">
      <Reveal className="rmm-section-intro">
        <p className="rmm-kicker">How it works</p>
        <h2 id="workflow-title">Explore the hiring journey</h2>
        <p>Choose a stage to see what your team does and where ACME Global Hub takes over.</p>
      </Reveal>
      <div className="rmm-journey-shell">
        <ol className="rmm-journey-rail" aria-label="Hiring stages">
          {stages.map(({ label, icon: StageIcon }, index) => (
            <li key={label}>
              <button type="button" aria-pressed={active === index} aria-controls="rmm-stage-detail" onClick={() => setActive(index)}>
                <StageIcon size={20} aria-hidden="true" />
                <span>{label}</span>
                <ArrowRight className="rmm-stage-arrow" size={17} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
        <div id="rmm-stage-detail" className="rmm-journey-panel" aria-live="polite">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.div
              key={stage.label}
              className="rmm-journey-detail"
              data-stage={stage.label.toLowerCase()}
              initial={reduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: -7 }}
              transition={{ duration: reduceMotion ? 0 : .28, ease: easeOut }}
            >
              <div className="rmm-journey-copy">
                <span className="rmm-journey-illustration"><Icon size={32} aria-hidden="true" /></span>
                <h3>{stage.title}</h3>
                <p>{stage.text}</p>
              </div>
              <div className="rmm-journey-handoff">
                <h4>What you’ll do</h4>
                <ol>{stage.steps.map((step) => <li key={step}>{step}</li>)}</ol>
                <p><strong>ACME handoff</strong><span>{stage.handoff}</span></p>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}

function PreparationChecklist() {
  const [checked, setChecked] = useState({});
  const total = preparation.reduce((count, group) => count + group.items.length, 0);
  const ready = Object.values(checked).filter(Boolean).length;
  return (
    <Reveal className="rmm-checklist">
      <div className="rmm-checklist-head">
        <span className="rmm-checklist-mark"><ListChecks size={22} aria-hidden="true" /></span>
        <div><h3>Registration and first request checklist</h3><p aria-live="polite">{ready} of {total} ready</p></div>
      </div>
      <progress max={total} value={ready} aria-label="Checklist progress" />
      {preparation.map(({ title, items }) => (
        <fieldset key={title}>
          <legend>{title}</legend>
          {items.map((item) => (
            <label key={item}><input type="checkbox" checked={Boolean(checked[item])} onChange={(event) => setChecked((current) => ({ ...current, [item]: event.target.checked }))} /> {item}</label>
          ))}
        </fieldset>
      ))}
    </Reveal>
  );
}

export default function PortalLanding() {
  return (
    <main className="rmm-landing" id="client-main">
      <section className="rmm-landing-hero" aria-labelledby="rmm-title">
        <picture className="rmm-hero-art" aria-hidden="true">
          <source media="(max-width: 680px)" srcSet={heroArtMobile} />
          <img src={heroArt} width="1600" height="900" alt="" fetchPriority="high" />
        </picture>
        <div className="rmm-landing-wrap rmm-hero-layout">
          <div className="rmm-hero-copy">
            <p className="rmm-kicker">Recruitment Management Module</p>
            <h1 id="rmm-title">Manage hiring <span>from request to placement</span></h1>
            <p className="rmm-hero-lead">ACME Global Hub’s Recruitment Management Module brings hiring requests, candidate feedback and interview progress into one client workspace.</p>
            <div className="rmm-landing-actions">
              <a className="rmm-cta rmm-cta-primary" href={portalPaths.signup}>Register your company <ArrowRight size={18} aria-hidden="true" /></a>
              <a className="rmm-cta rmm-cta-secondary" href="#workflow">See how it works <ArrowDown size={17} aria-hidden="true" /></a>
            </div>
          </div>
          <div className="rmm-hero-product"><WorkspacePreview /></div>
        </div>
      </section>

      <nav className="rmm-section-nav" aria-label="On this page">
        <div className="rmm-landing-wrap">
          <a href="#workflow">How it works</a>
          <a href="#features">Features and benefits</a>
          <a href="#getting-started">Getting started</a>
          <a href="#faq">FAQs</a>
        </div>
      </nav>

      <HiringJourney />

      <div className="rmm-feature-band">
        <section className="rmm-landing-wrap rmm-section rmm-feature-layout" id="features" aria-labelledby="features-title">
          <Reveal className="rmm-section-intro">
            <p className="rmm-kicker">Features and benefits</p>
            <h2 id="features-title">One workspace for the whole hiring team</h2>
            <p>Give HR, hiring managers and your ACME delivery team the same record to work from.</p>
          </Reveal>
          <div className="rmm-feature-grid">
            <Reveal className="rmm-feature-card rmm-feature-record">
              <ClipboardList size={25} aria-hidden="true" />
              <h3>One record from brief to interview</h3>
              <p>Keep approvals, submitted profiles and hiring decisions linked to the original requisition. When priorities change, everyone can refer to the same request.</p>
              <div className="rmm-feature-sample">
                <span>Sample requisition</span><strong>Cloud Integration Engineer</strong>
                <ol>
                  <li><Check size={15} aria-hidden="true" /> Requirement approved</li>
                  <li><UsersRound size={15} aria-hidden="true" /> Shortlist ready for review</li>
                  <li><CalendarClock size={15} aria-hidden="true" /> Interview scheduling</li>
                </ol>
              </div>
            </Reveal>
            <Reveal className="rmm-feature-card rmm-feature-feedback" delay={.07}>
              <MessagesSquare size={25} aria-hidden="true" />
              <h3>Turn feedback into a next step</h3>
              <p>Ask for more profiles, share a hiring manager’s feedback or request an interview directly from the shortlist.</p>
            </Reveal>
            <Reveal className="rmm-feature-card rmm-feature-access" delay={.11}>
              <ShieldCheck size={25} aria-hidden="true" />
              <h3>Give the right people access</h3>
              <p>Review your company’s records in your workspace. Authorized users can manage who has access.</p>
            </Reveal>
          </div>
        </section>
      </div>

      <section className="rmm-landing-wrap rmm-section" id="getting-started" aria-labelledby="start-title">
        <div className="rmm-start-grid">
          <Reveal className="rmm-start-copy">
            <p className="rmm-kicker">Getting started</p>
            <h2 id="start-title">Get ready for your first request</h2>
            <p>Use this checklist to gather the basics. Once your company is approved, sign in and open Requested Requisitions to submit a role.</p>
            <a className="rmm-cta rmm-cta-primary" href={portalPaths.signup}>Start registration <ArrowRight size={18} aria-hidden="true" /></a>
            <a className="rmm-inline-link" href={portalPaths.login}>Already registered? Sign in <ArrowRight size={16} aria-hidden="true" /></a>
          </Reveal>
          <PreparationChecklist />
        </div>
      </section>

      <section className="rmm-landing-wrap rmm-section rmm-faq" id="faq" aria-labelledby="faq-title">
        <Reveal className="rmm-faq-intro">
          <p className="rmm-kicker">FAQs</p><h2 id="faq-title">Common client questions</h2>
          <div className="rmm-support-card">
            <Mail size={22} aria-hidden="true" />
            <div><strong>Need help with your account?</strong><a href="mailto:sales@acmeglobal.tech">sales@acmeglobal.tech</a></div>
          </div>
        </Reveal>
        <Reveal className="rmm-faq-list">
          {questions.map(([question, answer]) => (
            <details key={question}><summary>{question}<ChevronDown size={18} aria-hidden="true" /></summary><p>{answer}</p></details>
          ))}
        </Reveal>
      </section>

      <section className="rmm-landing-wrap rmm-bottom-cta" aria-labelledby="ready-title">
        <Reveal>
          <h2 id="ready-title">Bring your next hire into focus</h2><p>Set up your company workspace or return to your hiring requests.</p>
          <div className="rmm-landing-actions">
            <a className="rmm-cta rmm-cta-primary" href={portalPaths.signup}>Register your company <ArrowRight size={18} aria-hidden="true" /></a>
            <a className="rmm-cta rmm-cta-secondary" href={portalPaths.login}>Client sign in</a>
          </div>
        </Reveal>
      </section>
    </main>
  );
}
