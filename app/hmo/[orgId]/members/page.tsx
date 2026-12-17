"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { Loader2, Search } from "@/components/icons";
import { useHmoOrg } from "@/components/hmo/HmoShell";
import { hmoRefs } from "@/components/hmo/refs";
import { LinksPanel } from "@/components/hmo/LinksPanel";
import { RosterImport } from "@/components/hmo/RosterImport";
import { Card, PageTitle, field } from "@/components/hmo/ui";

/**
 * Portal › Members and links: import the roster, make and track links. HMO staff see member IDs,
 * link progress and (only for members who agreed) Rehabify IDs; never phones, names or answers.
 */
export default function HmoMembersPage() {
  const org = useHmoOrg();
  const canWrite = org.myRole !== "hmo_viewer" && org.dpaAccepted;
  const [search, setSearch] = useState("");
  const list = useQuery(hmoRefs.listEnrolees, { orgId: org.orgId, search: search.trim() || undefined, limit: 50 });

  return (
    <div className="space-y-4">
      <PageTitle title="Members and links" lead={`${org.rosterCount.toLocaleString("en-NG")} members on your roster.`} />
      {!org.dpaAccepted && <p className="text-sm text-rh-ink/70">Members can be added once your admin accepts the data processing agreement.</p>}

      <LinksPanel orgId={org.orgId} orgName={org.name} canWrite={canWrite} />

      <Card id="roster" title="Member roster">
        <RosterImport orgId={org.orgId} canWrite={canWrite} />
      </Card>

      <Card title="Members" lead="Search by exact member ID.">
        <label className="relative block max-w-sm">
          <span className="sr-only">Member ID</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 mt-0.5 h-4 w-4 -translate-y-1/2 text-rh-ink/40" />
          <input className={`${field} pl-9`} placeholder="Member ID" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {list === undefined ? (
          <Loader2 className="mt-4 h-5 w-5 animate-spin text-rh-ink/50" />
        ) : list.rows.length === 0 ? (
          <p className="mt-4 text-sm text-rh-ink/60">{search ? "No member with that ID." : "No members yet."}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs uppercase text-rh-ink/55">
                  <th className="px-2 py-2">Member ID</th>
                  <th className="px-2 py-2">Plan</th>
                  <th className="px-2 py-2">Link</th>
                  <th className="px-2 py-2">Progress</th>
                  <th className="px-2 py-2">Rehabify ID</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((m) => (
                  <tr key={m.id} className="border-b last:border-0">
                    <td className="px-2 py-2.5 font-mono text-xs">{m.enroleeRef}</td>
                    <td className="px-2 py-2.5">{m.planName ?? "–"}</td>
                    <td className="px-2 py-2.5">{!m.link ? "None" : m.link.revoked ? "Revoked" : "Made"}</td>
                    <td className="px-2 py-2.5">
                      {!m.link ? "–" : m.link.completed ? "Completed" : m.link.started ? "Started" : m.link.opened ? "Opened" : "Not opened"}
                    </td>
                    <td className="px-2 py-2.5 font-mono text-xs">{m.rehabifyId ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!search && org.rosterCount > list.rows.length && (
              <p className="mt-2 text-xs text-rh-ink/55">Showing the first {list.rows.length}. Search by member ID to find anyone else.</p>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
