// End-to-end tests: real browser, real app, phone viewport. Run with: npm run test:e2e
const { test, expect } = require('@playwright/test');

const KEY = 'liftlog.v1';
const TODAY = new Date('2026-12-15T10:00:00'); // a Tuesday; the week starts Mon 14 Dec

/* ---------- helpers ---------- */
let n = 0;
const session = (wid, wn, date, ex, extra = {}) => {
  n++;
  const end = new Date(date + 'T19:00:00').getTime();
  return { id: 'seed' + n, wid, wn, date, start: end - 3e6, end, feel: '', ex, prs: [], ...extra };
};
const sets = (...pairs) => pairs.map(([w, r]) => ({ w, r }));

/** Open the app with a fixed clock and optional stored data. */
async function open(page, data) {
  await page.clock.install({ time: TODAY });
  if (data) {
    await page.addInitScript(([k, v]) => {
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); }
    }, [KEY, JSON.stringify(data)]);
  }
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
}
const stored = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
const setRow = (page, ex, set) => page.locator(`.set[data-i="${ex}"][data-j="${set}"]`);
const card = (page, name) => page.locator('article.card', { has: page.getByRole('heading', { name, exact: true }) });

/* ---------- home ---------- */
test.describe('home screen', () => {
  test('shows the weekly checklist and suggests a session not done yet', async ({ page }) => {
    await open(page, { sessions: [session('legsA', 'Legs A', '2026-12-14', [{ n: 'Back squat', sets: sets([90, 5]) }])] });
    await expect(page.getByText('This week · 1 of 4 done')).toBeVisible();
    await expect(page.locator('.nx h1')).toHaveText('Push');
    await expect(page.getByText('Suggested · not done this week')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Legs A/ })).toContainText('Done Mon');
    await expect(page.getByRole('tab', { name: /Pull/ })).toContainText('To do');
  });

  test('tapping a session shows its exercises and changes the start button', async ({ page }) => {
    await open(page);
    await page.getByRole('tab', { name: /Pull/ }).click();
    await expect(page.locator('.nx h1')).toHaveText('Pull');
    await expect(page.getByRole('button', { name: 'Start Pull' })).toBeVisible();
    await expect(page.locator('.li .n b')).toHaveText(['Pull-up', 'Barbell row', 'Seated cable row', 'Face pull', 'Barbell curl']);
  });

  test('big title does not overlap the line under it', async ({ page }) => {
    await open(page);
    const box = await page.evaluate(() => {
      const h = document.querySelector('.nx h1'), sub = h.nextElementSibling;
      const hb = h.getBoundingClientRect(), sb = sub.getBoundingClientRect();
      return { top: hb.top, size: parseFloat(getComputedStyle(h).fontSize), subTop: sb.top };
    });
    // Barlow's glyphs (descenders included) reach ~1.14em below the top of the line box.
    expect(box.subTop).toBeGreaterThanOrEqual(box.top + box.size * 1.14);
  });

  test('adds an exercise to a session from the home screen', async ({ page }) => {
    await open(page);
    await page.getByRole('tab', { name: /Push/ }).click();
    await page.getByRole('button', { name: 'Add exercise to Push' }).click();
    await page.getByLabel('Search exercises').fill('Pec deck');
    await page.locator('#pS').fill('4');
    await page.getByRole('button', { name: 'Add “Pec deck”' }).click();
    await expect(page.locator('.li .n b').last()).toHaveText('Pec deck');
    await expect(page.locator('.li').last()).toContainText('4 × 8-12');
    const cfg = (await stored(page)).cfg;
    expect(cfg.split[1].ex.at(-1)).toMatchObject({ n: 'Pec deck', s: 4 });
  });

  test('removes an exercise only after confirming', async ({ page }) => {
    await open(page);
    const remove = page.getByRole('button', { name: 'Remove Leg extension from Legs A' });
    await remove.click();
    await expect(page.locator('.li .n b')).toHaveCount(5);
    await page.getByRole('button', { name: 'Sure?' }).click();
    await expect(page.locator('.li .n b')).toHaveCount(4);
    await expect(page.locator('.li .n b')).not.toContainText(['Leg extension']);
  });
});

/* ---------- logging a workout ---------- */
test.describe('logging a workout', () => {
  test('logs sets, finishes, records a PR and ticks the week', async ({ page }) => {
    await open(page, { sessions: [session('legsA', 'Legs A', '2026-12-08', [{ n: 'Back squat', sets: sets([90, 5], [90, 5]) }])] });
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    await expect(page.locator('.wh h1')).toHaveText('Legs A');

    // Weight is pre-filled from last time; ticking fills reps from the hint.
    await expect(setRow(page, 0, 0).locator('[data-f=w]')).toHaveValue('90');
    await setRow(page, 0, 0).locator('[data-f=r]').fill('6');
    await setRow(page, 0, 0).getByRole('button', { name: 'Set 1 done' }).click();
    await setRow(page, 0, 1).getByRole('button', { name: 'Set 2 done' }).click();
    await expect(setRow(page, 0, 1).locator('[data-f=r]')).toHaveValue('5');
    await expect(page.locator('#progT')).toHaveText('2 of 17 sets');
    await expect(page.locator('#rest')).toBeVisible();

    await page.getByRole('button', { name: 'Finish workout' }).click();
    const sheet = page.locator('#modal');
    await expect(sheet.getByRole('heading', { name: 'Legs A done' })).toBeVisible();
    await expect(sheet.getByText('New personal records')).toBeVisible();
    await expect(sheet.locator('.prl')).toContainText('Back squat');
    await expect(sheet.locator('.prl')).toContainText('90×6');
    await sheet.getByRole('button', { name: 'Done' }).click();

    await expect(page.getByRole('tab', { name: /Legs A/ })).toContainText('Done Tue');
    await expect(page.locator('#rest')).toBeHidden();
    const data = await stored(page);
    expect(data.active).toBeNull();
    expect(data.sessions[0]).toMatchObject({ wn: 'Legs A', date: '2026-12-15', prs: ['Back squat'] });
    expect(data.sessions[0].ex[0].sets).toEqual(sets([90, 6], [90, 5]));
  });

  test('will not tick a set with no reps', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    // Clear the reps hint so there is nothing to fall back on.
    await page.evaluate(k => { const d = JSON.parse(localStorage.getItem(k)); d.active.ex[0].sets[0].ph = ''; localStorage.setItem(k, JSON.stringify(d)); }, KEY);
    await page.reload();
    await setRow(page, 0, 0).getByRole('button', { name: 'Set 1 done' }).click();
    await expect(page.locator('#toast')).toHaveText('Enter reps first');
    await expect(setRow(page, 0, 0)).not.toHaveClass(/dn/);
  });

  test('an unfinished workout survives closing the app', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    await setRow(page, 0, 0).locator('[data-f=w]').fill('100');
    await page.getByRole('button', { name: 'Tired' }).click();
    await page.reload();
    await expect(page.locator('.wh h1')).toHaveText('Legs A');
    await expect(setRow(page, 0, 0).locator('[data-f=w]')).toHaveValue('100');
    await expect(page.getByRole('button', { name: 'Tired' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/Easy day/)).toBeVisible();
  });

  test('discarding needs a second tap and saves nothing', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    await page.getByRole('button', { name: 'Discard' }).click();
    await expect(page.locator('.wh h1')).toHaveText('Legs A');
    await page.getByRole('button', { name: 'Tap again to discard' }).click();
    await expect(page.locator('.nx h1')).toBeVisible();
    expect((await stored(page)).sessions).toEqual([]);
  });

  test('the rest timer counts down and can be skipped', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    await setRow(page, 0, 0).locator('[data-f=w]').fill('60');
    await setRow(page, 0, 0).locator('[data-f=r]').fill('8');
    await setRow(page, 0, 0).getByRole('button', { name: 'Set 1 done' }).click();
    await expect(page.locator('#restT')).toHaveText('1:30');
    await page.clock.runFor(31000);
    await expect(page.locator('#restT')).toHaveText('0:59');
    await page.getByRole('button', { name: '+30s' }).click();
    await expect(page.locator('#restT')).toHaveText('1:29');
    await page.getByRole('button', { name: 'Skip' }).click();
    await expect(page.locator('#rest')).toBeHidden();
  });
});

/* ---------- smarter features ---------- */
test.describe('progression, swaps and notes', () => {
  test('raises the weight after hitting the top of the rep range', async ({ page }) => {
    await open(page, { sessions: [session('legsA', 'Legs A', '2026-12-08', [{ n: 'Back squat', sets: sets([90, 8], [90, 8], [90, 8], [90, 8]) }])] });
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    const squat = card(page, 'Back squat');
    await expect(squat.locator('.up')).toContainText('You hit 8 reps last time. Weight raised by 2.5 kg.');
    for (let j = 0; j < 4; j++) await expect(setRow(page, 0, j).locator('[data-f=w]')).toHaveValue('92.5');
    await expect(setRow(page, 0, 0).locator('[data-f=r]')).toHaveAttribute('placeholder', '5');
  });

  test('uses the weight jump from settings', async ({ page }) => {
    await open(page, { sessions: [session('legsA', 'Legs A', '2026-12-08', [{ n: 'Back squat', sets: sets([90, 8], [90, 8], [90, 8], [90, 8]) }])] });
    await page.getByRole('button', { name: 'Plan' }).click();
    await page.getByLabel('Weight jump (kg)').fill('5');
    await page.getByRole('button', { name: 'Today' }).click();
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    await expect(setRow(page, 0, 0).locator('[data-f=w]')).toHaveValue('95');
  });

  test('swaps an exercise and can make it the plan default', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    await page.getByRole('button', { name: 'Swap Back squat' }).click();
    await page.getByLabel('Make it the default in my plan').check();
    await page.locator('#modal').getByRole('button', { name: /^Hack squat/ }).click();
    await expect(page.getByRole('heading', { name: 'Hack squat', exact: true })).toBeVisible();
    // It is now the plan's own exercise, so no "swapped for" label.
    await expect(card(page, 'Hack squat').locator('.sw')).toHaveCount(0);
    const ex0 = (await stored(page)).cfg.split[0].ex[0];
    expect(ex0.n).toBe('Hack squat');
    expect(ex0.alts).toContain('Back squat');
  });

  test('a swap without "make default" leaves the plan alone', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    await page.getByRole('button', { name: 'Swap Back squat' }).click();
    await page.locator('#modal').getByRole('button', { name: /^Leg press/ }).click();
    await expect(page.getByRole('heading', { name: 'Leg press', exact: true })).toBeVisible();
    expect((await stored(page)).cfg.split[0].ex[0].n).toBe('Back squat');
  });

  test('notes are saved, shown in history and carried to the next session', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    await setRow(page, 0, 0).locator('[data-f=w]').fill('80');
    await setRow(page, 0, 0).locator('[data-f=r]').fill('6');
    await page.getByLabel('Note for Back squat').fill('Seat 4, belt on');
    await page.getByRole('button', { name: 'Finish workout' }).click();
    await page.locator('#modal').getByRole('button', { name: 'Done' }).click();

    await page.getByRole('button', { name: 'History' }).click();
    await page.locator('[data-a=hist]').first().click();
    await expect(page.locator('.hn')).toHaveText('Seat 4, belt on');

    await page.getByRole('button', { name: 'Today' }).click();
    await page.getByRole('tab', { name: /Legs A/ }).click();
    await page.getByRole('button', { name: 'Start Legs A' }).click();
    await expect(page.getByLabel('Note for Back squat')).toHaveValue('Seat 4, belt on');
  });
});

/* ---------- other screens ---------- */
test.describe('history, records and backup', () => {
  const data = () => ({
    sessions: [
      session('legsA', 'Legs A', '2026-12-08', [{ n: 'Back squat', sets: sets([95, 5], [95, 4]) }], { prs: ['Back squat'] }),
      session('legsA', 'Legs A', '2026-12-01', [{ n: 'Back squat', sets: sets([90, 5]) }])
    ]
  });

  test('records show the PR and progress per session', async ({ page }) => {
    await open(page, data());
    await page.getByRole('button', { name: 'Records' }).click();
    const squat = page.locator('[data-a=lift][data-n="Back squat"]');
    await expect(squat).toContainText('95 kg');
    await expect(squat).toContainText('2 sessions');
    await squat.click();
    await expect(page.locator('.bar')).toHaveCount(2);
    await page.getByLabel('Search lifts').fill('bench');
    await expect(page.locator('[data-a=lift]')).toHaveCount(0);
  });

  test('history deletes a session only after confirming', async ({ page }) => {
    await open(page, data());
    await page.getByRole('button', { name: 'History' }).click();
    await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
    await page.locator('[data-a=hist]').first().click();
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Tap again to delete' }).click();
    await expect(page.locator('[data-a=hist]')).toHaveCount(1);
    expect((await stored(page)).sessions).toHaveLength(1);
  });

  test('a pasted backup restores workouts without duplicates', async ({ page }) => {
    const backup = { app: 'lift-log', v: 1, ...data() };
    await open(page, { sessions: [backup.sessions[0]] });
    await page.getByRole('button', { name: 'Plan' }).click();
    await page.getByPlaceholder('Or paste a backup here').fill(JSON.stringify(backup));
    await page.getByRole('button', { name: 'Import pasted backup' }).click();
    await expect(page.locator('#toast')).toHaveText('Restored 1 workouts');
    expect((await stored(page)).sessions).toHaveLength(2);
  });

  test('a bad backup is rejected politely', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Plan' }).click();
    await page.getByPlaceholder('Or paste a backup here').fill('not json');
    await page.getByRole('button', { name: 'Import pasted backup' }).click();
    await expect(page.locator('#toast')).toHaveText('That backup could not be read');
  });
});

test('no script errors on any screen', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await open(page);
  for (const tab of ['History', 'Records', 'Plan', 'Today']) await page.getByRole('button', { name: tab }).click();
  await page.getByRole('button', { name: 'Start Legs A' }).click();
  expect(errors).toEqual([]);
});
