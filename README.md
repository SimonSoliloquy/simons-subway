# Simon's Subway

A geographically accurate 3D subway map in Three.js, styled after the current MTA subway map
(https://www.mta.info/map/5341: its exact land, water, park, airport and route colours, black stop
dots and white express-stop circles, Helvetica), with live trains from the MTA GTFS-realtime feeds
rendered as R62-style stainless consists.

Click a station (or press `/` to search) and the camera flies to it, with a live countdown board
in the scene and full northbound / southbound arrivals in the side panel; station complexes such as
Union Sq or Times Sq are merged so every line is shown. Click an arrival to jump to and follow that
train; click a train's upcoming stop to jump to that station.

```bash
npm install
npm run dev        # http://localhost:5191
```

The processed data in `public/data/` is committed, so the app runs without the raw downloads.
To rebuild it: `npm run fetch` (downloads the sources into `raw/`), then `npm run data`.

## Data

- **Static** (`npm run fetch`, then `npm run data`):
  - MTA regular subway GTFS (`gtfs_subway.zip`): the lines drawn, station routes and late-night
    service (trips starting 00:30–04:30). As on the MTA map, the standard map shows a route at a stop
    only with at least 6 scheduled daytime (7 AM–7 PM) trips there, so late-night-only stops (the 2
    at 86 St) and one-off moves (an R to 96 St) are left off; live trains on them are still placed.
  - MTA supplemented GTFS (`gtfs_supplemented.zip`, refreshed hourly by the MTA with the next seven
    days of service changes): extra stopping patterns so rerouted live trains can be placed. Where a
    reroute's stops do not lie on its shape (the MTA often gives it the usual shape, or none), the
    build stitches a shape from the regular track between each pair of stops.
  - NY Open Data `39hk-dx4f` (station accessibility) and the MTA elevator/escalator equipment list.
  - Ground layers: NYC Open Data (`gthc-hcne` boroughs, `enfh-gkve` parks, `6dic-zdhf` airports) and
    US Census `cb_2023_us_county_500k` for the neighbouring shoreline (needs `pyshp` in `.venv`).
  - Staten Island Railway is deliberately left out.
- **Realtime**, all through this site's own relay `api/mta.js` (a Vercel function; the same handler
  is mounted by Vite in development). The MTA data-feed terms do not allow an app to hand end users
  data straight from MTA servers, so the browser never calls the MTA directly.
  - Trips: the seven v2 subway feeds (`nyct-v2/gtfs…`), polled every 15 s. v2 lists the stops a
    train has already made with actual times.
  - Alerts: `camsys/subway-alerts` (protobuf with Mercury extensions), every 30 s. Line status
    follows the MTA "service status box" rule: the highest-ranked active alert per line.
  - Elevator and escalator outages: `nyct/nyct_ene.json`, every 2 min.
  - Protos are in `public/proto/` (`gtfs-realtime-NYCT.proto` for trips,
    `gtfs-realtime-service-status.proto` for alerts; separate roots, both claim extension 1001).
- `raw/mta-gtfs-rt-reference.pdf` is the NYCT GTFS-realtime reference (mta.info document 134521).
  Feed changes are announced on the MTA developer Google Group and in `nymta/gtfs-documentation`.

Not affiliated with or endorsed by the MTA. The MTA asks for a licence to use its logos, maps and
symbols in public apps; this project uses none of its artwork or logo, but the styling follows its map.

## How train positions are estimated

NYCT feeds carry no coordinates, only stops and times. Each live trip is matched to a static
stopping pattern by its stop sequence (live trip ids often don't match the schedule). The train
then drives along the real track shape from the station it last left (actual departure time, from
the v2 feed) toward the next one, at whatever speed gets it there at the predicted arrival time:
faster when behind the estimate, slower when ahead, capped at ~90 km/h. It holds still once the
VehiclePosition timestamp is over 90 s old (the MTA's own "not moving" rule). See `placeTrip` in
`src/network.js` and `updateTrains` in `src/main.js`.

## Scale

Track and stations are at true positions. Lines and trains are drawn as symbols whose size follows
zoom: up close the cars are true length, and at city scale they are enlarged and parallel services
touch like the bands on the printed map. Same-trunk services (A/C/E, B/D/F/M…) are offset side by side, and the
"Layer height" slider can also stack them vertically.

## AR view (phones)

The **AR** button (phones only) opens the rear camera with every station near you pinned where it
really is: its route bullets, name and distance float over the street on a pin down to the station.
Tap a label to see that station on the map. It runs in the browser and in the store apps, with the
phone's own GPS, compass and motion sensors: no server, no API key, nothing leaves the phone
(`src/ar.js`). Positions are true geography; GPS is good to about 5–30 m outdoors and the compass to
about 5–20° (corrected for NYC's 12.7° magnetic declination), so it is approximate. A sideways drag
turns all the pins by hand to line them up with the street. **Pin me** swaps GPS for a pin: the map
comes back with a dot in the middle, you move the map until the dot is where you are standing and tap
**I'm here** (between tall buildings this beats GPS; the compass still gives the direction).

Entrances: `npm run fetch` downloads NY Open Data `i9wp-a4ja` (MTA Subway Entrances and Exits) and
`npm run data` writes `public/data/entrances.json` (`scripts/build_entrances.py`). With it, each label
sits on the nearest entrance and every entrance close by gets a ring on the pavement (elevators in
accessibility blue); without it, pins go to the stations.

**X-ray** (on by default, the green button) draws the live trains within 1.2 km as see-through boxes
in their line's colour, with the route bullet above, where they run: under the street on subway lines,
up on the El on elevated ones (`src/xray.js`). Positions come from the same live estimate the map
uses, moved from the map's layout back to true geography; a train is about as long as the real one
(8 or 10 cars). Depth is approximate: about 12 m down for a tunnel, 9 m up for an El, between two
stations the depth blends (so a train climbs out of a portal), and the known deep stations have their
own depth (191 St, about 55 m, is the deepest). Each station's structure (underground, elevated, at
grade, open cut, embankment) comes from the MTA Stations dataset (`39hk-dx4f`) through `npm run fetch`
and `npm run data`; until that runs, every station counts as underground. If the X-ray layer fails,
or there is no live train data, it says so in red on screen.

Next: depth on the main map (elevated lines above the ground, subway lines below it, deep stations
deeper), from the same structure data.

The app needs the camera permission (`NSCameraUsageDescription`, `android.permission.CAMERA`), so the
store builds need a new version for it.

## Touch gestures

One finger moves the map. Two fingers, all at once in one gesture: pinch zooms toward the fingers,
twist turns the map, and both fingers up or down tilts it (sideways moves it). Only movement both
fingers share tilts, so a pinch never tilts (`src/gestures.js`, tested in `test/gestures.test.mjs`).

## Rides

**Released 2026-11-16:** the code switch is off by default (`RIDES_ON` needs `VITE_RIDES=on` at build
time); the live site turns it on with the Vercel production variable `VITE_RIDES=on`. Remove that
variable and redeploy to hide ride tracking again. Locally: `VITE_RIDES=on npm run dev`.

Tap a train and choose **I'm on this train**, or pick your line under **On a train?** in the menu.
The ride card shows a live strip map of the stops to your stop, takes an optional stop to get off at
(alerts at the stop before and on arrival, while the page is open), and **Share tracker** sends a
link (`?ride=<id>`) that opens the same train for anyone.

Rides are kept by a small Cloudflare Worker in `worker/` (`simons-subway-rides`) in the shared
`leaderboards` D1 database, table `subway_rides`, with its own migrations table so it never touches
the games' tables or migration history. No accounts: the rider's page holds a random secret (only its
hash is stored) that lets it change the stop or end the ride. The ride's train glows gold on the map
for the rider and for anyone who opens the link. A ride ends when the train reaches the
rider's stop, reaches its last stop, leaves the feed, or the rider taps **I got off**; any page
watching the ride can report the first three. Open rides end on their own after 4 hours. Rows are
kept, so a link keeps working and shows the previous ride after it ends. If the Worker is unreachable, sharing falls back to `?trip=<trip id>&to=<stop>`.

The Worker shares the Cloudflare account's free 100,000 requests a day with the games'
leaderboards, so the site is frugal with it: the rider's page reads its ride once and writes only
when something changes, a watcher reads once a minute while the page is on screen, errors back off up
to 30 minutes, and `src/budget.js` caps every page at one read per 30 s and 40 requests an hour.
`npm test` (run before every build) checks that cap, that only `ridesApi` calls the Worker, and that
nothing calls it from the frame loop, a timer or itself.

    cd worker
    npx wrangler d1 migrations apply leaderboards --remote   # create the table
    npx wrangler deploy
    # local: npx wrangler d1 migrations apply leaderboards --local && npx wrangler dev --port 18797,
    # then run the site with VITE_RIDES_API=http://localhost:18797/rides
