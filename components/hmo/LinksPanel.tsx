"use client";

/**
 * Member links: personal links for roster members (downloaded once as a CSV for the HMO to send
 * through its own channels), shared cohort links (capped, members verify with member ID and phone)
 * and demo links for sales. A link's secret is shown only when it's made; Rehabify keeps only a hash.
 */
import { useEffect, useState } from "react";
import Image from "next/image";
import { useAction, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import QRCode from "qrcode";
import { Copy, Download, Loader2, WhatsApp } from "@/components/icons";
import { toCsv } from "@/lib/care/csv";
import { hmoRefs, errorText } from "./refs";
import { Card, Stat, btnPrimary, btnSecondary, downloadText, field } from "./ui";
import type { Id } from "@/convex/_generated/dataModel";

const EXPIRY = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 180, label: "6 months" },
  { days: 365, label: "1 year" },
] as const;

const whatsAppShare = (orgName: string, url: string) =>
  `https://wa.me/?text=${encodeURIComponent(
    `${orgName} has partnered with Rehabify for physiotherapy. Start your free rehabilitation check here: ${url}`
  )}`;

export function LinksPanel({ orgId, orgName, canWrite }: { orgId: Id<"organisations">; orgName: string; canWrite: boolean }) {
  const links = useQuery(hmoRefs.listLinks, { orgId });
  const createMember = useAction(hmoRefs.createMemberLinks);
  const createShared = useAction(hmoRefs.createSharedLink);
  const revoke = useMutation(hmoRefs.revokeLink);

  const [memberExpiry, setMemberExpiry] = useState(90);
  const [busy, setBusy] = useState<null | "member" | "shared">(null);
  const [shared, setShared] = useState({ kind: "cohort" as "cohort" | "demo", label: "", maxUses: "", days: 90 });
  const [fresh, setFresh] = useState<{ url: string; label: string } | null>(null);

  const makeMemberLinks = async () => {
    setBusy("member");
    try {
      const res = await createMember({ orgId, expiresInDays: memberExpiry });
      if (!res.links.length) {
        toast.info("Every member on your roster already has a live link.");
        return;
      }
      downloadText(
        `rehabify-member-links-${new Date().toISOString().slice(0, 10)}.csv`,
        toCsv(["member_id", "link"], res.links.map((l) => [l.enroleeRef, l.url]))
      );
      toast.success(`${res.links.length.toLocaleString("en-NG")} links made and downloaded. Keep the file safe: links can't be shown again.`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const makeShared = async () => {
    setBusy("shared");
    try {
      const maxUses = shared.maxUses ? Number(shared.maxUses) : undefined;
      const res = await createShared({ orgId, kind: shared.kind, label: shared.label, maxUses, expiresInDays: shared.days });
      setFresh({ url: res.url, label: shared.label });
      setShared((s) => ({ ...s, label: "", maxUses: "" }));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card title="Personal links" lead="One link per member on your roster. Each works once, for that member only, after they confirm their phone number.">
        {links === undefined ? (
          <Loader2 className="h-5 w-5 animate-spin text-pt-faint" />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Live links" value={links.member.live.toLocaleString("en-NG")} />
            <Stat label="Opened" value={links.member.opened.toLocaleString("en-NG")} />
            <Stat label="Started" value={links.member.started.toLocaleString("en-NG")} />
            <Stat label="Completed" value={links.member.completed.toLocaleString("en-NG")} />
          </div>
        )}
        {canWrite && (
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="block text-sm font-medium">
              Links last
              <select className={field} value={memberExpiry} onChange={(e) => setMemberExpiry(Number(e.target.value))}>
                {EXPIRY.map((x) => (
                  <option key={x.days} value={x.days}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={btnPrimary} disabled={busy !== null} onClick={makeMemberLinks}>
              {busy === "member" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              Make links for members without one
            </button>
          </div>
        )}
      </Card>

      <Card title="Shared links" lead="One link for a group (for example a pilot workplace). Members confirm their member ID and phone number. Demo links show synthetic data for presentations.">
        {canWrite && (
          <div className="grid gap-3 sm:grid-cols-[140px_1fr_140px_140px_auto] sm:items-end">
            <label className="block text-sm font-medium">
              Type
              <select className={field} value={shared.kind} onChange={(e) => setShared((s) => ({ ...s, kind: e.target.value as "cohort" | "demo" }))}>
                <option value="cohort">Group link</option>
                <option value="demo">Demo link</option>
              </select>
            </label>
            <label className="block text-sm font-medium">
              Name
              <input className={field} placeholder="e.g. Lagos staff pilot" value={shared.label} onChange={(e) => setShared((s) => ({ ...s, label: e.target.value }))} />
            </label>
            <label className="block text-sm font-medium">
              Members
              <input
                className={field}
                type="number"
                min={1}
                inputMode="numeric"
                disabled={shared.kind === "demo"}
                value={shared.kind === "demo" ? "" : shared.maxUses}
                onChange={(e) => setShared((s) => ({ ...s, maxUses: e.target.value }))}
              />
            </label>
            <label className="block text-sm font-medium">
              Lasts
              <select className={field} value={shared.days} onChange={(e) => setShared((s) => ({ ...s, days: Number(e.target.value) }))}>
                {EXPIRY.map((x) => (
                  <option key={x.days} value={x.days}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={btnPrimary} disabled={busy !== null || !shared.label.trim()} onClick={makeShared}>
              {busy === "shared" && <Loader2 className="h-4 w-4 animate-spin" />}
              Make link
            </button>
          </div>
        )}

        {fresh && <FreshLink url={fresh.url} label={fresh.label} orgName={orgName} onClose={() => setFresh(null)} />}

        {links && links.shared.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs uppercase text-pt-faint">
                  <th className="px-2 py-2">Link</th>
                  <th className="px-2 py-2">Used</th>
                  <th className="px-2 py-2">Opened</th>
                  <th className="px-2 py-2">Verified</th>
                  <th className="px-2 py-2">Started</th>
                  <th className="px-2 py-2">Completed</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {links.shared.map((l) => (
                  <tr key={l.id} className="border-b last:border-0">
                    <td className="px-2 py-2.5">
                      <span className="font-medium">{l.label}</span>
                      <span className="block text-xs text-pt-faint">{l.kind === "demo" ? "Demo" : "Group"}</span>
                    </td>
                    <td className="px-2 py-2.5">{l.maxUses ? `${l.usedCount} / ${l.maxUses}` : l.usedCount}</td>
                    <td className="px-2 py-2.5">{l.opened}</td>
                    <td className="px-2 py-2.5">{l.verified}</td>
                    <td className="px-2 py-2.5">{l.started}</td>
                    <td className="px-2 py-2.5">{l.completed}</td>
                    <td className="px-2 py-2.5">{l.revoked ? "Revoked" : l.live ? "Live" : "Ended"}</td>
                    <td className="px-2 py-2.5 text-right">
                      {canWrite && !l.revoked && (
                        <button
                          type="button"
                          className="text-sm font-semibold underline-offset-2 hover:underline"
                          onClick={() => revoke({ orgId, linkId: l.id }).then(() => toast.success("Link revoked"), (e) => toast.error(errorText(e)))}
                        >
                          Revoke<span className="sr-only"> {l.label}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function FreshLink({ url, label, orgName, onClose }: { url: string; label: string; orgName: string; onClose: () => void }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 240 }).then(setQr, () => setQr(null));
  }, [url]);
  return (
    <div role="status" className="mt-4 space-y-3 rounded-2xl bg-pt-sunken p-4">
      <p className="text-sm font-semibold">
        &ldquo;{label}&rdquo; is ready. Copy or share it now: it won&apos;t be shown again.
      </p>
      <p className="break-all rounded-xl bg-pt-surface p-3 font-mono text-xs">{url}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={btnSecondary}
          onClick={() => navigator.clipboard.writeText(url).then(() => toast.success("Copied"), () => toast.error("Couldn't copy. Select the link instead."))}
        >
          <Copy className="h-4 w-4" /> Copy
        </button>
        <a className={btnSecondary} href={whatsAppShare(orgName, url)} target="_blank" rel="noopener">
          <WhatsApp className="h-4 w-4" /> Share on WhatsApp
        </a>
        <button type="button" className={btnSecondary} onClick={onClose}>
          Done
        </button>
      </div>
      {qr && <Image src={qr} alt={`QR code for ${label}`} width={160} height={160} unoptimized className="rounded-xl bg-pt-surface p-2" />}
    </div>
  );
}
