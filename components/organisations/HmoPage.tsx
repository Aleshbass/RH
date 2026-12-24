"use client";

/**
 * /organisations/hmos: the HMO partnership page (Rehabify Care, build prompt P2).
 *
 * Rebuilt 24 Dec 2026 to show the experience instead of describing it (owner: "lean on the
 * creative style of nollahealth.com, pictures and videos so HMOs read less"). Real footage only:
 * Joy's own clips, and phone and portal recordings of the member journey on our demo HMO.
 * Order: emergency line, hero with Joy, the member journey, where members land, Joy's languages,
 * the HMO portal, why partner, trust, how partnering works, questions, then the application (#apply).
 * Claims marked CLAIM-TO-VALIDATE stay soft until pilot data backs them.
 */
import Link from "next/link";
import { useEffect, type ComponentType, type ReactNode } from "react";
import {
  ArrowDown,
  BadgeCheck,
  BarChart3,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileSignature,
  HeartHandshake,
  Info,
  ListChecks,
  Lock,
  MapPinned,
  MessageCircle,
  Send,
  ShieldCheck,
  Smartphone,
  Target,
  UserCheck,
  Users,
  Video,
  WhatsApp,
} from "@/components/icons";
import { HmoApplicationWizard } from "./HmoApplicationWizard";
import {
  CARE_DEMO_LIVE,
  EmergencyBanner,
  FaqList,
  Rise,
  partnershipsWhatsAppUrl,
  primaryButton,
  secondaryButton,
  trackCare,
} from "./ui";
import { CareRouting } from "./hmo/CareRouting";
import { JoyHeroVideo } from "./hmo/JoyHeroVideo";
import { JourneyPlayer, type JourneyStep } from "./hmo/JourneyPlayer";
import { LanguageStrip } from "./hmo/LanguageStrip";
import { PortalShowcase } from "./hmo/PortalShowcase";
import { REVIEW_BUSINESS_DAYS } from "@/lib/care/hmoApplication";

type Item = { icon: ComponentType<{ className?: string }>; title: string; body: string };

const PATHWAY: JourneyStep[] = [
  {
    icon: UserCheck,
    title: "Verified access",
    body: "Members open a link from you and confirm their phone on WhatsApp. No one else can use it.",
    clip: "verify",
    shows: "the member opens their link, agrees to the terms and confirms their phone number on WhatsApp",
  },
  {
    icon: ShieldCheck,
    title: "Safety screening first",
    body: "Red-flag questions come before anything else. Anyone who needs urgent care is told what to do straight away.",
    clip: "safety",
    shows: "Joy asks the safety questions, the member ticks a red flag and sees the urgent help screen",
  },
  {
    icon: Video,
    title: "A guided assessment",
    body: "Joy, our AI guide, asks short questions on video, with captions and a text-only option.",
    clip: "joy",
    shows: "Joy introduces herself on video, with captions",
  },
  {
    icon: ListChecks,
    title: "A rules-based decision",
    body: "Fixed rules signed off by licensed physiotherapists choose the level of care. AI never makes this decision.",
    clip: "decision",
    shows: "one member is given an exercise plan, another is told a physiotherapist will look at their case",
  },
  {
    icon: HeartHandshake,
    title: "Care and follow-up",
    body: "A home programme with check-ins from Joy on WhatsApp, or a Rehabify physiotherapist by video, at a clinic or at home.",
    clip: "followup",
    shows: "the member's plan with a 3D exercise, then Joy's check-in asking about pain",
  },
];

// CLAIM-TO-VALIDATE: each of these six stays as a soft promise until pilot data backs it
const BENEFITS: Item[] = [
  { icon: Clock, title: "Start the same day", body: "On their own phone, without waiting for a first appointment." },
  { icon: Target, title: "The right level of care", body: "A home programme, a physiotherapist or urgent help." },
  { icon: ClipboardList, title: "Fewer avoidable referrals", body: "Your providers see the members who need them." },
  { icon: Smartphone, title: "Any phone, no app", body: "Built for low data, with a text-only fallback." },
  { icon: BarChart3, title: "Live uptake and outcomes", body: "Totals for your scheme, never individual answers." },
  { icon: MapPinned, title: "Your provider network", body: "In-person and home visits go to providers you approve." },
];

const TRUST: Item[] = [
  {
    icon: BadgeCheck,
    title: "Licensed physiotherapists",
    body: "Every Rehabify physiotherapist is licensed by the Medical Rehabilitation Therapists Board of Nigeria and checked on its register.",
  },
  {
    icon: ClipboardCheck,
    title: "Clinician-approved rules",
    body: "Each pathway version is signed off by a licensed physiotherapist and frozen. A change means a new version and a new sign-off.",
  },
  {
    icon: Info,
    title: "Honest about AI",
    body: "Joy tells members she is an AI guide. She never diagnoses, never decides the level of care, and hands over whenever asked.",
  },
  {
    icon: Lock,
    title: "Member data stays private",
    body: "Your team sees totals and Rehabify IDs unless a member agrees to share. Video and voice providers never receive member data.",
  },
];

const PARTNER_STEPS: Item[] = [
  { icon: FileSignature, title: "Apply", body: `Send your details, NHIA licence and CAC certificate. We review within ${REVIEW_BUSINESS_DAYS} business days.` },
  { icon: Users, title: "Onboard", body: "Accept the data agreement, add your team and providers, and try the member journey yourself." },
  { icon: Send, title: "Go live", body: "Share verified links with members through your own channels. We switch your pilot on together." },
];

// DRAFT ANSWERS FOR REVIEW (owner, clinical lead and counsel) before they're relied on in sales
const FAQS = [
  { question: "Is it AI?", answer: "Partly. Joy, the guide who asks the questions, is an AI and says so. The decision about the level of care is made by fixed rules that licensed physiotherapists wrote and signed off, not by AI." },
  { question: "Who decides the level of care?", answer: "The pathway's rules, written and signed off by licensed physiotherapists. If an answer is missing or unclear, the member goes to a physiotherapist, never to a self-guided plan." },
  { question: "What about emergencies?", answer: "Safety questions come first. If a member's answers point to something urgent, they see clear instructions straight away (call Rehabify on 0806 152 5811 or go to the nearest hospital) and a Rehabify clinician is alerted. Video is never needed for that screen." },
  { question: "Can members talk to a clinician?", answer: "Yes, at any step. A \"Talk to a person\" button is on every screen, and using it always creates a request for a Rehabify physiotherapist." },
  { question: "How is member data protected?", answer: "Members' answers are seen by Rehabify clinicians. Your team sees totals and Rehabify IDs, not answers, unless a member agrees to share their outcome with you. The videos are recorded once and are the same for everyone, so video and AI voice providers never receive member information." },
  { question: "Which languages does it support?", answer: "English at launch. Nigerian Pidgin, Yoruba, Igbo and Hausa are being prepared, and members can choose each one once it has passed review." },
  { question: "How does pricing work?", answer: "We start with a pilot: one member group and an agreed number of members. After the pilot we agree pricing based on the members you activate, with a usage statement in your portal." },
  { question: "Can it use our provider network?", answer: "Yes. You upload your provider list during onboarding, and we use it to point members to your approved facilities for in-person care and urgent help." },
];

export default function HmoPage() {
  useEffect(() => trackCare("hmo_page_view"), []);
  const whatsapp = partnershipsWhatsAppUrl("Hello Rehabify, I'd like to talk about Rehabify Care for our HMO.");

  return (
    <div className="min-h-screen overflow-x-hidden bg-rh-canvas text-rh-ink">
      <div className="pt-16 sm:pt-20">
        <EmergencyBanner />
      </div>

      {/* Hero: Joy, the guide your members meet */}
      <section className="px-4 pt-6 sm:px-6 sm:pt-10">
        <div className="mx-auto grid max-w-6xl overflow-hidden rounded-[2rem] bg-[#f3f7fa] sm:rounded-[2.5rem] lg:grid-cols-[1.15fr_0.85fr]">
          <Rise className="px-6 pb-10 pt-10 sm:px-10 sm:pt-14 lg:self-center lg:py-16 lg:pl-14 lg:pr-4">
            <p className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 text-sm font-semibold ring-1 ring-inset ring-rh-ink/10">
              <span className="h-2 w-2 rounded-full bg-rh-lime" aria-hidden />
              Rehabify Care for HMOs
            </p>
            <h1 className="mt-6 text-[40px] font-bold leading-[1.04] tracking-tight sm:text-[58px]">
              Rehabilitation your members can start today.
            </h1>
            <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-rh-ink/70 sm:text-lg">
              A short video check on any phone. Rules signed off by licensed physiotherapists send each member to the right care, with a person
              one tap away.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <a href="#apply" className={primaryButton}>
                Become a partner
              </a>
              {CARE_DEMO_LIVE ? (
                <Link href="/care/demo" onClick={() => trackCare("demo_click")} className={secondaryButton}>
                  Try the demo
                </Link>
              ) : (
                <a href="/organisations#demo" onClick={() => trackCare("demo_click")} className={secondaryButton}>
                  Book a demo
                </a>
              )}
              {whatsapp && (
                <a href={whatsapp} target="_blank" rel="noopener" onClick={() => trackCare("whatsapp_click")} className={secondaryButton}>
                  <WhatsApp className="h-4 w-4" />
                  Chat on WhatsApp
                </a>
              )}
            </div>
            <p className="mt-5 text-sm text-rh-ink/60">
              Already a partner?{" "}
              <Link href="/hmo/login" className="font-semibold text-rh-ink underline underline-offset-2">
                Partner sign in
              </Link>
            </p>
          </Rise>
          <JoyHeroVideo />
        </div>
      </section>

      {/* The member journey, on a phone */}
      <section id="pathway" className="scroll-mt-24 px-4 pt-20 sm:px-6 lg:pt-28">
        <div className="mx-auto max-w-6xl">
          <Heading title="What your members go through." lead="Five steps on any phone, usually in about ten minutes." />
          <JourneyPlayer steps={PATHWAY} />
          <div className="mt-10 flex flex-col gap-4 rounded-[1.5rem] bg-rh-ink p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <p className="flex items-start gap-3 text-[15px] font-semibold leading-relaxed sm:items-center">
              <MessageCircle className="mt-0.5 h-5 w-5 shrink-0 text-rh-lime sm:mt-0" />
              Members can ask for a person at any step. That always reaches a Rehabify physiotherapist.
            </p>
            <span
              aria-hidden
              className="inline-flex h-10 shrink-0 items-center gap-2 self-start rounded-full bg-white px-4 text-sm font-semibold text-rh-ink sm:self-auto"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Talk to a person
            </span>
          </div>
        </div>
      </section>

      {/* Where a member can land */}
      <section className="px-4 pt-20 sm:px-6 lg:pt-28">
        <div className="mx-auto max-w-6xl">
          <Heading
            title="Three places a member can land."
            lead="The rules pick one from the member's answers. AI never makes this decision, and unclear answers always go to a physiotherapist."
          />
          <CareRouting />
        </div>
      </section>

      {/* Joy's languages */}
      <section className="px-4 pt-20 sm:px-6 lg:pt-28">
        <div className="mx-auto max-w-6xl rounded-[2rem] bg-rh-ink px-5 py-14 text-white sm:rounded-[2.5rem] sm:px-10 lg:px-14 lg:py-20">
          <h2 className="max-w-2xl text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">Joy speaks their language.</h2>
          <p className="mt-4 max-w-xl text-[17px] leading-relaxed text-white/70">
            English today. Pidgin, Yoruba, Igbo and Hausa follow once each has passed review. Tap a card to hear Joy.
          </p>
          <LanguageStrip />
        </div>
      </section>

      {/* The HMO portal */}
      <section className="px-4 pt-20 sm:px-6 lg:pt-28">
        <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-[0.7fr_1.3fr] lg:gap-14">
          <div>
            <h2 className="text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">Watch uptake and outcomes, live.</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-rh-ink/70">
              Make member links, import your roster, and see who started, finished and improved, with a usage statement each month.
            </p>
            <p className="mt-4 flex items-start gap-2.5 text-[15px] leading-relaxed text-rh-ink/60">
              <Lock className="mt-1 h-4 w-4 shrink-0" />
              Totals and Rehabify IDs only. Never a member&apos;s answers.
            </p>
          </div>
          <PortalShowcase />
        </div>
      </section>

      {/* Why partner */}
      <section className="px-4 pt-20 sm:px-6 lg:pt-28">
        <div className="mx-auto max-w-6xl">
          <Heading title="Why HMOs partner with Rehabify." />
          <ul className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {BENEFITS.map((b) => (
              <li key={b.title} className="flex items-start gap-4">
                <IconTile icon={b.icon} />
                <div>
                  <h3 className="text-lg font-bold leading-snug">{b.title}</h3>
                  <p className="mt-1 text-[15px] leading-relaxed text-rh-ink/65">{b.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Trust and safety */}
      <section className="px-4 pt-20 sm:px-6 lg:pt-28">
        <div className="mx-auto max-w-6xl rounded-[2rem] bg-white px-5 py-12 ring-1 ring-inset ring-rh-ink/[0.06] sm:rounded-[2.5rem] sm:px-10 lg:px-14 lg:py-16">
          <Heading title="Trust and safety." />
          <ul className="mt-10 grid gap-x-12 gap-y-8 md:grid-cols-2">
            {TRUST.map((t) => (
              <li key={t.title} className="flex items-start gap-4">
                <IconTile icon={t.icon} />
                <div>
                  <h3 className="text-lg font-bold leading-snug">{t.title}</h3>
                  <p className="mt-1 text-[15px] leading-relaxed text-rh-ink/65">{t.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How partnering works */}
      <section className="px-4 pt-20 sm:px-6 lg:pt-28">
        <div className="mx-auto max-w-6xl">
          <Heading title="How partnering works." />
          <ol className="relative mt-10 grid gap-8 md:grid-cols-3 md:gap-6">
            <span aria-hidden className="absolute left-[22px] right-[calc(33.333%-38px)] top-[22px] hidden h-0.5 bg-rh-ink/10 md:block" />
            {PARTNER_STEPS.map((s) => (
              <li key={s.title} className="relative flex gap-4 md:block">
                <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rh-ink">
                  <s.icon className="h-4 w-4 text-rh-lime" />
                </span>
                <div className="md:mt-5">
                  <h3 className="text-xl font-bold">{s.title}</h3>
                  <p className="mt-1.5 max-w-xs text-[15px] leading-relaxed text-rh-ink/65">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Questions */}
      <section id="faqs" className="scroll-mt-24 px-4 pt-20 sm:px-6 lg:pt-28">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <h2 className="text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">Questions HMOs ask.</h2>
          <FaqList items={FAQS} />
        </div>
      </section>

      {/* Application */}
      <section id="apply" className="scroll-mt-24 px-4 py-20 sm:px-6 lg:py-28" aria-labelledby="apply-heading">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <div>
            <h2 id="apply-heading" className="text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">
              Apply to partner.
            </h2>
            <p className="mt-4 text-[17px] leading-relaxed text-rh-ink/70">
              It takes about five minutes. Have your NHIA operating licence and CAC certificate ready as PDF or photo files.
            </p>
            <p className="mt-4 text-[15px] leading-relaxed text-rh-ink/60">
              We review every application within {REVIEW_BUSINESS_DAYS} business days and call or email you to agree a pilot.
            </p>
            <a href="#pathway" className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold underline underline-offset-2">
              See the member journey again
              <ArrowDown className="h-3.5 w-3.5" />
            </a>
          </div>
          <HmoApplicationWizard />
        </div>
      </section>
    </div>
  );
}

function Heading({ title, lead }: { title: string; lead?: ReactNode }) {
  return (
    <div>
      <h2 className="max-w-3xl text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">{title}</h2>
      {lead && <p className="mt-4 max-w-xl text-[17px] leading-relaxed text-rh-ink/70">{lead}</p>}
    </div>
  );
}

function IconTile({ icon: Icon }: { icon: ComponentType<{ className?: string }> }) {
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rh-lime">
      <Icon className="h-5 w-5 text-rh-ink" />
    </span>
  );
}
