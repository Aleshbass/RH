"use client";

import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Loader2 } from "@/components/icons";
import { useHmoOrg } from "@/components/hmo/HmoShell";
import { ROLE_LABEL, errorText, hmoRefs, type OrgRole } from "@/components/hmo/refs";
import { Card, PageTitle, btnPrimary, field } from "@/components/hmo/ui";

const ROLE_HELP: Record<OrgRole, string> = {
  hmo_admin: "Everything, including team, agreements and go-live",
  hmo_staff: "Roster, links and provider network",
  hmo_viewer: "Can look, can't change anything",
};

/** Portal › Team: who can use the portal, and invitations (link valid 7 days). */
export default function HmoTeamPage() {
  const org = useHmoOrg();
  const team = useQuery(hmoRefs.listTeam, { orgId: org.orgId });
  const invite = useAction(hmoRefs.inviteTeamMember);
  const revoke = useMutation(hmoRefs.revokeTeamInvite);
  const setRole = useMutation(hmoRefs.setMemberRole);
  const [email, setEmail] = useState("");
  const [role, setRoleChoice] = useState<OrgRole>("hmo_staff");
  const [busy, setBusy] = useState(false);
  const isAdmin = org.myRole === "hmo_admin";

  return (
    <div className="space-y-4">
      <PageTitle title="Team" lead="Give access only to people who need it, and remove them when they leave." />

      {isAdmin && (
        <Card title="Invite a colleague">
          <form
            className="grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await invite({ orgId: org.orgId, email, role });
                toast.success(`Invitation sent to ${email}`);
                setEmail("");
              } catch (err) {
                toast.error(errorText(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="block text-sm font-medium">
              Work email
              <input className={field} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="block text-sm font-medium">
              Role
              <select className={field} value={role} onChange={(e) => setRoleChoice(e.target.value as OrgRole)}>
                {(Object.keys(ROLE_LABEL) as OrgRole[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={btnPrimary} disabled={busy || !email}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Send invitation
            </button>
            <p className="text-xs text-rh-ink/55 sm:col-span-3">{ROLE_HELP[role]}.</p>
          </form>
        </Card>
      )}

      <Card title="People">
        {team === undefined ? (
          <Loader2 className="h-5 w-5 animate-spin text-rh-ink/50" />
        ) : (
          <ul className="divide-y">
            {team.members.map((m) => (
              <li key={m.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span className="font-semibold">{m.name}</span>
                  <span className="block text-xs text-rh-ink/55">
                    {m.email ?? ""} · {m.twoFactor ? "two-step sign-in on" : "two-step sign-in off"}
                  </span>
                </span>
                {isAdmin ? (
                  <select
                    aria-label={`Role for ${m.name}`}
                    className="rounded-lg border-0 bg-rh-canvas px-3 py-1.5 text-sm ring-1 ring-inset ring-rh-ink/10"
                    value={m.role}
                    onChange={(e) =>
                      setRole({ orgId: org.orgId, userId: m.userId, role: e.target.value as OrgRole | "remove" }).then(
                        () => toast.success("Saved"),
                        (err) => toast.error(errorText(err))
                      )
                    }
                  >
                    {(Object.keys(ROLE_LABEL) as OrgRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                    <option value="remove">Remove from team</option>
                  </select>
                ) : (
                  <span className="text-sm text-rh-ink/70">{ROLE_LABEL[m.role]}</span>
                )}
              </li>
            ))}
            {team.invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span className="font-medium">{i.email}</span>
                  <span className="block text-xs text-rh-ink/55">
                    Invited as {ROLE_LABEL[i.role].toLowerCase()} · until {new Date(i.expiresAt).toLocaleDateString("en-NG")}
                  </span>
                </span>
                {isAdmin && (
                  <button
                    type="button"
                    className="text-sm font-semibold underline-offset-2 hover:underline"
                    onClick={() => revoke({ orgId: org.orgId, inviteId: i.id }).then(() => toast.success("Invitation cancelled"), (e) => toast.error(errorText(e)))}
                  >
                    Cancel invitation
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
