"use client";

/**
 * The HMO partnership application (#apply on /organisations/hmos): organisation, contact, then
 * documents and consent. Each step checks itself before moving on. Typed answers (never files)
 * are kept in sessionStorage so a refresh doesn't lose them. Files go to Convex storage on submit,
 * then the form goes to /api/organisations/hmo-application. Rules: lib/care/hmoApplication.ts.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { ArrowLeft, ArrowRight, Check, FileText, Loader2, Upload, X } from "@/components/icons";
import { cn } from "@/lib/utils";
import {
  DOCUMENT_KINDS,
  DOCUMENT_LABELS,
  ENROLEE_BANDS,
  NIGERIAN_STATES,
  YEARS_BANDS,
  contactStepSchema,
  fileProblem,
  organisationStepSchema,
  type DocumentKind,
} from "@/lib/care/hmoApplication";
import { primaryButton, secondaryButton, trackCare } from "./ui";

// A plain reference: the generated `api` type is at TypeScript's depth limit (TS2589)
const generateUploadUrlRef = makeFunctionReference<"mutation", { fileType: string; fileName: string }, string>("files:generateUploadUrl");

const DRAFT_KEY = "rh-hmo-application-draft";

// The form keeps what people typed; the server re-checks and normalises (phones to +234)
const formSchema = z.object({
  organisation: organisationStepSchema,
  contact: contactStepSchema,
  consent: z.boolean().refine((v) => v, "Please accept the Terms and Privacy Policy to continue."),
  hp: z.string().optional(),
});
type FormValues = z.input<typeof formSchema>;

const EMPTY: FormValues = {
  organisation: { name: "", nhiaLicenceNo: "", cacNo: "", enroleeBand: "" as never, yearsBand: "" as never, address: "", state: "" as never, website: "" },
  contact: { firstName: "", lastName: "", role: "", email: "", phone: "", whatsapp: "" },
  consent: false,
  hp: "",
};

const STEPS = ["Organisation", "Contact", "Documents"] as const;

const STEP_FIELDS: FieldPath<FormValues>[][] = [
  ["organisation.name", "organisation.nhiaLicenceNo", "organisation.cacNo", "organisation.enroleeBand", "organisation.yearsBand", "organisation.address", "organisation.state", "organisation.website"],
  ["contact.firstName", "contact.lastName", "contact.role", "contact.email", "contact.phone", "contact.whatsapp"],
  ["consent"],
];

const inputClass =
  "mt-1.5 block w-full rounded-xl border-0 bg-white px-4 py-3 text-[16px] text-rh-ink ring-1 ring-inset ring-rh-ink/15 placeholder:text-rh-ink/35 focus:outline-none focus:ring-2 focus:ring-rh-ink aria-[invalid=true]:ring-red-600";

type Status =
  | { kind: "idle" }
  | { kind: "submitting"; label: string }
  | { kind: "error"; message: string }
  | { kind: "duplicate"; appRef: string };

function readDraft(): Partial<FormValues> | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as Partial<FormValues>) : null;
  } catch {
    return null;
  }
}

export function HmoApplicationWizard() {
  const router = useRouter();
  const generateUploadUrl = useMutation(generateUploadUrlRef);
  const [step, setStep] = useState(0);
  const [files, setFiles] = useState<Partial<Record<DocumentKind, File>>>({});
  const [fileErrors, setFileErrors] = useState<Partial<Record<DocumentKind, string>>>({});
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const started = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const form = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: EMPTY, mode: "onTouched" });
  const { register, formState, trigger, handleSubmit, watch, reset, setFocus } = form;
  const errors = formState.errors;

  // Restore typed answers after a refresh (never files or consent)
  useEffect(() => {
    const draft = readDraft();
    if (draft) reset({ ...EMPTY, ...draft, organisation: { ...EMPTY.organisation, ...draft.organisation }, contact: { ...EMPTY.contact, ...draft.contact }, consent: false, hp: "" });
  }, [reset]);

  useEffect(() => {
    const sub = watch((values) => {
      if (!started.current) {
        started.current = true;
        trackCare("apply_start");
      }
      try {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ organisation: values.organisation, contact: values.contact }));
      } catch {
        // Private browsing: the draft just isn't kept
      }
    });
    return () => sub.unsubscribe();
  }, [watch]);

  const goTo = (next: number) => {
    setStep(next);
    setStatus({ kind: "idle" });
    // Move focus to the new step's heading for keyboard and screen-reader users
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const next = async () => {
    const ok = await trigger(STEP_FIELDS[step], { shouldFocus: true });
    if (!ok) return;
    trackCare("apply_step_complete", { step: step + 1 });
    goTo(step + 1);
  };

  const chooseFile = (kind: DocumentKind, file: File | undefined) => {
    setFileErrors((prev) => ({ ...prev, [kind]: undefined }));
    if (!file) return;
    const problem = fileProblem(file);
    if (problem) {
      setFileErrors((prev) => ({ ...prev, [kind]: problem }));
      return;
    }
    setFiles((prev) => ({ ...prev, [kind]: file }));
  };

  const removeFile = (kind: DocumentKind) => setFiles((prev) => ({ ...prev, [kind]: undefined }));

  const missingRequired = useMemo(
    () => DOCUMENT_KINDS.filter((kind) => DOCUMENT_LABELS[kind].required && !files[kind]),
    [files]
  );

  const onSubmit = handleSubmit(async (values) => {
    if (status.kind === "submitting") return;
    if (missingRequired.length) {
      setFileErrors((prev) => ({
        ...prev,
        ...Object.fromEntries(missingRequired.map((kind) => [kind, `Upload your ${DOCUMENT_LABELS[kind].label}.`])),
      }));
      return;
    }
    try {
      const documents: { kind: DocumentKind; storageId: string; filename: string }[] = [];
      const chosen = DOCUMENT_KINDS.filter((kind) => files[kind]);
      for (const [i, kind] of chosen.entries()) {
        const file = files[kind] as File;
        setStatus({ kind: "submitting", label: `Uploading document ${i + 1} of ${chosen.length}…` });
        const url = await generateUploadUrl({ fileType: file.type || "application/pdf", fileName: file.name });
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
        if (!res.ok) throw new Error("upload");
        const { storageId } = (await res.json()) as { storageId: string };
        documents.push({ kind, storageId, filename: file.name });
      }

      setStatus({ kind: "submitting", label: "Sending your application…" });
      const res = await fetch("/api/organisations/hmo-application", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organisation: values.organisation, contact: values.contact, documents, consent: true, hp: values.hp ?? "" }),
      });
      const result = (await res.json().catch(() => ({}))) as { status?: string; appRef?: string | null; message?: string; error?: string };

      if (result.status === "created") {
        trackCare("apply_submit");
        try {
          sessionStorage.removeItem(DRAFT_KEY);
        } catch {
          // ignore
        }
        router.push(result.appRef ? `/organisations/hmos/thanks?ref=${encodeURIComponent(result.appRef)}` : "/organisations/hmos/thanks");
        return;
      }
      if (result.status === "duplicate" && result.appRef) {
        setStatus({ kind: "duplicate", appRef: result.appRef });
        return;
      }
      setStatus({ kind: "error", message: result.message ?? result.error ?? "We couldn't send your application. Please try again." });
    } catch {
      setStatus({ kind: "error", message: "A file didn't upload. Check your connection and try again." });
    }
  }, () => {
    setFocus("consent");
  });

  const submitting = status.kind === "submitting";

  return (
    <form onSubmit={onSubmit} noValidate className="rounded-[2rem] bg-white p-5 ring-1 ring-inset ring-rh-ink/[0.06] sm:p-8" aria-labelledby="apply-step-heading">
      {/* Progress */}
      <ol className="flex items-center gap-2" aria-label="Application progress">
        {STEPS.map((label, i) => (
          <li key={label} className="flex flex-1 items-center gap-2" aria-current={i === step ? "step" : undefined}>
            <span
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                i < step ? "bg-rh-lime text-rh-ink" : i === step ? "bg-rh-ink text-white" : "bg-rh-canvas text-rh-ink/50"
              )}
            >
              {i < step ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
            </span>
            <span className={cn("hidden text-sm font-semibold sm:inline", i === step ? "text-rh-ink" : "text-rh-ink/50")}>{label}</span>
            {i < STEPS.length - 1 && <span className="h-px flex-1 bg-rh-ink/10" aria-hidden />}
          </li>
        ))}
      </ol>

      <h3 id="apply-step-heading" ref={headingRef} tabIndex={-1} className="mt-6 text-2xl font-bold tracking-tight text-rh-ink focus:outline-none">
        Step {step + 1} of {STEPS.length}: {STEPS[step]}
      </h3>

      {/* Anti-bot field: display:none, so people and browsers' autofill never fill it; bots do.
          (It was "Company fax" off-screen until 18 Dec 2026: autofill filled it and real applications were lost.) */}
      <div hidden aria-hidden>
        <label>
          Leave this empty
          <input type="text" tabIndex={-1} autoComplete="off" data-1p-ignore data-lpignore="true" {...register("hp")} />
        </label>
      </div>

      {step === 0 && (
        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <Field label="HMO name" required error={errors.organisation?.name?.message} className="sm:col-span-2">
            {(p) => <input {...p} {...register("organisation.name")} autoComplete="organization" className={inputClass} />}
          </Field>
          <Field label="NHIA operating licence number" required error={errors.organisation?.nhiaLicenceNo?.message}>
            {(p) => <input {...p} {...register("organisation.nhiaLicenceNo")} className={inputClass} />}
          </Field>
          <Field label="CAC number" required hint="For example RC 123456" error={errors.organisation?.cacNo?.message}>
            {(p) => <input {...p} {...register("organisation.cacNo")} className={inputClass} />}
          </Field>
          <Field label="Number of enrolees" required error={errors.organisation?.enroleeBand?.message}>
            {(p) => (
              <select {...p} {...register("organisation.enroleeBand")} className={inputClass}>
                <option value="">Choose…</option>
                {ENROLEE_BANDS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Years in operation" required error={errors.organisation?.yearsBand?.message}>
            {(p) => (
              <select {...p} {...register("organisation.yearsBand")} className={inputClass}>
                <option value="">Choose…</option>
                {YEARS_BANDS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Head office address" required error={errors.organisation?.address?.message} className="sm:col-span-2">
            {(p) => <input {...p} {...register("organisation.address")} autoComplete="street-address" className={inputClass} />}
          </Field>
          <Field label="State" required error={errors.organisation?.state?.message}>
            {(p) => (
              <select {...p} {...register("organisation.state")} className={inputClass}>
                <option value="">Choose…</option>
                {NIGERIAN_STATES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Website" hint="Optional" error={errors.organisation?.website?.message}>
            {(p) => <input {...p} {...register("organisation.website")} type="url" inputMode="url" autoComplete="url" placeholder="www.example.com" className={inputClass} />}
          </Field>
        </div>
      )}

      {step === 1 && (
        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <Field label="First name" required error={errors.contact?.firstName?.message}>
            {(p) => <input {...p} {...register("contact.firstName")} autoComplete="given-name" className={inputClass} />}
          </Field>
          <Field label="Last name" required error={errors.contact?.lastName?.message}>
            {(p) => <input {...p} {...register("contact.lastName")} autoComplete="family-name" className={inputClass} />}
          </Field>
          <Field label="Your role" required hint="For example Head of Medical Services" error={errors.contact?.role?.message} className="sm:col-span-2">
            {(p) => <input {...p} {...register("contact.role")} autoComplete="organization-title" className={inputClass} />}
          </Field>
          <Field label="Work email" required error={errors.contact?.email?.message} className="sm:col-span-2">
            {(p) => <input {...p} {...register("contact.email")} type="email" inputMode="email" autoComplete="email" className={inputClass} />}
          </Field>
          <Field label="Phone number" required error={errors.contact?.phone?.message}>
            {(p) => <input {...p} {...register("contact.phone")} type="tel" inputMode="tel" autoComplete="tel" placeholder="0803 123 4567" className={inputClass} />}
          </Field>
          <Field label="WhatsApp number" hint="Optional, if different" error={errors.contact?.whatsapp?.message}>
            {(p) => <input {...p} {...register("contact.whatsapp")} type="tel" inputMode="tel" placeholder="0803 123 4567" className={inputClass} />}
          </Field>
        </div>
      )}

      {step === 2 && (
        <div className="mt-6 space-y-4">
          <p className="text-[15px] leading-relaxed text-rh-ink/70">PDF, JPG or PNG, 5 MB or smaller each. Only Rehabify&apos;s partnerships team can open them.</p>
          {DOCUMENT_KINDS.map((kind) => (
            <DocumentPicker
              key={kind}
              kind={kind}
              file={files[kind]}
              error={fileErrors[kind]}
              disabled={submitting}
              onChoose={(f) => chooseFile(kind, f)}
              onRemove={() => removeFile(kind)}
            />
          ))}

          <label className="mt-2 flex cursor-pointer items-start gap-3 rounded-2xl bg-rh-canvas p-4">
            <input
              type="checkbox"
              {...register("consent")}
              aria-invalid={errors.consent ? "true" : "false"}
              aria-describedby={errors.consent ? "consent-error" : undefined}
              className="mt-0.5 h-5 w-5 shrink-0 rounded border-rh-ink/30 accent-rh-ink"
            />
            <span className="text-[15px] leading-relaxed text-rh-ink">
              I confirm I can apply for this organisation, and I accept the{" "}
              <a href="/terms-and-conditions" target="_blank" rel="noopener" className="font-semibold underline">Terms of Service</a> and{" "}
              <a href="/privacy-policy" target="_blank" rel="noopener" className="font-semibold underline">Privacy Policy</a>.
            </span>
          </label>
          {errors.consent?.message && (
            <p id="consent-error" className="text-sm font-medium text-red-700">{errors.consent.message}</p>
          )}
        </div>
      )}

      {/* Status */}
      <div aria-live="polite" className="mt-5">
        {status.kind === "error" && <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">{status.message}</p>}
        {status.kind === "duplicate" && (
          <p className="rounded-xl bg-rh-canvas p-4 text-[15px] leading-relaxed text-rh-ink">
            <strong>We already have your application</strong> (reference {status.appRef}). Our team is reviewing it and will be in touch. If something
            has changed, reply to the confirmation email with your reference.
          </p>
        )}
        {status.kind === "submitting" && (
          <p className="flex items-center gap-2 text-sm font-medium text-rh-ink/70">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {status.label}
          </p>
        )}
      </div>

      {/* Navigation */}
      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        {step > 0 ? (
          <button type="button" onClick={() => goTo(step - 1)} disabled={submitting} className={secondaryButton}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back
          </button>
        ) : (
          <span />
        )}
        {step < STEPS.length - 1 ? (
          <button type="button" onClick={next} className={primaryButton}>
            Continue
            <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden />
          </button>
        ) : (
          <button type="submit" disabled={submitting || status.kind === "duplicate"} className={primaryButton}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Submit application
          </button>
        )}
      </div>
    </form>
  );
}

type FieldProps = { id: string; "aria-invalid": "true" | "false"; "aria-describedby"?: string; "aria-required"?: "true" };

function Field({
  label,
  required,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: (props: FieldProps) => React.ReactNode;
}) {
  const id = `f-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-semibold text-rh-ink">
        {label}
        {required && <span className="text-rh-ink/50"> (required)</span>}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mt-0.5 text-[13px] text-rh-ink/55">
          {hint}
        </p>
      )}
      {children({ id, "aria-invalid": error ? "true" : "false", "aria-describedby": describedBy, "aria-required": required ? "true" : undefined })}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function DocumentPicker({
  kind,
  file,
  error,
  disabled,
  onChoose,
  onRemove,
}: {
  kind: DocumentKind;
  file?: File;
  error?: string;
  disabled?: boolean;
  onChoose: (file: File | undefined) => void;
  onRemove: () => void;
}) {
  const { label, required } = DOCUMENT_LABELS[kind];
  const inputId = `doc-${kind}`;
  return (
    <div className={cn("rounded-2xl p-4 ring-1 ring-inset", error ? "ring-red-600" : "ring-rh-ink/10")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[15px] font-semibold text-rh-ink">
            {label}
            <span className="font-normal text-rh-ink/55">{required ? " (required)" : " (optional)"}</span>
          </p>
          {file && (
            <p className="mt-1 flex items-center gap-1.5 text-sm text-rh-ink/70">
              <FileText className="h-3.5 w-3.5" aria-hidden />
              {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB
            </p>
          )}
        </div>
        {file ? (
          <button type="button" onClick={onRemove} disabled={disabled} className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-rh-ink ring-1 ring-inset ring-rh-ink/15 hover:bg-rh-ink/[0.04]">
            <X className="h-3.5 w-3.5" aria-hidden />
            Remove<span className="sr-only"> {label}</span>
          </button>
        ) : (
          <label htmlFor={inputId} className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-rh-canvas px-4 text-sm font-semibold text-rh-ink hover:bg-rh-ink/[0.06] focus-within:ring-2 focus-within:ring-rh-ink">
            <Upload className="h-3.5 w-3.5" aria-hidden />
            Choose file
            <input
              id={inputId}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              className="sr-only"
              disabled={disabled}
              aria-describedby={error ? `${inputId}-error` : undefined}
              onChange={(e) => {
                onChoose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        )}
      </div>
      {error && (
        <p id={`${inputId}-error`} className="mt-2 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
