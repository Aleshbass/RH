import Link from "next/link";
import type { ReactNode } from "react";
import { API_CHANGELOG, CHANGE_KIND_LABEL, type ChangeKind } from "@/lib/partner-api/changelog";

const KIND_STYLE: Record<ChangeKind, string> = {
  added: "bg-[#00cd0f] text-rh-ink",
  changed: "bg-rh-ink/10 text-rh-ink",
  deprecated: "bg-amber-100 text-amber-900",
  removed: "bg-red-100 text-red-800",
  fixed: "bg-rh-ink/10 text-rh-ink",
  security: "bg-rh-ink text-[#FAF6E7]",
};

/** Renders `code` and [label](href) inside a changelog line. */
function richText(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > last) out.push(text.slice(last, match.index));
    if (match[1] !== undefined) {
      out.push(
        <code key={match.index} className="font-mono text-[0.82em] bg-rh-canvas/80 border border-rh-ink/15 text-rh-ink px-1.5 py-0.5 rounded-md font-semibold">
          {match[1]}
        </code>
      );
    } else {
      const href = match[3];
      out.push(
        href.startsWith("/") ? (
          <Link key={match.index} href={href} className="text-rh-ink font-semibold underline underline-offset-4">
            {match[2]}
          </Link>
        ) : (
          <a key={match.index} href={href} className="text-rh-ink font-semibold underline underline-offset-4">
            {match[2]}
          </a>
        )
      );
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function formatDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** The Partner API changelog (data: lib/partner-api/changelog.ts). */
export function ApiChangelog() {
  return (
    <div className="not-prose space-y-10 mt-2">
      {API_CHANGELOG.map((entry) => (
        <section key={entry.id} id={entry.id} className="scroll-mt-24 border-l-2 border-rh-ink/10 pl-5">
          <p className="text-xs font-mono text-rh-ink/60">
            <a href={`#${entry.id}`} className="hover:text-rh-ink">
              {formatDate(entry.date)}
            </a>
          </p>
          <h2 className="text-lg font-semibold text-rh-ink tracking-tight mt-1 flex items-center gap-2 flex-wrap">
            {entry.title}
            {entry.breaking && <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-red-100 text-red-800">Breaking</span>}
          </h2>
          <p className="text-sm text-rh-ink/75 leading-relaxed mt-1.5">{entry.summary}</p>
          <ul className="mt-3 space-y-2">
            {entry.changes.map((change, i) => (
              <li key={i} className="flex items-start gap-2.5 text-sm text-rh-ink/85 leading-relaxed">
                <span className={`mt-0.5 shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${KIND_STYLE[change.kind]}`}>
                  {CHANGE_KIND_LABEL[change.kind]}
                </span>
                <span>{richText(change.text)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
