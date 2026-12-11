# Test builds: texts for TestFlight and Google Play

Build 1.0, test only. No ads. No in-app purchase. No AR. No camera.
Feedback contact: GitHub issues. No email address is used anywhere.

## a. TestFlight

### Beta App Description (limit 4000)

```
Simon's Subway is a live 3D map of the New York City subway. Trains move on the real track, using the MTA's live data. The data refreshes every 5 seconds.

You can tap a station to see arrival countdowns. You can tap a train to see which train it is and where it goes. You can start a ride, choose your stop, and get alerts before you arrive.

This is a test build. It has no ads and no purchases. You do not need an account. Location and notifications are optional.

Please test the app on a real subway ride if you can, and also at home. Tell us what is wrong, slow, or unclear.
```

### What to Test (limit 4000)

```
Build 1.0. Thank you for testing.

Please try these:

1. Live map. Open the app. Check that trains move on the map and match the real service. Leave the app, then come back. Trains should glide to their new places.
2. Station boards. Tap a station. Check the arrival countdowns, northbound and southbound.
3. Nearest station. Open the menu, then Find a station, then Nearest station. Allow location when asked. Check that the station is correct. (Location stays on your phone.)
4. Start a ride. Tap a train, then "I'm on this train". Choose your stop under "Getting off at". Allow notifications. Check that you get an alert at the stop before yours and when you arrive.
5. Live Activity. During a ride, lock the phone. Check "My train" on the Lock Screen and in the Dynamic Island (if your phone has one).
6. Widget. Open a station, tap "Show on widget". Add the "Next trains" widget to the Home Screen. Check the times.
7. Share. During a ride, share the ride link. Open it on another phone. It should open the app and show your train.
8. Siri. Say: "Nearest station in Simon's Subway".

Also tell us about: crashes, slow screens, wrong train data, battery use, and anything that is hard to understand.

How to report a problem:
- Open a GitHub issue: https://github.com/SimonSoliloquy/simons-subway/issues
- Or take a screenshot in the app and use TestFlight's "Send Beta Feedback".

Please write your iPhone model and iOS version.
```

## b. Beta App Review notes (Apple)

```
No sign-in is needed. The map loads live NYC subway trains when the app opens. Location and notifications are optional; the app works without them. The test build has no ads and no purchases. There is no camera use.

How to see each native feature:
- Live data: open the app. Trains move on the map. The data refreshes every 5 seconds.
- Station boards: tap any station.
- Nearest station: open the menu, tap Find a station, then Nearest station. The phone asks for location once. The location is used on the phone only. It is not sent to any server.
- Ride tracking and alerts: tap a train, then "I'm on this train". Choose a stop under "Getting off at". Allow notifications. The phone schedules local notifications for the stop before and for arrival. No notification server is used.
- Live Activity and Dynamic Island: start a ride as above and lock the phone. "My train" shows a countdown to the stop.
- Widget: open a station, tap "Show on widget", then add the "Next trains" widget from the Home Screen.
- Share: during a ride, tap Share. The system share sheet opens with a link that opens the app.
- Siri and Shortcuts: say "Nearest station in Simon's Subway", or find it in the Shortcuts app.
- Haptics: short vibrations when you tap and when an alert arrives.

Train data comes from the MTA's public real-time feeds. The app is not affiliated with the MTA.
Contact: https://github.com/SimonSoliloquy/simons-subway/issues
```

## c. Google Play closed test

### How to join (message for the owner to send)

```
Hi! I need testers for my Android app, Simon's Subway: a live 3D map of the NYC subway.

To join:
1. Send me the Google account email you use on your Android phone. I add it to the tester list.
2. When I tell you it is added, open this link on your phone: [opt-in link]
3. Tap "Become a tester" (sign in with that Google account).
4. Tap the link to install the app from Google Play.

Please keep the app installed and open it a few times for the next 14 days. Google needs this for the test.

If something is wrong, open an issue here: https://github.com/SimonSoliloquy/simons-subway/issues

Thank you!
```

### Release notes for testers (limit 500)

```
Test build 1.0. Live 3D map of the NYC subway. Trains refresh every 5 seconds. Tap a station for arrival countdowns. Tap a train, start a ride, choose your stop, and get arrival alerts. Share a ride link. Try "Nearest station". Please report problems at github.com/SimonSoliloquy/simons-subway/issues. No ads in this build.
```

(About 380 characters. Android has no Live Activity, widget or Siri yet.)

## d. Text message for iPhone testers

```
Hi! Please test my iPhone app, Simon's Subway: a live 3D map of the NYC subway.
1. Install TestFlight from the App Store.
2. Open this link on your iPhone: [TestFlight public link]
3. Tap Install.
Try a ride and the alerts if you can. If something is wrong, open an issue at https://github.com/SimonSoliloquy/simons-subway/issues, or send feedback from TestFlight. Thank you!
```
