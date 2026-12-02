"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { toast } from "sonner";
import { Code, Eye, Globe, Plus, Trash2 } from "@/components/icons";
import {
  Busy,
  CodeBlock,
  CopyButton,
  EmptyState,
  LoadingBlock,
  Modal,
  Pill,
  btnLink,
  btnPrimary,
  btnSecondary,
  cardCls,
  errorMessage,
  fmtDateTime,
  inputCls,
  labelCls,
  tdCls,
  thCls,
  useConfirm,
  type PortalContext,
} from "./shared";

type PkRow = {
  _id: string;
  name: string;
  key: string;
  environment: "sandbox" | "live";
  allowedOrigins: string[];
  status: "active" | "revoked";
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
};

// New code names Convex functions directly (the generated `api` type is at TypeScript's depth limit).
const listRef = makeFunctionReference<"query", { partnerCode: string; environment: "sandbox" | "live" }, PkRow[]>("partnerWidget:listPublishableKeys");
const createRef = makeFunctionReference<"mutation", { partnerCode: string; environment: "sandbox" | "live"; name: string; allowedOrigins: string[] }, PkRow>(
  "partnerWidget:createPublishableKey"
);
const updateRef = makeFunctionReference<"mutation", { partnerCode: string; keyId: string; name?: string; allowedOrigins?: string[] }, PkRow>(
  "partnerWidget:updatePublishableKey"
);
const revokeRef = makeFunctionReference<"mutation", { partnerCode: string; keyId: string }>("partnerWidget:revokePublishableKey");

const WIDGET_SRC = "https://physioaroundme.com/widget/v1.js";

function originsFromText(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

declare global {
  interface Window {
    RehabifyWidget?: {
      version: string;
      mount: (target: Element | string, options: Record<string, unknown>) => { unmount: () => void };
      open: (options: Record<string, unknown>) => { close: () => void };
    };
  }
}

/** Loads the widget script once (same build partners embed). */
function loadWidgetScript(): Promise<void> {
  if (window.RehabifyWidget) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-rehabify-loader]");
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error("Could not load the widget script")));
    if (!existing) {
      script.src = "/widget/v1.js";
      script.async = true;
      script.dataset.rehabifyLoader = "1";
      document.head.appendChild(script);
    }
  });
}

/** Developers → Website widget: publishable keys, allowed origins, embed code and a live preview. */
export function WidgetSection({ ctx }: { ctx: PortalContext }) {
  const keys = useQuery(listRef, { partnerCode: ctx.partnerCode, environment: ctx.environment });
  const create = useMutation(createRef);
  const update = useMutation(updateRef);
  const revoke = useMutation(revokeRef);
  const { confirm, element: confirmElement } = useConfirm();
  const [modal, setModal] = useState<{ mode: "create" } | { mode: "edit"; key: PkRow } | null>(null);
  const [name, setName] = useState("");
  const [origins, setOrigins] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);

  const active = (keys ?? []).filter((k) => k.status === "active");
  const revoked = (keys ?? []).filter((k) => k.status === "revoked");
  const current = active.find((k) => k._id === selected) ?? active[0] ?? null;
  const isLive = ctx.environment === "live";

  useEffect(() => {
    if (!preview || !current || !previewRef.current) return;
    let instance: { unmount: () => void } | null = null;
    let cancelled = false;
    const onRehabifyDomain = /(^|\.)physioaroundme\.com$/.test(window.location.hostname);
    loadWidgetScript()
      .then(() => {
        if (cancelled || !previewRef.current || !window.RehabifyWidget) return;
        instance = window.RehabifyWidget.mount(previewRef.current, {
          publishableKey: current.key,
          // On local/preview hosts the preview talks to this deployment's API
          apiBase: onRehabifyDomain ? undefined : `${window.location.origin}/api/v1`,
          onSuccess: (lead: { tracking_code?: string | null }) =>
            toast.success(lead.tracking_code ? `Test lead ${lead.tracking_code} created` : "Lead received (duplicate within 24 hours)"),
        });
      })
      .catch((err) => toast.error(errorMessage(err, "Could not load the widget")));
    return () => {
      cancelled = true;
      instance?.unmount();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- remount only when the key itself changes
  }, [preview, current?.key]);

  const openCreate = () => {
    setName("");
    setOrigins("");
    setModal({ mode: "create" });
  };
  const openEdit = (key: PkRow) => {
    setName(key.name);
    setOrigins(key.allowedOrigins.join("\n"));
    setModal({ mode: "edit", key });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modal) return;
    setBusy(true);
    try {
      if (modal.mode === "create") {
        const row = await create({ partnerCode: ctx.partnerCode, environment: ctx.environment, name: name.trim() || "Website widget", allowedOrigins: originsFromText(origins) });
        setSelected(row._id);
        toast.success("Publishable key created");
      } else {
        await update({ partnerCode: ctx.partnerCode, keyId: modal.key._id, name: name.trim(), allowedOrigins: originsFromText(origins) });
        toast.success("Saved");
      }
      setModal(null);
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the key"));
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (key: PkRow) => {
    const ok = await confirm({
      title: `Revoke "${key.name}"?`,
      body: "Widgets using this key stop working straight away. This can't be undone.",
      confirmLabel: "Revoke key",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await revoke({ partnerCode: ctx.partnerCode, keyId: key._id });
      toast.success("Key revoked");
    } catch (err) {
      toast.error(errorMessage(err, "Could not revoke the key"));
    }
  };

  const htmlSnippet = current
    ? `<div id="rehabify-referral"></div>
<script src="${WIDGET_SRC}" async
  data-rehabify-key="${current.key}"
  data-target="#rehabify-referral"></script>`
    : "";
  const buttonSnippet = current
    ? `<div data-rehabify-widget
  data-key="${current.key}"
  data-mode="button"
  data-button-text="Book physiotherapy"></div>
<script src="${WIDGET_SRC}" async></script>`
    : "";
  const reactSnippet = current
    ? `import { RehabifyReferralWidget } from "@rehabify/react";

export function BookPhysio() {
  return <RehabifyReferralWidget publishableKey="${current.key}" />;
}`
    : "";

  return (
    <div className="space-y-4">
      <div className={`${cardCls} overflow-hidden`}>
        <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-rh-ink/10">
          <div>
            <h3 className="text-sm font-semibold">{isLive ? "Live" : "Sandbox"} publishable keys</h3>
            <p className="text-xs text-[#52706e] mt-0.5 leading-relaxed max-w-2xl">
              For the website widget and other code that runs in a browser. Publishable keys (<code className="font-mono">{isLive ? "pk_live_…" : "pk_test_…"}</code>) can
              only send patient requests that the patient consents to, and only from the websites you allow.{" "}
              {isLive ? "Live keys need at least one https origin." : "Sandbox keys with no origins work from any website, including localhost."}
            </p>
          </div>
          <button type="button" className={btnPrimary} onClick={openCreate} disabled={!ctx.envWritable}>
            <Plus className="w-3.5 h-3.5" />
            Create publishable key
          </button>
        </div>
        {keys === undefined ? (
          <LoadingBlock />
        ) : active.length === 0 && revoked.length === 0 ? (
          <EmptyState icon={<Globe className="w-8 h-8" />} title="No publishable keys yet" body="Create one to add a referral form to your website." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[#52706e] bg-[#FAF6E7]/60">
                <tr>
                  <th className={thCls}>Name</th>
                  <th className={thCls}>Key</th>
                  <th className={thCls}>Allowed origins</th>
                  <th className={thCls}>Last used</th>
                  <th className={thCls} />
                </tr>
              </thead>
              <tbody className="divide-y divide-rh-ink/5">
                {[...active, ...revoked].map((key) => (
                  <tr key={key._id} className={key.status === "revoked" ? "opacity-60" : undefined}>
                    <td className={`${tdCls} font-medium`}>
                      {key.name}
                      {key.status === "revoked" && (
                        <div className="mt-1">
                          <Pill tone="gray">Revoked</Pill>
                        </div>
                      )}
                    </td>
                    <td className={`${tdCls} font-mono`}>
                      <div className="flex items-center gap-2">
                        <span className="truncate max-w-[180px]">{key.key}</span>
                        {key.status === "active" && <CopyButton text={key.key} label="Publishable key" />}
                      </div>
                    </td>
                    <td className={tdCls}>
                      {key.allowedOrigins.length === 0 ? (
                        <span className="text-[#52706e]">Any website (sandbox)</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {key.allowedOrigins.map((o) => (
                            <span key={o} className="font-mono text-[11px] px-1.5 py-0.5 rounded-md bg-rh-ink/5">
                              {o}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className={`${tdCls} whitespace-nowrap`}>{key.lastUsedAt ? fmtDateTime(key.lastUsedAt) : "Never"}</td>
                    <td className={`${tdCls} whitespace-nowrap`}>
                      {key.status === "active" && (
                        <div className="flex items-center gap-3">
                          <button type="button" className={btnLink} onClick={() => openEdit(key)} disabled={!ctx.envWritable}>
                            Edit origins
                          </button>
                          <button type="button" className={`${btnLink} text-red-700`} onClick={() => handleRevoke(key)}>
                            <Trash2 className="w-3 h-3" /> Revoke
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {current && (
        <div className={`${cardCls} p-5 space-y-4`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Code className="w-4 h-4" /> Add it to your website
              </h3>
              <p className="text-xs text-[#52706e] mt-0.5">Paste this where the form should appear. Patients get a reference and a WhatsApp link to Joy straight away.</p>
            </div>
            {active.length > 1 && (
              <select className="px-3 py-2 rounded-xl bg-white border border-rh-ink/15 text-xs" value={current._id} onChange={(e) => setSelected(e.target.value)} aria-label="Key for the snippet">
                {active.map((k) => (
                  <option key={k._id} value={k._id}>
                    {k.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <CodeBlock code={htmlSnippet} label="HTML · inline form" />
          <CodeBlock code={buttonSnippet} label="HTML · button that opens the form" />
          <CodeBlock code={reactSnippet} label="React (@rehabify/react)" />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={btnSecondary} onClick={() => setPreview((p) => !p)}>
              <Eye className="w-3.5 h-3.5" /> {preview ? "Hide preview" : "Preview here"}
            </button>
            <a className={btnLink} href="https://docs.physioaroundme.com/sdks-widgets/embed-widget" target="_blank" rel="noreferrer">
              Widget docs
            </a>
          </div>
          {preview && (
            <div className="rounded-2xl border border-dashed border-rh-ink/20 p-4 bg-[#FAF6E7]/40">
              <p className="text-[11px] text-[#52706e] mb-3">
                {isLive ? "Live key: submitting this sends a real request to the care team." : "Sandbox key: submissions create test referrals only."}
              </p>
              <div ref={previewRef} />
            </div>
          )}
        </div>
      )}

      <Modal
        open={modal !== null}
        onClose={() => setModal(null)}
        title={modal?.mode === "edit" ? `Edit "${modal.key.name}"` : `Create a ${ctx.environment} publishable key`}
        footer={
          <>
            <button type="button" className={btnSecondary} onClick={() => setModal(null)}>
              Cancel
            </button>
            <button type="submit" form="pk-form" className={btnPrimary} disabled={busy}>
              <Busy busy={busy} label={modal?.mode === "edit" ? "Save" : "Create key"} busyLabel="Saving…" />
            </button>
          </>
        }
      >
        <form id="pk-form" onSubmit={save} className="space-y-4">
          <div>
            <label className={labelCls}>Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Main website" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Allowed origins {isLive ? "" : "(optional)"}</label>
            <textarea
              value={origins}
              onChange={(e) => setOrigins(e.target.value)}
              rows={4}
              placeholder={isLive ? "https://www.example.com\nhttps://*.example.com" : "https://staging.example.com\nhttp://localhost:3000"}
              className={`${inputCls} font-mono`}
            />
            <p className="text-[11px] text-[#52706e] mt-1.5 leading-relaxed">
              One per line: scheme and host only, no paths. <code className="font-mono">https://*.example.com</code> allows every subdomain.
              {isLive ? " Localhost isn't allowed on live keys." : " Leave empty to allow any website while you test."}
            </p>
          </div>
        </form>
      </Modal>
      {confirmElement}
    </div>
  );
}
