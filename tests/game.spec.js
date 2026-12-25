const { test, expect } = require('@playwright/test');

const game = 'http://localhost/';

test.beforeEach(async ({ page }) => {
  // The game is a standalone page. Serve it from a fresh origin without a dev server.
  await page.route(game, route => route.fulfill({ path: require.resolve('../index.html') }));
});

const button = (page, name) => page.getByRole('button', { name, exact: true });
const platform = (x, y = 0, size = 1, rot = 0) => ({ kind: 'platform', x, y, size, rot });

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
      simulate(1 / 120);
      if (phase !== segments.at(-1)?.phase) {
        segments.push({ phase, start: car.x, low: car.y, high: car.y });
      }
      const segment = segments.at(-1);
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

for (const kind of ['hoop', 'wall', 'tunnel']) {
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

  test('the panel leaves the play area accessible in both orientations', async ({ page }) => {
    await page.goto(game);
    await button(page, 'Course').tap();
    await button(page, 'Tunnel').tap();
    for (const [width, height] of [[320, 568], [568, 320], [768, 1024], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate(() => {
        const editor = document.querySelector('#courseEditor');
        const targets = [P(14.5, 3.15), P(land, 0)];
        return W === innerWidth && H === innerHeight &&
          targets.every(p => document.elementFromPoint(...p) === canvas) &&
          editor.scrollWidth === editor.clientWidth &&
          [...editor.querySelectorAll('input')].every(slider => slider.clientWidth >= 40);
      })).toBe(true);
    }
  });
});
