"use client";

/**
 * /organisations/hmos: the HMO partnership page (Rehabify Care, build prompt P2).
 *
 * Rebuilt 24 Dec 2026 on the pattern of nollahealth.com as it behaves on a phone (owner's brief):
 * an off-white page, a full-bleed photo hero, then panels with 40px rounded tops that slide up over
 * each other while the one underneath dims (StackPanel), an endless strip of tall cards, a typed
 * WhatsApp check-in, an orbit, and a large rounded Joy card. Centred text, short lines, real footage
 * only: Joy's clips, phone and portal recordings on our demo HMO, and frames from our own films.
 * Claims marked CLAIM-TO-VALIDATE stay soft until pilot data backs them.
 */
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  BadgeCheck,
  ChevronRight,
  ClipboardCheck,
  FileSignature,
  HeartHandshake,
  Info,
  ListChecks,
  Lock,
  Phone,
  Send,
  ShieldCheck,
  UserCheck,
  Users,
  Video,
  WhatsApp,
} from "@/components/icons";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";
import { REVIEW_BUSINESS_DAYS } from "@/lib/care/hmoApplication";
import { HmoApplicationWizard } from "./HmoApplicationWizard";
import { CARE_DEMO_LIVE, partnershipsWhatsAppUrl, trackCare } from "./ui";
import { CareOrbit } from "./hmo/CareOrbit";
import { CheckInChat } from "./hmo/CheckInChat";
import { JoyPhone, HearJoyButton } from "./hmo/JoyPhone";
import { JoyTrustCard } from "./hmo/JoyTrustCard";
import { JourneyPlayer, type JourneyStep } from "./hmo/JourneyPlayer";
import { CARE_TEAM_IMAGE, HERO_IMAGE } from "./hmo/media";
import { PortalShowcase } from "./hmo/PortalShowcase";
import { HeroDrift, StackPanel } from "./hmo/Stack";
import { StoryStrip } from "./hmo/StoryStrip";

type Item = { icon: ComponentType<{ className?: string }>; title: string; body: string };

/** The page's off-white (nollahealth.com uses #eeeeee) */
const OFF_WHITE = "bg-[#eeeeec]";
/** Panel padding: the extra bottom space is what the next panel slides over */
const PANEL = "px-5 pb-[calc(3.5rem+40px)] pt-14 sm:px-8 lg:px-20 lg:pb-[calc(7rem+80px)] lg:pt-28";

const H_PRODUCT = "text-[44px] font-semibold leading-[1.08] tracking-[-0.02em] sm:text-[56px] lg:text-[64px]";
const H_SECTION = "text-[32px] font-semibold leading-[1.15] tracking-[-0.02em] lg:text-[48px]";
const LEAD = "text-[16px] leading-[1.45] text-rh-ink/65 text-balance lg:text-[18px]";

const darkPill =
  "inline-flex h-12 items-center justify-center gap-2 rounded-full bg-rh-ink px-6 text-[15px] font-semibold text-white transition-colors hover:bg-rh-ink-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink focus-visible:ring-offset-2";
const outlinePill =
  "inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold text-rh-ink ring-1 ring-inset ring-rh-ink/25 transition-colors hover:bg-rh-ink/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink";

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
    body: "Joy asks short questions on video, with captions and a text-only option.",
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
    body: "A home programme with Joy's check-ins on WhatsApp, or a Rehabify physiotherapist by video, at a clinic or at home.",
    clip: "followup",
    shows: "the member's plan with a 3D exercise, then Joy's check-in asking about pain",
  },
];

const TRUST: Item[] = [
  { icon: BadgeCheck, title: "Licensed physiotherapists", body: "Every one is licensed by the MRTB of Nigeria and checked on its register." },
  { icon: ClipboardCheck, title: "Signed-off rules", body: "Each pathway version is signed off and frozen. A change needs a new sign-off." },
  { icon: Info, title: "Honest about AI", body: "Joy says she is an AI. She never diagnoses or decides the level of care." },
  { icon: Lock, title: "Private by default", body: "Your team sees totals and Rehabify IDs, never a member's answers." },
];

const PARTNER_STEPS: Item[] = [
  { icon: FileSignature, title: "Apply", body: `Your details, NHIA licence and CAC certificate. We reply within ${REVIEW_BUSINESS_DAYS} business days.` },
  { icon: Users, title: "Onboard", body: "Accept the data agreement, add your team and providers, and try the journey yourself." },
  { icon: Send, title: "Go live", body: "Share verified links with your members. We switch your pilot on together." },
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
  const reduce = useReducedMotion();
  const [joySound, setJoySound] = useState(false);
  const whatsapp = partnershipsWhatsAppUrl("Hello Rehabify, I'd like to talk about Rehabify Care for our HMO.");

  const demoButton = (className: string) =>
    CARE_DEMO_LIVE ? (
      <Link href="/care/demo" onClick={() => trackCare("demo_click")} className={className}>
        Try the demo
      </Link>
    ) : (
      <a href="/organisations#demo" onClick={() => trackCare("demo_click")} className={className}>
        Book a demo
      </a>
    );

  return (
    <div className="min-h-screen overflow-x-clip bg-rh-ink text-rh-ink">
      {/* Hero: a full-bleed photo, white words, centred */}
      <HeroDrift>
        <section className="relative isolate flex min-h-[640px] flex-col items-center justify-center overflow-hidden px-5 pb-[calc(5.5rem+40px)] pt-32 text-center text-white sm:min-h-[700px] lg:min-h-[100svh] lg:pb-[calc(6rem+80px)]">
          <motion.div
            aria-hidden
            className="absolute inset-0 -z-20"
            initial={false}
            animate={reduce ? undefined : { scale: [1, 1.08] }}
            transition={{ duration: 22, repeat: Infinity, repeatType: "reverse", ease: "easeInOut" }}
          >
            <Image src={HERO_IMAGE} alt="" fill priority unoptimized sizes="100vw" className="object-cover object-[80%_50%] lg:object-center" />
          </motion.div>
          <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(11,19,18,0.62)_0%,rgba(11,19,18,0.5)_45%,rgba(11,19,18,0.78)_100%)]" />

          <p className="rounded-full bg-white/15 px-3.5 py-1.5 text-[13px] font-semibold ring-1 ring-inset ring-white/20">Rehabify Care for HMOs</p>
          <h1 className="mt-4 max-w-[15ch] text-[40px] font-semibold leading-[1.08] tracking-[-0.02em] sm:text-[56px] lg:text-[76px]">
            Rehabilitation your members can start today.
          </h1>
          <p className="mt-4 max-w-[34ch] text-[15px] leading-[1.45] text-white/75 sm:text-[17px]">
            Video-guided physiotherapy on any phone, with a person one tap away.
          </p>
          <div className="mt-7 flex w-full max-w-xs flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
            <a
              href="#apply"
              className="inline-flex h-12 items-center justify-center rounded-full bg-white px-6 text-[15px] font-semibold text-rh-ink transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Become a partner
            </a>
            {demoButton(
              "inline-flex h-12 items-center justify-center rounded-full px-6 text-[15px] font-semibold text-white ring-1 ring-inset ring-white/45 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
            )}
          </div>
          <p className="mt-5 text-[13px] text-white/65">
            Already a partner?{" "}
            <Link href="/hmo/login" className="font-semibold text-white underline underline-offset-2">
              Partner sign in
            </Link>
          </p>

          <p className="absolute inset-x-5 bottom-[calc(1.25rem+40px)] text-[12px] leading-snug text-white/65 lg:bottom-[calc(1.5rem+80px)]">
            If this is an emergency, call Rehabify on{" "}
            <a href={`tel:${REHABIFY_PHONE_TEL}`} className="inline-flex items-center gap-1 font-semibold text-white underline-offset-2 hover:underline">
              <Phone className="h-3 w-3" aria-hidden />
              {REHABIFY_PHONE}
            </a>{" "}
            or go to the nearest hospital now.
          </p>
        </section>
      </HeroDrift>

      {/* Meet Joy, then the strip of real screens */}
      <StackPanel z={1} className={`${OFF_WHITE} ${PANEL}`} labelledBy="joy-heading">
        <div className="mx-auto grid max-w-6xl items-center gap-6 lg:grid-cols-2 lg:gap-16">
          <div className="text-center lg:order-2">
            <h2 id="joy-heading" className={H_PRODUCT}>
              Meet Joy.
            </h2>
            <p className={`mx-auto mt-3 max-w-[30ch] ${LEAD}`}>Your members&apos; guide through a short video check. She asks. Physiotherapists decide.</p>
            <Chips items={["Captions", "Text-only option", "Any phone, no app", "Low data", "Talk to a person"]} className="mt-5" />
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <HearJoyButton sound={joySound} onSoundChange={setJoySound} />
              <a href="#pathway" className={outlinePill}>
                See the journey
              </a>
            </div>
            <p className="mt-4 text-[13px] text-rh-ink/50">Joy is an AI and says so. She never diagnoses.</p>
          </div>
          <div className="lg:order-1">
            <JoyPhone sound={joySound} onSoundChange={setJoySound} />
          </div>
        </div>

        <div className="mt-20 text-center lg:mt-32">
          <h2 className={H_SECTION}>See it on their phone.</h2>
          <p className={`mx-auto mt-3 max-w-[32ch] ${LEAD}`}>Real screens from the member journey, and Joy in five languages. Tap any card.</p>
        </div>
        <div className="-mx-5 mt-9 sm:-mx-8 lg:-mx-20 lg:mt-12">
          <StoryStrip />
        </div>
      </StackPanel>

      {/* The five steps, played on a phone */}
      <StackPanel z={2} id="pathway" labelledBy="pathway-heading" className={`bg-[linear-gradient(to_right,#eef4ea_37%,#cfeec6_100%)] ${PANEL}`}>
        <div className="mx-auto max-w-6xl">
          <div className="text-center">
            <h2 id="pathway-heading" className={H_PRODUCT}>
              What your members go through.
            </h2>
            <p className={`mx-auto mt-3 max-w-[30ch] ${LEAD}`}>Five steps on any phone. Usually about ten minutes.</p>
          </div>
          <JourneyPlayer steps={PATHWAY} />
        </div>
      </StackPanel>

      {/* A person is one tap away: Joy's WhatsApp check-in, typed out */}
      <StackPanel z={3} labelledBy="person-heading" className="overflow-hidden bg-rh-ink">
        <div className="relative isolate flex min-h-[100svh] flex-col items-center justify-center px-5 pb-[calc(3.5rem+40px)] pt-16 text-center text-white sm:px-8 lg:min-h-[95svh] lg:pb-[calc(5rem+80px)] lg:pt-24">
          <Image src={CARE_TEAM_IMAGE} alt="" fill unoptimized sizes="100vw" className="-z-20 object-cover object-[62%_30%]" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(11,19,18,0.72)_0%,rgba(11,19,18,0.82)_60%,rgba(11,19,18,0.9)_100%)]" />
          <h2 id="person-heading" className={`${H_SECTION} text-white`}>
            A person is one tap away.
          </h2>
          <div className="mt-8 flex w-full justify-center">
            <CheckInChat />
          </div>
          <p className="mt-7 max-w-[36ch] text-[15px] leading-[1.45] text-white/75 lg:text-[17px]">
            Members can ask for a person at any step, and Joy checks in on WhatsApp between visits. Anything worrying goes to a Rehabify physiotherapist.
          </p>
          <Chips dark items={["Talk to a person", "WhatsApp check-ins", "Red flags alert a clinician", "Reply STOP any time"]} className="mt-5" />
          <a
            href="#apply"
            className="mt-7 inline-flex h-12 items-center justify-center rounded-full bg-white px-6 text-[15px] font-semibold text-rh-ink transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Become a partner
          </a>
        </div>
      </StackPanel>

      {/* Where members land, and who decides */}
      <StackPanel z={4} labelledBy="orbit-heading" className={`${OFF_WHITE} ${PANEL}`}>
        <div className="mx-auto grid max-w-6xl items-center gap-8 lg:grid-cols-2 lg:gap-16">
          <CareOrbit />
          <div className="text-center lg:order-first">
            <h2 id="orbit-heading" className={H_SECTION}>
              Three places a member can land.
            </h2>
            <p className={`mx-auto mt-3 max-w-[36ch] ${LEAD}`}>
              From the first question to recovery, the rules pick the level of care. AI never does, and unclear answers always go to a physiotherapist.
            </p>
          </div>
        </div>

        <div className="mx-auto mt-16 max-w-6xl lg:mt-28">
          <JoyTrustCard>
            <h3 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] lg:text-[44px]">Joy guides. Physiotherapists decide.</h3>
            <p className="mt-3 text-[15px] leading-[1.45] text-rh-ink/65 lg:text-[17px]">
              Every rule is signed off by a licensed physiotherapist, and a person takes over whenever a member asks.
            </p>
            <a href="#apply" className={`mt-6 ${darkPill}`}>
              Apply to partner
            </a>
          </JoyTrustCard>
          <ul className="mt-10 grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:mt-14 lg:grid-cols-4">
            {TRUST.map((t) => (
              <li key={t.title} className="flex items-start gap-3.5 text-left">
                <IconTile icon={t.icon} />
                <div>
                  <h3 className="text-[16px] font-semibold leading-snug">{t.title}</h3>
                  <p className="mt-0.5 text-[14px] leading-[1.45] text-rh-ink/60">{t.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </StackPanel>

      {/* The HMO portal */}
      <StackPanel z={5} labelledBy="portal-heading" className={`bg-white ${PANEL}`}>
        <div className="mx-auto max-w-5xl text-center">
          <h2 id="portal-heading" className={H_SECTION}>
            Watch uptake and outcomes, live.
          </h2>
          {/* CLAIM-TO-VALIDATE: the chips stay soft promises until pilot data backs them */}
          <p className={`mx-auto mt-3 max-w-[34ch] ${LEAD}`}>Make member links, import your roster, and see who started, finished and improved.</p>
          <Chips items={["Same-day start", "Fewer avoidable referrals", "Your provider network", "Monthly usage statement"]} className="mt-5" />
          <div className="mt-10 text-left lg:mt-14">
            <PortalShowcase />
          </div>
          <p className="mx-auto mt-5 max-w-[34ch] text-[14px] text-rh-ink/60">
            <Lock className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px" />
            Totals and Rehabify IDs only. Never a member&apos;s answers.
          </p>
        </div>
      </StackPanel>

      {/* Questions, then the application */}
      <StackPanel z={6} last id="apply" labelledBy="apply-heading" className={`${OFF_WHITE} px-5 pb-20 pt-14 sm:px-8 lg:px-20 lg:pb-28 lg:pt-28`}>
        <div id="faqs" className="mx-auto max-w-xl scroll-mt-24">
          <p className="text-[15px] text-rh-ink/55">Questions HMOs ask</p>
          <Faq items={FAQS} />
        </div>

        <div className="mx-auto mt-20 grid max-w-6xl gap-10 lg:mt-28 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
          <div className="text-center lg:text-left">
            <h2 id="apply-heading" className={H_SECTION}>
              Apply to partner.
            </h2>
            <p className={`mx-auto mt-3 max-w-[34ch] lg:mx-0 ${LEAD}`}>About five minutes. Have your NHIA operating licence and CAC certificate ready as PDF or photo files.</p>
            <ol className="mx-auto mt-8 max-w-sm space-y-5 text-left lg:mx-0">
              {PARTNER_STEPS.map((s) => (
                <li key={s.title} className="flex items-start gap-3.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rh-ink">
                    <s.icon className="h-4 w-4 text-rh-lime" />
                  </span>
                  <div>
                    <h3 className="text-[16px] font-semibold">{s.title}</h3>
                    <p className="mt-0.5 text-[14px] leading-[1.45] text-rh-ink/60">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            {whatsapp && (
              <a href={whatsapp} target="_blank" rel="noopener" onClick={() => trackCare("whatsapp_click")} className={`mt-8 ${outlinePill}`}>
                <WhatsApp className="h-4 w-4" />
                Chat on WhatsApp
              </a>
            )}
          </div>
          <HmoApplicationWizard />
        </div>
      </StackPanel>
    </div>
  );
}

function Chips({ items, className = "", dark = false }: { items: string[]; className?: string; dark?: boolean }) {
  return (
    <ul className={`flex flex-wrap justify-center gap-2 ${className}`}>
      {items.map((c) => (
        <li
          key={c}
          className={`rounded-full px-3 py-1.5 text-[13px] font-medium ${dark ? "bg-white/12 text-white/85 ring-1 ring-inset ring-white/15" : "bg-rh-ink/[0.07] text-rh-ink/80"}`}
        >
          {c}
        </li>
      ))}
    </ul>
  );
}

function Faq({ items }: { items: ReadonlyArray<{ question: string; answer: string }> }) {
  return (
    <div className="mt-3 border-b border-rh-ink/10">
      {items.map((item) => (
        <details key={item.question} className="group border-t border-rh-ink/10">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-4 text-[16px] font-medium leading-snug [&::-webkit-details-marker]:hidden">
            {item.question}
            <ChevronRight className="h-4 w-4 shrink-0 text-rh-ink/70 transition-transform duration-300 group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
          </summary>
          <p className="-mt-1 pb-5 text-[15px] leading-relaxed text-rh-ink/65">{item.answer}</p>
        </details>
      ))}
    </div>
  );
}

function IconTile({ icon: Icon }: { icon: ComponentType<{ className?: string }> }): ReactNode {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rh-lime">
      <Icon className="h-[18px] w-[18px] text-rh-ink" />
    </span>
  );
}
