# Joy Wellbeing: launch checklist

Joy Wellbeing sends everyday health tips on WhatsApp to people who came to Rehabify directly. It ships **Off**. Turn it on in Admin › Joy Wellbeing › Settings: Off → Test (listed numbers only) → Live.

## 1. Meta templates (WhatsApp Manager → Message templates)

Category **Marketing** and language **English** for all four. Every template has two **Quick reply** buttons, `Show me` and `Pause tips`. Joy fills in the button payloads when it sends.

| Name (suggested) | Settings field | Body |
|---|---|---|
| `joy_wellbeing_tip` | Templates › Tip | `Hi {{1}}, your health tip from Joy is ready: {{2}}. Tap Show me to read it.` |
| `joy_wellbeing_alert` | Templates › Alert | `Hi {{1}}, a weather alert for your area today: {{2}}. Tap Show me for what to do.` |
| `joy_wellbeing_invite` | Templates › Invite | `Hi {{1}}, it's Joy from Rehabify. Would you like short, free everyday health tips here on WhatsApp? Tap Show me to choose.` |
| `joy_wellbeing_reengage` | Templates › Re-engage | `Hi {{1}}, I've paused your health tips for now. Tap Show me if you'd like them to carry on.` |

- Example values for the approval form: {{1}} = `Ada`, {{2}} = `Sitting breaks`.
- When Meta approves them, put the names in Settings.
- Until then, Joy only sends inside the free 24-hour window, which is open after the person last wrote to Joy.

**Cost.** Each template message costs about US$0.05 in Nigeria. The limits are:
- at most 3 paid messages a week per person
- a monthly budget cap

Free-form messages inside the 24-hour window cost nothing.

**Limits.** Meta caps how many marketing messages each person receives, so some sends will be refused. These show as "failed" on the Overview tab. Business verification raises Joy's limit of 250 people a day.

## 2. Clinical sign-off

Nothing reaches a patient until someone signs off its current version. Editing it later needs a new sign-off. To prepare:
1. In Content, click **Add starter drafts**. This adds 19 drafts and a draft screening form.
2. The clinical lead edits and signs off the drafts in Content, Screening questions and Programmes.

## 3. Weather

Joy uses **OpenWeather's free plan**. It needs no card. It uses two endpoints:
- the 5-day forecast in 3-hour steps (`/data/2.5/forecast`)
- Air Pollution, for harmattan dust

On Convex prod, `WEATHER_PROVIDER=openweather` and `OPENWEATHER_API_KEY` were set on 16 Dec 2026. Forecasts are fetched every 3 hours for each area someone has chosen.

One Call 3.0/4.0 is not used because it needs the paid "One Call by Call" subscription. The fallback is `WEATHER_PROVIDER=openmeteo` with `OPENMETEO_API_KEY`, which is the commercial plan.

## 4. Privacy Policy

Add a section covering:
- the wellbeing profile (city, work, activity, goals),
- screening answers,
- proactive WhatsApp messages and how to stop them.

Bump the policy version. The consent wording version is `WELLBEING_CONSENT_VERSION` in `convex/helpers/wellbeingRules.ts`.

## 5. Joy (Railway)

Set `JOY_WELLBEING=true` on `joy-api` and `joy-worker` once Test mode should work.

## 6. Test, then Live

1. Add your own number in Settings and switch to **Test**.
2. On WhatsApp, message Joy `tips` and go through the onboarding.
3. Check each of these works:
   - a tip arrives at your chosen time
   - Settings, Pause and STOP
   - a programme with screening
   - "my knee hurts" leads to booking
4. Switch to **Live**.
5. Optionally send the one-time invite to people already on Joy (Overview).
