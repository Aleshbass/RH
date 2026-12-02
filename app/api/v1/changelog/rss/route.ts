import { API_CHANGELOG, CHANGE_KIND_LABEL, changeTextPlain } from "@/lib/partner-api/changelog";
import { PUBLIC_CORS } from "@/lib/partner-api/public";
import { escapeXml, rssDocument } from "@/lib/rss";

export const dynamic = "force-static";

/** RSS 2.0 feed of the API changelog (docs.physioaroundme.com/changelog.xml). */
export function GET() {
  const items = API_CHANGELOG.map((entry) => {
    const list = entry.changes
      .map((c) => `<li><strong>${CHANGE_KIND_LABEL[c.kind]}:</strong> ${escapeXml(changeTextPlain(c.text))}</li>`)
      .join("");
    const html = `<p>${escapeXml(entry.summary)}</p>${entry.breaking ? "<p><strong>Breaking change.</strong></p>" : ""}<ul>${list}</ul>`;
    return {
      title: `${entry.breaking ? "[Breaking] " : ""}${entry.title}`,
      link: `https://docs.physioaroundme.com/changelog#${entry.id}`,
      guid: entry.id,
      pubDate: new Date(`${entry.date}T09:00:00Z`),
      descriptionHtml: html,
    };
  });
  const xml = rssDocument({
    title: "Rehabify Partner API changelog",
    link: "https://docs.physioaroundme.com/changelog",
    selfUrl: "https://docs.physioaroundme.com/changelog.xml",
    description: "New endpoints, fields, deprecations and fixes in the Rehabify Partner API.",
    items,
  });
  return new Response(xml, {
    headers: { ...PUBLIC_CORS, "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
}
