# User stories — draft for Simon to edit

Draft 2026-12-11. Each story: who, what they want, why, and how we'd know it works ("done when").
The aim is the fewest taps for each. Mark up anything that's wrong; **Q:** lines are questions for you.

## 1. Where's my train? (the main one)
*As a rider at or near a station, I want to see when the next trains leave, so I know whether to hurry.*
- Open the app → it centres on the nearest station (if location is on) → tap it → the card shows the next trains by direction, in the MTA's words ("Uptown", "Queens").
- **Done when:** from opening the app, the next train is visible in **one tap**.
- **Q:** should the app open straight onto the nearest station's card, so it's **zero** taps?

## 2. Is my line running?
*As a rider, I want to know about delays or suspensions on my line before I go down the stairs.*
- The station card shows the alerts for its lines under the times; "Service status" at the bottom lists every line.
- **Done when:** an alert affecting the tapped station is on its card without opening anything else.

## 3. Can I get to the platform? (accessibility)
*As a rider who needs an elevator, I want to know if the station is accessible and if an elevator is out, before I travel.*
- The ♿ symbol beside the name; an "Elevator out" line on the card; full detail under "All trains and station info".
- **Done when:** an elevator outage at the tapped station is visible on the short card.

## 4. Where is that train now?
*As a rider waiting for someone, or just curious, I want to tap a train and see where it is and when it reaches the next stops.*
- Tap a train on the map or a row on a station card → the train card: line, destination, direction, the next 3 stops with minutes.
- **Done when:** one tap from the map.

## 5. I'm on this train (to simplify)
*As a rider on a train, I want to be told when my stop is next, and optionally let someone follow my ride, without setting anything up.*

**Today** (built, and on in the app test builds: VITE_RIDES=on in .env.app; off on the website): tap a train → "I'm on this train" → a "My train" panel with a strip map → pick "Getting off at" from a list of every remaining stop → allow notifications → optionally "Share tracker". To end: "I got off", or it ends at your stop. Separately "Send link" shares the train. That is about 5 taps and two separate share buttons, and riders must find their own train on the map first.

**Proposed:**
1. On a station card, each train row has the ride option: tap the row of the train you're boarding → the train card → **"I'm on this train"**. (Or: the app notices you're moving along a line and asks "On the Q to 96 St?". **Q:** want this? It needs location while riding.)
2. The train card's stops become the destination picker: **tap your stop** on the strip. No dropdown.
3. Alerts are asked for once, at that moment, with one sentence on why ("We'll buzz you one stop before Canal St").
4. One **Share** button (the ride link; drop the separate "Send link").
5. It ends by itself at your stop; "I got off" stays for leaving early.
- **Done when:** boarding to "alert set" is **3 taps**: the train, "I'm on this train", your stop.
- **Q:** should riding be in the first public version (1.0), or after launch? It needs the rides server switched on.

## 6. Find a station I'm not near
*As a rider planning a trip, I want to look up any station by name.*
- Menu → "Find a station" → type → tap a result → the map flies there and opens its card.
- **Done when:** 3 taps plus typing.
- **Q:** should search be on the main screen instead of inside the menu?

## 7. Home screen glance (widget)
*As a regular rider, I want my usual station's next trains on my home screen without opening the app.*
- "Show on widget" under "All trains and station info" on any station card, then add the widget.
- **Q:** should "Show on widget" be on the short card for whichever station you open most?

## 8. Just looking
*As someone who likes maps, I want to watch the whole system move in 3D.*
- Two fingers: drag together to tilt, pinch to zoom, twist to turn; "Overview" in the menu goes back to the whole city.

## Not in 1.0
AR view (off), ads (only in the live 1.0 after launch, per your decision), trip planning (A to B routes).
