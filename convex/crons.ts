import { cronJobs, makeFunctionReference } from "convex/server";
import { triggerRetryProcessing } from "./helpers/triggerRetryProcessing";
import * as generatedApi from "./_generated/api";

// The generated api types are already `any` (a circular reference in _generated/api.d.ts);
// typing it here keeps the app-wide tsc under TypeScript's instantiation depth limit.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const internal: any = (generatedApi as any).internal;

const crons = cronJobs();

// Process notification retries every 5 minutes
crons.interval(
  "process-notification-retries",
  { minutes: 5 },
  triggerRetryProcessing,
  {}
);

// Check for upcoming maintenance every day at 9 AM
crons.daily(
  "check-upcoming-maintenance",
  { hourUTC: 9, minuteUTC: 0 },
  internal.resourceNotifications.checkAllClinicsMaintenanceDaily,
  {}
);

// Check for resource conflicts every hour during business hours (8 AM - 6 PM UTC)
crons.hourly(
  "check-resource-conflicts",
  { minuteUTC: 0 },
  internal.resourceNotifications.checkAllClinicsConflictsHourly,
  {}
);

// Send maintenance reminders every 4 hours
crons.interval(
  "send-maintenance-reminders",
  { hours: 4 },
  internal.resourceNotifications.sendMaintenanceReminders,
  {}
);

// Cleanup old completed tasks weekly on Sunday at 2 AM
crons.weekly(
  "cleanup-old-tasks",
  { dayOfWeek: "sunday", hourUTC: 2, minuteUTC: 0 },
  internal.resourceNotifications.cleanupOldNotifications,
  {}
);

// Send appointment reminders for next day daily at 08:00 UTC (9:00 AM WAT for Nigeria)
crons.daily(
  "send-appointment-reminders",
  { hourUTC: 8, minuteUTC: 0 },
  internal.scheduled.appointment_reminders.sendDailyAppointmentReminders,
  {}
);

// Send pending patient invitation reminders daily at 10:00 UTC
crons.daily(
  "send-patient-invitation-reminders",
  { hourUTC: 10, minuteUTC: 0 },
  internal.scheduled.invitation_reminders.sendPendingInvitationReminders,
  {}
);

// Send daily exercise reminders to patients at 6:00 UTC (7:00 AM WAT)
crons.daily(
  "send-daily-exercise-reminders",
  { hourUTC: 6, minuteUTC: 0 },
  internal.reminders.sendDailyExerciseReminders,
  {}
);

// Admin invoices to patients (patientInvoices.ts): due-soon, due-today and late reminders, 9:00 WAT
crons.daily("patient-invoice-reminders", { hourUTC: 8, minuteUTC: 0 }, internal.patientInvoices.runInvoiceReminders, {});

// Send invoice payment reminders daily at 9:00 UTC (10:00 AM WAT)
crons.daily(
  "send-invoice-payment-reminders",
  { hourUTC: 9, minuteUTC: 0 },
  internal.reminderSystem.sendInvoicePaymentReminders,
  {}
);

// Send appointment reminders every hour (more frequent for better coverage)
crons.interval(
  "send-appointment-reminders-interval",
  { hours: 1 },
  internal.reminderSystem.sendAppointmentReminders,
  {}
);

// Ask patients how they are doing ~2 weeks after a physio completes their care, 09:30 WAT
crons.daily(
  "send-care-follow-ups",
  { hourUTC: 8, minuteUTC: 30 },
  internal.physioCare.sendDueFollowUps,
  {}
);

// Outcome tracking (outcomes.ts): "how's the pain?" an hour before each confirmed visit and after each finished one
crons.interval("send-outcome-session-checks", { minutes: 15 }, internal.outcomes.sendSessionChecks, {});

// Weekly "how are you getting on?" for patients in care that nothing else asked, 10:00 WAT; closes unused links
crons.daily("send-outcome-weekly-checks", { hourUTC: 9, minuteUTC: 0 }, internal.outcomes.sendWeeklyChecks, {});

// Reward points older than 12 months expire; finished referral boosts and featured profiles end. 02:00 WAT
crons.daily("run-daily-rewards", { hourUTC: 1, minuteUTC: 0 }, internal.rewards.runDailyRewards, {});

// Community: Case of the Week closes on its date and logs CPD for those who voted and answered
crons.interval("close-community-cases", { hours: 1 }, internal.community.closeDueCases, {});

crons.interval("expire-joy-provider-responses", { minutes: 5 }, internal.joyIntegration.dispatchExpiredJoyProviderResponses, {});
// Website requests the physio didn't answer in time go back to the patient (Booking Policy 5.4)
crons.interval("expire-booking-requests", { minutes: 5 }, internal.rehabifyFollowUps.expireBookingRequests, {});

// Phone alerts (pushAlerts.ts): online sessions starting in 10 minutes; licences expiring or
// expired, and patients who stopped exercising, checked each morning (08:05 / 08:15 WAT)
crons.interval("push-session-starting", { minutes: 5 }, internal.pushAlerts.sessionStartingSoon, {});
crons.daily("push-licence-expiry", { hourUTC: 7, minuteUTC: 5 }, internal.pushAlerts.checkLicenceExpiry, {});
// Lapsed licences are marked, and listings paused when the admin switch is on (licences.ts)
crons.daily("licence-lapse-sweep", { hourUTC: 7, minuteUTC: 10 }, internal.licences.sweepLapsedLicences, {});
// Sales demo: a fresh made-up world every night, with today's diary full (convex/demo.ts)
crons.daily("demo-nightly-reset", { hourUTC: 1, minuteUTC: 40 }, internal.demo.nightlyReset, {});
crons.daily("push-exercise-inactivity", { hourUTC: 7, minuteUTC: 15 }, internal.pushAlerts.checkExerciseInactivity, {});
crons.interval("retry-joy-event-outbox", { minutes: 1 }, internal.joyIntegration.retryJoyEvents, {});
// Joy hears about visits booked, moved or cancelled anywhere on the website, and nudges unpaid holds
crons.interval("joy-appointment-sync", { minutes: 5 }, internal.joySync.syncJoyAppointments, {});
crons.interval("joy-hold-nudges", { minutes: 5 }, internal.joySync.nudgeJoyHolds, {});

// Partner webhooks: safety net for deliveries whose scheduled retry was lost.
crons.interval(
  "partner-webhook-delivery-sweeper",
  { minutes: 5 },
  internal.partnerWebhooks.sweepDeliveries,
  {}
);

// Public status page: synthetic checks every 5 minutes, 95 days of daily rollups kept.
crons.interval("status-page-checks", { minutes: 5 }, internal.statusPage.runChecks, {});
crons.daily("status-page-purge", { hourUTC: 3, minuteUTC: 40 }, internal.statusPage.purgeOldDaily, {});

// Rehabify IDs: number any patient, clinician or clinic a creation path missed.
crons.interval(
  "assign-missing-rehabify-ids",
  { minutes: 30 },
  internal.rehabifyIds.assignMissing,
  {}
);

// Paystack safety net: settle checkouts that were paid but whose webhook never arrived.
crons.interval(
  "reconcile-paystack-payments",
  { minutes: 10 },
  internal.paymentReconciliation.reconcilePaystackPayments,
  {}
);

// Marketplace: close web bookings left unpaid for a day (their slot holds have lapsed).
crons.interval(
  "expire-unpaid-marketplace-bookings",
  { hours: 1 },
  internal.marketplace.booking.expireUnpaidBookings,
  {}
);

// Partner API: drop expired idempotency keys and gateway replay nonces.
crons.interval(
  "partner-api-cleanup",
  { hours: 1 },
  internal.partnerApi.cleanupExpired,
  {}
);

// Rehabify Learn: email physios the day before and an hour before each live session.
crons.interval(
  "learn-session-reminders",
  { minutes: 10 },
  internal.learn.sendSessionReminders,
  {}
);

// Clinic subscriptions: roll billing periods and issue invoices, send allowance warnings,
// reminders and notices, and move unpaid clinics to past due and read-only. 08:00 WAT.
crons.daily(
  "clinic-subscriptions-daily",
  { hourUTC: 7, minuteUTC: 0 },
  internal.clinicBilling.runDailyClinicSubscriptions,
  {}
);

// Flex / Flex Max: end finished 30-day periods, email a renew link ~3 days before the end (no
// automatic renewal), and start periods that were waiting for the programme.
crons.interval(
  "patient-plan-sweep",
  { hours: 1 },
  internal.exercisePrograms.sweepPatientPlans,
  {}
);

// Physio payouts (Payout Policy): every Friday at 07:00 WAT prepare the week's run of Available
// payouts for an admin to review and Pay all (nothing is sent automatically), and remind a physio
// once when a session note is more than 24 hours late.
// Patients looking for care: unpaid checkouts, physio nudges, and closing signals that moved on
crons.interval(
  "care-queue-sweep",
  { minutes: 10 },
  internal.careQueue.sweep,
  {}
);

// Physios hear which patients did their exercises today: one email each at 19:00 WAT (physioFirsts.ts)
crons.daily("physio-exercise-wins-email", { hourUTC: 18, minuteUTC: 0 }, internal.physioFirsts.emailTodaysExerciseWins, {});

// Monday 08:00 WAT: Rehabify-referred visits at clinics without an online payment, and what
// patients said they paid providers directly (visitCheckIns.ts). Sent only when there's something.
crons.weekly(
  "weekly-referral-billing-report",
  { dayOfWeek: "monday", hourUTC: 7, minuteUTC: 0 },
  internal.visitCheckIns.weeklyReferralBillingReport,
  {}
);

crons.weekly(
  "prepare-weekly-payout-run",
  { dayOfWeek: "friday", hourUTC: 6, minuteUTC: 0 },
  internal.payouts.prepareWeeklyPayoutRun,
  {}
);
crons.interval(
  "payout-note-nudges",
  { hours: 1 },
  internal.payouts.sendPayoutNoteNudges,
  {}
);
// Money routing (paystackRouting.ts): Monday 08:00 WAT, full admins hear when more than ₦10,000 of
// Rehabify's fees are waiting in the Paystack balance, or Rehabify owes the payout pool. Silent
// until the switch has been on; nothing is moved automatically.
crons.weekly(
  "money-routing-fee-reminder",
  { dayOfWeek: "monday", hourUTC: 7, minuteUTC: 0 },
  internal.paystackRouting.weeklyFeeSweepReminder,
  {}
);
// 09:00 WAT: a Friday run that went unpaid. Physios hear once per missed Friday; the team daily.
crons.daily(
  "payout-due-reminders",
  { hourUTC: 8, minuteUTC: 0 },
  internal.payouts.sendPayoutDueReminders,
  {}
);

// Clinic inventory: low stock and maintenance coming up, once per item. 07:30 WAT.
crons.daily(
  "clinic-inventory-alerts",
  { hourUTC: 6, minuteUTC: 30 },
  internal.clinicInventory.sendInventoryAlerts,
  {}
);

// Birthdays, care anniversaries and 3-month check-ins (careMoments.ts): plan the next two weeks
// at 06:00 WAT, then send automatic birthday wishes and each care team's heads-up at 08:00 WAT.
crons.daily(
  "care-moments-plan",
  { hourUTC: 5, minuteUTC: 0 },
  internal.careMoments.planDaily,
  {}
);
crons.daily(
  "care-moments-send",
  { hourUTC: 7, minuteUTC: 0 },
  internal.careMoments.sendDueToday,
  {}
);

// AwaDoc (awadoc.ts): retry callbacks that failed, push "starts soon" to the physio 15 minutes
// before a visit, and keep 90 days of the webhook log.
crons.interval("awadoc-outbox-retry", { minutes: 5 }, internal.awadoc.kickOutbox, {});
crons.interval("awadoc-visit-reminders", { minutes: 5 }, internal.awadoc.remindUpcomingVisits, {});
crons.daily("awadoc-purge-event-log", { hourUTC: 2, minuteUTC: 15 }, internal.awadoc.purgeOldEvents, {});

// Clock-in (clinicAttendance.ts): reminders to clock in and out, the owner's "not in yet"
// summary, and forgotten shifts closed at closing time. Old reminder rows go nightly.
crons.interval("clinic-clock-checks", { minutes: 10 }, internal.clinicAttendance.runClockChecks, {});
crons.daily("clinic-clock-purge-nudges", { hourUTC: 2, minuteUTC: 40 }, internal.clinicAttendance.purgeOldNudges, {});

// Home-visit safety (homeVisitSafety.ts): "Are you OK?" 20 min after a visit should have ended, the care
// team 10 min later if there's no answer; positions cleared after 30 days.
crons.interval("home-visit-safety-checks", { minutes: 2 }, internal.homeVisitSafety.runSafetyChecks, {});
crons.daily("home-visit-safety-purge-positions", { hourUTC: 2, minuteUTC: 50 }, internal.homeVisitSafety.purgeOldPositions, {});

// AI scribe (scribe.ts): recordings discarded or never signed go after 7 days, transcript and all.
crons.daily("scribe-purge-unsigned", { hourUTC: 2, minuteUTC: 55 }, internal.scribe.purgeScribeSessions, {});

// Learn leaderboard (learnPoints.ts): on the 1st, last month's top 10 is frozen for admins and gets the Top 10 badge.
crons.monthly("learn-leaderboard-close-month", { day: 1, hourUTC: 0, minuteUTC: 30 }, internal.learnPoints.closeMonth, {});

// Learn plans (learnPlans.ts): a nudge a few days before one ends; nothing renews by itself
crons.daily("learn-plans-ending", { hourUTC: 9, minuteUTC: 20 }, makeFunctionReference<"mutation", Record<string, never>, null>("learnPlans:remindEnding"), {});

// Learn "talk to the patient" (learnSimConsult.ts): conversation lines older than 12 months are deleted (said on the case intro)
crons.weekly("learn-sim-conversations-prune", { dayOfWeek: "sunday", hourUTC: 2, minuteUTC: 40 }, internal.learnSimConsult.pruneOldConversations, {});
// Learn lesson tutor (learnExamAi.ts): conversations untouched for 12 months are deleted
crons.weekly("learn-tutor-chats-prune", { dayOfWeek: "sunday", hourUTC: 2, minuteUTC: 50 }, internal.learnExamAi.pruneTutorChats, {});

// Naira exchange rates for the local-currency estimate shown to people outside Nigeria (exchangeRates.ts)
crons.daily("exchange-rates-refresh", { hourUTC: 6, minuteUTC: 5 }, internal.exchangeRates.refresh, {});

// Live presence (presence.ts): old heartbeat rows go every hour
crons.hourly("presence-cleanup", { minuteUTC: 17 }, internal.presence.cleanup, {});

// Clinic outreach (outreachSend.ts): the next email every 5 minutes while sending is on (weekdays
// 9:00–17:00 Lagos), and the inbox read for replies and bounces every 15 minutes
crons.interval("outreach-send-tick", { minutes: 5 }, internal.outreachSend.tick, {});
crons.interval("outreach-inbox-check", { minutes: 15 }, internal.actions.outreachMail.checkInbox, {});

// Individual Pro for independent physios (physioPlans.ts): launch-day charges, reminders,
// renewals, retries and grace, every morning at 07:00 Lagos
crons.daily("physio-pro-renewals", { hourUTC: 6, minuteUTC: 0 }, internal.physioPlans.sweep, {});

// Campaign emails (emailSuppressions.ts): hard bounces and spam complaints from Amazon SES's
// suppression list, so the next campaign leaves them out
crons.interval("ses-suppressions-sync", { minutes: 30 }, internal.emailSuppressions.syncFromSes, {});

// Physio nudges (nudges.ts): each physio checked hourly against their own clock (10:00, notes at
// 16:00), and on Monday mornings weak wording retired and new AI versions written and checked
crons.hourly("physio-nudges", { minuteUTC: 5 }, internal.nudges.runHourly, {});
crons.weekly("physio-nudges-refresh", { dayOfWeek: "monday", hourUTC: 5, minuteUTC: 30 }, internal.nudges.weeklyRefresh, {});

// Clinic session packages (clinicPackages.ts): visits attended any way count against a package
// within 15 minutes, and packages past their end date close each night
crons.interval("clinic-package-visits", { minutes: 15 }, internal.clinicPackages.countRecentPackageVisits, {});
crons.daily("clinic-packages-expire", { hourUTC: 23, minuteUTC: 10 }, internal.clinicPackages.closeExpiredPackages, {});

// Clinic expenses marked monthly (rent, internet…) are copied into each new month (clinicMoney.ts)
crons.daily("clinic-monthly-expenses", { hourUTC: 0, minuteUTC: 20 }, internal.clinicMoney.repeatMonthlyExpenses, {});

// Clinic SMS reminders (clinicSms.ts): visits about a day away, for patients not on WhatsApp
crons.hourly("clinic-sms-reminders", { minuteUTC: 40 }, internal.clinicSms.queueReminders, {});

// Self-guided programmes (selfGuided.ts): weekly check-in reminders (8:10 Lagos), and pausing ones nobody checks in on
crons.daily("self-guided-sweep", { hourUTC: 7, minuteUTC: 10 }, internal.selfGuided.sweep, {});

// Expiring links to private files (helpers/fileLinks.ts): queries hand out fresh ones each hour
crons.hourly("file-link-clock", { minuteUTC: 0 }, internal.fileLinks.tick, {});

// Joy Wellbeing (wellbeing.ts): pause anyone a clinic or independent physio took on without a hook (2:30 Lagos)
crons.daily("wellbeing-audience-sweep", { hourUTC: 1, minuteUTC: 30 }, internal.wellbeing.sweepAudience, {});
// Joy Wellbeing engine (wellbeingEngine.ts): queue whoever's slot has come; post queued messages to Joy
crons.interval("wellbeing-tick", { minutes: 15 }, internal.wellbeingEngine.tick, {});
crons.interval("wellbeing-dispatch", { minutes: 2 }, internal.wellbeingEngine.dispatch, {});
crons.hourly("wellbeing-conversions", { minuteUTC: 50 }, internal.wellbeingEngine.attributeConversions, {});
// Weather for Joy Wellbeing (wellbeingEngine.ts): forecasts per area, then heat / rain / air alerts
crons.interval("wellbeing-weather", { hours: 3 }, internal.wellbeingEngine.refresh, {});
// Rehabify Care: demo sessions (synthetic data) are deleted a day after they start (careMember.ts)
crons.hourly("care-demo-purge", { minuteUTC: 17 }, internal.careMember.purgeDemoSessions, {});
// Rehabify Care: Joy's clips being made (render, host) are checked every two minutes (careClipsNode.ts)
crons.interval("care-clips-poll", { minutes: 2 }, internal.careClipsNode.pollDue, {});
// Rehabify Care: Joy's plan check-ins (careFollowUps.ts) sent when due, missed ones marked
crons.interval("care-followups-tick", { minutes: 15 }, internal.careFollowUps.tick, {});
// Rehabify Care: cases nobody picked up by their response time alert the admins (careClinician.ts)
crons.interval("care-sla-sweep", { minutes: 10 }, internal.careClinician.slaSweep, {});
// Admin › AI usage: what's left with each AI provider, the forecast and its alerts (aiUsage.ts)
crons.interval("ai-usage-refresh", { hours: 1 }, internal.aiUsage.refresh, {});
// Rehabify Care: yesterday's and today's HMO analytics totals (careAnalytics.ts)
crons.interval("care-metrics-rollup", { hours: 1 }, internal.careAnalytics.rollupRecent, {});
// Rehabify Care: HMO applications on their last review day, or past it, alert the admins once each (careAdmin.ts)
crons.daily("care-hmo-review-deadlines", { hourUTC: 7, minuteUTC: 30 }, internal.careAdmin.alertReviewDeadlinesInternal, {});

export default crons;
