# @rehabify/react

React components for the Rehabify referral widget. A patient asks for physiotherapy on your website; Rehabify's care team and Joy (WhatsApp) take it from there, and the referral is attributed to your organisation.

Uses a **publishable key** (`pk_test_…` / `pk_live_…`) from Partner Portal → Developers → Website widget. Never put a secret `sk_` key in a browser.

## Install

```bash
npm install https://physioaroundme.com/sdk/rehabify-react-1.0.0.tgz
```

(`npm install @rehabify/react` once it's on the npm registry.) Requires React 17 or later.

## Inline form

```tsx
import { RehabifyReferralWidget } from "@rehabify/react";

export function BookPhysio() {
  return (
    <RehabifyReferralWidget
      publishableKey="pk_test_…"
      partnerReference="member-1234"
      onSuccess={(lead) => console.log(lead.tracking_code)}
    />
  );
}
```

## Button that opens a dialog

```tsx
<RehabifyReferralWidget publishableKey="pk_live_…" mode="button" buttonText="Book physiotherapy" />
```

## Your own button

```tsx
import { useRehabifyWidget } from "@rehabify/react";

export function Cta() {
  const open = useRehabifyWidget({ publishableKey: "pk_live_…" });
  return <button onClick={() => open({ prefill: { firstName: "Ada" } })}>Get a physio</button>;
}
```

## Props

| Prop | Type | Notes |
| --- | --- | --- |
| `publishableKey` | `string` | Required. `pk_test_…` or `pk_live_…`. |
| `mode` | `"inline" \| "button"` | Default `"inline"`. |
| `buttonText`, `submitText`, `title` | `string` | Labels. |
| `partnerReference` | `string` | Your reference, returned on the referral as `partner_reference`. |
| `accentColor` | `string` | Hex colour, e.g. `#0057ff`. |
| `prefill` | `{ firstName, lastName, phone, email, city, reason }` | Fills the form. |
| `onReady`, `onSuccess`, `onError`, `onClose` | functions | `onSuccess` gets `{ tracking_code, tracking_url, whatsapp_intake_url, duplicate }`. |
| `scriptSrc` | `string` | Self-host `widget/v1.js` if your CSP needs it. |

Next.js: the components are client components and render nothing on the server.

Content-Security-Policy: allow `script-src https://physioaroundme.com` and `connect-src https://api.physioaroundme.com`.

Docs: https://docs.physioaroundme.com/sdks-widgets/react-component
