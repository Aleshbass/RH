"use client";

import { useCallback, useEffect, useRef, type CSSProperties } from "react";

/** The widget script these components load (same file as the plain HTML embed). */
export const WIDGET_SCRIPT_SRC = "https://physioaroundme.com/widget/v1.js";

export interface RehabifyLead {
  object: "lead";
  tracking_code: string | null;
  status: "received" | null;
  duplicate: boolean;
  environment?: "sandbox" | "live";
  tracking_url: string | null;
  whatsapp_intake_url: string | null;
}

export interface RehabifyWidgetError extends Error {
  status?: number;
  code?: string;
  requestId?: string;
}

export interface RehabifyWidgetOptions {
  /** pk_test_… or pk_live_… from Partner Portal → Developers → Website widget. Never a secret sk_ key. */
  publishableKey: string;
  /** "inline" renders the form in place; "button" renders a button that opens it in a dialog. */
  mode?: "inline" | "button";
  buttonText?: string;
  submitText?: string;
  title?: string;
  /** Your own reference for this patient or campaign, returned as `partner_reference`. */
  partnerReference?: string;
  /** Hex colour for buttons, e.g. "#0057ff". Text colour is picked for contrast. */
  accentColor?: string;
  prefill?: { firstName?: string; lastName?: string; phone?: string; email?: string; city?: string; reason?: string };
  /** Override the API base URL (tests and local development only). */
  apiBase?: string;
  onReady?: (info: { environment: "sandbox" | "live"; partner: { name: string; logo_url: string | null; care_modes: string[] } }) => void;
  onSuccess?: (lead: RehabifyLead) => void;
  onError?: (error: RehabifyWidgetError) => void;
  onClose?: () => void;
}

interface WidgetGlobal {
  version: string;
  mount: (target: Element, options: Record<string, unknown>) => { unmount: () => void; open?: () => unknown };
  open: (options: Record<string, unknown>) => { close: () => void };
}

declare global {
  interface Window {
    RehabifyWidget?: WidgetGlobal;
  }
}

let loading: Promise<WidgetGlobal> | null = null;

/** Loads the widget script once per page. Resolves with window.RehabifyWidget. */
export function loadRehabifyWidget(src: string = WIDGET_SCRIPT_SRC): Promise<WidgetGlobal> {
  if (typeof window === "undefined") return Promise.reject(new Error("The Rehabify widget runs in the browser only."));
  if (window.RehabifyWidget) return Promise.resolve(window.RehabifyWidget);
  if (loading) return loading;
  loading = new Promise<WidgetGlobal>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.dataset.rehabifyLoader = "react";
    script.onload = () => (window.RehabifyWidget ? resolve(window.RehabifyWidget) : reject(new Error("Rehabify widget failed to start.")));
    script.onerror = () => {
      loading = null;
      reject(new Error(`Could not load ${src}. Check your Content-Security-Policy allows it.`));
    };
    document.head.appendChild(script);
  });
  return loading;
}

function toScriptOptions(o: RehabifyWidgetOptions): Record<string, unknown> {
  return {
    publishableKey: o.publishableKey,
    mode: o.mode ?? "inline",
    buttonText: o.buttonText,
    submitText: o.submitText,
    title: o.title,
    partnerReference: o.partnerReference,
    accentColor: o.accentColor,
    prefill: o.prefill,
    apiBase: o.apiBase,
    onReady: o.onReady,
    onSuccess: o.onSuccess,
    onError: o.onError,
    onClose: o.onClose,
  };
}

export interface RehabifyReferralWidgetProps extends RehabifyWidgetOptions {
  className?: string;
  style?: CSSProperties;
  /** Self-host the script (e.g. behind your CDN). Defaults to WIDGET_SCRIPT_SRC. */
  scriptSrc?: string;
}

/**
 * The Rehabify referral form, inline or as a button. Renders nothing on the server; the form
 * mounts after hydration inside a shadow root, so your CSS and ours never clash.
 */
export function RehabifyReferralWidget({ className, style, scriptSrc, ...options }: RehabifyReferralWidgetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    let instance: { unmount: () => void } | null = null;
    let cancelled = false;
    loadRehabifyWidget(scriptSrc)
      .then((widget) => {
        if (cancelled || !ref.current) return;
        const o = latest.current;
        instance = widget.mount(ref.current, {
          ...toScriptOptions(o),
          // Always call the latest callbacks, even if the parent re-rendered with new ones
          onReady: (info: Parameters<NonNullable<RehabifyWidgetOptions["onReady"]>>[0]) => latest.current.onReady?.(info),
          onSuccess: (lead: RehabifyLead) => latest.current.onSuccess?.(lead),
          onError: (error: RehabifyWidgetError) => latest.current.onError?.(error),
          onClose: () => latest.current.onClose?.(),
        });
      })
      .catch((error: RehabifyWidgetError) => latest.current.onError?.(error));
    return () => {
      cancelled = true;
      instance?.unmount();
    };
    // Remount only when something that changes the form itself changes
  }, [
    scriptSrc,
    options.publishableKey,
    options.mode,
    options.buttonText,
    options.submitText,
    options.title,
    options.partnerReference,
    options.accentColor,
    options.apiBase,
  ]);

  return <div ref={ref} className={className} style={style} />;
}

/** Opens the form in a dialog from your own button: `const open = useRehabifyWidget({ publishableKey }); <button onClick={() => open()}>`. */
export function useRehabifyWidget(options: RehabifyWidgetOptions & { scriptSrc?: string }) {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    // Warm the script so the dialog opens instantly
    loadRehabifyWidget(options.scriptSrc).catch(() => undefined);
  }, [options.scriptSrc]);
  return useCallback(async (overrides: Partial<RehabifyWidgetOptions> = {}) => {
    const widget = await loadRehabifyWidget(latest.current.scriptSrc);
    return widget.open(toScriptOptions({ ...latest.current, ...overrides, mode: "button" }));
  }, []);
}
