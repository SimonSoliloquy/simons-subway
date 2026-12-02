# Store listing — Simon's Subway 1.0

Draft of 2026-12-02. Paste into App Store Connect and the Play Console.

## Shared

- **Privacy policy URL:** https://simonsoliloquy.com/simons-subway/privacy/
- **Support / website URL:** https://simonsoliloquy.com/simons-subway/
- **Category:** Navigation (Apple, secondary Travel) · Maps & Navigation (Google)
- **Age rating:** 4+ (Apple) · Everyone (Google). No violence, gambling, user chat, or web browsing outside the app.
- **Price:** Free, no in-app purchases, no ads.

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

• Live trains on every line, updated every few seconds
• Tap a station for arrival countdowns, northbound and southbound
• Tap a train to see which train it is and where it is going
• "I'm on this train": follow your ride on a live strip map, pick your stop and get an alert before you arrive
• Share your ride with a link, so friends can watch your train come in
• Late-night service map and accessible stations
• Service alerts and elevator outages

No account, no ads, no tracking.

Simon's Subway is an independent app and is not affiliated with or endorsed by the Metropolitan Transportation Authority. Train data courtesy of the MTA.

Terms of use: https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
```

- **App Privacy** (my reading of the code; check before submitting):
  - Data collected: **Other Data Types** — the optional ride record (train, line, start station, chosen stop, times, a hash of the IP address).
  - Linked to the user: **No**. Used for tracking: **No**. Purpose: **App Functionality**.
  - If Apple's reviewer reads the start station and chosen stop as location, the alternative answer is **Coarse Location**, same settings.
- **Export compliance:** answered in the build (`ITSAppUsesNonExemptEncryption` = NO; the app uses only HTTPS).
- **Screenshots:** 6.9" iPhone, 1320 × 2868 (from the "Subway Screens 6.9" simulator).
- **Review notes:**

```
No sign-in is needed. The map loads live NYC subway trains on launch. To try ride tracking, tap any moving train, then "I'm on this train"; the "My train" card follows it and a stop can be chosen for an arrival alert. Train data comes from the MTA's public real-time feeds.
```

## Google Play

- **App name** (30): `Simon's Subway`
- **Short description** (80): `Every NYC subway train, live on a 3D map. Countdowns, alerts and ride sharing.`
- **Full description:** the Apple description above, without the "Terms of use" line.
- **Graphics:** icon 512 × 512, feature graphic 1024 × 500, at least 2 phone screenshots.
- **Data safety** (my reading of the code; check before submitting):
  - Collects data: **Yes** — App activity › Other actions (the optional ride record). Shared with third parties: **No**.
  - Collection is **optional**. Encrypted in transit: **Yes**. Users can request deletion: **Yes** (via the link on the privacy page).
  - Purpose: **App functionality**.
- **Ads:** No. **Government app:** No. **News app:** No.
- **Testing track:** Closed testing, at least 12 testers opted in for 14 days before production access (personal account rule).
