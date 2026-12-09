import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowDown, ArrowRight, BriefcaseBusiness, Building2, CalendarClock, Check, ChevronDown,
  ClipboardList, FileCheck2, MessagesSquare, ShieldCheck, UsersRound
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
  { icon: Building2, title: "Register your company", text: "Enter your business contact and company details. ACME Global Hub reviews the registration before activating your workspace." },
  { icon: ClipboardList, title: "Submit a hiring request", text: "Describe the role, headcount, skills, location, budget and target start. Your request goes to the Divisional Manager for review." },
  { icon: UsersRound, title: "Review candidates", text: "Compare profiles, share feedback, request interviews or ask for more candidates. Your responses stay with the requisition." },
  { icon: FileCheck2, title: "Follow the outcome", text: "See interview progress and follow offers, placement and invoices when those stages apply to your engagement." }
];

const capabilities = [
  { icon: BriefcaseBusiness, title: "Consistent request intake", text: "Send the hiring team the details it needs up front, from required skills and work mode to budget and hiring timelines." },
  { icon: MessagesSquare, title: "Fewer scattered updates", text: "Find requests, clarifications, shortlists and decisions in one workspace so everyone has the same context." },
  { icon: ShieldCheck, title: "Company workspace access", text: "Sign in to review your company’s records. Manage workspace users when your account role allows it." }
];

const questions = [
  ["What is RMM?", "The Recruitment Management Module is ACME Global Hub’s platform for managing hiring requests and delivery. The client portal is where your team submits requirements, reviews candidates and follows progress."],
  ["Can I submit a request before my account is approved?", "Your company needs an approved account before you can submit a hiring request. Once access is active, sign in and open Requested Requisitions."],
  ["What happens after I submit a requirement?", "It goes to the Divisional Manager for review. The team may approve it or ask for clarification. Approved work is assigned to the recruitment team for delivery."],
  ["What if a shortlist does not meet our needs?", "You can hold or decline a candidate, ask for clarification, request more profiles, or request an interview for a candidate you want to meet."],
  ["Where can I get help?", "For questions about access, approval, or your engagement, email ACME Global Hub at sales@acmeglobal.tech."]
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
          <button key={label} type="button" aria-label={label} aria-pressed={index === active} onClick={() => setActive(index)}>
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

      <section className="rmm-landing-wrap rmm-section" id="workflow" aria-labelledby="workflow-title">
        <Reveal className="rmm-section-intro">
          <p className="rmm-kicker">How it works</p>
          <h2 id="workflow-title">From account setup to hiring decisions</h2>
          <p>Whether you’re filling one role or coordinating several openings, RMM keeps each request, decision and next step together.</p>
        </Reveal>
        <ol className="rmm-stage-grid">
          {stages.map(({ icon: Icon, title, text }, index) => (
            <li key={title}>
              <Reveal className="rmm-stage-card" delay={index * 0.055}>
                <div className="rmm-stage-top"><Icon size={22} aria-hidden="true" /><span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span></div>
                <h3>{title}</h3>
                <p>{text}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </section>

      <div className="rmm-feature-band">
        <section className="rmm-landing-wrap rmm-section rmm-feature-layout" id="features" aria-labelledby="features-title">
          <Reveal>
            <p className="rmm-kicker">Features and benefits</p>
            <h2 id="features-title">What your team can do in RMM</h2>
            <p>Use the workspace to start new requests, respond to clarifications and give your ACME delivery team feedback as hiring moves forward.</p>
          </Reveal>
          <ul className="rmm-feature-list">
            {capabilities.map(({ icon: Icon, title, text }, index) => (
              <li key={title}><Reveal className="rmm-feature-card" delay={index * 0.065}><Icon size={22} aria-hidden="true" /><div><h3>{title}</h3><p>{text}</p></div></Reveal></li>
            ))}
          </ul>
        </section>
      </div>

      <section className="rmm-landing-wrap rmm-section rmm-start-grid" id="getting-started" aria-labelledby="start-title">
        <div>
          <p className="rmm-kicker">Getting started</p>
          <h2 id="start-title">What to have ready</h2>
          <p>Register once using your company’s business details. After approval, sign in and create a requisition from your workspace whenever you have a new hiring need.</p>
          <a className="rmm-inline-link" href={portalPaths.login}>Already registered? Sign in <ArrowRight size={16} aria-hidden="true" /></a>
        </div>
        <Reveal className="rmm-checklist">
          <h3>Registration and first request checklist</h3>
          <ul>
            {["Business email and primary contact details", "Company name, sector and location", "Role title, headcount and required skills", "Work location, budget and target start date"].map((item) => (
              <li key={item}><Check size={18} aria-hidden="true" /> {item}</li>
            ))}
          </ul>
        </Reveal>
      </section>

      <section className="rmm-landing-wrap rmm-section rmm-faq" id="faq" aria-labelledby="faq-title">
        <div><p className="rmm-kicker">FAQs</p><h2 id="faq-title">Common client questions</h2></div>
        <div>
          {questions.map(([question, answer]) => (
            <details key={question}><summary>{question}<ChevronDown size={18} aria-hidden="true" /></summary><p>{answer}</p></details>
          ))}
        </div>
      </section>

      <section className="rmm-landing-wrap rmm-bottom-cta" aria-labelledby="ready-title">
        <div><h2 id="ready-title">Ready to submit your first hiring request?</h2><p>Register your company or sign in to your existing workspace.</p></div>
        <div className="rmm-landing-actions">
          <a className="rmm-cta rmm-cta-primary" href={portalPaths.signup}>Register your company <ArrowRight size={18} aria-hidden="true" /></a>
          <a className="rmm-cta rmm-cta-secondary" href={portalPaths.login}>Client sign in</a>
        </div>
      </section>
    </main>
  );
}
