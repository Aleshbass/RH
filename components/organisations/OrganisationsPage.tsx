"use client";

/**
 * /organisations: Rehabify Care for organisations (build prompt P2). Who it's for (HMOs live,
 * hospitals and clinics and employers on their own pages, other groups coming soon), how a pilot
 * works, and a demo request (#demo) that lands in Admin › Partners › Inquiries.
 */
import Link from "next/link";
import { useState, type ComponentType, type FormEvent } from "react";
import {
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  HandHeart,
  Home,
  Landmark,
  Loader2,
  Stethoscope,
  Users,
} from "@/components/icons";
import { Rise, SectionHeading, primaryButton, trackCare } from "./ui";
import { cn } from "@/lib/utils";

type Segment = {
  title: string;
  body: string;
  icon: ComponentType<{ className?: string }>;
  href?: string;
  status: "live" | "soon";
};

const SEGMENTS: Segment[] = [
  { title: "HMOs", body: "Verified member links, a guided rehabilitation check and live outcomes for your scheme.", icon: Landmark, href: "/organisations/hmos", status: "live" },
  { title: "Hospitals and clinics", body: "Refer patients to licensed physiotherapists and track every referral.", icon: Stethoscope, href: "/partnerships", status: "live" },
  { title: "Employers", body: "Keep your people healthy and at work with Rehabify for Work.", icon: Briefcase, href: "/platform/employers", status: "live" },
  { title: "Health schemes", body: "Community and state health schemes.", icon: Building2, status: "soon" },
  { title: "Faith-based groups", body: "Churches, mosques and their welfare teams.", icon: Users, status: "soon" },
  { title: "NGOs", body: "Programmes that support people back to health.", icon: HandHeart, status: "soon" },
  { title: "Estates and communities", body: "Residents' associations and gated estates.", icon: Home, status: "soon" },
];

const PILOT_STEPS = [
  { title: "See a demo", body: "We walk you through the member journey and your dashboard." },
  { title: "Pilot with one member group", body: "Start small, with an agreed number of members and clear success measures." },
  { title: "Review and roll out", body: "Look at the results together, then extend to more of your members." },
];

const ORG_TYPES = ["HMO", "Hospital or clinic", "Employer", "Health scheme", "Faith-based group", "NGO", "Estate or community", "Other"] as const;

export default function OrganisationsPage() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-rh-canvas text-rh-ink">
      {/* Hero */}
      <section className="px-4 pb-16 pt-32 sm:px-6 sm:pt-40 lg:pb-24">
        <div className="mx-auto max-w-6xl">
          <Rise>
            <h1 className="max-w-3xl text-[40px] font-bold leading-[1.04] tracking-tight sm:text-[60px]">
              Digital rehabilitation your members can start today.
            </h1>
            <p className="mt-5 max-w-2xl text-[17px] leading-relaxed text-rh-ink/70 sm:text-lg">
              Rehabify Care gives the people you look after a guided physiotherapy check on their own phone, then the right care: a home
              programme, a licensed physiotherapist, or urgent help.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a href="#demo" onClick={() => trackCare("demo_click")} className={primaryButton}>
                Request a demo
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
              </a>
              <a
                href="/organisations/hmos"
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white px-7 text-[15px] font-semibold text-rh-ink ring-1 ring-inset ring-rh-ink/10 transition-colors hover:bg-rh-ink/[0.04]"
              >
                For HMOs
              </a>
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

      {/* Who it's for */}
      <section className="px-4 pb-20 sm:px-6 lg:pb-28">
        <div className="mx-auto max-w-6xl">
          <SectionHeading title="Who it's for." />
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {SEGMENTS.map((segment, i) => (
              <Rise key={segment.title} delay={i * 0.04} className="flex">
                <li className="flex w-full">
                  <SegmentCard segment={segment} />
                </li>
              </Rise>
            ))}
          </ul>
        </div>
      </section>

      {/* How a pilot works */}
      <section className="px-4 pb-20 sm:px-6 lg:pb-28">
        <div className="mx-auto max-w-6xl">
          <SectionHeading title="How a pilot works." />
          <ol className="mt-10 grid gap-4 md:grid-cols-3">
            {PILOT_STEPS.map((s, i) => (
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

      {/* Demo request */}
      <section id="demo" className="scroll-mt-24 px-4 pb-20 sm:px-6 lg:pb-28" aria-labelledby="demo-heading">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <Rise>
            <h2 id="demo-heading" className="text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">
              Request a demo.
            </h2>
            <p className="mt-4 text-[17px] leading-relaxed text-rh-ink/70">Tell us a little about your organisation and we&apos;ll arrange a time.</p>
          </Rise>
          <Rise delay={0.06}>
            <DemoRequestForm />
          </Rise>
        </div>
      </section>
    </div>
  );
}

function SegmentCard({ segment }: { segment: Segment }) {
  const Icon = segment.icon;
  const inner = (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className={cn("flex h-11 w-11 items-center justify-center rounded-2xl", segment.status === "live" ? "bg-rh-lime" : "bg-rh-canvas")}>
          <Icon className="h-5 w-5 text-rh-ink" />
        </span>
        <span
          className={cn(
            "rounded-full px-2.5 py-1 text-xs font-bold",
            segment.status === "live" ? "bg-rh-ink text-white" : "bg-rh-canvas text-rh-ink/60"
          )}
        >
          {segment.status === "live" ? "Available" : "Coming soon"}
        </span>
      </div>
      <h3 className="mt-5 text-lg font-bold">{segment.title}</h3>
      <p className="mt-2 text-[15px] leading-relaxed text-rh-ink/70">{segment.body}</p>
      {segment.href && (
        <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-sm font-semibold">
          Learn more
          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-1" />
        </span>
      )}
    </>
  );
  const base = "flex w-full flex-col rounded-[1.75rem] bg-white p-6 ring-1 ring-inset ring-rh-ink/[0.06] sm:p-7";
  return segment.href ? (
    <a href={segment.href} className={cn(base, "group transition-colors hover:ring-rh-ink/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink")}>
      {inner}
    </a>
  ) : (
    <div className={cn(base, "opacity-80")} aria-label={`${segment.title}, coming soon`}>
      {inner}
    </div>
  );
}

const inputClass =
  "mt-1.5 block w-full rounded-xl border-0 bg-white px-4 py-3 text-[16px] text-rh-ink ring-1 ring-inset ring-rh-ink/15 placeholder:text-rh-ink/35 focus:outline-none focus:ring-2 focus:ring-rh-ink";

function DemoRequestForm() {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (state === "sending") return;
    const data = new FormData(e.currentTarget);
    const get = (k: string) => String(data.get(k) ?? "").trim();
    const name = get("name");
    const organization = get("organisation");
    const email = get("email");
    const type = get("type");
    if (!name || !organization || !email || !type) {
      setState("error");
      setError("Please fill in your name, organisation, type and work email.");
      return;
    }
    setState("sending");
    try {
      const res = await fetch("/api/book-demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, organization, email, message: `[Rehabify Care, ${type}] ${get("note")}`.trim() }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        throw new Error(body.error ?? body.message ?? "");
      }
      trackCare("demo_request_submit");
      setState("sent");
    } catch (err) {
      setState("error");
      setError(err instanceof Error && err.message ? err.message : "We couldn't send your request. Please try again.");
    }
  };

  if (state === "sent") {
    return (
      <div role="status" className="rounded-[2rem] bg-white p-6 ring-1 ring-inset ring-rh-ink/[0.06] sm:p-8">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-rh-lime">
          <Check className="h-5 w-5 text-rh-ink" />
        </span>
        <h3 className="mt-5 text-2xl font-bold">Thanks, we&apos;ve got it.</h3>
        <p className="mt-2 text-[15px] leading-relaxed text-rh-ink/70">Our partnerships team will email you to arrange a time.</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5 rounded-[2rem] bg-white p-5 ring-1 ring-inset ring-rh-ink/[0.06] sm:grid-cols-2 sm:p-8">
      <label className="block text-sm font-semibold">
        Your name
        <input name="name" required autoComplete="name" className={inputClass} />
      </label>
      <label className="block text-sm font-semibold">
        Organisation
        <input name="organisation" required autoComplete="organization" className={inputClass} />
      </label>
      <label className="block text-sm font-semibold">
        Type of organisation
        <select name="type" required defaultValue="" className={inputClass}>
          <option value="" disabled>
            Choose…
          </option>
          {ORG_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-semibold">
        Work email
        <input name="email" type="email" required inputMode="email" autoComplete="email" className={inputClass} />
      </label>
      <label className="block text-sm font-semibold sm:col-span-2">
        Anything we should know? <span className="font-normal text-rh-ink/50">(optional)</span>
        <textarea name="note" rows={3} maxLength={1000} className={inputClass} />
      </label>
      <div aria-live="polite" className="sm:col-span-2">
        {state === "error" && <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
      </div>
      <div className="sm:col-span-2">
        <button type="submit" disabled={state === "sending"} className={primaryButton}>
          {state === "sending" && <Loader2 className="h-4 w-4 animate-spin" />}
          Request a demo
        </button>
      </div>
    </form>
  );
}
