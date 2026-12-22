import * as Sentry from '@sentry/nextjs'
import { scrubBreadcrumb, scrubEvent } from './lib/sentryScrub'

Sentry.init({
  // Falls back to the public DSN: only NEXT_PUBLIC_SENTRY_DSN is set in Vercel
  dsn: process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV,

  // Adjust this value in production, or use tracesSampler for greater control
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,

  // Enable experimental features
  _experiments: {
    enableLogs: true,
  },

  // Server-side integrations
  integrations: [
    Sentry.httpIntegration(),
    // Errors and warnings only: ordinary logs can carry personal data
    Sentry.consoleLoggingIntegration({ levels: ["error", "warn"] }),
  ],

  // Scanners POST a made-up Next-Action header to every site (partners, docs, status) looking for
  // the late-2025 React Server Components bug; Rehabify has no server actions and Next 15.5.9 is
  // patched, so Next's "Failed to find Server Action" is noise (Sentry REHABIFY-HEALTH-3K)
  ignoreErrors: [/Failed to find Server Action/],

  // No request bodies, cookies, auth headers, URL secrets (tokens, invite codes) or user emails/IPs
  beforeSend: (event) => scrubEvent(event),
  beforeSendTransaction: (event) => scrubEvent(event),
  beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
})
