import { redirect } from "next/navigation";

/** "Partner sign in" for HMO staff: Rehabify's sign-in, then back to the HMO portal. */
export default function HmoLoginPage() {
  redirect(`/sign-in?redirect_url=${encodeURIComponent("/hmo")}`);
}
