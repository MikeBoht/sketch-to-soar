# Sketch to Soar

Draw a ramp, drive a stunt car across a field, and design your own course. The game runs entirely in `index.html` using the Canvas 2D API. It needs no build step or runtime dependencies.

## Play locally

Serve the repository from its root and visit [localhost on port 3000](http://localhost:3000/).

```sh
python3 -m http.server 3000 --bind 127.0.0.1
```

| Control | What it does |
| --- | --- |
| Drag from the yellow dot, guide, or existing ramp | Draw a ramp. A nearly closed circle becomes a loop with a smooth exit. |
| Drag on the grass between the lines | Add a separate ramp in the starting lane or the gap. Drag toward the flag and lift to set the takeoff point. |
| Undo / Clear | Undo one drawing change or erase all drawn ramps. Course pieces stay in place. |
| Loop | Try a preset loop at the start. |
| Speaker | Turn effects on or off. The browser remembers the setting. |
| ↑ / ↓ | Start with the guide, then adjust the ramp height in 0.25 m steps. |
| Done! / Enter | Drive the ramp. |
| Pause / Escape | Pause and resume. Use guide loads the example ramp while drawing. |
| Course / Draw | Switch between placing obstacles and sketching the ramp. |
| Clear All / Undo | Remove all course pieces while keeping the ramp, finish distance, and score. Undo is available until you add a piece or leave the editor. |
| Back to course | Keep all your ramps so you can adjust them or run again. |

To change one ramp, start a new stroke on that ramp. A tap or a drag starting outside the lane and ramps leaves the sketch alone. Drawing starts after moving at least 3 pixels with a mouse or 5 pixels with a finger.

For a series of jumps, try a **25 m** gap. Draw a low ramp from the yellow dot to the cones. Lift your finger, then draw a second ramp on the grass just past the cones. Leave space and draw a third ramp near the flag. The car can land on a ramp or roll up to it across the grass. It jumps from each tip and still needs to clear the distance after the last ramp.

A successful run earns 100 points. The browser saves the score and course locally. Reloading clears the sketch. The same guide appears on every custom course, so some layouts need a different ramp.

## Build a course

Tap **Course** and choose a hoop, wall, tunnel, or platform. Drag a piece to move it. Select it to adjust size, height, rotation, or tilt, or delete it. Use the finish distance slider or drag the checkered line to set a distance from 2 to 35 m. Tap **Draw** to go back.

### Tilt any piece

**Rotation** turns a piece sideways. **Tilt** tips it from −90° to 90° in 5° steps. At zero rotation, positive tilt makes platforms and tunnels climb toward the flag. The car follows the slope and launches along it. Negative tilt makes a downhill road. Tilting a wall changes what the car has to clear. A vertical platform blocks the car. Previously saved pieces default to zero tilt.

### Aim a hoop

Select a hoop and use **Rotation** to turn it sideways and **Tilt** to tip it up or down. Both move in 5° steps. A 0° tilt leaves the hoop upright. At ±90° it lies flat, so the car must climb or descend through the opening. Older courses open with a tilt of 0°.

To try a tilted jump with the guide, use a 9 m finish distance. Add a hoop at the midpoint and set its height to **6 m**, rotation to **−20°**, and tilt to **30°**. Choose **Draw**, then **Pause**, **Use guide**, and **Done!**.

### Drive through a tunnel

1. Start with an empty course and set the finish distance to **12 m**.
2. Add a **Tunnel** at the midpoint and leave the size, height, and rotation at their defaults.
3. Tap **Draw** and sketch a low ramp ending about **0.5 m** above the grass. For a precise keyboard example, clear the sketch, press ↑ once, then press ↓ twelve times.
4. Tap **Done!**. The car lands on the entrance road, passes under the arch, then rolls off the exit road toward the flag.

At normal size the covered section is 3.7 m long, with 2 m of exposed road on each side. You can connect either end to a platform at the same road height.

Aim for the entrance road, especially with a raised tunnel. If the car would hit the roof, it slows and drops onto the road. If the wheels come up short by up to one wheel diameter (1.14 m), the car gets a small lift. A jump high enough to clear the entire roof still flies over it. A sideways or very small tunnel can still block the car.

### Try a platform jump

1. Start with an empty course and set the finish distance to **23 m**.
2. Add a **Platform**. Leave it at the midpoint. Set size to **1.5×**, height to **2 m**, and rotation to **30°**.
3. Tap **Draw**, then **Pause** and **Use guide**. Tap **Done!** to drive.

The car lands on the raised deck, rolls off the far edge, and reaches the finish. With the same ramp and no platform, it falls short.

## Run the Chromium tests

Use Node.js 20 or later. Playwright can use an installed Chromium at `/usr/bin/chromium`, or you can set `CHROMIUM_PATH` to another executable. Otherwise install its managed browser.

```sh
npm ci
npx playwright install chromium
npm test
```

The [Playwright tests](tests/game.spec.js) serve the standalone page through a local route in a fresh browser context. No separate web server is needed. Run just the original regression with `npm test -- -g "front wheels"`. Use `npm test -- --headed` to watch on a machine with a display.

The tests draw using browser input, inspect the trajectory at 120 physics steps per second, and check the visible result and saved score. A real-time run checks the animation loop and pause controls. Touch tests use Chromium's touch emulation.

## How the game works

- **Drawing.** The perspective camera projects the course onto the canvas. `strokePoint` maps input back onto the driving plane. `finishRamp` smooths the stroke and identifies loops. The car follows distance along that path, so it can double back.
- **Flight.** The end height and slope determine the launch velocity. In the sandbox the car launches at 13 m/s. The guide flies about 15.4 m on its own. Walls and tunnel roofs check for overlap.
- **Hoops.** The renderer draws the far arc behind the car and the near arc in front. The game checks where the car's center crosses the rotated hoop plane between physics steps. A pass needs to fall inside the opening with 0.8 m of clearance from the rim. This keeps the same arcade tolerance as the original upright hoop.
- **Platforms.** The height control sets the lowest edge. When level and at normal size, the deck is 0.35 m thick. At launch, the game intersects each rotated deck with the driving line and accounts for the front and rear axle positions. Level sections that can support the car continuously form one surface. Driving off a level deck preserves horizontal speed. The angle at the end of a sloped road sets the next takeoff direction.
- **Tunnels.** The road uses the same wheel support as a platform. The game checks the car's width and height at both portals before helping it land. It predicts the jump's height at the entrance, peak, and exit to distinguish a roof hit from a clear jump. The renderer draws the interior behind the car and the near wall in front as it passes through.
- **Sound.** Web Audio synthesizes the motor, takeoff, hoops, impacts and finish effects locally. Landing strength depends on speed relative to the road. Playback starts with a user gesture and the game also works without audio.
- **Progress.** The active game is the sandbox. Earlier level generation and collectible logic remain in the file but are unreachable from the sandbox UI. The local storage keys are `sketch-to-soar.sandbox.1` and `sketch-to-soar.progress.1`.
