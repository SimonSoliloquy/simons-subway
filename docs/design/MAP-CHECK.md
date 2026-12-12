# Map check, round 15: Simon's Subway against the MTA map

Date: 2026-12-12. Nothing in the code or data was changed. This replaces the round-14 report. Round 15 checks the build with symbols on the printed strokes at the official dots, merged black stops, and trains as MTA route bullets.

Verdict: **NOT CLEAN, but close.** Symbol placement, merged black dots and bullets are mostly right. What is left that is visible: (a) line colours are washed out against the official's; (b) a few station dots still 7 to 10 PDF points off (Astor Pl, Bleecker St, 96 St Q, 103 St 6) and the Coney terminal is still a small tilted oval; (c) bullets cover station dots (B'way-Lafayette, Prince St, Greenpoint Av) and are 2x to 4x the line width at overview zoom; (d) the Times Sq to Bryant Pk black link and the "Transfer 6:00am-11:59pm only" box are still missing; (e) no borough names at overview, station names far too large there; (f) live-status glows; (g) the known low-priority list.

## Method
- Same as round 14: official crops `inspiration/mapcheck/official-r15-<view>-hNN.png`, app canvas `app-r15-<view>-hNN.jpg` (375x812 viewport, camera aimed with `controls.target` / `camera.position`, `step()` x8), same 32 views plus `d11` Atlantic, `d12` Forest Hills, `d13` Astor Pl, `d14` B'way-Lafayette and `e1` to `e8` (H3 spot checks, official crops only partly legible). App-left, official-right composites were read for every view listed. Page was loaded and trains had all arrived (291 trains).
- Data check: 508 visible day nodes (`__subway.nodes.day`, drawn x,z) against `maplabels.json` through the `mapground.json` PDF transform. 41 nodes more than 4 points off, 22 more than 8, 12 more than 12. IMPORTANT: for big multi-line complexes the label X,Y is the label anchor, not the printed dot. Visual check shows Atlantic Av (`d11`), Forest Hills (`d12`), Jay St, Coney D43 (position), Court St R and Norwood sit within 1 to 3 points of the printed dot even though the data check lists 10 to 28. Do not chase those numbers.
- Trains: B, W and Z are not running today (Saturday), so their bullets were not seen. Colours and letters checked for 1 2 3 4 5 6 7 A C D E F G J L M N Q R and S (FS, GS, H).

## Round-14 items: status
1. Station dots off the printed dot: **FIXED for the named cases, CHANGED for the rest.** B'way-Lafayette (`d14`), Court Sq G22 (`d3`, `10`), Lorimer, Atlantic Av (`d11`), Forest Hills (`d12`), Jay St, Coney D43 position (`d10`) now sit on the printed place. Astor Pl 15.8 to 7.3 (still visibly south of the printed dot, `d13`); Bleecker 6.8, 8 St-NYU 7.4, 96 St Q 10, 103 St 6 9, Flatbush Av-Brooklyn College 5 10.9, Bay Ridge-95 St 10.5, Euclid Av 8.4, 149 St-Hostos 4 14 remain (see item 2 below).
2. Black dots side by side: **FIXED.** One dot on 2/5 trunk (`9`), 8 Av B·C (`6`), Bergen, Carroll (`14`), Court Sq and Queensboro Plaza (`d3`, `10`), Queens Blvd (`11`, `12`), Beach 90/98/105 (`21`). Delancey-Essex not rechecked (`4` seen by eye: one dot).
3. Black transfer links, Transfer box: **UNCHANGED, missing** (Times Sq to Bryant Pk to 5 Av, link west of Times Sq, box; `d5`, `d8`). App links that exist are hairlines, official about 4x thicker (`d3`, `d11`, `d14`).
4. Borough names at overview: **UNCHANGED.** Manhattan shows at H8 to H16, Queens H12 to H30, The Bronx H12 to H20 only when the camera is on them; nothing at H36 and above (a stray one at H48). Brooklyn never appeared in my probes.
5. Station names too big at overview: **UNCHANGED** (13 px at every height; at H48 names hide many stops and sit over lines).
6. Neighbourhood names: **CHANGED (better).** LITTLE ITALY, EAST VILLAGE, LOWER EAST SIDE, NOHO, FiDi, CHINATOWN now show at H8 to H14. SOHO still not in the data; HARLEM exists in the data, shown in `6` only as part of other labels, not seen as a free name.
7. Glow rings: **UNCHANGED** (yellow haze over Lower Manhattan at H48, green ring at Canal/6 in `d14`, faint orange at `d10`). Live status.
8. Coney Island D43: **UNCHANGED shape.** Small tilted white oval, official is a larger round circle (`d10`).
9. Station names hidden at H12 to H16: not rechecked this round (page text).
10. Dot size at overview: **UNCHANGED** (dots 0.3 to 0.6 of line width at H48 to H114).
11. Trains as capsules: **FIXED, replaced by bullets** (see below).
12. Hairline artifacts: **UNCHANGED.** Lighter slivers in the blue Queens Blvd stripe (`12`, around (230,910) and (440,965)); sliver at the Fulton/Lafayette crossing (`d7`, `d11` shows small green/orange specks at the Atlantic crossing).
13. Thin gray outline on official lines: **UNCHANGED**, cosmetic.
14. Staten Island Railway: **UNCHANGED**, not drawn.
15. Labels over strokes: not rechecked.
16. Known low priority: unchanged.

## Trains as route bullets (new)
- Letters read correctly and upright on screen for all running routes; colours match the route's printed colour (red 1·2·3, green 4·5·6, purple 7, blue A·C·E, orange B·D·F·M, light green G, brown J, gray L and S, black letter on yellow N·Q·R). All bullets sit on their own line, none off a stroke.
- Size: about 85 px across at H4, 38 px at H10 to H14 (2x the line width), 30 px at H24, about 22 px at H48, 28 px at H114 (3x to 4x the line width). At H114 and H48 they pile up (Lower Manhattan, Coney, Sea Beach) and hide the lines and dots.
- They are drawn over station symbols and hide them: B'way-Lafayette white dot under two M bullets (`d14`), Prince St under a Q, Greenpoint Av under two G (`10`), Times Sq edge under a 2 (`d8`). Black dots peek out beside bullets at 65 St (`12`). Overlapping trains stack as two circles (D D, N N, G G).
- Bullets are a bit squashed (ellipse) by the camera tilt; official bullets do not appear on the printed lines at all, so these are additions.
- Not verifiable today: B, W, Z, T, SIR bullets.

## New
17. **Line colours washed out.** Sampled app vs official: yellow (248,213,83) vs (255,212,32), orange (229,136,59) vs (245,130,32), blue (45,105,177) vs (0,106,186), green (69,155,94) vs a strong green, red (216,76,70) vs (239,59,61), purple (145,65,145) vs (160,60,150). Visible in every side by side.
18. **Station symbols lack the thin white ring** the official draws round black dots (visible on all three colours at close zoom), and thick black outlines of the complex circles (Atlantic, Canal) are a hairline in the app (`d11`, `d14`).
19. **Square-cut stroke ends** beyond a terminal dot: orange stroke pokes past the Forest Hills capsule (`d12`), blue past Beach 116 St dot (`21`).
20. **Whole-city view** (H114): map occupies the lower left with roughly 60% empty ocean; no names.

## Ranked list (most visible first)
1. Line colours washed out against the official (new 17).
2. Trains hide station dots and are 2x to 4x line width at overview, piling up (bullets).
3. Times Sq to Bryant Pk to 5 Av link, west link and Transfer box missing; links too thin.
4. Borough names absent at overview.
5. Station names far too large at overview (13 px fixed).
6. Dots still 7 to 10 points off: Astor Pl, Bleecker, 8 St-NYU, 96 St Q, 103 St 6, Flatbush Av-Brooklyn College, Bay Ridge-95 St, Euclid Av, 149 St-Hostos.
7. Coney Island D43 small tilted oval instead of round circle.
8. SOHO (and a free-standing HARLEM) name missing.
9. Dot size at overview too small.
10. No white ring on black dots, hairline complex circles (new 18).
11. Glow rings (live status).
12. Square stroke ends past terminals (new 19).
13. Hairline slivers (Queens Blvd blue stripe, Fulton/Lafayette).
14. Gray hairline edge on official lines.
15. Staten Island Railway not drawn.
16. Known low priority: dashed lines, roads/PATH/LIRR/AirTrain, legend, rotated names, icons, off-colour trains in service changes.
