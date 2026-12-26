const { test, expect } = require('@playwright/test');

const game = 'http://localhost/';

test.beforeEach(async ({ page }) => {
  // The game is a standalone page. Serve it from a fresh origin without a dev server.
  await page.route(game, route => route.fulfill({ path: require.resolve('../index.html') }));
});

const button = (page, name) => page.getByRole('button', { name, exact: true });
const platform = (x, y = 0, size = 1, rot = 0) => ({ kind: 'platform', x, y, size, rot, tilt: 0 });

async function openCourse(page, gap, objects) {
  await page.addInitScript(course => {
    localStorage.setItem('sketch-to-soar.sandbox.1', JSON.stringify(course));
  }, { gap, objects });
  await page.goto(game);
}

// Project world points through the game camera, then draw with real pointer input.
async function draw(page, points) {
  const [start, ...rest] = await page.evaluate(pts => pts.map(p => P(...p)), points);
  await page.mouse.move(...start);
  await page.mouse.down();
  for (const point of rest) await page.mouse.move(...point);
  await page.mouse.up();
}

async function drawRamp(page, height) {
  await draw(page, Array.from({ length: 11 }, (_, i) => [i, height * i / 10]));
}

// Sample every physics step so even a one-frame fall or re-landing is visible.
async function drive(page) {
  await button(page, 'Done!').click();
  return page.evaluate(() => {
    const segments = [];
    for (let i = 0; !paused && i < 120 * 15; i++) {
      const previousY = car.y;
      simulate(1 / 120);
      if (phase !== segments.at(-1)?.phase) {
        segments.push({ phase, start: car.x, low: car.y, high: car.y, maxStepY: 0 });
      }
      const segment = segments.at(-1);
      segment.maxStepY = Math.max(segment.maxStepY, Math.abs(car.y - previousY));
      segment.end = car.x;
      segment.low = Math.min(segment.low, car.y);
      segment.high = Math.max(segment.high, car.y);
    }
    render();
    if (!paused) throw new Error('Run did not reach a result');
    return segments;
  });
}

test('a shallow hand-drawn ramp catches the default platform with the front wheels', async ({ page }) => {
  await page.goto(game);
  await button(page, 'Course').click();
  await page.locator('[data-kind=platform]').click();
  await button(page, 'Draw').click();
  await drawRamp(page, 0.5);
  const run = await drive(page);
  expect(run.map(s => s.phase)).toEqual(['drive', 'air', 'platform', 'air', 'roll']);
  const deck = run[2];
  expect(deck.start).toBeLessThan(12.9);
  expect(deck.end).toBeGreaterThan(16.1);
  expect(deck.low).toBeCloseTo(0.35);
  expect(deck.high).toBeCloseTo(0.35);
  await expect(page.locator('#points')).toHaveText('100');
  await expect(page.getByRole('dialog')).toContainText('Course cleared');
  await button(page, 'Back to course').click();
  await page.reload();
  await expect(page.locator('#points')).toHaveText('100');
  expect(await page.evaluate(() => course.objects)).toEqual([platform(14.5)]);
});

test('a short jump still misses when neither wheel reaches the deck', async ({ page }) => {
  await openCourse(page, 9, [platform(17)]);
  await drawRamp(page, 0.5);
  expect((await drive(page)).map(s => s.phase)).toEqual(['drive', 'air', 'fall']);
  await expect(page.locator('#points')).toHaveText('0');
});

test('the rear wheels can land at the far edge', async ({ page }) => {
  await openCourse(page, 10, [platform(14.5)]);
  await drawRamp(page, 1.2);
  const run = await drive(page);
  expect(run.map(s => s.phase)).toEqual(['drive', 'air', 'platform', 'air', 'roll']);
  expect(run[2].start).toBeGreaterThan(16.1);
});

test('a flat ramp can drive onto adjoining low decks and finish once', async ({ page }) => {
  await openCourse(page, 9, [platform(11.6), platform(14.8), platform(18)]);
  await drawRamp(page, 0);
  const run = await drive(page);
  expect(run.filter(s => s.phase === 'platform')).toHaveLength(1);
  expect(run.at(-1).end).toBeGreaterThanOrEqual(19);
  await expect(page.locator('#points')).toHaveText('100');
  await expect(page.getByRole('dialog')).toContainText('Course cleared');
});

test('the car leaves a raised deck, lands on a rotated lower one and keeps driving', async ({ page }) => {
  await openCourse(page, 15.5, [platform(15.5, 1), platform(23.5, 0, 1, 90)]);
  await drawRamp(page, 1.5);
  const run = await drive(page);
  const decks = run.filter(s => s.phase === 'platform');
  expect(decks.map(s => s.low)).toEqual([1.35, 0.35]);
  expect(decks[1].end).toBeGreaterThanOrEqual(25.5);
  await expect(page.locator('#points')).toHaveText('100');
});

test('a raised platform above the flight path does not pull the car up', async ({ page }) => {
  await openCourse(page, 9, [platform(14.5, 6, 2, 45)]);
  await drawRamp(page, 1.6);
  expect((await drive(page)).map(s => s.phase)).toEqual(['drive', 'air', 'roll']);
});

test('a keyboard ramp clears 23 m by driving over a scaled, rotated platform', async ({ page }) => {
  await openCourse(page, 23, [platform(21.5, 2, 1.5, 30)]);
  await page.keyboard.press('ArrowUp');
  const run = await drive(page);
  expect(run.map(s => s.phase)).toEqual(['drive', 'air', 'platform', 'air', 'roll']);
  expect(run[2].low).toBeCloseTo(2.525);
  expect(run[2].high).toBeCloseTo(2.525);
  expect(run[2].end).toBeCloseTo(25.7, 0);
  await expect(page.locator('#points')).toHaveText('100');
});

test('a freehand circle gets a loop and an automatic takeoff', async ({ page }) => {
  await page.goto(game);
  const points = [[0, 0]];
  for (let i = 0; i <= 32; i++) {
    const angle = i * Math.PI / 16;
    points.push([4 + 2 * Math.sin(angle), 2.2 - 2 * Math.cos(angle)]);
  }
  await draw(page, points);
  expect(await page.evaluate(() => ramp.loops.length)).toBe(1);
  expect((await drive(page)).at(-1).phase).toBe('roll');
});

test('the loop, pause, resume and retry controls work in real time', async ({ page }) => {
  await page.goto(game);
  await button(page, 'Done!').click();
  await expect(page.locator('#prompt')).toContainText('Drag from the dot');
  await button(page, 'Loop').click();
  await button(page, 'Done!').click();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Resume')).toBeVisible();
  await expect(button(page, 'Use guide')).toBeHidden();
  await button(page, 'Resume').click();
  await expect(page.getByRole('dialog')).toContainText('Course cleared', { timeout: 15000 });
  await button(page, 'Back to course').click();
  expect(await page.evaluate(() => ramp.loops.length)).toBe(1);
  await button(page, 'Clear').click();
  await expect(page.locator('#prompt')).toBeVisible();
});

for (const kind of ['hoop', 'wall']) {
  test(`${kind} responds to the height of the jump`, async ({ page }) => {
    await page.goto(game);
    await button(page, 'Course').click();
    await page.locator(`[data-kind=${kind}]`).click();
    await button(page, 'Draw').click();
    await button(page, 'Pause and help').click();
    await button(page, 'Use guide').click();
    const guided = await drive(page);
    expect(guided.at(-1).phase).toBe(kind === 'hoop' ? 'fall' : 'roll');
    await button(page, 'Back to course').click();
    await drawRamp(page, 1.6);
    const shallow = await drive(page);
    expect(shallow.at(-1).phase).toBe(kind === 'hoop' ? 'roll' : 'fall');
    await expect(page.locator('#points')).toHaveText('100');
  });
}

test('editing a slider leaves the ramp alone and saves size, height and rotation', async ({ page }) => {
  await page.goto(game);
  await button(page, 'Course').click();
  await button(page, 'Platform').click();
  await page.getByRole('slider', { name: 'Size' }).press('ArrowUp');
  await button(page, 'Increase Height').click();
  await button(page, 'Decrease Rotation').click();
  expect(await page.evaluate(() => ramp)).toBeNull();
  await page.reload();
  expect(await page.evaluate(() => course.objects)).toEqual([platform(14.5, 0.2, 1.1, -5)]);
});

// Playwright's touchscreen.tap does not drag. Use Chromium's touch input for swipes.
async function swipe(page, from, to) {
  const session = await page.context().newCDPSession(page);
  const [start, end] = await page.evaluate(points => points.map(p => P(...p)), [from, to]);
  const touch = (type, [x, y] = []) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
  });
  await touch('touchStart', start);
  await touch('touchMove', end);
  await touch('touchEnd');
  await session.detach();
}

test.describe('touch editor', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('move a platform and the finish line, reload, then delete the platform', async ({ page }) => {
    await page.goto(game);
    await button(page, 'Course').tap();
    await button(page, 'Platform').tap();
    await swipe(page, [14.5, 0.35], [16, 2.35]);
    await swipe(page, [19, 0], [24, 0]);
    await page.reload();
    const saved = await page.evaluate(() => course);
    expect(saved.gap).toBe(14);
    expect(saved.objects[0].x).toBeCloseTo(16);
    expect(saved.objects[0].y).toBeCloseTo(2);
    await button(page, 'Course').tap();
    const center = await page.evaluate(() => P(16, 2.35));
    await page.touchscreen.tap(...center);
    await button(page, 'Delete').tap();
    await page.reload();
    expect(await page.evaluate(() => course.objects)).toEqual([]);
  });

  test('both hoop angles stay usable on a phone', async ({ page }) => {
    await page.goto(game);
    await button(page, 'Course').tap();
    await button(page, 'Hoop').tap();
    for (const [width, height] of [[320, 568], [568, 320]]) {
      await page.setViewportSize({ width, height });
      for (const name of ['Rotation', 'Tilt']) {
        await expect(page.getByRole('slider', { name })).toBeInViewport({ ratio: 1 });
      }
      await button(page, 'Increase Tilt').tap();
      await button(page, 'Decrease Rotation').tap();
    }
    await expect(page.locator('#tiltEditValue')).toHaveText('10°');
    await expect(page.locator('#rotEditValue')).toHaveText('-10°');
    expect(await page.evaluate(() => ramp)).toBeNull();
  });

  test('the panel leaves the play area accessible in both orientations', async ({ page }) => {
    await page.goto(game);
    await button(page, 'Course').tap();
    await button(page, 'Tunnel').tap();
    for (const [width, height] of [[320, 568], [568, 320], [768, 1024], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      await expect(button(page, 'Clear All')).toBeInViewport({ ratio: 1 });
      await expect.poll(() => page.evaluate(() => {
        const editor = document.querySelector('#courseEditor');
        const targets = [P(14.5, 3.15), P(land, 0)];
        return W === innerWidth && H === innerHeight &&
          targets.every(p => document.elementFromPoint(...p) === canvas) &&
          editor.scrollWidth === editor.clientWidth &&
          [...editor.querySelectorAll('input')].filter(slider => slider.checkVisibility()).every(slider => slider.clientWidth >= 40);
      })).toBe(true);
    }
  });
});

const hoop = (rot = 0, tilt = 0, y = 3) => ({ kind: 'hoop', x: 14.5, y, size: 1, rot, tilt });

test('the near rim covers the car while the car hides the far rim', async ({ page }) => {
  await openCourse(page, 9, [hoop()]);
  await drawRamp(page, 1.6);
  await button(page, 'Done!').click();
  const views = await page.evaluate(() => {
    while (car.x < 14.46 && !paused) simulate(1 / 120);
    // Sample where the middle of each arc overlaps the moving car.
    const sample = z => {
      const [x, y] = P(14.5, 3, z);
      return [...ctx.getImageData(Math.floor(x * D), Math.floor(y * D), 1, 1).data];
    };
    return [0, 180].map(angle => {
      course.objects[0].rot = angle;
      render();
      const front = sample(2.3), back = sample(-2.3);
      // Painting the whole hoop on top gives us the two unobstructed rim colors.
      obstacle(false);
      obstacle(true);
      return { front, back, nearRim: sample(2.3), farRim: sample(-2.3) };
    });
  });
  for (const view of views) {
    expect(view.front).toEqual(view.nearRim);
    expect(view.back).not.toEqual(view.farRim);
  }
});

test('a hoop lying flat checks the actual crossing, even after the car passes its center', async ({ page }) => {
  await openCourse(page, 9, [hoop(0, 90, 2.4)]);
  await drawRamp(page, 1.6);
  expect((await drive(page)).at(-1).phase).toBe('roll');
  await expect(page.locator('#points')).toHaveText('100');
});

test('skimming below a horizontal hoop is a miss', async ({ page }) => {
  await openCourse(page, 9, [hoop(0, 90, 3)]);
  await drawRamp(page, 1.6);
  expect((await drive(page)).at(-1).phase).toBe('fall');
  await expect(page.getByRole('dialog')).toContainText('Missed the hoop');
});

test('driving parallel to a sideways hoop cannot earn a pass', async ({ page }) => {
  await openCourse(page, 9, [hoop(90)]);
  await drawRamp(page, 1.6);
  expect((await drive(page)).at(-1).phase).toBe('fall');
  await expect(page.locator('#points')).toHaveText('0');
});

test('legacy hoops start upright and save tilt independently of rotation', async ({ page }) => {
  await page.goto(game);
  await page.evaluate(() => {
    localStorage.setItem('sketch-to-soar.sandbox.1', JSON.stringify({
      gap: 9, objects: [{ kind: 'hoop', x: 14.5, y: 3, size: 1, rot: -20 }],
    }));
  });
  const selectHoop = async () => {
    await page.reload();
    await button(page, 'Course').click();
    const center = await page.evaluate(() => P(14.5, 3));
    await page.mouse.click(...center);
  };
  const tilt = page.getByRole('slider', { name: 'Tilt' });
  const rotation = page.getByRole('slider', { name: 'Rotation' });
  await selectHoop();
  await expect(tilt).toHaveValue('0');
  await expect(rotation).toHaveValue('-20');
  await tilt.press('Home');
  await expect(tilt).toHaveValue('-90');
  await tilt.press('End');
  await expect(tilt).toHaveValue('90');
  await button(page, 'Decrease Tilt').click();
  await button(page, 'Increase Rotation').click();
  await selectHoop();
  await expect(tilt).toHaveValue('85');
  await expect(rotation).toHaveValue('-15');
  await button(page, 'Platform').click();
  await expect(tilt).toHaveValue('0');
  await expect(rotation).toHaveValue('0');
  await button(page, 'Hoop').click();
  await expect(tilt).toHaveValue('0');
});

test('a pass through a tilted hoop does not carry over to the next run', async ({ page }) => {
  await openCourse(page, 9, [hoop(-20, 30)]);
  await drawRamp(page, 1.6);
  expect((await drive(page)).at(-1).phase).toBe('roll');
  await button(page, 'Back to course').click();
  await button(page, 'Pause and help').click();
  await button(page, 'Use guide').click();
  expect((await drive(page)).at(-1).phase).toBe('fall');
  await expect(page.getByRole('dialog')).toContainText('Missed the hoop');
  await expect(page.locator('#points')).toHaveText('100');
});

test('Clear All and Undo affect course pieces only and persist the result', async ({ page }) => {
  await page.goto(game);
  await button(page, 'Loop').click();
  await button(page, 'Course').click();
  await expect(button(page, 'Clear All')).toBeDisabled();
  await button(page, 'Increase Finish distance').click();
  for (const kind of ['Platform', 'Tunnel', 'Wall', 'Hoop']) await button(page, kind).click();
  await button(page, 'Increase Tilt').click();
  const before = await page.evaluate(() => course);
  await button(page, 'Clear All').click();
  expect(await page.evaluate(() => course)).toEqual({ gap: 9.5, objects: [] });
  await expect(button(page, 'Delete')).toBeHidden();
  await button(page, 'Undo').click();
  expect(await page.evaluate(() => course)).toEqual(before);
  await button(page, 'Clear All').click();
  await button(page, 'Draw').click();
  expect(await page.evaluate(() => ramp.loops.length)).toBe(1);
  await page.reload();
  expect(await page.evaluate(() => course)).toEqual({ gap: 9.5, objects: [] });
});

test('only a deliberate drag starting on the road replaces an existing ramp', async ({ page }) => {
  await page.goto(game);
  await page.mouse.click(1100, 190);
  expect(await page.evaluate(() => ramp)).toBeNull();
  await button(page, 'Loop').click();
  const before = await page.evaluate(() => ramp.nodes);
  const [x, y] = await page.evaluate(() => P(...ramp.at(ramp.length / 2)));
  await page.mouse.click(1100, 190);
  await page.mouse.click(x, y);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 2, y);
  await page.mouse.up();
  await page.mouse.move(1100, 190);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => ramp.nodes)).toEqual(before);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 70, y - 30, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => ramp.nodes)).not.toEqual(before);
});

test.describe('touch drawing', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('a tap or a swipe outside the ramp preserves it, a swipe from the dot redraws it', async ({ page }) => {
    await page.goto(game);
    await button(page, 'Loop').tap();
    await page.touchscreen.tap(...await page.evaluate(() => P(0, 0)));
    await page.touchscreen.tap(320, 380);
    await swipe(page, [16, 2], [6, 2]);
    expect(await page.evaluate(() => ramp.loops.length)).toBe(1);
    await swipe(page, [0, 0], [10, 1.5]);
    expect(await page.evaluate(() => ramp.loops.length)).toBe(0);
    expect(await page.evaluate(() => ramp.nodes.at(-1)[1])).toBeCloseTo(1.5, 1);
  });
});

const tunnel = (x, y = 0, size = 1, rot = 0) => ({ kind: 'tunnel', x, y, size, rot });

test('a clean jump clears the roof while a lower jump drops onto the tunnel road', async ({ page }) => {
  await page.goto(game);
  await button(page, 'Course').click();
  await button(page, 'Tunnel').click();
  await button(page, 'Draw').click();
  await button(page, 'Pause and help').click();
  await button(page, 'Use guide').click();
  expect((await drive(page)).map(s => s.phase)).toEqual(['drive', 'air', 'roll']);
  await button(page, 'Back to course').click();
  await drawRamp(page, 1.6);
  expect((await drive(page)).map(s => s.phase)).toEqual(['drive', 'air', 'platform']);
  await expect(page.locator('#points')).toHaveText('200');
});

for (const [approach, height] of [['slightly low', 2.25], ['too high', 4.5], ['descending onto the roof', 5.75]]) {
  test('a raised tunnel catches the car and carries it through when ' + approach, async ({ page }) => {
    await openCourse(page, 18, [tunnel(19, 3)]);
    await drawRamp(page, height);
    const run = await drive(page);
    expect(run.map(s => s.phase)).toEqual(['drive', 'air', 'platform', 'air', 'roll']);
    const [, approachFlight, road] = run;
    // The wheels move into place over several frames, even on a roof hit.
    expect(Math.max(approachFlight.maxStepY, road.maxStepY)).toBeLessThan(0.15);
    expect(road.start).toBeLessThanOrEqual(17.15);
    expect(road.low).toBeCloseTo(3.35);
    expect(road.high).toBeCloseTo(3.35);
    expect(road.end).toBeGreaterThan(22.85);
    await expect(page.locator('#points')).toHaveText('100');
  });
}

test('a jump well below a raised road still falls short', async ({ page }) => {
  await openCourse(page, 18, [tunnel(19, 3)]);
  await drawRamp(page, 1.5);
  expect((await drive(page)).map(s => s.phase)).toEqual(['drive', 'air', 'fall']);
  await expect(page.locator('#points')).toHaveText('0');
});

test('a scaled, rotated tunnel connects to a platform after a roof hit', async ({ page }) => {
  await openCourse(page, 22, [tunnel(19, 3, 1.2, 10), platform(25, 3, 1.2)]);
  await drawRamp(page, 4.5);
  const run = await drive(page);
  expect(run.map(s => s.phase)).toEqual(['drive', 'air', 'platform', 'air', 'roll']);
  expect(run[2].low).toBeCloseTo(3.42);
  expect(run[2].end).toBeGreaterThan(27);
  await expect(page.locator('#points')).toHaveText('100');
});

test('recovering at the entrance still checks other obstacles', async ({ page }) => {
  const wall = { kind: 'wall', x: 16.5, y: 4, size: 1, rot: 0 };
  await openCourse(page, 18, [tunnel(19, 3), wall]);
  await drawRamp(page, 4.5);
  expect((await drive(page)).at(-1).phase).toBe('fall');
  await expect(page.getByRole('dialog')).toContainText('Hit an obstacle');
  await expect(page.locator('#points')).toHaveText('0');
});

test('a nearly flat ramp rolls onto a tunnel road within reach of the front wheels', async ({ page }) => {
  await openCourse(page, 9, [tunnel(14.5)]);
  await drawRamp(page, 0.25);
  const run = await drive(page);
  expect(run.map(s => s.phase)).toEqual(['drive', 'air', 'platform']);
  expect(run.at(-1).start).toBe(10);
  expect(run.at(-1).end).toBeGreaterThanOrEqual(19);
  await expect(page.locator('#points')).toHaveText('100');
});

test('a low jump lands before the entrance and rolls off the road beyond the exit', async ({ page }) => {
  await page.goto(game);
  await button(page, 'Course').click();
  for (let i = 0; i < 6; i++) await button(page, 'Increase Finish distance').click();
  await button(page, 'Tunnel').click();
  await button(page, 'Draw').click();
  await drawRamp(page, 0.5);
  const run = await drive(page);
  expect(run.map(s => s.phase)).toEqual(['drive', 'air', 'platform', 'air', 'roll']);
  expect(run[2].start).toBeGreaterThan(12.15);
  expect(run[2].start).toBeLessThan(14.15);
  expect(run[2].low).toBeCloseTo(0.35);
  expect(run[2].high).toBeCloseTo(0.35);
  expect(run[2].end).toBeGreaterThan(19.85);
  await expect(page.getByRole('dialog')).toContainText('Course cleared');
  await expect(page.locator('#points')).toHaveText('100');
});

test('a raised tunnel carries the car across a seam with a platform', async ({ page }) => {
  await openCourse(page, 18, [tunnel(18, 1), platform(23.45, 1)]);
  await drawRamp(page, 1.5);
  const run = await drive(page);
  const roads = run.filter(s => s.phase === 'platform');
  expect(roads).toHaveLength(1);
  expect(roads[0].start).toBeLessThan(16.15);
  expect(roads[0].low).toBeCloseTo(1.35);
  expect(roads[0].high).toBeCloseTo(1.35);
  expect(roads[0].end).toBeGreaterThan(25);
  await expect(page.locator('#points')).toHaveText('100');
});

test('the far doorpost stays behind the car and the tunnel wall covers it until it exits', async ({ page }) => {
  await openCourse(page, 9, [tunnel(14.5)]);
  await drawRamp(page, 0.43);
  await button(page, 'Done!').click();
  const views = await page.evaluate(() => {
    function view(x, pixel) {
      while (car.x < x && !paused) simulate(1 / 120);
      render();
      const [u, v] = pixel();
      const sample = () => [...ctx.getImageData(Math.floor(u * D), Math.floor(v * D), 1, 1).data];
      const scene = sample();
      vehicle();
      return { scene, uncovered: sample() };
    }
    const door = () => P(car.x, car.y + 1, 1);
    return [
      view(12, () => P(12.65, 1.1, -2)),
      view(14.5, door),
      view(18.5, door),
    ];
  });
  expect(views[0].scene).toEqual(views[0].uncovered);
  expect(views[1].scene).not.toEqual(views[1].uncovered);
  expect(views[2].scene).toEqual(views[2].uncovered);
});

for (const [name, piece] of [['a sideways', tunnel(14.5, 0, 1, 90)], ['an undersized', tunnel(14.5, 0, 0.6)]]) {
  test(name + ' tunnel blocks a low jump', async ({ page }) => {
    await openCourse(page, 9, [piece]);
    await drawRamp(page, 0.5);
    expect((await drive(page)).at(-1).phase).toBe('fall');
    await expect(page.getByRole('dialog')).toContainText('Hit the tunnel');
    await expect(page.locator('#points')).toHaveText('0');
  });
}

test('four separate strokes give the car four takeoffs on the approach and in the gap', async ({ page }) => {
  await openCourse(page, 25, []);
  const strokes = [
    [[0, 0], [3, 0.15]], [[6, 0], [9, 0.45]],
    [[14, 0], [18, 1]], [[24, 0], [31, 1.3]],
  ];
  for (const points of strokes) await draw(page, points);
  const run = await drive(page);
  expect(run.map(s => s.phase)).toEqual([
    'drive', 'air', 'platform', 'air', 'platform', 'air', 'platform', 'air', 'roll',
  ]);
  const jumps = run.filter(s => s.phase === 'air');
  for (const [i, jump] of jumps.entries()) {
    expect(jump.start).toBeCloseTo(strokes[i][1][0], 2);
    expect(jump.high).toBeGreaterThan(strokes[i][1][1]);
  }
  await button(page, 'Back to course').click();
  expect((await drive(page)).filter(s => s.phase === 'air')).toHaveLength(4);
  await expect(page.locator('#points')).toHaveText('200');
});

test('redrawing, undo and clear keep separate ramps independent of course pieces', async ({ page }) => {
  await openCourse(page, 25, [platform(33)]);
  await drawRamp(page, 1);
  await draw(page, [[24, 0], [30, 1.6]]);
  await draw(page, [[13, 0], [18, 1.1]]);
  const sketch = () => page.evaluate(() => [ramp, ...extraRamps].map(r => r?.nodes.at(-1) ?? null));
  const before = await sketch();
  expect(before).toHaveLength(3);
  await page.mouse.click(...await page.evaluate(() => P(13, 0)));
  expect(await sketch()).toEqual(before);
  await draw(page, [[13, 0], [19, 2]]);
  const revised = await sketch();
  expect(revised[0]).toEqual(before[0]);
  expect(revised[1][1]).toBeCloseTo(2);
  expect(revised[2]).toEqual(before[2]);
  await button(page, 'Undo').click();
  expect(await sketch()).toEqual(before);
  await button(page, 'Clear').click();
  expect(await sketch()).toEqual([null]);
  await button(page, 'Undo').click();
  expect(await sketch()).toEqual(before);
  await button(page, 'Course').click();
  await button(page, 'Clear All').click();
  expect(await page.evaluate(() => course.objects)).toHaveLength(0);
  expect(await sketch()).toEqual(before);
});

test('a ramp in the gap works on its own with a flat run-up', async ({ page }) => {
  await page.goto(game);
  await draw(page, [[12, 0], [16, 1]]);
  const run = await drive(page);
  expect(run.filter(s => s.phase === 'air').at(-1).start).toBeCloseTo(16);
  await expect(page.locator('#points')).toHaveText('100');
});

test.describe('multiple ramps on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } });
  test('draw on the grass between the cones and flag with touch', async ({ page }) => {
    await page.goto(game);
    await swipe(page, [0, 0], [10, 0.4]);
    await swipe(page, [13, 0], [17, 1.3]);
    for (const name of ['Course', 'Undo', 'Clear', 'Loop', 'Done!']) {
      await expect(button(page, name)).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => extraRamps.length)).toBe(1);
    const run = await drive(page);
    expect(run.map(s => s.phase)).toEqual(['drive', 'air', 'platform', 'air', 'roll']);
    expect(run[3].start).toBeCloseTo(17, 1);
  });
});

test('every piece can be tilted and turned independently, including older saved courses', async ({ page }) => {
  await page.goto(game);
  await button(page, 'Course').click();
  for (const name of ['Platform', 'Wall', 'Tunnel', 'Hoop']) {
    await button(page, name).click();
    const tilt = page.getByRole('slider', { name: 'Tilt' });
    await expect(tilt).toHaveValue('0');
    await tilt.press('Home');
    await expect(tilt).toHaveValue('-90');
    await tilt.press('End');
    await expect(tilt).toHaveValue('90');
    await tilt.fill('15');
    await button(page, 'Decrease Rotation').click();
    await expect(tilt).toHaveValue('15');
  }
  await page.reload();
  expect(await page.evaluate(() => course.objects.map(o => [o.rot, o.tilt]))).toEqual(
    Array(4).fill([-5, 15])
  );
  await page.evaluate(() => {
    localStorage.setItem(sandboxKey, JSON.stringify({gap: 9, objects: [
      {kind: 'platform', x: 14.5, y: 0, size: 1, rot: 5},
    ]}));
  });
  await page.reload();
  await button(page, 'Course').click();
  await page.mouse.click(...await page.evaluate(() => P(14.5, 0.35)));
  await expect(page.getByRole('slider', { name: 'Tilt' })).toHaveValue('0');
  await expect(page.getByRole('slider', { name: 'Rotation' })).toHaveValue('5');
});

test('a tilted platform lifts the car and launches it uphill', async ({ page }) => {
  await openCourse(page, 14, [{ ...platform(16), tilt: 20 }]);
  await drawRamp(page, 0.8);
  const run = await drive(page);
  expect(run.map(s => s.phase)).toEqual(['drive', 'air', 'platform', 'air', 'roll']);
  expect(run[2].high - run[2].low).toBeGreaterThan(0.6);
  expect(run[3].high).toBeGreaterThan(run[2].high + 0.5);
});

test('a tilted tunnel catches a roof hit and follows the uphill road to the exit', async ({ page }) => {
  await openCourse(page, 16, [{ ...tunnel(18), tilt: 15 }]);
  await drawRamp(page, 2.25);
  const run = await drive(page);
  expect(run.map(s => s.phase)).toEqual(['drive', 'air', 'platform', 'air', 'roll']);
  expect(run[2].high - run[2].low).toBeGreaterThan(1.3);
  expect(run[3].high).toBeGreaterThan(run[2].high + 0.25);
});

test('a wall tipped flat lets the same jump pass above it', async ({ page }) => {
  await page.goto(game);
  await button(page, 'Course').click();
  await button(page, 'Wall').click();
  await button(page, 'Draw').click();
  await drawRamp(page, 1.6);
  expect((await drive(page)).at(-1).phase).toBe('fall');
  await button(page, 'Back to course').click();
  await button(page, 'Course').click();
  await page.getByRole('slider', { name: 'Tilt' }).press('End');
  await button(page, 'Draw').click();
  expect((await drive(page)).at(-1).phase).toBe('roll');
});

test('the engine produces audio during a run and the sound control mutes and remembers it', async ({ page }) => {
  // Tap the real output so this also catches a disconnected or silent engine.
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target === this.context.destination) {
        window.meter = this.context.createAnalyser();
        connect.call(this, window.meter);
      }
      return connect.call(this, target, ...rest);
    };
  });
  const peak = () => page.evaluate(() => {
    if (!window.meter) return 0;
    const wave = new Float32Array(window.meter.fftSize);
    window.meter.getFloatTimeDomainData(wave);
    return Math.max(...wave);
  });
  await page.goto(game);
  await button(page, 'Loop').click();
  expect(await peak()).toBe(0);
  await button(page, 'Done!').click();
  await expect.poll(peak).toBeGreaterThan(0.005);
  await button(page, 'Sound').click();
  await expect.poll(peak).toBeLessThan(0.0001);
  await page.reload();
  await expect(button(page, 'Sound')).toHaveAttribute('aria-pressed', 'false');
  await button(page, 'Sound').click();
  await expect(button(page, 'Sound')).toHaveAttribute('aria-pressed', 'true');
});

test('a high jump makes a harder landing and celebrates only once', async ({ page }) => {
  await page.goto(game);
  await page.evaluate(() => {
    window.landings = [];
    window.finishes = 0;
    const { land, finish } = sound;
    sound.land = speed => { window.landings.push(speed); land(speed); };
    sound.finish = () => { window.finishes++; finish(); };
  });
  await drawRamp(page, 1.6);
  await drive(page);
  await button(page, 'Back to course').click();
  await drawRamp(page, 4);
  await drive(page);
  const { landings, finishes } = await page.evaluate(() => ({
    landings: window.landings, finishes: window.finishes,
  }));
  expect(landings).toHaveLength(2);
  expect(landings[1]).toBeGreaterThan(landings[0]);
  expect(finishes).toBe(2);
});
