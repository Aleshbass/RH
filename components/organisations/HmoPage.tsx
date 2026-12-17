"use client";

/**
 * /organisations/hmos: the HMO partnership page (Rehabify Care, build prompt P2). Emergency line,
 * hero, why partner, how partnering works, how the member pathway works, trust and safety,
 * questions, then the application (#apply). Copy is ours; claims marked CLAIM-TO-VALIDATE stay
 * soft until pilot data backs them.
 */
import Link from "next/link";
import { useEffect, type ComponentType } from "react";
import {
  ArrowDown,
  ArrowRight,
  BadgeCheck,
  BarChart3,
  ClipboardCheck,
  ClipboardList,
  Clock,
  HeartHandshake,
  Info,
  Lock,
  MapPinned,
  MessageCircle,
  MonitorPlay,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  Target,
  UserCheck,
  WhatsApp,
} from "@/components/icons";
import { HmoApplicationWizard } from "./HmoApplicationWizard";
import {
  CARE_DEMO_LIVE,
  EmergencyBanner,
  FaqList,
  Rise,
  SectionHeading,
  partnershipsWhatsAppUrl,
  primaryButton,
  secondaryButton,
  trackCare,
} from "./ui";
import { REVIEW_BUSINESS_DAYS } from "@/lib/care/hmoApplication";

type Card = { icon: ComponentType<{ className?: string }>; title: string; body: string };

// CLAIM-TO-VALIDATE: each of these six stays as a soft promise until pilot data backs it
const BENEFITS: Card[] = [
  { icon: Clock, title: "Faster access to rehabilitation", body: "Members start a guided check the same day, on their own phone, instead of waiting for a first appointment." },
  { icon: Target, title: "The right level of care, every time", body: "Rules written by licensed physiotherapists send each member to a home programme, a physiotherapist or urgent help." },
  { icon: ClipboardList, title: "Fewer avoidable referrals, shorter waits", body: "Members who can safely manage at home get a programme, so your providers see the people who need them." },
  { icon: Smartphone, title: "Works in any phone browser", body: "No app to download. Built for low data, and it falls back to text when video can't load." },
  { icon: BarChart3, title: "Live uptake and outcomes", body: "See who started, finished and improved, as totals. Never individual answers." },
  { icon: MapPinned, title: "Routes to your approved providers", body: "In-person and home visits can go to the provider network you share with us." },
];

const PARTNER_STEPS = [
  { title: "Apply", body: `Send your details, NHIA licence and CAC certificate. We review within ${REVIEW_BUSINESS_DAYS} business days.` },
  { title: "Onboard", body: "Accept the data agreement, add your team and provider network, and try the member journey yourself." },
  { title: "Go live", body: "Share verified links with members through your own channels. We switch your pilot on together." },
];

const PATHWAY: Card[] = [
  { icon: UserCheck, title: "Verified access", body: "Members open a link from you and confirm their phone number. No one else can use it." },
  { icon: ShieldCheck, title: "Safety screening first", body: "Red-flag questions come before anything else. Anyone who needs urgent care is told what to do straight away." },
  { icon: MonitorPlay, title: "A guided assessment", body: "Joy, our AI guide, asks short questions on video, with captions and a text-only option." },
  { icon: Stethoscope, title: "A rules-based decision", body: "Fixed rules signed off by licensed physiotherapists choose the level of care. AI never makes this decision." },
  { icon: HeartHandshake, title: "Care and follow-up", body: "A home programme with check-ins from Joy on WhatsApp, or a Rehabify physiotherapist by video, at a clinic or at home." },
];

const TRUST: Card[] = [
  { icon: BadgeCheck, title: "Licensed physiotherapists", body: "Every Rehabify physiotherapist is licensed by the Medical Rehabilitation Therapists Board of Nigeria, checked against the board's register." },
  { icon: ClipboardCheck, title: "Clinician-approved rules", body: "Each version of a pathway is signed off by a licensed physiotherapist and frozen. Changes mean a new version and a new sign-off." },
  { icon: Info, title: "Honest about AI", body: "Joy tells members she is an AI guide. She never diagnoses, never decides the level of care, and hands over to a person whenever asked." },
  { icon: Lock, title: "Member data stays private", body: "Rehabify clinicians see members' answers. Your team sees totals and Rehabify IDs unless a member agrees to share. Video and voice providers never receive member data." },
];

// DRAFT ANSWERS FOR REVIEW (owner, clinical lead and counsel) before they're relied on in sales
const FAQS = [
  { question: "Is it AI?", answer: "Partly. Joy, the guide who asks the questions, is an AI and says so. The decision about the level of care is made by fixed rules that licensed physiotherapists wrote and signed off, not by AI." },
  { question: "Who decides the level of care?", answer: "The pathway's rules, written and signed off by licensed physiotherapists. If an answer is missing or unclear, the member goes to a physiotherapist, never to a self-guided plan." },
  { question: "What about emergencies?", answer: "Safety questions come first. If a member's answers point to something urgent, they see clear instructions straight away (call Rehabify on 0806 152 5811 or go to the nearest hospital) and a Rehabify clinician is alerted. Video is never needed for that screen." },
  { question: "Can members talk to a clinician?", answer: "Yes, at any step. A \"Talk to a clinician\" button is on every screen, and using it always creates a request for a Rehabify physiotherapist." },
  { question: "How is member data protected?", answer: "Members' answers are seen by Rehabify clinicians. Your team sees totals and Rehabify IDs, not answers, unless a member agrees to share their outcome with you. The videos are recorded once and are the same for everyone, so video and AI voice providers never receive member information." },
  { question: "Which languages does it support?", answer: "English at launch. Nigerian Pidgin, Yoruba and Hausa are next, and Igbo will follow as text." },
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

      {/* Hero */}
      <section className="px-4 pb-16 pt-14 sm:px-6 sm:pt-20 lg:pb-24">
        <div className="mx-auto max-w-6xl">
          <Rise>
            <p className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 text-sm font-semibold ring-1 ring-inset ring-rh-ink/10">
              <span className="h-2 w-2 rounded-full bg-rh-lime" aria-hidden />
              Rehabify Care for HMOs
            </p>
            <h1 className="mt-6 max-w-3xl text-[40px] font-bold leading-[1.04] tracking-tight sm:text-[60px]">
              Rehabilitation your members can start today.
            </h1>
            <p className="mt-5 max-w-2xl text-[17px] leading-relaxed text-rh-ink/70 sm:text-lg">
              A video-guided physiotherapy check that sends each member to the right level of care: a home programme, a licensed physiotherapist,
              or urgent help. Built on rules that physiotherapists sign off, with a person one tap away at every step.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <a href="#apply" className={primaryButton}>
                Become a partner
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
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
        </div>
      </section>

      {/* Why partner */}
      <section className="px-4 pb-20 sm:px-6 lg:pb-28">
        <div className="mx-auto max-w-6xl">
          <SectionHeading title="Why partner with Rehabify." lead="Rehabilitation that starts sooner, at the right level, and shows you what happened." />
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {BENEFITS.map((card, i) => (
              <Rise key={card.title} delay={i * 0.05} className="flex">
                <InfoCard card={card} />
              </Rise>
            ))}
          </div>
        </div>
      </section>

      {/* How partnering works */}
      <section className="px-4 pb-20 sm:px-6 lg:pb-28">
        <div className="mx-auto max-w-6xl">
          <SectionHeading title="How partnering works." />
          <ol className="mt-10 grid gap-4 md:grid-cols-3">
            {PARTNER_STEPS.map((s, i) => (
              <Rise key={s.title} delay={i * 0.06} className="flex">
                <li className="flex w-full flex-col rounded-[1.75rem] bg-rh-ink p-6 text-white sm:p-7">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rh-lime text-base font-bold text-rh-ink">{i + 1}</span>
                  <h3 className="mt-5 text-xl font-bold">{s.title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-white/75">{s.body}</p>
                </li>
              </Rise>
            ))}
          </ol>
        </div>
      </section>

      {/* How the care pathway works */}
      <section id="pathway" className="scroll-mt-24 px-4 pb-20 sm:px-6 lg:pb-28">
        <div className="mx-auto max-w-6xl">
          <SectionHeading title="What your members go through." lead="Five steps, on any phone, usually in about ten minutes." />
          <ol className="mt-10 space-y-3">
            {PATHWAY.map((card, i) => (
              <Rise key={card.title} delay={i * 0.04}>
                <li className="flex items-start gap-4 rounded-[1.5rem] bg-white p-5 ring-1 ring-inset ring-rh-ink/[0.06] sm:p-6">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rh-lime">
                    <card.icon className="h-5 w-5 text-rh-ink" />
                  </span>
                  <div>
                    <h3 className="text-lg font-bold">
                      <span className="text-rh-ink/45">{i + 1}. </span>
                      {card.title}
                    </h3>
                    <p className="mt-1 text-[15px] leading-relaxed text-rh-ink/70">{card.body}</p>
                  </div>
                </li>
              </Rise>
            ))}
          </ol>
          <Rise delay={0.1}>
            <p className="mt-4 flex items-center gap-3 rounded-[1.5rem] bg-rh-ink p-5 text-[15px] font-semibold text-white sm:p-6">
              <MessageCircle className="h-5 w-5 shrink-0 text-rh-lime" />
              Members can ask for a person at any step. That always reaches a Rehabify physiotherapist.
            </p>
          </Rise>
        </div>
      </section>

      {/* Trust and safety */}
      <section className="px-4 pb-20 sm:px-6 lg:pb-28">
        <div className="mx-auto max-w-6xl">
          <SectionHeading title="Trust and safety." />
          <div className="mt-10 grid gap-4 md:grid-cols-2">
            {TRUST.map((card, i) => (
              <Rise key={card.title} delay={i * 0.05} className="flex">
                <InfoCard card={card} />
              </Rise>
            ))}
          </div>
        </div>
      </section>

      {/* Questions */}
      <section id="faqs" className="scroll-mt-24 px-4 pb-20 sm:px-6 lg:pb-28">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <Rise>
            <h2 className="text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">Questions HMOs ask.</h2>
          </Rise>
          <Rise delay={0.06}>
            <FaqList items={FAQS} />
          </Rise>
        </div>
      </section>

      {/* Application */}
      <section id="apply" className="scroll-mt-24 px-4 pb-20 sm:px-6 lg:pb-28" aria-labelledby="apply-heading">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <Rise>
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
          </Rise>
          <Rise delay={0.06}>
            <HmoApplicationWizard />
          </Rise>
        </div>
      </section>
    </div>
  );
}

function InfoCard({ card }: { card: Card }) {
  const Icon = card.icon;
  return (
    <article className="flex w-full flex-col rounded-[1.75rem] bg-white p-6 ring-1 ring-inset ring-rh-ink/[0.06] sm:p-7">
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rh-lime">
        <Icon className="h-5 w-5 text-rh-ink" />
      </span>
      <h3 className="mt-5 text-lg font-bold leading-snug">{card.title}</h3>
      <p className="mt-2 text-[15px] leading-relaxed text-rh-ink/70">{card.body}</p>
    </article>
  );
}
