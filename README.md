# Sketch to Soar

Draw a ramp, drive a stunt car across a field, and design your own course. The game runs entirely in `index.html` using the Canvas 2D API. It needs no build step or runtime dependencies.

## Play locally

Serve the repository from its root and visit [localhost on port 3000](http://localhost:3000/).

```sh
python3 -m http.server 3000 --bind 127.0.0.1
```

| Control | What it does |
| --- | --- |
| Drag from the yellow dot | Draw a ramp. A nearly closed circle becomes a loop with a smooth exit. |
| Loop / Clear | Try the preset loop or erase the ramp. Course pieces stay in place. |
| ↑ / ↓ | Start with the guide, then adjust the ramp height in 0.25 m steps. |
| Done! / Enter | Drive the ramp. |
| Pause / Escape | Pause and resume. Use guide loads the example ramp while drawing. |
| Course / Draw | Switch between placing obstacles and sketching the ramp. |
| Back to course | Keep the last ramp so you can adjust it or run it again. |

A successful run earns 100 points. The browser saves the score and course locally. Reloading clears the sketch. The same guide appears on every custom course, so some layouts need a different ramp.

## Build a course

Tap **Course** and choose a hoop, wall, tunnel, or platform. Drag a piece to move it. Select it to adjust size, height, or rotation, or delete it. Use the finish distance slider or drag the checkered line to set a distance from 2 to 35 m. Tap **Draw** to go back.

Try a platform jump that needs no freehand aiming.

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
- **Flight.** The end height and slope determine the launch velocity. In the sandbox the car launches at 13 m/s. The guide flies about 15.4 m on its own. A hoop checks the car's height at its center, while walls and tunnel roofs check for overlap.
- **Platforms.** Each platform is a horizontal deck. Rotation turns it around the vertical axis. The height control sets its base, and its top is 0.35 m above the base at normal size. At launch, the game intersects each rotated deck with the driving line and accounts for the front and rear axle positions. Level sections that can support the car continuously form one surface. Driving off the last support starts a new fall with the same horizontal speed.
- **Progress.** The active game is the sandbox. Earlier level generation and collectible logic remain in the file but are unreachable from the sandbox UI. The local storage keys are `sketch-to-soar.sandbox.1` and `sketch-to-soar.progress.1`.
