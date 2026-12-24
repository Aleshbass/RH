"use client";

/**
 * The answer controls for each kind of question (build prompt P7): big tap targets (48 px or more),
 * high contrast, screen-reader labels. A single choice sends on tap; ticks, the 0–10 scale and
 * numbers need Continue, so a slip of the finger is caught ("Change my last answer" covers the rest).
 */
import { useId, useState } from "react";
import { Check, Loader2 } from "@/components/icons";
import { careBtn } from "@/components/care/CareFrame";
import { toggleMulti } from "@/lib/care/session/flow";
import type { NodeView } from "@/lib/care/session/view";
import { cn } from "@/lib/utils";
import { t } from "@/lib/care/i18n/ui";

export type AnswerValue = string | string[] | number | boolean;

type Props = { node: NodeView; busy: boolean; onAnswer: (value: AnswerValue) => void; locale?: string };

export function AnswerControls({ node, busy, onAnswer, locale }: Props) {
  switch (node.kind) {
    case "info":
      return <ContinueButton busy={busy} onClick={() => onAnswer(true)} label={t(locale, "continue")} />;
    case "consent":
      return <ContinueButton busy={busy} onClick={() => onAnswer(true)} label={t(locale, "iAgree")} />;
    case "yes_no":
      return <YesNo node={node} busy={busy} onAnswer={onAnswer} />;
    case "single_select":
    case "body_region":
    case "movement_check":
      return <ChoiceList node={node} busy={busy} onAnswer={onAnswer} />;
    case "multi_select":
      return <MultiSelect key={node.id} node={node} busy={busy} onAnswer={onAnswer} locale={locale} />;
    case "scale":
      return <Scale key={node.id} node={node} busy={busy} onAnswer={onAnswer} locale={locale} />;
    case "number":
      return <NumberAnswer key={node.id} node={node} busy={busy} onAnswer={onAnswer} locale={locale} />;
  }
}

function ContinueButton({ busy, onClick, label, disabled }: { busy: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" className={careBtn} onClick={onClick} disabled={busy || disabled}>
      {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Sending" /> : label}
    </button>
  );
}

const optionBase =
  "flex min-h-[56px] w-full items-center gap-3 rounded-2xl bg-[#f4f4f2] px-4 py-3 text-left text-[17px] font-medium text-rh-ink ring-1 ring-inset ring-rh-ink/[0.06] transition-[background-color,transform] duration-150 hover:bg-[#ebebe8] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink disabled:opacity-60";

function ChoiceList({ node, busy, onAnswer }: Props) {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <ul className="space-y-2.5" aria-label={node.prompt}>
      {node.options.map((o) => (
        <li key={o.id}>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setChosen(o.id);
              onAnswer(o.id);
            }}
            className={cn(optionBase, chosen === o.id && busy && "ring-2 ring-[var(--care-accent)]")}
          >
            <span className="flex-1">{o.label}</span>
            {chosen === o.id && busy && <Loader2 className="h-5 w-5 animate-spin" aria-label="Sending" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

function YesNo({ node, busy, onAnswer }: Props) {
  return (
    <div className="grid grid-cols-2 gap-3" role="group" aria-label={node.prompt}>
      {node.options.map((o) => (
        <button key={o.id} type="button" disabled={busy} onClick={() => onAnswer(o.id)} className={cn(optionBase, "min-h-[64px] justify-center text-center text-lg font-semibold")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function MultiSelect({ node, busy, onAnswer, locale }: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <div className="space-y-4">
      <ul className="space-y-2.5" role="group" aria-label={node.prompt}>
        {node.options.map((o) => {
          const on = selected.includes(o.id);
          return (
            <li key={o.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                disabled={busy}
                onClick={() => setSelected((s) => toggleMulti(s, o.id))}
                className={cn(optionBase, on && "bg-rh-ink/[0.04] ring-2 ring-rh-ink")}
              >
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-md ring-2 ring-inset",
                    on ? "bg-rh-ink text-white ring-rh-ink" : "bg-white ring-rh-ink/30"
                  )}
                  aria-hidden
                >
                  {on && <Check className="h-4 w-4" />}
                </span>
                <span className="flex-1">{o.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <ContinueButton busy={busy} disabled={!selected.length} onClick={() => onAnswer(selected)} label={selected.length ? t(locale, "continue") : t(locale, "tickAtLeastOne")} />
    </div>
  );
}

function Scale({ node, busy, onAnswer, locale }: Props) {
  const min = node.min ?? 0;
  const max = node.max ?? 10;
  const [value, setValue] = useState<number | null>(null);
  const values = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const labelId = useId();
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-labelledby={labelId} className="grid grid-cols-6 gap-2">
        <span id={labelId} className="sr-only">
          {t(locale, "chooseRange", { min, max })}
        </span>
        {values.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} out of ${max}${n === min ? ", none" : n === max ? ", the worst" : ""}`}
            disabled={busy}
            onClick={() => setValue(n)}
            className={cn(
              "flex h-14 items-center justify-center rounded-xl text-xl font-bold ring-1 ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink",
              value === n ? "bg-rh-ink text-white ring-rh-ink" : "bg-white text-rh-ink ring-rh-ink/15 hover:bg-rh-ink/[0.04]"
            )}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="flex justify-between text-sm text-rh-ink/60" aria-hidden>
        <span>{t(locale, "scaleNone", { n: min })}</span>
        <span>{t(locale, "scaleWorst", { n: max })}</span>
      </div>
      <ContinueButton busy={busy} disabled={value === null} onClick={() => value !== null && onAnswer(value)} label={value === null ? t(locale, "chooseNumber") : t(locale, "continueWith", { n: value })} />
    </div>
  );
}

function NumberAnswer({ node, busy, onAnswer, locale }: Props) {
  const [text, setText] = useState("");
  const id = useId();
  const n = text.trim() === "" ? null : Number(text);
  const valid = n !== null && Number.isFinite(n) && (node.min === null || n >= node.min) && (node.max === null || n <= node.max);
  return (
    <div className="space-y-4">
      <label htmlFor={id} className="block text-sm font-semibold text-rh-ink/70">
        {node.min !== null && node.max !== null ? t(locale, "numberRange", { min: node.min, max: node.max }) : t(locale, "aNumber")}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={node.min ?? undefined}
        max={node.max ?? undefined}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="block w-full rounded-xl border-0 bg-white px-4 py-3.5 text-2xl font-semibold text-rh-ink ring-1 ring-inset ring-rh-ink/15 focus:outline-none focus:ring-2 focus:ring-rh-ink"
      />
      <ContinueButton busy={busy} disabled={!valid} onClick={() => valid && n !== null && onAnswer(n)} label={t(locale, "continue")} />
    </div>
  );
}
