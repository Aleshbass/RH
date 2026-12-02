import { API_CHANGELOG, changeTextPlain } from "@/lib/partner-api/changelog";
import { PUBLIC_CORS } from "@/lib/partner-api/public";

export const dynamic = "force-static";

/** GET /v1/changelog — the API changelog as JSON (also docs.physioaroundme.com/changelog.json). */
export function GET() {
  return Response.json(
    {
      object: "list",
      url: "https://docs.physioaroundme.com/changelog",
      rss_url: "https://docs.physioaroundme.com/changelog.xml",
      data: API_CHANGELOG.map((entry) => ({
        object: "changelog_entry",
        id: entry.id,
        date: entry.date,
        title: entry.title,
        summary: entry.summary,
        breaking: entry.breaking,
        url: `https://docs.physioaroundme.com/changelog#${entry.id}`,
        changes: entry.changes.map((c) => ({ kind: c.kind, text: changeTextPlain(c.text) })),
      })),
    },
    { headers: { ...PUBLIC_CORS, "Cache-Control": "public, max-age=300" } }
  );
}
