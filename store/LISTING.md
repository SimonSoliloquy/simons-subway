# Store listing — Simon's Subway 1.0

Draft of 2026-12-02, updated 2026-12-11 for the test builds (TestFlight and Play closed test). Paste into App Store Connect and the Play Console.

This text is for the test builds. Ads and "Remove ads" come only in the released 1.0: see "1.0 release changes (after testing)" at the end.

## Shared

- **Privacy policy URL:** https://simonsoliloquy.com/simons-subway/privacy/
- **Support / website URL:** https://simonsoliloquy.com/simons-subway/
- **Category:** Navigation (Apple, secondary Travel) · Maps & Navigation (Google)
- **Age rating:** 4+ (Apple) · Everyone (Google). No violence, gambling, user chat, or web browsing outside the app.
- **Price:** Free. The test builds have no ads and no in-app purchases.

## App Store (Apple)

- **Name** (30): `Simon's Subway`
- **Subtitle** (30): `Live 3D map of NYC trains`
- **Promotional text** (170): `Every subway train in New York, moving live on a 3D map. Tap a station for countdowns, or tap your train to follow your ride and share it.`
- **Keywords** (100, no spaces after commas): `nyc,subway,new york,train,map,live,3d,arrivals,countdown,transit,metro,commute,ride,station`
  (No "MTA": Apple disallows other parties' trademarks in keywords.)
- **Copyright:** `2026 SimonSoliloquy`
- **Description:**

```
Simon's Subway shows every New York City subway train moving live on a 3D map.

Trains run on the real track from the MTA's live data, with their line colours, direction and route emblem. The map is drawn in the style New Yorkers know: lines side by side, local and express stops, every station labelled.

• Live trains on every line, refreshed every 5 seconds
• Tap a station for arrival countdowns, northbound and southbound
• Tap a train to see which train it is and where it is going
• "I'm on this train": follow your ride on a live strip map and pick your stop
• Arrival alerts at the stop before yours and on arrival, even with the app closed
• "My train" on your lock screen and in the Dynamic Island, counting down to your stop (iPhone)
• A home-screen widget with the next trains at your station (iPhone)
• Nearest station in one tap, and Siri: "Nearest station in Simon's Subway" (iPhone)
• Share your ride with a link that opens right in the app, so friends can watch your train come in
• Late-night service map and accessible stations
• Service alerts and elevator outages

No account. No tracking.

Simon's Subway is an independent app and is not affiliated with or endorsed by the Metropolitan Transportation Authority. Train data courtesy of the MTA.

Terms of use: https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
```

- **App Privacy** (my reading of the code; check before submitting):
  - Data collected: **Other Data Types** — the optional ride record (train, line, start station, chosen stop, times, a hash of the IP address).
  - Linked to the user: **No**. Used for tracking: **No**. Purpose: **App Functionality**.
  - If Apple's reviewer reads the start station and chosen stop as location, the alternative answer is **Coarse Location**, same settings.
  - "Nearest station" location is used on the phone only and never leaves it, so it is not "collected" in Apple's sense.
- **Export compliance:** answered in the build (`ITSAppUsesNonExemptEncryption` = NO; the app uses only HTTPS).
- **Screenshots:** 6.9" iPhone, 1320 × 2868 (from the "Subway Screens 6.9" simulator).
- **Review notes:**

```
No sign-in is needed. The map loads live NYC subway trains on launch.

Native features to try:
- Ride tracking: tap "I'm on a train", pick a line and a train, then choose a stop under "Getting off at". Allow notifications: the phone schedules an alert for the stop before and for arrival, and a Live Activity ("My train") appears on the Lock Screen and in the Dynamic Island, counting down to the stop.
- Widget: open any station (tap it, or Find a station), tap "Show on widget", then add the "Next trains" widget from the Home Screen.
- Nearest station: open the menu, Find a station, "Nearest station" (location is used on the device only).
- Siri / Shortcuts: "Nearest station in Simon's Subway", "Show my train in Simon's Subway".
Train data comes from the MTA's public real-time feeds. The app is not affiliated with the MTA.
```

## Google Play

- **App name** (30): `Simon's Subway`
- **Short description** (80): `Every NYC subway train, live on a 3D map. Countdowns, alerts and ride sharing.`
- **Full description:** the Apple description above, without the "Terms of use" line. Android has no Live Activity, Dynamic Island, widget or Siri yet: delete the four lines marked "(iPhone)" or the "(iPhone)" parts.
- **Graphics:** icon 512 × 512, feature graphic 1024 × 500, at least 2 phone screenshots.
- **Data safety** (my reading of the code; check before submitting). Location for "Nearest station" stays on the phone, so it is not declared as collected:
  - Collects data: **Yes** — App activity › Other actions (the optional ride record). Shared with third parties: **No**.
  - Collection is **optional**. Encrypted in transit: **Yes**. Users can request deletion: **Yes** (via the link on the privacy page).
  - Purpose: **App functionality**.
- **Ads:** No (test builds only; the released 1.0 has ads: see the last section). **Government app:** No. **News app:** No.
- **Testing track:** Closed testing, at least 12 testers opted in for 14 days before production access (personal account rule).

## 1.0 release changes (after testing)

Do this before the released 1.0. The test text above says "no ads" and has no purchase. The released 1.0 is free with ads and a one-time purchase.

- Description: add the ads and "Remove ads" lines (small AdMob banner, a capped full-screen ad when the app opens, non-personalised, no tracking; $5 one-time "Remove ads"). Keep "No account. No tracking." only if it is still true with AdMob.
- Price line: "Free with ads. $5 one-time in-app purchase: Remove ads."
- Apple: add the in-app purchase and update App Privacy (AdMob). Review notes: say how to see the ad and how to test "Remove ads".
- Google: set "Ads: Yes", declare the in-app purchase, update Data safety for AdMob.
- Update the privacy page (it says "no ads" now).
