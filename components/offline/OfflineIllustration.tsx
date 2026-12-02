/**
 * The "Rehabify works without internet" picture (components/offline/OfflineAnnouncement.tsx): a
 * phone with a patient's record and "saved on this phone", a no-signal badge, a clinical note, and
 * a dashed path to a cloud with a tick (it sends when the signal is back). Plain 2D shapes in the
 * brand's green and ink: crisp at any size, works offline, no image to download. Decorative.
 */
export function OfflineIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 480 270" className={className} role="presentation" aria-hidden="true" focusable="false">
      {/* Backdrop */}
      <rect width="480" height="270" fill="#EAF6E6" />
      <circle cx="404" cy="36" r="118" fill="#DCF1D6" />
      <circle cx="52" cy="262" r="96" fill="#DDF2D8" />
      <ellipse cx="240" cy="262" rx="104" ry="9" fill="#C9E7C2" />

      {/* Clinical note, behind the phone on the left */}
      <g transform="rotate(-9 122 192)">
        <rect x="80" y="138" width="86" height="104" rx="12" fill="#FFFFFF" />
        <rect x="80" y="138" width="86" height="104" rx="12" fill="none" stroke="#D7E9D2" strokeWidth="1.5" />
        <rect x="92" y="152" width="40" height="7" rx="3.5" fill="#0B1312" />
        <rect x="92" y="168" width="62" height="4.5" rx="2.25" fill="#C9CCD1" />
        <rect x="92" y="178" width="54" height="4.5" rx="2.25" fill="#C9CCD1" />
        <rect x="92" y="188" width="60" height="4.5" rx="2.25" fill="#C9CCD1" />
        <circle cx="97" cy="208" r="5" fill="#00CD0F" />
        <path d="M94.6 208.2l1.7 1.7 3.2-3.4" fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="107" y="206" width="40" height="4.5" rx="2.25" fill="#C9CCD1" />
        <circle cx="97" cy="224" r="5" fill="#00CD0F" />
        <path d="M94.6 224.2l1.7 1.7 3.2-3.4" fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="107" y="222" width="32" height="4.5" rx="2.25" fill="#C9CCD1" />
      </g>

      {/* Phone */}
      <rect x="178" y="26" width="124" height="236" rx="24" fill="#0B1312" />
      <rect x="186" y="34" width="108" height="220" rx="17" fill="#FFFFFF" />
      <rect x="224" y="39" width="32" height="7" rx="3.5" fill="#0B1312" />

      {/* Screen: header */}
      <circle cx="200" cy="62" r="5.5" fill="#00CD0F" />
      <rect x="210" y="59" width="38" height="6.5" rx="3.25" fill="#0B1312" />
      <circle cx="278" cy="62" r="7" fill="#EDEAE3" />

      {/* Screen: the patient's record */}
      <rect x="194" y="78" width="92" height="54" rx="11" fill="#F5F3EE" />
      <circle cx="209" cy="94" r="8.5" fill="#DCE7FF" />
      <circle cx="209" cy="91.5" r="3.2" fill="#8FA9E8" />
      <path d="M203.2 99.6a6.4 6.4 0 0 1 11.6 0" fill="#8FA9E8" />
      <rect x="223" y="88" width="48" height="6" rx="3" fill="#0B1312" />
      <rect x="223" y="98" width="30" height="4.5" rx="2.25" fill="#A7ABB2" />
      <rect x="202" y="112" width="76" height="4.5" rx="2.25" fill="#C9CCD1" />
      <rect x="202" y="121" width="58" height="4.5" rx="2.25" fill="#C9CCD1" />

      {/* Screen: today's note, being written */}
      <rect x="194" y="140" width="92" height="56" rx="11" fill="#FFFFFF" stroke="#ECE9E2" strokeWidth="1.5" />
      <rect x="202" y="150" width="34" height="5.5" rx="2.75" fill="#0B1312" />
      <rect x="202" y="162" width="74" height="4.5" rx="2.25" fill="#C9CCD1" />
      <rect x="202" y="171" width="66" height="4.5" rx="2.25" fill="#C9CCD1" />
      <rect x="202" y="180" width="42" height="4.5" rx="2.25" fill="#C9CCD1" />
      <rect x="247" y="178" width="2.2" height="9" rx="1.1" fill="#00CD0F" />

      {/* Screen: "saved on this phone" */}
      <rect x="198" y="206" width="84" height="22" rx="11" fill="#0B1312" />
      <circle cx="210" cy="217" r="6.5" fill="#00CD0F" />
      <path d="M207 217.2l2.1 2.1 4-4.2" fill="none" stroke="#0B1312" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="221" y="214.5" width="52" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.9" />

      {/* Screen: tab bar */}
      <circle cx="214" cy="242" r="3" fill="#C9CCD1" />
      <circle cx="240" cy="242" r="3" fill="#00CD0F" />
      <circle cx="266" cy="242" r="3" fill="#C9CCD1" />

      {/* No signal */}
      <circle cx="150" cy="74" r="31" fill="#FFFFFF" />
      <circle cx="150" cy="74" r="31" fill="none" stroke="#D7E9D2" strokeWidth="1.5" />
      <path d="M133 67A24 24 0 0 1 167 67" fill="none" stroke="#0B1312" strokeWidth="4.5" strokeLinecap="round" />
      <path d="M140.8 74.8A13 13 0 0 1 159.2 74.8" fill="none" stroke="#0B1312" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="150" cy="84" r="3.8" fill="#0B1312" />
      <path d="M136 58l28 32" stroke="#FFFFFF" strokeWidth="9.5" strokeLinecap="round" />
      <path d="M136 58l28 32" stroke="#0B1312" strokeWidth="4.5" strokeLinecap="round" />

      {/* Sends when the signal is back */}
      <path d="M309 122C318 98 333 94 341 110" fill="none" stroke="#0F6E1A" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 8" />
      <path d="M342.8 104.6L342 113.2 335.4 107.8" fill="none" stroke="#0F6E1A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path
        d="M353 156a20 20 0 0 1 4.6-39.4 26 26 0 0 1 49.2 6.4A17 17 0 0 1 405 156Z"
        fill="#FFFFFF"
        stroke="#D7E9D2"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="380" cy="138" r="12" fill="#00CD0F" />
      <path d="M374.6 138.3l3.8 3.8 7.2-7.6" fill="none" stroke="#0B1312" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
