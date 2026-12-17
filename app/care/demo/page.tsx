"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "@/components/icons";
import { JoyAvatar } from "@/components/marketing/JoyAvatar";
import { CareFrame, careApi, careBtn } from "@/components/care/CareFrame";

/**
 * /care/demo: the member journey with made-up data, for HMOs and sales. No phone check, no
 * WhatsApp, no patient record; deleted after a day (careMember.purgeDemoSessions).
 */
export default function CareDemoPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <CareFrame demo>
      <section className="space-y-6 pt-4 text-center">
        <JoyAvatar size={112} className="mx-auto ring-4 ring-white" />
        <div>
          <h1 className="text-[30px] font-bold leading-tight tracking-tight">Try the member journey</h1>
          <p className="mt-3 text-[17px] leading-relaxed text-rh-ink/70">
            See what your members see. Use made-up answers: nothing you enter is kept after a day, and no one is contacted.
          </p>
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 p-3 text-[15px] font-medium text-red-800">
            {error}
          </p>
        )}
        <button
          type="button"
          className={careBtn}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await careApi("demo", {});
              router.push("/care/session");
            } catch (e) {
              setError(e instanceof Error ? e.message : "Something went wrong.");
              setBusy(false);
            }
          }}
        >
          {busy && <Loader2 className="h-5 w-5 animate-spin" />}
          Start the demo
        </button>
      </section>
    </CareFrame>
  );
}
