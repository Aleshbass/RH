"use client";

import { useState } from "react";
import { useClerk } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Download, Loader2, ShieldCheck, Upload } from "@/components/icons";
import { useHmoOrg } from "@/components/hmo/HmoShell";
import { errorText, hmoRefs } from "@/components/hmo/refs";
import { Card, PageTitle, btnPrimary, btnSecondary, downloadText, field } from "@/components/hmo/ui";
import { parseCsv, toCsv } from "@/lib/care/csv";
import { PROVIDER_COLUMNS, prepareProviders } from "@/lib/care/roster";
import { REHABIFY_PHONE } from "@/lib/rehabifyContact";
import type { Id } from "@/convex/_generated/dataModel";

/** Portal › Settings: profile and branding, provider network, escalation contact, security, data requests. */
export default function HmoSettingsPage() {
  const org = useHmoOrg();
  const isAdmin = org.myRole === "hmo_admin";
  return (
    <div className="space-y-4">
      <PageTitle title="Settings" />
      <SecurityCard />
      <ProfileCard disabled={!isAdmin} />
      <ProvidersCard disabled={org.myRole === "hmo_viewer"} />
      <EscalationCard disabled={!isAdmin} />
      {isAdmin && <DataRequestsCard />}
    </div>
  );
}

function SecurityCard() {
  const org = useHmoOrg();
  const { openUserProfile } = useClerk();
  const [checking, setChecking] = useState(false);
  return (
    <Card id="security" title="Security">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[15px]">
          <ShieldCheck className="h-5 w-5" />
          Two-step sign-in is <strong>{org.myTwoFactor ? "on" : "off"}</strong> for your account.
        </p>
        <div className="flex flex-wrap gap-2">
          {!org.myTwoFactor && (
            <button type="button" className={btnPrimary} onClick={() => openUserProfile()}>
              Turn it on
            </button>
          )}
          <button
            type="button"
            className={btnSecondary}
            disabled={checking}
            onClick={async () => {
              setChecking(true);
              await fetch("/api/security/two-factor-sync", { method: "POST" }).catch(() => undefined);
              setChecking(false);
              toast.success("Checked");
            }}
          >
            {checking && <Loader2 className="h-4 w-4 animate-spin" />}
            Check again
          </button>
        </div>
      </div>
      <p className="mt-3 text-sm text-rh-ink/60">
        In your account settings, open Security and add an authenticator app or backup codes. Then press &quot;Check again&quot;.
      </p>
    </Card>
  );
}

function ProfileCard({ disabled }: { disabled: boolean }) {
  const org = useHmoOrg();
  const update = useMutation(hmoRefs.updateProfile);
  const uploadUrl = useMutation(hmoRefs.generateUploadUrl);
  const [color, setColor] = useState(org.branding.primaryColor ?? "#00cd0f");
  const [emergency, setEmergency] = useState(org.emergencyNumber ?? "");
  const [whatsapp, setWhatsapp] = useState(org.memberContact?.whatsapp ?? "");
  const [phone, setPhone] = useState(org.memberContact?.phone ?? "");
  const [logo, setLogo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      let logoStorageId: Id<"_storage"> | undefined;
      if (logo) {
        if (!["image/png", "image/jpeg"].includes(logo.type) || logo.size > 1024 * 1024) throw new Error("Use a PNG or JPG logo, 1 MB or smaller.");
        const url = await uploadUrl({ fileType: logo.type, fileName: logo.name });
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": logo.type }, body: logo });
        logoStorageId = ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
      }
      await update({ orgId: org.orgId, primaryColor: color, logoStorageId, emergencyNumber: emergency, memberWhatsapp: whatsapp, memberPhone: phone });
      setLogo(null);
      toast.success("Profile saved");
    } catch (e) {
      toast.error(e instanceof Error && !(e as { data?: unknown }).data ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card id="profile" title="Profile and branding" lead="Members see your logo and colour beside Rehabify's on their check.">
      <fieldset disabled={disabled || busy} className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          Logo (PNG or JPG, up to 1 MB)
          <span className={`${btnSecondary} mt-1 w-full cursor-pointer`}>
            <Upload className="h-4 w-4" />
            {logo ? logo.name : org.branding.logoUrl ? "Replace logo" : "Choose logo"}
            <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} />
          </span>
        </label>
        <label className="block text-sm font-medium">
          Brand colour
          <span className="mt-1 flex items-center gap-2">
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-10 w-14 cursor-pointer rounded-lg border-0 bg-transparent" />
            <input className={field} value={color} onChange={(e) => setColor(e.target.value)} />
          </span>
        </label>
        <label className="block text-sm font-medium">
          Your emergency line (optional)
          <input className={field} value={emergency} onChange={(e) => setEmergency(e.target.value)} placeholder="e.g. 0700 123 4567" />
          <span className="mt-1 block text-xs font-normal text-rh-ink/55">Shown beside Rehabify&apos;s line ({REHABIFY_PHONE}), never instead of it.</span>
        </label>
        <label className="block text-sm font-medium">
          Member WhatsApp (optional)
          <input className={field} type="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="0803 123 4567" />
        </label>
        <label className="block text-sm font-medium">
          Member phone line (optional)
          <input className={field} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 123 4567" />
        </label>
      </fieldset>
      {!disabled && (
        <button type="button" className={`${btnPrimary} mt-4`} disabled={busy} onClick={save}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Save profile
        </button>
      )}
    </Card>
  );
}

function ProvidersCard({ disabled }: { disabled: boolean }) {
  const org = useHmoOrg();
  const providers = useQuery(hmoRefs.listProviders, { orgId: org.orgId });
  const importProviders = useMutation(hmoRefs.importProviders);
  const [busy, setBusy] = useState(false);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const { valid, problems } = prepareProviders(parseCsv(await file.text()));
    if (problems.length) {
      downloadText("provider-errors.csv", toCsv(["line", "provider", "problem"], problems.map((p) => [p.line, p.enroleeRef, p.problem])));
      toast.error(`${problems.length} rows need fixing. We downloaded a list of them; nothing was saved.`);
      return;
    }
    if (!valid.length) return toast.error("No providers found. Check the header row.");
    setBusy(true);
    try {
      const res = await importProviders({ orgId: org.orgId, providers: valid });
      toast.success(`${res.count} providers saved`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card id="providers" title="Provider network" lead="Where we point members for in-person care and urgent help, by state. Uploading replaces the list.">
      <p className="text-sm text-rh-ink/70">
        {providers === undefined ? "…" : `${providers.count} providers`}
        {providers && providers.count > 0 && ` across ${Object.keys(providers.byState).length} states`}
      </p>
      {!disabled && (
        <div className="mt-3 flex flex-wrap gap-2">
          <label className={`${btnPrimary} cursor-pointer`}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Upload CSV
            <input type="file" accept=".csv,text/csv" className="sr-only" disabled={busy} onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ""))} />
          </label>
          <button
            type="button"
            className={btnSecondary}
            onClick={() =>
              downloadText("provider-template.csv", toCsv([...PROVIDER_COLUMNS], [["Example Hospital", "Hospital", "Lagos", "1 Example Road, Ikeja", "08031234567", "physiotherapy;emergency"]]))
            }
          >
            <Download className="h-4 w-4" /> Template
          </button>
        </div>
      )}
    </Card>
  );
}

function EscalationCard({ disabled }: { disabled: boolean }) {
  const org = useHmoOrg();
  const update = useMutation(hmoRefs.updateEscalationContact);
  const [name, setName] = useState(org.escalationContact?.name ?? "");
  const [phone, setPhone] = useState(org.escalationContact?.phone ?? "");
  const [email, setEmail] = useState(org.escalationContact?.email ?? "");
  return (
    <Card
      title="Urgent case contact (optional)"
      lead="Told when one of your members needs urgent care, only if that member agreed to share with you."
    >
      <fieldset disabled={disabled} className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm font-medium">
          Name
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">
          Phone
          <input className={field} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">
          Email
          <input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
      </fieldset>
      {!disabled && (
        <button
          type="button"
          className={`${btnPrimary} mt-4`}
          onClick={() => update({ orgId: org.orgId, name, phone, email }).then(() => toast.success("Saved"), (e) => toast.error(errorText(e)))}
        >
          Save contact
        </button>
      )}
    </Card>
  );
}

function DataRequestsCard() {
  const org = useHmoOrg();
  const request = useMutation(hmoRefs.requestDataAction);
  const ask = (kind: "export" | "deletion") =>
    request({ orgId: org.orgId, kind }).then(() => toast.success("Sent to Rehabify. We'll email you about it."), (e) => toast.error(errorText(e)));
  return (
    <Card title="Your data" lead="Ask for a copy of your organisation's Rehabify Care data, or for it to be deleted when the partnership ends.">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnSecondary} onClick={() => ask("export")}>
          Request a data export
        </button>
        <button type="button" className={btnSecondary} onClick={() => ask("deletion")}>
          Request deletion
        </button>
      </div>
    </Card>
  );
}
