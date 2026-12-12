# Design standards for Simon's Subway

The goal is to follow the 1970 NYCTA *Graphics Standards Manual* (Vignelli and Noorda, Unimark) wherever we can, and to say plainly where the MTA has since changed it. Researched 2026-12-11.

## Sources

| Source | Read? |
|---|---|
| **1970 manual.** [archive.org/details/nycta-gs-manual](https://archive.org/details/nycta-gs-manual), OCR `NYCTA GS Manual_djvu.txt`. | Read in full. The OCR loses tables, so I also read page images (pp. 4, 5, 10, 11, 62, 75–77). "p. N" is the manual's own page number. I did **not** check which colour goes with which letter (pp. 12–37). |
| **MTA Brand Colors / Subway, SIR & ADA.** [mta.info/document/168976](https://www.mta.info/document/168976). One-page PDF, 2024-11-22. | Read ("p. 1"). |
| **MTA Subway Stations data.** [data.ny.gov 39hk-dx4f](https://data.ny.gov/resource/39hk-dx4f.json); our copy is `raw/stations_ada.json`. | Read. |
| **2025 map.** [MTA release](https://www.mta.info/press-release/mta-unveils-first-fully-redesigned-subway-map-half-century) (403; read via [Mass Transit](https://www.masstransitmag.com/technology/passenger-info/press-release/55279621/metropolitan-transportation-authority-ny-mta-mta-updates-subway-map-as-part-of-system-modernization-efforts)), [Dezeen](https://www.dezeen.com/2025/04/04/new-york-city-new-subway-map-mta/). | Read. |
| **Map history, 1972–2025.** [Wikipedia: map](https://en.wikipedia.org/wiki/New_York_City_Subway_map). **Bullets and wording.** [Wikipedia: nomenclature](https://en.wikipedia.org/wiki/New_York_City_Subway_nomenclature). | Read. |
| **Sign history.** [Untapped Cities, 2016](https://untappedcities.com/10-fun-facts-about-the-nyc-transit-authority-graphics-standard). | Read. Paul Shaw's [AIGA essay](https://www.aiga.org/the-mostly-true-story-of-helvetica-and-the-new-york-city-subway) returned 403: **not read**. |
| **1989 Hertz manual and later NYCT signage manuals.** | Not public. **Not read.** |
| **2024 countdown-clock redesign.** [Fisher-Cox case study](https://www.adamfishercox.com/portfolio/mta-platform-screens/). | Read. A designer's portfolio, not an MTA standard. |
| **2014 reissue** (Reed and Smyth). [Quartz](https://qz.com/262971/the-long-lost-design-bible-of-the-new-york-subway-is-briefly-back-in-print). | Search summaries only. A facsimile; it changes no rules. |

## The 1970 rules that matter for an app

1. **Typeface.** One typeface everywhere: Standard Medium (Akzidenz-Grotesk), chosen for "easiest legibility from any angle" (p. 4).
2. **Three sizes, one per sign category.** Cap height is 9″ for station names, exit and transfer signs, 4¼″ for directional signs and 1⅜″ for information signs (pp. 4, 87). No "odd" sizes (p. 9).
3. **Line limits.** Directional signs: at most 2 lines. Information signs: at most 6. Leading stays consistent within a sign (p. 5).
4. **Spacing.** Letter spacing follows a fixed unit table. A word space is half the cap height (pp. 9–10).
5. **Case.** Text is "always to be upper and lower case" (p. 10). Turnstile words ("in", "out") are lower case (p. 77).
6. **Abbreviations.** Station signs abbreviate named streets (Av, St, Blvd) but spell out numbered ones ("14 Street"). Train information signs abbreviate everything. Use E and W, Mon to Sun, and little punctuation (p. 171). No ordinals. Compound names take a dash: "14 St—Union Sq" (pp. 173–174).
7. **Positive wording.** "Open 10 am–8 pm", not "closed 8 pm–10 am" (p. 171).
8. **Discs.** A coloured circle with a white letter or number. Letters come first in alphabetical order, then numbers (pp. 11, 171). Sizes are 11″, 5½″, and 1 11/16″ for timetables (p. 11).
9. **Colour.** An eight-colour code, one colour per service: PMS 130, 165, 185, 239, 300, 312, 354 and black (pp. 11–37). Exit signs are white on red; transfer signs are black on yellow, PMS 109 (p. 64).
10. **Sign layout.** Black text on white, with a black band at the top that "should be part of the graphics". Signs are built from 1′ modules: 1×1 for a disc or arrow, 2×1 for information, 4×1 for direction, 8×1 for station names (pp. 61–62).
11. **One message per sign.** Information comes "only at the point of decision. Never before. Never after." There are three categories: identification, direction and information (pp. 1–2).
12. **Order on a sign.** The arrow comes first, on the left. A train information sign reads direction, then discs, then copy; routes with the same copy share a row. The sign shows current service and is "not used to emphasize changes" (pp. 171–172).
13. **Direction wording.** In Manhattan: "Uptown & The Bronx", "Downtown & Brooklyn". Elsewhere, "Manhattan" toward Manhattan and the terminal name the other way. No Uptown or Downtown on crosstown lines (pp. 2, 171–172).
14. **Maps.** The in-train map sets express stops in Medium and local stops in Light, with transfer discs below each stop. The outside destination sign is the disc plus the terminal names, white on black (p. 76). The Directory lists each destination followed by its discs (p. 75).

## Later updates

| Rule | 1970 manual | Later standard | Follow today |
|---|---|---|---|
| Typeface | Standard Medium (p. 4) | Helvetica has been official since Dec 1989 (Hertz manual, per Untapped Cities). The 2024 sheet is set in Neue Haas Grotesk. | **Helvetica.** It is what riders see. |
| Sign polarity | Black on white, black band (p. 62) | White on black since about 1973, to resist graffiti. A thin white line replaced the band. | **White on black.** |
| Colours | One per service (p. 11) | One per trunk line since June 1979. Exact values on the 2024 sheet. | **2024 sheet.** |
| Disc text | Always white (p. 11) | "Do not use white knock-out type on yellow" (p. 1). | **2024 sheet.** |
| Shuttles | Not covered | "One gray only", #7C858C, for L and S (p. 1). | **2024 sheet.** |
| Express variants | Not covered | A diamond for peak express runs: ◆6, ◆7, ◆F. | **Diamond.** |
| Station names | "14 Street", em dash (pp. 173–174) | MTA data and maps: "14 St-Union Sq". | **MTA current names.** They match the clocks and announcements. |
| Map | 1972 diagram (p. 76 style) | 1979 Hertz geographic map. Vignelli's 2008 diagram became The Weekender (2011). The April 2025 map returns to Vignelli geometry, with horizontal labels "on one line wherever possible". | **2025 style.** |
| Arrivals | Fixed timetable copy (p. 172) | 2024 countdown clocks: two large rows, "Downtown & Brooklyn", alerts on their own tier. | **Countdown practice**, in the manual's order. |
| Accessibility | Not covered | ISA symbol, ISA Blue #0078C6 (p. 1). | **2024 sheet.** |

2024 sheet hex values: Blue #0062CF, Orange #EB6800, Light Green #799534, Brown #8E5C33, Grey #7C858C, Yellow #F6BC26, Red #D82233, Dark Green #009952, Purple #9A38A1, Teal #008EB7, MTA Blue #08179C, ISA Blue #0078C6. The sheet contradicts itself on Orange: it prints #EB6800, but its RGB row reads 238/104/0, which is #EE6800. `public/data/subway.json` already uses these values.

## Recommendations for Simon's Subway

### (a) Station names on the map
- Use Helvetica, in mixed case, with MTA's current names unchanged. *(later MTA standard; manual p. 10)*
- ~~Set express and transfer stations in Medium or Bold and local stations in Regular or Light. *(manual p. 76)*~~ Tried 2026-12-11 (every name the same, side placement, pointers, MTA-style names); **Simon reverted all of it to build 3** the same day as confusing. Next changes to names and dots are to be checked against the official map first (docs/design/MAP-CHECK.md).
- Keep labels horizontal and on one line. Don't rotate them to follow the track. *(later MTA standard, 2025 map)*
- Size: 11 pt minimum, rising to about 15 pt for big stations when zoomed in. Use at most three sizes, in steps. *(our judgement, following the manual's "no odd sizes", p. 9)*
- Colour: black text with a 2 px white halo on light ground, or white text with a black halo on dark or 3D ground. *(our judgement)*
- Place each label to the right of its dot. Where the right side is blocked, place it to the left. Hide local stations before express ones. *(our judgement)*

### (b) Station card
Build it as a stack of small signs, one message each. *(manual pp. 1, 61)*

1. **Header.** The station name in white on black, at the largest size, with a thin white rule at the top. Under it, the bullets that serve the station, letters first and then numbers. *(manual p. 11; later practice for white on black)*
2. **One block per direction.** The heading is the direction inscription, at most 2 lines, for example "Uptown & The Bronx". *(manual pp. 5, 171)*
3. **Rows under each heading.** Bullet, then "to" + terminal, then the minutes, large and right-aligned. Show the next 2 trains per route, then roll up. *(manual p. 171 for the order; 2024 countdown clocks for two large rows)* Merge routes that have the same destination and time. *(manual p. 172)*
4. **Alerts in their own panel**, below the arrivals and never mixed into them. A full-width panel means no service; a compact panel means a change or delay. *(manual p. 172 note; 2024 screens)*
5. **Elevator outages.** Use the ISA symbol in ISA Blue, and say what works: "Elevator to Uptown platform out, use 72 St". *(2024 sheet; manual p. 171, positive wording)*

Use three text sizes only, roughly 1 : 1.6 : 2.6 for row, heading and station name. *(our judgement, scaled from manual p. 4)*

### (c) Train card
- Header: the bullet, then the terminal in white on black, like the side destination sign. *(manual p. 76)*
- Next stops as a line strip in the route colour. Express stops in Medium, locals in Light, transfer bullets under each stop. *(manual p. 76)*
- Subtitle: the direction label (see e). Drop the train ID from the main view. *(our judgement)*

### (d) Route bullets and colours
- Keep the 2024 hex values already in `subway.json`. *(later MTA standard)*
- Render FX, 6X and 7X as a diamond containing F, 6 or 7, not "FX". *(later MTA standard)*
- Render all shuttles as "S" in the single grey. Use black text on yellow. *(2024 sheet, p. 1)*
- Size: the manual's timetable bullet is about 1.2× the text cap height (p. 11 against p. 4). In the app, use about 1.5× the cap height in list rows, and never less than 20 pt to keep the tap target. *(our judgement)*
- Bullet text: Helvetica Bold. Always sort bullets letters first, then numbers. *(manual p. 11)*

### (e) Direction labels
- Replace "Northbound/Southbound" (`DIR_LABEL`, `src/main.js` around lines 1335, 1443 and 1777) with each station's own MTA label, `north_direction_label` / `south_direction_label` from `raw/stations_ada.json`. Examples: "Uptown", "Downtown", "Manhattan", "Bay Ridge". *(later MTA standard; matches manual pp. 171–172)*
- Where the borough adds something, add "& Brooklyn" or "& The Bronx". *(manual p. 2, p. 172; countdown clocks)*
- Hide any direction whose label is "Last Stop". *(our judgement)*
- Fall back to "to" + terminal; never fall back to a compass direction. *(manual p. 172)*

## Countdown clocks in use (photo from Simon, 2026-12-11)

`countdown-clock-2025.jpg` is one of the redesigned platform screens ("We've updated these screens", with the Rockaway A suspension running through May 2025). What it shows, to follow in the cards *(later MTA practice)*:
- **One train per row**, soonest first, four rows. No "then 6 min": the next train of the same line has its own row.
- **Each row:** route bullet on the left; the direction, large ("Uptown", "Uptown & Queens"); under it the destination, small ("168 St", "Jamaica Center / JFK"); on the right the minutes as a large number with "MIN" under it.
- **Colours:** white text on a dark navy panel; each row a lighter blue band.
- **"Happening now"** is its own section under the times: the affected bullets, a status ("Part Suspended", "Through May 2025") and one short sentence. It ends with "See all alerts at mta.info".
- The direction words here match the MTA station data (`north_direction_label` / `south_direction_label`), with a borough added where it helps ("Uptown & Queens").
