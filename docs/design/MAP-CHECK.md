# Map check, round 16: Simon's Subway against the MTA map

Date: 2026-12-12. Nothing in the code or data was changed. This replaces the round-15 report. Round 16 checks the build with the official stroke colours, the Times Sq - Bryant Pk - 5 Av link, bolder transfer links, borough names placed first, smaller names zoomed out, the official oval used only within 0.3 km, and strokes drawn with no sideways offset.

Verdict: **NOT CLEAN, but close.** Colours now match the PDF to within 2 to 6 levels, nearly every station dot is within 3 PDF points of the printed dot, Coney D43 is round, the Queens Blvd stripe slivers are gone and the Times Sq link is drawn. What is left that is visible: (a) Atlantic Av's long oval is two separate pills and Broad Channel's black oval is a round dot; (b) Jay St-MetroTech draws an extra white dot 11 points north of the printed one; (c) Astor Pl and 103 St (6) dots are 8 to 12 points off; (d) borough names are still missing or clipped at most zooms (whole city: only Queens); (e) lines are about 2x the official width zoomed out (H48), and station names are still 2x to 5x the official size there; (f) the Times Sq to Port Authority link and the "Transfer 6:00am-11:59pm only" box are missing; (g) no white ring on black dots, complex circles are hairlines, transfer links about 0.7x the official; (h) the known low-priority list.

## Method
- Same as round 15: 750x1624 frame (375x812 at DPR 2), camera over the PDF point (X, Y) at height H via `controls.target` / `camera.position` (azimuth 0, `L = 1.0795 * H`, which makes the frame cover 12.9*H PDF points across, same as the official crops), `step()` x8 to x60. Official crops `inspiration/mapcheck/official-r16-<view>-hNN.png`. App frames `app-r16-<view>-hNN.jpg` are the WebGL canvas only (no DOM names, header, bullets); `app-r16-lab-*.jpg` are real screenshots with names, borough labels and bullets. The same 37 views as round 15 (0 to 21, d1 to d15), plus `p*` (oval spot checks) and `s*` (sliver close-ups, H1.6 to H3).
- Colours: modal colours of saturated pixels per hue in each crop, app vs official, over Manhattan H48, lower Manhattan H14, Prospect Park H16, Court Sq H10.
- Dots: 395 black dots found in the official PNG (dark blobs surviving a 4 px opening, centroids to PDF points) matched to the 368 drawn black day nodes (`__subway.nodes.day`, drawn x,z back to PDF). This is the printed dot, not the label anchor, so the label-anchor caveat of round 15 does not apply. Median error 1.3 pt (blob centroid bias).
- Ovals: all 40 entries of `mapground.json` `pills` checked against the drawn nodes within 0.4 km at H6, then looked at in app / official composites.
- Strokes: per-colour distance between app and official stroke pixels (mean 1 to 3 px at 750 px width, p90 3 to 10 px at H10 to H16).
- Trains: all lines running; bullets seen at H7 and H48 (283 to 291 trains). B, W, Z not running today.

## Round-15 items: status
1. Station dots off the printed dot: **FIXED except two.** 366 of 368 black dots within 3.2 pt (all the round-15 names: Bleecker, 8 St-NYU, 96 St Q, Flatbush Av-Brooklyn College, Bay Ridge-95 St, Euclid Av, 149 St-Hostos are now 1 to 3 pt). Remaining: **Astor Pl (6) 11.9 pt south** of the printed dot (`d13`; was 7.3 in round 15, now worse), **103 St (6) 8.0 pt** (`6`, `8`). Both are label-anchor stations: the app snaps the label point onto the stroke instead of the printed dot at (356.6, 736.2) and (360.8, 1104.5).
2. Black dots side by side: **FIXED, unchanged** (Bergen, Carroll, Queens Blvd M·R, Court Sq, Queensboro Plaza all one dot).
3. Black transfer links, Transfer box: **CHANGED.** Times Sq - 42 St-Bryant Pk - 5 Av link is drawn and matches the official (`5`, `d5`, `d8`). Links are now bold (Atlantic, Times Sq, Court Sq, Bleecker; no longer hairlines) but still about 0.7x the official thickness. Still missing: the black link WEST from Times Sq to 42 St-Port Authority (official `p30`-style crop at H7, app `lab-trains-portauth-h7`), and the "Transfer 6:00am-11:59pm only" box.
4. Borough names: **CHANGED, still not first at any zoom.** All four exist now. Shown with the camera on the borough: Queens H6 to H114, The Bronx H6 to H70, Brooklyn H6 to H48, Manhattan H6 to H24 only. With a city-centred camera: H114 and H90 only Queens (3 of 4 missing, `0`), H70 Manhattan (clipped by the left screen edge, "attan"), Queens, The Bronx but no Brooklyn (`lab-city-h70`), H48 Brooklyn and Queens (both clipped at the right edge, "Brookl", "Que"; `lab-city-h48`), H48 Manhattan frame: no Manhattan, only The Bronx. When shown they sit on open ground, clear of lines and station names (checked H10, H24, H36, H48, H70). The code hides a name with more than 3 station dots under its box or any overlap, so the Manhattan and Brooklyn names (over dense lines) drop out first.
5. Station names too big at overview: **CHANGED (better), still too big.** 12 px up to H36, 10 px (8.5 px for the long ones) from H48 up. The official's 6.9 pt is about 4 px at H48 and 2 px at H114. Names shown: 93 of 394 at H48, 45 at H114. At H48 a few still sit on lines (161 St-Yankee Stadium on the orange, Cortlandt St, 42 St-Port Authority).
6. Neighbourhood names: **UNCHANGED.** SOHO and a free HARLEM are not in the data; NOHO, LITTLE ITALY, EAST VILLAGE are in the data but not shown at H14 (`lab-3-lowermanh-h14` shows FiDi, CHINATOWN, LOWER EAST SIDE, GREENWICH VILLAGE only).
7. Glow rings: not seen this round (nothing glowing on the frames checked); live status.
8. Coney Island D43: **FIXED shape.** Round circle (`d15`). It is about 0.7x the official circle's diameter (50 vs 70 px at H4) and the ring is thinner.
9, 15. Names hidden at H12 to H16 / over strokes: partly rechecked (see 5).
10. Dot size at overview: **UNCHANGED** in size, but see new 21: the lines are the thing that grew.
11. Trains as bullets: **UNCHANGED.** Letters, colours and lines correct. Bullets still sit over station dots (E bullet over 42 St-Port Authority, A over 34 St-Penn, R over 57 St in `lab-trains-portauth-h7`) and pile up in Lower Manhattan at H48 (`lab-trains-h48`).
12. Hairline artifacts: **CHANGED.** Queens Blvd stripe slivers are gone (`d1`, `12`, `11`: clean). The Fulton St G / Lafayette Av crossing still has ragged green/blue/red/yellow wedges (`d7`, `s3-fulton-cross`; visible at H4 and closer, a few pixels at H6), and a small notch in the orange at DeKalb Av (`2`).
13. Thin gray outline on official lines: **UNCHANGED**, cosmetic.
14. Staten Island Railway: **UNCHANGED**, not drawn.
16. Known low priority: unchanged.

## Round-15 new items (17 to 20)
17. Line colours: **FIXED.** App vs official modal colours: red (238,62,65) vs (239,62,66); orange (244,130,33) vs (245,130,32); yellow (254,212,32) vs (255,212,32); green (0,157,86) vs (0,157,87); light green (125,194,67) vs (125,194,66); blue (0,106,188) vs (0,107,182); purple (157,61,150) identical; brown matches. Only blue is 4 to 6 off on B.
18. White ring round black dots, thick outline on complex circles: **UNCHANGED.** Black dots have no white ring (`d1`, `d13`, `d14`); the Atlantic, Canal and Fulton circles are a 0.5 px hairline against the official's 3 px black ring (`2`, `3`, `d11`, `s3`).
19. Square-cut stroke ends: **UNCHANGED**, small. Orange pokes past the Forest Hills oval (`d12`).
20. Whole-city view: **UNCHANGED**, one name, one borough (see 4).

## Round-16 checks
- Official ovals vs app (all 40 `pills`): 14 are legend, AirTrain or Staten Island Railway items with no subway symbol near them (known). Of the 26 on drawn stations (14 of them tiny, nearly round terminal pills): **present and right** Queens Plaza, 14 St-Union Sq, Broadway Junction, Prospect Park, Delancey-Essex, Atlantic horizontal oval, 36 St, 145 St, Jackson Hts-Roosevelt Av, Forest Hills, and the tiny round-ish ones (14 St-8 Av, Jamaica Center, Flushing-Main St, Wakefield; round as printed). **Lost or wrong**: (1) **Atlantic Av-Barclays Ctr long angled oval** (official 0.28 km) is drawn as two short pills with a gap along the same line, so the complex shows three pills where the official has two (`d11`, `2`); (2) **Broad Channel black oval** (0.13 km) is a round black dot (`p20`, `21`). Coney D43 round as intended. No complex lost an oval it should keep apart from these two.
- Extra symbol: **Jay St-MetroTech** draws a second white dot at (603.5, 534.5) joined by a short link to the Jay St R dot at (603.6, 546.1); the official has one white dot at the lower position (`14`). The A/F symbol is 11.6 pt (0.37 km) from where it is printed.
- Borough names: see item 4.
- Names zoomed out: see item 5.
- Strokes with no sideways offset: stroke pixels within 1 to 3 px of the official on average (p90 3 to 10 px at H10 to H16); no visible shift on any line. Only the Fulton/Lafayette specks remain.

## New
21. **Lines too heavy zoomed out.** Green line is 6 px wide at H48 and H114 against the official's 3 to 4 px (about 2x); at H14 it is 15 vs 12 px (1.25x); H10 to H16 about equal. Total stroke area at H48 is 1.3x to 1.7x the official's. With names and bullets this makes the overview look busier than the printed map.
22. **Extra white dot at Jay St-MetroTech** (see Round-16 checks).
23. **Clipped borough names.** At the camera centred on the city the anchor can be near the screen edge and the name is cut off (Manhattan at H70, Brooklyn and Queens at H48 and H36).
24. **Coney D43 circle small** (0.7x the official diameter).

## Ranked list (most visible first)
1. Borough names missing or clipped at overview and mid zoom (only Queens at H90 to H114).
2. Lines about 2x official width at H48 to H114 (new 21).
3. Station names still 2x to 5x the official size zoomed out; 45 to 93 of 394 shown.
4. Atlantic Av-Barclays long oval split into two pills; Broad Channel black oval lost.
5. Jay St-MetroTech extra white dot 11 pt north of the printed one.
6. Trains (bullets) hide station dots and pile up at overview.
7. Times Sq to 42 St-Port Authority black link and the Transfer box missing; links 0.7x official.
8. No white ring on black dots; complex circles (Atlantic, Canal, Fulton) a hairline.
9. Astor Pl (11.9 pt) and 103 St 6 (8 pt) dots off the printed dot.
10. SOHO and HARLEM names absent; NOHO, LITTLE ITALY, EAST VILLAGE not shown at H14.
11. Coney D43 circle 0.7x the official size.
12. Ragged specks at the Fulton St G / Lafayette Av crossing (H4 and closer); notch at DeKalb Av.
13. Square stroke ends past terminals (Forest Hills).
14. Gray hairline edge on official lines.
15. Staten Island Railway not drawn.
16. Known low priority: dashed lines, roads/PATH/LIRR/AirTrain, legend, rotated names, icons, off-colour trains in service changes, live-status glows.
