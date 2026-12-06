// End-to-end check in headless Chromium: real mouse drags, a full test run, every site, every dialog.
const { chromium } = require('playwright');
const path = require('path');
const OUT = process.argv[2] || '/tmp';
const SHOT = n => path.join(OUT, n + '.png');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.waitForTimeout(800);
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload();
  await page.waitForTimeout(800);
  await page.screenshot({ path: SHOT('01-start') });

  // real mouse: road tool, drag from left anchor to right anchor
  const toScreen = async (x, y) => page.evaluate(([x, y]) => {
    const S = window.__bridgeLab.S, r = document.getElementById('cv').getBoundingClientRect();
    return [r.left + S.view.ox + x * S.view.sc, r.top + S.view.oy - y * S.view.sc];
  }, [x, y]);
  const drag = async (a, b) => {
    const [x1, y1] = await toScreen(...a), [x2, y2] = await toScreen(...b);
    await page.mouse.move(x1, y1); await page.mouse.down();
    await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 4 });
    await page.mouse.move(x2, y2, { steps: 4 }); await page.mouse.up();
  };
  await page.click('#t-road');
  await drag([0, 0], [8, 0]);
  let info = await page.evaluate(() => ({ m: window.__bridgeLab.S.design.members.length, j: window.__bridgeLab.S.design.joints.length }));
  console.log('after road drag: members', info.m, 'joints', info.j, '(expect 2 members, 3 joints)');
  // test the folding road
  await page.click('#testBtn');
  await page.waitForTimeout(5200);
  await page.screenshot({ path: SHOT('02-folded') });
  let res = await page.evaluate(() => window.__bridgeLab.S.result);
  console.log('folding road result: passed', res && res.passed, 'unstable', res && res.unstable);
  await page.click('#editBtn');

  // build king post with mouse; one deliberately too long member
  await page.click('#t-build');
  await drag([0, 0], [4, 2]);
  await drag([4, 2], [8, 0]);
  await drag([4, 0], [4, 2]);
  await drag([-4, 3], [8, 3]); // too long and starts... check toast
  const toastText = await page.textContent('#toastText');
  console.log('toast for invalid member:', toastText);
  info = await page.evaluate(() => ({ m: window.__bridgeLab.S.design.members.length }));
  console.log('members after king post:', info.m, '(expect 5)');
  // hover tooltip
  const [hx, hy] = await toScreen(2, 1);
  await page.mouse.move(hx, hy);
  await page.waitForTimeout(150);
  console.log('tooltip:', (await page.textContent('#tip')).slice(0, 120));
  await page.screenshot({ path: SHOT('03-kingpost-edit') });

  await page.click('#testBtn');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: SHOT('04-driving') });
  await page.waitForTimeout(4000);
  res = await page.evaluate(() => { const r = window.__bridgeLab.S.result; return r && { passed: r.passed, maxLoad: r.maxLoad, mass: r.mass, eff: r.eff, stars: r.stars }; });
  console.log('king post result', JSON.stringify(res));
  await page.screenshot({ path: SHOT('05-kingpost-result') });

  // save to notebook
  await page.click('#saveTrialBtn');
  await page.waitForTimeout(200);
  await page.selectOption('#saveType', 'King post');
  await page.fill('#saveNotes', 'First try with 10 cm members.');
  await page.click('#saveConfirm');
  await page.waitForTimeout(200);
  console.log('notebook count', await page.textContent('#nbCount'));
  await page.click('#editBtn');

  // weaken: change the slopes to 5 cm so it fails
  await page.click('#sizes button[data-size="0"]');
  const [sx, sy] = await toScreen(2, 1); await page.mouse.click(sx, sy);
  const [sx2, sy2] = await toScreen(6, 1); await page.mouse.click(sx2, sy2);
  await page.click('#testBtn');
  await page.waitForTimeout(1600);
  await page.screenshot({ path: SHOT('06-breaking') });
  await page.waitForTimeout(6000);
  res = await page.evaluate(() => { const r = window.__bridgeLab.S.result; return r && { passed: r.passed, maxLoad: r.maxLoad, first: r.firstFail && r.firstFail.cause }; });
  console.log('weak king post result', JSON.stringify(res));
  await page.screenshot({ path: SHOT('07-weak-result') });
  console.log('result card text:', (await page.textContent('#resultCard')).replace(/\s+/g, ' ').slice(0, 400));
  await page.click('#editBtn');

  // every site with a reference design, built through the same planner as the mouse
  const designs = require('./ref_designs.js');
  for (const [li, mem] of designs.entries()) {
    const out = await page.evaluate(([li, mem]) => {
      const B = window.__bridgeLab; B.loadLevel(li);
      B.S.design = { joints: B.LEVELS[li].anchors.map(a => ({ x: a.x, y: a.y, anchor: a.type })), members: [] };
      const errs = [];
      for (const [x1, y1, x2, y2, size, road] of mem) {
        B.S.size = size; B.S.tool = road ? 'road' : 'build';
        const a = B.snap({ x: x1, y: y1 }), b = B.snap({ x: x2, y: y2 });
        const p = B.planMember(a, b, !!road);
        if (!p.ok) errs.push(`(${x1},${y1})-(${x2},${y2}): ${p.reason}`); else B.commitMember(p, !!road);
      }
      const an = new B.E.Analysis(B.S.design, B.S.level);
      const cap = an.stable && an.road.ok ? an.capacity(B.S.level.truckMass) : null;
      const tot = B.E.totals(B.S.design);
      return { name: B.S.level.name, errs, stable: an.stable, road: an.road.ok, max: cap && cap.maxLoad, mass: tot.mass, cost: tot.cost, budget: B.S.level.budget, eff: cap && cap.maxLoad / tot.mass, target: B.S.level.effTarget, truck: B.S.level.truckMass };
    }, [li, mem]);
    console.log(`site ${li + 1} ${out.name}: errors ${out.errs.length ? out.errs.join(' | ') : 'none'}; stable ${out.stable}; max ${(out.max / 1000).toFixed(1)} t vs ${out.truck / 1000} t; cost ${Math.round(out.cost)} / ${out.budget}; eff ${out.eff && out.eff.toFixed(2)} (target ${out.target})`);
    await page.click('#testBtn');
    await page.waitForTimeout(400);
    // fast forward
    await page.evaluate(() => { const B = window.__bridgeLab; B.S.speed = 4; });
    for (let k = 0; k < 40; k++) { await page.waitForTimeout(250); if (await page.evaluate(() => window.__bridgeLab.S.mode === 'inspect')) break; }
    await page.evaluate(() => { window.__bridgeLab.S.speed = 1; });
    const r = await page.evaluate(() => { const r = window.__bridgeLab.S.result; return r && { passed: r.passed, stars: r.stars }; });
    console.log('   animated result', JSON.stringify(r));
    await page.screenshot({ path: SHOT('site' + (li + 1)) });
    await page.click('#editBtn');
  }

  // dialogs
  await page.click('#levelBtn'); await page.waitForTimeout(300); await page.screenshot({ path: SHOT('d-levels') }); await page.keyboard.press('Escape');
  await page.click('#guideBtn'); await page.waitForTimeout(300); await page.screenshot({ path: SHOT('d-guide') }); await page.keyboard.press('Escape');
  await page.click('#notebookBtn'); await page.waitForTimeout(300); await page.screenshot({ path: SHOT('d-notebook') }); await page.keyboard.press('Escape');
  await page.click('#helpBtn'); await page.waitForTimeout(300); await page.screenshot({ path: SHOT('d-help') }); await page.keyboard.press('Escape');

  // live forces
  await page.selectOption('#liveSel', 'both');
  await page.waitForTimeout(300);
  await page.screenshot({ path: SHOT('08-live') });

  // phone layout
  await page.setViewportSize({ width: 400, height: 860 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: SHOT('09-phone'), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  console.log('phone horizontal overflow px:', overflow);
  // dark mode
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: SHOT('10-dark') });

  console.log('console errors:', errors.length ? errors : 'none');
  await browser.close();
})();
