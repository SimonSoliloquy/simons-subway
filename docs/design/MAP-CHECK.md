# Map check, round 17: Simon's Subway against the MTA map

Date: 2026-12-12. Nothing in the code or data was changed. This replaces the round-16 report. Round 17 checks the build with borough names at all zooms, one oval for a complex covered by one printed oval, and no route-track leftovers under 0.5 km.

Verdict: **NOT CLEAN.** Borough names are fixed at the whole-city view and the Atlantic Av oval is now one from H7 up. But two of the three changes cost something visible: (a) the 0.5 km leftover cut leaves lines stopping 6 to 10 PDF points short of their terminal dot (Wakefield-241 St, 96 St Q, Bay Ridge-95 St, Norwood-205 St, Euclid Av), so the dot floats free; (b) three printed ovals that were right in round 16 are now round circles (14 St-Union Sq, Broadway Junction, 145 St). Also new: the 8 St-NYU R dot sits on the green 6 line, not on the yellow R line. The Fulton St G / Lafayette Av wedges and the DeKalb notch are not gone.

## Method
- Same as round 16: 750x1624 frame (375x812 at DPR 2), official crop 12.9*H PDF points wide, app camera over the PDF point at distance 1.0795*H (camera height, azimuth 0), `controls.target` / `camera.position`, `step()` x30. Trains and names off for frames (`state.showTrains`, `state.showLabels`); real screenshots for the borough and name checks. PDF px per point in the PNG: 4135 / 1440.77. The camera height was checked: official dots project to within 2 points of the app's dots. (Note: the `p*` pill frames at H4 were taken with camera height H, not 1.0795*H, so they are 8 percent wider than the official crop; shapes are unaffected.)
- Official crops `inspiration/mapcheck/official-r17-<view>.png`; app frames `app-r17-<view>.jpg` (WebGL canvas only); `app-r17-lab-*.jpg` are real screenshots with names, bullets and header; side-by-side composites `r17-cmp-*.png` (official left, app right). Views: `p0` to `p33` (first 34 `pills`, H4), `p<N>h6` / `p<N>h10` (oval spot checks), `atl24-h<N>` (Atlantic at H2 to H16), `t<col>_<row>` 60 tiles at H12 (kept outside the folder; only used for the diff), `c1` to `c7`, `s1` to `s9`, `f1` to `f3`, `u1` to `u4`, `w1` to `w4`, `x1`, `x2`, `y1`, `y2`.
- Strokes: per-colour masks, app vs official over 60 tiles at H12 (a stroke pixel with no same-colour pixel within 12 px). After removing route bullets and the legend, what was left was noise from the app's wider lines plus the places below.
- Dots: for every drawn day node, the distance (PDF points) to the label anchor in `maplabels.json` and to the nearest printed stroke of its own colour group (`net.mapStrokes`).
- Borough names: every zoom (camera height 114, 100, 80, 60, 45, 32, 25) with the camera on the city centre and on each borough, name rectangles from the DOM.

## Round-16 items: status
1. Station dots off the printed dot: **CHANGED, worse.** Astor Pl (6) still 11 pt south of the printed dot (`u2`, `gu`), 103 St (6) still 8 pt off (anchor, not the printed dot). New: **8 St-NYU (R) dot is drawn on the green 6 line** at the label anchor, 8 pt from its yellow R line (`u2`, `app-r17-lab-8st-nyu-h8.jpg`; official `u4`). New: terminal dots at the label anchor, detached from the line end (see new 25).
2. Black dots side by side: **UNCHANGED, zoom-dependent.** Court Sq 7 and G dots (anchors 10 pt apart) join into one only when they touch (H10 and out); at H4 to H6 they are two dots, the G one off the purple line, where the official has one (`s8`).
3. Times Sq to 42 St-Port Authority black link and the "Transfer 6:00am-11:59pm only" box: **UNCHANGED, still missing** (`x1`). Times Sq circle also about 0.6x the official diameter, with the gray S bar ending square beside it.
4. Borough names: **CHANGED, fixed at whole-city; partly at mid zoom.** See Borough names below.
5. Station names large at overview: design decision.
6. Neighbourhood names: **CHANGED, a little better.** NOHO, GREENWICH VILLAGE, CHINATOWN, FiDi shown at H14; at H8 NOHO, LITTLE ITALY too. Still not shown at H14: LITTLE ITALY, EAST VILLAGE, LOWER EAST SIDE (in the data, room in the view). SOHO still not in the data.
7. Glow rings: a live yellow glow seen around Prince St in `lab` shots (live status).
8, 24. Coney D43 circle: **UNCHANGED**, round, about 0.75x the official diameter (`x2`).
9, 15. Names over strokes at H12 to H16: not rechecked (design decision).
10. Dot size at overview: **UNCHANGED.**
11. Trains as bullets over symbols: **UNCHANGED** (design decision).
12. Hairline artifacts: **UNCHANGED.** Fulton St G / Lafayette Av still has stair-stepped blue, green, yellow and red wedges plus hairlines across them at H3 and closer (`f1`, `f2`), and a few at H7 (`s9`); at H2 on the Fulton G station itself it is clean (`s6`). DeKalb Av: orange sliver and yellow step still at H2 to H3 (`s7`, `f3`).
13. Gray outline edge on official lines: unchanged, low priority.
14. Staten Island Railway not drawn: unchanged, low priority.
16. Known low priority list: unchanged.
17. Line colours: **UNCHANGED, matches** (modal colours within 2 to 6 levels). One new difference: the official draws the Brighton / Beach Line surface stretch at Coney Island (about X 653 to 925, Y 175 to 253) in a deeper gold (255,205,2) with a gray edge, the app in the same yellow as the rest (254,212,32); small (`c5`).
18. White ring on black dots: **FIXED** (black dots now have a thin white ring, `c3`, `u1`). Complex circles (Atlantic, Canal, Fulton) are still a 0.5 px hairline against the official's 3 px black ring (`s9`, `x1` of round 16 style).
19. Square-cut stroke ends: **UNCHANGED** (orange past the Forest Hills oval, `p30h6`).
20. Whole-city view: **CHANGED**, all four names show (below).
21. Lines too heavy zoomed out: **UNCHANGED.** Mask area app / official 2.0x to 3.5x at camera height 114, 1.6x to 3.4x at 80, 1.0x to 1.6x at 48, about 1.0x at 24; line width about 6 px against about 3 px at 114 and 80. Design decision for legibility, listed for the record.
22. Extra white dot at Jay St-MetroTech: **UNCHANGED** (`c1`: white dot 8 pt below the A/F one, joined by a black bar; the official has one).
23. Clipped borough names: **FIXED sideways, only vertical clipping left** (below).

## Borough names (new check)
- Whole-city view (camera 114, 100, 80, city centred): **all four shown, all whole** (Manhattan 6 px from the left edge). The code now keeps each name inside the screen sideways.
- At 60 and 70: Brooklyn, Queens, The Bronx; Manhattan is not shown (its anchor is left of the screen). At 48 and 45: Brooklyn and Queens only. At 32 and closer with the camera on the city centre: none. With the camera on a borough, its own name shows at every zoom down to 25 (checked at 114, 100, 80, 60, 45, 32); on open ground (Manhattan at 25 sits in Central Park, `app-r17-lab-city-y70.jpg` and Manhattan-25 shot).
- Whole-city layout (`app-r17-lab-city-y114.jpg`): **Manhattan is pushed in from the left edge and lies over the Manhattan lines and station names** (125 St, 72 St, 14 St), where the official prints it on open land west of the island. **The Bronx** lies over the green lines near Norwood-205 St; **Brooklyn** over the orange and green lines and the Avenue H / Church Av names, with Q bullets on top. Queens is on open ground between the 7 and the Forest Hills lines. At y70 (`app-r17-lab-city-y70.jpg`) Brooklyn covers part of the "Church Av" name; The Bronx sits just under the header card.
- Vertical clipping remains when the camera is on one borough and another name falls at the top or bottom (Queens at -37 px from the top at 48; Brooklyn at the bottom edge at 48).

## Ovals (all `pills` on drawn stations)
- **Atlantic Av-Barclays Ctr long oval (`p24`): CHANGED, partly fixed.** One angled oval plus the small horizontal one (two ovals, as printed) from H7 up to H16 (`r17-cmp-atlantic-oval-h4-to-h9.png`). At H6 and closer (H2 to H6) it is still two short pills with a link and a gap, three pills in all (`r17-cmp-atlantic-oval-h2-to-h16.png`). The oval's centre is also about 0.1 km from the printed one.
- **Nothing merged wrongly** among the others: Atlantic's two separate printed ovals stay separate; Queens Plaza, Delancey-Essex, Prospect Park, 36 St, Jackson Hts-Roosevelt Av, Forest Hills are single ovals as printed (`p21`, `p26`, `p25`, `p28`, `p31`, `p30` at H6 / H10).
- **Lost: 14 St-Union Sq (`p22`), Broadway Junction (`p23`), 145 St (`p29`) are round circles** (right in round 16, where Broadway Junction was an oval); the official has a long horizontal oval across the lines at Union Sq (0.23 km), an angled one at Broadway Junction and a short one at 145 St. At H4, H6, H10 and H24 the nodes of each station sit on one point (spread 0.000 km) so no oval length is left. Union Sq's circle also sits on the yellow only, not over the green (`r17-cmp-union-sq-bway-jct-h6.png`, `r17-cmp-145st-forest-hills-h6.png`).
- **Broad Channel black oval (`p20`): UNCHANGED**, a round black dot.
- The tiny terminal pills near legend items (14 of the 40) are legend, AirTrain or SIR items: known.

## Short route-track pieces under 0.5 km
- Fulton G / Lafayette specks and DeKalb notch: **not gone** (see 12).
- **Real pieces vanished: yes, at terminals.** Where the official line runs to its terminal dot, the app line stops short and the dot floats at the label anchor:
  - **Wakefield-241 St (2):** red line ends about 6 pt (0.2 km) before the dot (`y2`).
  - **96 St (Q, Second Av):** yellow ends about 10 pt (0.3 km) before the dot (`y1`).
  - **Bay Ridge-95 St (R):** about 6 to 10 pt, dot floats beside the R badge position (`w1`).
  - **Norwood-205 St (D)** and **Euclid Av (A/C)**: the dot at the badge position, 8 to 10 pt from the line end (`w3`, `w4`).
  - Data: nodes more than 3 pt from the printed stroke of their own colour: Court Sq G 11.5 (printed on the 7, fine), Bay Ridge R 10.5, 96 St Q 10.1, Norwood D 10.0, 103 St 6 9.3, Euclid C 8.4, 8 St-NYU R 7.4, Wakefield 2 6.6, Broadway Junction C 4.6 (oval).
  - Not lost: the shuttles (42 St S, Franklin Av S, Rockaway S), the South Ferry / Whitehall end, Far Rockaway end, the Times Sq end of the S (`s1`, `s2`, `s3`, `s4`, `s5`); the stroke diff found no other missing colour run over 200 px apart from route bullets, legend and the Staten Island Railway.

## New
25. **Lines stop short of terminal dots** (see above): Wakefield-241 St, 96 St (Q), Bay Ridge-95 St, Norwood-205 St, Euclid Av. The dot also floats off the line.
26. **Three ovals now round circles**: 14 St-Union Sq, Broadway Junction, 145 St.
27. **8 St-NYU (R) dot on the green 6 line**, 8 pt from the R line, with the "8 St-NYU R·W" name beside it (`u2`, official `u4`).
28. **Manhattan name over lines at the whole-city view**, and Brooklyn over lines and names (above).
29. **Bleecker St (6) name not shown at H8** while its dot is there (official prints it); seen in the `lab` shot only.
30. **Coney Beach Line yellow**: the official's deeper gold at the surface stretch.
31. **Court Sq two dots at H6 and closer** where the official has one.

## Ranked list (most visible first)
1. Lines stop 6 to 10 pt short of terminal dots; dots float: Wakefield-241 St, 96 St (Q), Bay Ridge-95 St, Norwood-205 St, Euclid Av (new 25).
2. 14 St-Union Sq, Broadway Junction and 145 St ovals are now round circles (new 26).
3. 8 St-NYU (R) dot sits on the green 6 line; Astor Pl 11 pt off; 103 St (6) 8 pt off (new 27, round 16 item 1).
4. Atlantic Av long oval is still two pills at H6 and closer (one from H7 up).
5. Jay St-MetroTech extra white dot.
6. Fulton St G / Lafayette Av wedges and hairlines (H3 and closer, a few at H7); DeKalb Av notch.
7. Borough names: Manhattan over lines at whole city; Brooklyn over lines and names; only 2 or 3 names at mid zoom; vertical clipping.
8. Times Sq to Port Authority link and Transfer box missing; Times Sq circle about 0.6x; complex circles are hairlines.
9. Broad Channel black oval is a round dot; Coney D43 circle about 0.75x.
10. Court Sq two dots at H6 and closer; Bleecker St name missing at H8.
11. LITTLE ITALY, EAST VILLAGE, LOWER EAST SIDE not shown at H14; SOHO absent.
12. Coney Beach Line deeper gold not matched.
13. Square stroke ends past terminals (Forest Hills).
14. Lines about 2x official width at the whole-city view (design decision).
15. Known low priority: dashed lines, roads/PATH/LIRR/AirTrain, Staten Island Railway, legend, rotated names, icons, off-colour trains in service changes, live-status glows, gray stroke edge.
