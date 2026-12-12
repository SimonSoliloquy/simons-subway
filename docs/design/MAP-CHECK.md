# Map check, round 11: Simon's Subway against the MTA map

Date: 2026-12-11. Nothing in the code or data was changed. This replaces the round-10 report. Round 11 checks the build with 40 more stations pinned to their own dots (PINS in `scripts/build_map_labels.py`) and one shared drawn path for both directions between two stations.

Verdict: **better again, still not CLEAN.** All 7 "wrong spot along its own line" items of round 10 (ranked 1a to 1g) are fixed, so are the A lens over Jamaica Bay and the brown J/Z lens. What remains is mostly the same kind of fault in places no PIN has reached yet: three chains of stations drawn one dot off (Lefferts A, 1 train at Columbia, Beach 67/60 St), one-dot confusion at 5 Av (7) / Grand Central shuttle, and about a dozen stations 0.3 to 0.9 km along the line from their dot.

## Method
- Official: `inspiration/mta-subway-map-2026-12.png` (px = x*4135/1440.77, py = (1741.93-y)*4135/1440.77 for PDF points). Crops with Pillow, with every app symbol overlaid as a red cross (its position mapped back to PDF points with a local affine fit from its 14 nearest pinned stations) and every `maplabels.json` X,Y as a blue ring: `inspiration/mapcheck/official-r11-s-*.png` (29 crops).
- Official symbols: the 633 filled shapes (black/white dots) read from the PDF with the shape code of `build_map_labels.py` (copied to a scratch script; the repo script was not run). Used as "the official dots".
- App: dev build `localhost:5191`, Browser pane tab "seed", phone layout (375x812), reloaded, waited for `nodes.day.length` (576) plus 3 s, camera aimed with `controls.target` and `camera.position = (x, H, z + 0.4 H)`, frames driven with `step()`, 2.5 s wait. Screenshots of the app page only: `inspiration/mapcheck/app-r11-*.jpg` (20; `hNN` is the camera height). The viewport was reset to desktop at the end. `net.mapLines.misses` is `[]`.
- Check 1 (stroke distance): each of the 576 symbols to the nearest stroke of its colour group in `public/data/maplines.json`; listed at 0.15 km or more.
- Check 2 (order/spacing): over all 335 patterns, every triple a-b-c whose direction reverses (cos below -0.3), every consecutive pair closer than 0.2 km, every pair of different complexes closer than 0.25 km, and every consecutive pair whose app length differs by more than 0.35 km from the official dots' PDF distance (0.032 km per point).
- Check 3 (NEW, neighbour comparison): (a) every symbol's nearest official dot, against the dot its station's `maplabels.json` X,Y names; (b) every official station dot that has no app symbol within 5 points ("a dot with nobody on it"); (c) shapes claimed by more than one station; (d) the sequence of stations along each line, dot by dot, for 1, 2, 3, 5, A (Lefferts, Far Rockaway), and the lines of the suspects. Each suspect was then checked on a crop of the official PNG and on the app. **Important finding: `maplabels.json` itself has 12 wrong X,Y entries (D08, 111, 118, A63, 415, 222, D24-235 pair, D25, 237, 724, 901, N04, H06), so a symbol sitting on the wrong dot can match its label. The "dot with nobody on it" test (b) is what catches these.**
- Name sweep: every one of the 443 station labels at camera H 6 and H 10, centred on its station (886 samples); listed when not shown, with the program's `why`.
- Not done: dashed rush-hour lines, Staten Island Railway and AirTrain are still not drawn (style, known).

## Numeric check 1: symbols against the official stroke of their colour
Round 10: 6 symbols at 0.15 km or more. **Round 11: 5.**

| station (GTFS id) | colour | distance |
|---|---|---|
| 5 Av (724, the 7) | 7 | 0.44 km (unchanged; and 1.4 km from its dot, see suspects) |
| Court St (R28) | R | 0.27 km (unchanged) |
| Forest Hills-71 Av (G08), E symbol | ACE | 0.26 km (was 0.40; the M/F strand is within 0.15) |
| 51 St (630) | 456 | 0.24 km (was 0.31) |
| Chambers St J·Z (M21) | JZ | 0.21 km (was 0.16) |

Fulton St J·Z (M22) is now under 0.15 km. All 40 newly pinned stations are on their dots (0.2 to 2.4 points).

## Round-10 ranked list, item by item
1a. President St (241) on Nostrand (248): **fixed.** 241 at (836.7, 492.7), 242 Sterling at (849.8, 479.0), 248 on its dot; the 2·5 branch reads Franklin, President, Sterling, Winthrop (`app-r11-5-flatbush-h10`).
1b. Beverly Rd (245) / Newkirk Av (246) swapped: **fixed.** Church, Beverly, Newkirk, Flatbush in order, each 0.4 to 0.5 km apart, names beside their dots (same picture).
1c. 14 St 1·2·3 (132) on 18 St (131): **fixed.** 28 St, 23 St, 18 St, 14 St evenly spaced; 14 St is the white circle on the grey 14 St crosstown (`app-r11-2-14st-h8`).
1d. Beach 25 St (H10) beyond the terminal: **fixed.** Order Beach 36, Beach 25, Far Rockaway-Mott Av at the end (`app-r11-14-beach60-67-h8`). Fold check finds only one reversal on the A now (H04-H06-H07, see suspects).
1e. Beach 105 (H14) / Rockaway Park (H15) one dot: **fixed.** Four dots Beach 90, 98, 105, Rockaway Park-Beach 116 (`app-r11-14-rockaway-park-h9`).
1f. 5 Av/59 St (R13) 0.7 km west: **fixed.** On its dot, directly above 5 Av/53 St; name shown at H8 (`app-r11-2-5av-bryant-h8`, `official-r11-s-r13.png`).
1g. Park Pl (S03) on the Franklin Av oval: **fixed.** S03 at (794, 515), 0.8 points from its dot; Botanic Garden S04 on its dot.
2. A drawn twice north of Broad Channel: **fixed.** One blue strand over the bay, grey and blue side by side from Broad Channel to Rockaway Park (`app-r11-14-jamaica-bay-h20`).
3. Queens Blvd bundle ragged; stray stubs at 36 St: **still there, unchanged.** Blue patches over the orange at 67 Av/Forest Hills, the name "Forest Hills 71 Av" printed over the line (`app-r11-10-forest-hills-h10`); a blue spur under the 36 St M·R dot (`app-r11-7-court-sq-h9`, top right). Woodhaven cream gap not re-checked at H9 (bundle looks continuous at H22, `app-r11-10-queens-g15-h22`).
4. Dots still off their stroke: see check 1 (5 Av, Court St, G08, 51 St, Chambers): **changed** (smaller, 5 left; 51 St and G08 improved).
5. Brown J·Z lens between Marcy and Myrtle: **fixed.** Brown dips below the orange east of Marcy Av as on the map (`app-r11-12-marcy-h10`).
6. Names hidden/misplaced: **changed.** See the name sweep below; Newkirk, 5 Av/59 St, Court Sq (at H10), Jay St (at H10), Coney Island and Botanic Garden now show; others still hide.
7. Red 2 between 149 St symbols, E and J·Z overlapped at Jamaica: **unchanged** (`app-r11-8-149st-h8`, `app-r11-13-jamaica-h16`).
8. Symbols (Fulton four symbols with bars, Canal zigzag, 149 St-Hostos one pill, Lex/63 bar): **unchanged**, style (`app-r11-1-fulton-h6`, `app-r11-1-canal-h5`).
9. Corners where the map curves (brown J·Z at Jamaica, narrowing east of Forest Hills): **unchanged**, minor.
10. Land and water minor (Harlem River cut, Chelsea steps): not re-inspected, nothing new seen at H22 to H24.
11. Not drawn (dashed lines, SIR, AirTrain): unchanged.

## Numeric check 2: order and spacing
- Fold-backs (order inverted): **one**, the A at Broad Channel (H04) to Beach 67 St (H06) to Beach 60 St (H07), cos -0.33 (H06 is dropped on the curve, see suspect 7). Round 10 had five.
- Two stations nearly on top of each other: **none** (only Astor Pl 636 / 8 St-NYU R21 at 0.23 km, which the map has as two adjacent dots).
- A station beyond its terminal: **none** now.
- Spacing (app length vs official length differing by over 0.35 km): every hit traces to one of the suspects below or to a wrong label (D08 174-175 St, 111 181 St, D42, 222/415): the symbols themselves are on the right dots for D08, 111, D42/D43.

## NEW systematic check: position against neighbours (suspect table)
"On now" is where the app draws the symbol (PDF points, mapped back). "Should be" is the official dot read off the map and confirmed on the crop (file in the last column).

| # | id (name, line) | on now | should be (PDF X,Y) | off by | crop |
|---|---|---|---|---|---|
| 1 | A65 Ozone Park-Lefferts Blvd (A, terminal) | 111 St's dot (1204, 870) | **(1225.9, 888.7)** | 0.9 km | `s-a65` |
| 2 | A64 111 St (A) | 104 St's dot (1187, 855) | **(1204.6, 870.6)** | 0.7 km | `s-a65` |
| 3 | A63 104 St (A) | floating on the line (1167, 839), 0.6 km from Rockaway Blvd | **(1183.5, 852.7)** | 0.6 km | `s-a65`, `s-a63` |
| 4 | 117 116 St-Columbia (1) | Cathedral Pkwy's dot (140, 1143) | **(136.9, 1166.6)** | 0.75 km | `s-columbia` |
| 5 | 118 Cathedral Pkwy 110 St (1) | on no dot, at the red 1 bullet (143, 1124) | **(139.9, 1143.4)** | 0.6 km | `s-columbia` |
| 6 | 724 5 Av (7) | next to 47-50 Sts / Bryant Pk (294, 870) | **(332.9, 856.3)** | 1.3 km west, 0.4 km north | `s-5av`, `s-gc` |
| 7 | 901 Grand Central shuttle (GS) | on 5 Av's dot (333.5, 858.8) | **(358.5, 858.8)** (the Grand Central circle, with 631 and 723) | 0.8 km | `s-gc` |
| 8 | H06 Beach 67 St (A) | on the curve (1334, 470), no dot | **(1344.6, 491.4)** | 0.75 km | `s-h06` |
| 9 | H07 Beach 60 St (A) | Beach 67's dot (1345, 492) | **(1354.5, 507.1)** | 0.6 km | `s-h06` |
| 10 | 415 149 St-Hostos (4) | pill at the 4/2-5 crossing (368, 1261) | **(365.4, 1277.7)** (upper-left circle) | 0.5 km | `s-149st` |
| 11 | 222 149 St-Hostos (2·5) | same pill (366-368, 1261-1263) | **(382.3, 1264.0)** (right circle) | 0.5 km | `s-149st` |
| 12 | N04 New Utrecht Av (N) | beside the orange crossing, east (789, 239) | **(766.7, 240.5)** | 0.7 km | `s-62st` |
| 13 | 721 Vernon Blvd-Jackson Av (7) | halfway to Hunters Point (509, 853) | **(492.5, 856.1)** | 0.54 km | `s-721` |
| 14 | 619 3 Av-138 St (6) | on the curve (375, 1214) | **(393.2, 1227.4)** | 0.7 km | `s-138` |
| 15 | 726 34 St-Hudson Yards (7) | up the curve (143.5, 844.3), the PIN | **(143.4, 828.1)** | 0.5 km | `s-hy` |
| 16 | 606 Zerega Av (6) | between Zerega and Castle Hill (613, 1446) | **(622.7, 1456.4)** | 0.4 km | `s-zerega` |
| 17 | D25 7 Av (B·Q) | towards Bergen St (732, 510) | **(742.4, 503.4)** | 0.4 km | `s-bergen-7av` |
| 18 | 237 Grand Army Plaza (2·3) | (738, 494) | **(745.9, 491.3)** | 0.27 km | `s-bergen-7av` |
| 19 | D42 W 8 St (F·Q) | (969, 138) | **(965.6, 133.5)** | 0.25 km | `s-coney` |
| 20 | R28 Court St (R) | off the yellow (578, 545) | **(586.0, 539.0)** | 0.32 km | `s-jay` |
| 21 | 630 51 St (6) | (355, 891) | **(362.1, 893.8)** | 0.26 km | `s-gc` |
| 22 | M21 Chambers J·Z / R11 Lex/59 R / A41 Jay St | 0.24 / 0.26 / 0.31 km off | **(372.8, 600.6) / (371.4, 931.7) / (593.7, 533.8)** | | `s-jay`, `s-r13` |

Notes on this table:
- 1 to 3 are one chain shifted by one dot (each symbol sits on its southwest neighbour's dot; 104 St floats). 4 and 5 are the same on the 1 line; 8 and 9 the same on the Rockaway A; 6 and 7 are a swap of the Grand Central shuttle and 5 Av. All come from `maplabels.json` entries that name the neighbouring dot: A63 (1194, 819) is the A bullet, A64 (1184, 853) is 104 St's dot, 118 (134, 1124) the 1 bullet, 724 (289, 853) Bryant Park's dot, 901 (332.9, 856.3) 5 Av's dot, H06 (1332, 463) open water. Adding them to PINS in `build_map_labels.py` with the "should be" values would fix them.
- Wrong labels that do not hurt the drawing (symbol is on the right dot, only the X,Y is wrong): D08 (label 315, 1397; dot 377.8, 1406.4), 111 (label 145.7, 1356.4; dot 138.8, 1386.8), D42 and 235/D24 (label 676, 506; the symbol rests on 696.1, 519.9).
- Where the app is right and the earlier worry was a false alarm: 174-175 Sts (D08), 181 St (111), Astor Pl (636), Coney Island (D43), Jay St, Atlantic cluster.

## Per-area findings (round 11)
Format: what the official shows / what the app shows.

1. **Lower Manhattan** (`app-r11-1-fulton-h6`, `-canal-h5`): arcs, Broad St, 2·3 and brown all right; Fulton four symbols tied by bars, Canal St zigzag of bars (style). Chambers J·Z 0.21 km off the stroke.
2. **Midtown** (`app-r11-2-*`): one green strand, one yellow strand; 59 St, Lex/59, 51 St, 5 Av/59 St (R13), 5 Av/53 St correct. **5 Av (7) sits on top of Bryant Pk** (official: 1.4 km east, between Bryant Pk and Grand Central; suspect 6); **shuttle Grand Central drawn on 5 Av's spot** (suspect 7). 14 St 1·2·3 fixed. Hudson Yards 7 ends in the curve 0.5 km short of the dot (name hidden at H10, overlap).
3. **Downtown Brooklyn and 4 Av** (`app-r11-3-brooklyn-h24`, `app-r11-6-62st-h9`): bundle, loops and Park Slope right; 7 Av and Grand Army Plaza 0.3 to 0.4 km short; Court St off the yellow; Atlantic cluster resting 0.2 km from the official circle.
5. **Crown Heights and the 2·5 Flatbush branch**: all right now (`app-r11-5-flatbush-h10`).
6. **Bay Ridge / 4th Av D**: right; **New Utrecht Av (N04)** 0.7 km east of its dot, drawn beside the orange instead of west of it (`app-r11-6-62st-h9`).
7. **Queens Plaza and Court Sq** (`app-r11-7-court-sq-h9`): right in shape. Vernon Blvd 0.54 km east of its dot. Blue stub under 36 St M·R still there; names of Court Sq hidden at H6 (dot).
8. **Bronx hub** (`app-r11-8-149st-h8`, `-bronx-h24`): 4·5 trunk, 6 curve, red 2, D/B arcs all right; 149 St-Hostos one pill where the map has two circles and a bar (suspects 10, 11); 3 Av-138 St on the curve, 0.7 km from its dot (14); Zerega 0.4 km short (16).
9. **Upper West Side and Harlem** (`app-r11-9-columbia-h8`): Columbia/Cathedral shifted (4, 5); 116 St-Columbia name hidden at H10 (dot). 168 St, Inwood and A/C/B/D arcs right.
10. **Queens Blvd** (`app-r11-10-*`): jagged blue patches and "Forest Hills 71 Av" label on the line (still); otherwise smooth four stripes; G08 symbol 0.26 km from the E stroke.
11. **Coney Island**: right, one terminal; W 8 St 0.25 km up the line.
12. **Williamsburg / Broadway Junction** (`app-r11-12-marcy-h10`): brown lens back, L/G pair right. Broadway Junction name hidden at H10 (dot).
13. **Jamaica** (`app-r11-13-jamaica-h16`): F orange, E blue, J·Z brown right; the E and J·Z ends overlap on the last 0.4 km; brown bend a corner (minor).
14. **Rockaways** (`app-r11-14-*`): bay strand single; Far Rockaway end fixed; Beach 105/116 fixed. **A Lefferts end shifted** (suspects 1 to 3) and **Beach 67/60 shifted** (8, 9, a fold-back at H06 on the curve).
15. **Astoria**, 16. **Pelham Bay / Dyre**: right (seen at H24, `app-r11-8-bronx-h24`, `-3-brooklyn-h24`).

Land and water: no combs, folds or lines in water; Jamaica Bay, Rockaway peninsula, Hudson, East River, Harlem River edges as before (minor: the Harlem River slanted cut and Chelsea stair-steps from round 10 were not seen again at H22 to H24).

## Names (sweep at H6 and H10, 886 samples)
Not shown even when the camera is centred on the station (reason `dot` = would sit on another symbol, `overlap` = on another name, `edge` = off the screen edge):
- H6: Jay St-MetroTech R29 (dot), Court Sq 719 (dot), President St 241 (dot), Sterling St 242 (overlap), 6 Av L02 (overlap), New Utrecht Av N04 (overlap), Canal St R23 (edge).
- H10: Atlantic Av-Barclays R31 (dot), Broadway Junction L22 (dot), Queensboro Plaza R09 (dot), 116 St-Columbia 117 (dot), Sutter Av-Rutland Rd 251 (dot), W 8 St D42, 34 St-Hudson Yards 726, Bowery M19, Chambers St J·Z M21, Sterling St 242, Wall St 230, Winthrop St 243, 6 Av L02, Clinton-Washington G35, Cortelyou Rd D30, Fulton St G36, Wilson Av L20 (all overlap).
- Better than round 10: 5 Av/59 St, Newkirk Av, Beverly Rd, Jay St and Court Sq at H10, Botanic Garden, Coney Island at H10, Far Rockaway-Mott Av, Kings Hwy, Myrtle-Wyckoff.
- Other name issues seen on screen: "Forest Hills 71 Av" over the line; "Ozone Park-Lefferts Blvd" label stands beside a dot that is 111 St's (suspect 1); "Beach 67 St" label sits beside the curve, not a dot.

## Ranked list of ALL remaining differences (most misleading first)
1. **Stations drawn on the neighbour's dot or on no dot (one-dot shifts and swaps)**:
   a. **A Lefferts end: A65, A64, A63** each one dot short, 104 St floating (suspects 1 to 3). Terminal 0.9 km short.
   b. **1 train: 117 116 St-Columbia on Cathedral's dot, 118 Cathedral Pkwy on no dot** (4, 5). The 1 appears to have an extra long gap after 125 St.
   c. **7/shuttle: 724 5 Av on Bryant Pk, 901 Grand Central shuttle on 5 Av's spot** (6, 7).
   d. **Rockaway A: H06 Beach 67 St off the dot (on the curve), H07 Beach 60 St on Beach 67's dot** (8, 9; the Beach 60 dot is empty).
   e. **149 St-Hostos 415 and 222** both on the crossing, between the two official circles (10, 11).
   f. **N04 New Utrecht Av on the wrong side of the D crossing**, 0.7 km (12).
2. **Stations 0.4 to 0.75 km along their line from the dot**: 721 Vernon Blvd (7), 619 3 Av-138 St (6), 726 Hudson Yards (7), 606 Zerega Av (6), D25 7 Av (B·Q).
3. **Queens Blvd bundle ragged**: blue patches at 67 Av to Forest Hills; label on the line; blue stub at 36 St M·R (G20).
4. **Stations 0.25 to 0.35 km off**: 237 Grand Army Plaza, D42 W 8 St, R28 Court St (also 0.27 km off the stroke), 630 51 St (0.24 off the stroke), R11 Lex/59, A41 Jay St, M21 Chambers J·Z (0.21 off the stroke), G08 Forest Hills E (0.26 off the stroke).
5. **Names hidden at close zoom** (lists above), plus "Forest Hills 71 Av" on the line, "Ozone Park" and "Beach 67 St" labels beside the wrong spot.
6. **Red 2 hardly visible between the two 149 St symbols; E and J·Z overlapped at Jamaica Center.**
7. **Symbols (style)**: Fulton four symbols with long bars, Canal zigzag, 149 St-Hostos one pill (map: two circles and a bar), Lex/63 bar.
8. **Corners where the map curves**: brown J·Z at Jamaica, the narrowing east of Forest Hills.
9. **Not drawn (known)**: dashed rush-hour lines, Staten Island Railway, AirTrain; names horizontal; merged ovals instead of rings.
10. **Data note (not visible in the app)**: `maplabels.json` has wrong X,Y for D08, 111, D42, D24/235, D25, 237, A63, A64, 118, 724, 901, 415, 222, H06 (see the notes under the suspect table); fix with PINS.

No line is missing, none is drawn twice, no area is empty, no stub/loop remains except the 36 St blue spur; no fold-back remains except the Beach 67 St one.
