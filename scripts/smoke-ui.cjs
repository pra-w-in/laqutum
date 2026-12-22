/* Functional UI smoke checks in a fresh, isolated headless browser. */
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { chromium } = require(path.join(process.env.UI_RENDER_DEPS || path.join(os.tmpdir(), 'laqutum-render-deps'), 'node_modules', 'playwright-core'));
const executablePath = process.env.UI_RENDER_CHROME || path.join(os.homedir(), '.cache', 'puppeteer', 'chrome-headless-shell', 'win64-152.0.7977.42', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
const base = process.env.UI_RENDER_URL || 'http://127.0.0.1:8080/__preview';

function completeLesson() {
  const seen = new Set();
  function press(selector) {
    const button = document.querySelector('.preview-screen.active ' + selector);
    if (!button || button.disabled) throw Error('Unavailable lesson control ' + selector);
    button.click();
  }
  while (!document.querySelector('#screen-lesson.active #back-to-patterns')) {
    if (document.querySelector('#screen-lesson.active')) press('[data-comp="understood"]');
    const label = document.querySelector('#quiz-content .lesson-stage-label')?.textContent;
    if (!label || seen.has(label) || seen.size >= 500) throw Error('Lesson progress stalled at ' + label);
    seen.add(label);
    for (const selector of ['#btn-practice-independently', '.practice-option-btn', '#practice-submit-btn', '#practice-next-btn']) press(selector);
  }
  return seen.size;
}

(async () => {
  const browser = await chromium.launch({ executablePath, headless: true });
  const results = [];
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
      const page = await context.newPage();
      const failures = [];
      page.on('pageerror', error => failures.push(error.message));
      page.on('response', response => { if (response.status() >= 400 && response.url().startsWith('http://127.0.0.1:8080/')) failures.push(`${response.status()} ${response.url()}`); });
      await page.goto(base, { waitUntil: 'networkidle' });
      await page.locator('#dashboard-content .dashboard-topic-card').first().waitFor();
      if (viewport.width > 760) {
        for (const tab of ['route', 'notebook', 'coverage', 'patterns']) {
          await page.locator(`[data-rail-tab="${tab}"]`).click();
          assert.equal(await page.locator(`[data-dtab="${tab}"]`).getAttribute('aria-pressed'), 'true');
        }
      }
      assert.equal(await page.locator('#library-result-count').innerText(), '47 topics');
      await page.locator('#workspace-category').selectOption('starter');
      assert.equal(await page.locator('#all-topics-grid-container .dashboard-topic-card').count(), 6);
      await page.locator('#all-topics-live-search').fill('not-a-real-topic');
      await page.locator('#clear-topic-filters').click();
      assert.equal(await page.locator('#all-topics-grid-container .dashboard-topic-card').count(), 47);
      const cards = page.locator('.dashboard-topic-card');
      const topics = await cards.evaluateAll(nodes => nodes.map(node => node.dataset.topic));
      for (const topic of topics) {
        await page.locator(`.dashboard-topic-card[data-topic="${topic}"]`).click();
        await page.locator('#screen-lesson.active, #screen-quiz.active, #study-complete-btn').first().waitFor();
        await page.locator('#pv-back').click();
        await cards.first().waitFor();
      }
      // Leave the first topic inside a checkpoint branch and continue a different topic.
      await cards.first().click();
      await page.locator('[data-comp="slightly_understood"]').click();
      for (let step = 0; await page.locator('#wt-show-reveal:visible').count(); step++) {
        assert.ok(step < 20);
        await page.locator('#wt-show-reveal').click();
        await page.locator('#wt-next').click();
      }
      await page.locator('#btn-practice-independently').waitFor();
      await page.locator('#pv-back').click();
      await cards.first().click();
      await page.locator('[data-comp="nothing_understood"]').click();
      await page.locator('[data-comp="understood"], #escalation-continue').filter({ visible: true }).first().click();
      await page.locator('#btn-practice-independently').click();
      await page.locator('#pv-back').click();
      await cards.nth(1).click();
      await page.locator('#screen-lesson.active').waitFor();
      await page.locator('[data-comp="understood"]').click();
      await page.locator('#btn-practice-independently').click();
      assert.equal(await page.locator('#practice-submit-btn').isDisabled(), true);
      await page.locator('#practice-get-hint-btn').click();
      assert.ok((await page.locator('#practice-revealed-hints').innerText()).trim());
      await page.locator('.practice-option-btn').first().click();
      await page.locator('#practice-submit-btn').click();
      assert.equal(await page.locator('#practice-result-heading').count(), 1);
      await page.locator('#practice-next-btn').click();
      await page.locator('#screen-quiz.active, #screen-lesson.active').waitFor();
      await page.locator('#pv-back').click();
      await page.locator('#dashboard-content .dashboard-topic-card').first().waitFor();
      const saved = await page.evaluate(() => AuthManager.getCurrentUserSync().topicProgress);
      assert.equal(saved[topics[0]], undefined);
      assert.equal(saved[topics[1]].flowIndex, 1);
      await cards.nth(1).click();
      if (await page.locator('#screen-lesson.active').count()) await page.locator('[data-comp="understood"]').click();
      assert.match(await page.locator('.lesson-stage-label:visible').innerText(), /Example 2 of /);
      await page.locator('#pv-back').click();
      for (const [tab, target] of [['route', '#route-manager-inner'], ['notebook', '.mistake-notebook-wrap'], ['coverage', '#dash-active-tab-container']]) {
        await page.locator(`[data-dtab="${tab}"]`).click();
        await page.locator(target).waitFor();
      }
      await page.locator('#coverage-checkout-btn').click();
      await page.locator('#paywall-close-btn').click();
      await page.locator('#coverage-checkout-btn').click();
      await page.locator('#paywall-close-btn').click();
      await page.locator('#coverage-back-btn').click();
      await page.locator('#pv-profile-btn').click();
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
      for (const [nav, target] of [['app-nav-ask', 'screen-ask'], ['app-nav-socio', 'screen-socio'], ['app-nav-battle', 'screen-battle']]) {
        await page.locator(`#${nav}`).click();
        await page.locator(`#${target}.active`).waitFor();
        if (target === 'screen-ask') {
          await page.evaluate(() => {
            SecureAPI.call = () => new Promise(resolve => { window.finishTutorReply = () => resolve({ text: 'Old reply' }); });
          });
          await page.locator('.ai-starter-chip').first().click();
          page.once('dialog', dialog => dialog.accept());
          await page.locator('#ai-btn-new-chat').click();
          await page.evaluate(() => window.finishTutorReply());
        }
        if (target === 'screen-socio') {
          for (const tab of ['partners', 'earn', 'discover', 'notes']) {
            await page.locator(`.socio-tab[data-tab="${tab}"]`).click();
          }
          await page.locator('.socio-note-card').first().click();
          await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
          await page.locator('#socio-share-note-btn').click();
          await page.locator('#share-note-cancel').click();
          await page.locator('#socio-share-note-btn').click();
          await page.locator('#share-note-title').fill('Local practice note');
          await page.locator('#share-note-content').fill('Check the denominator first.');
          await page.locator('#share-note-save').click();
          await page.getByRole('button', { name: /Local practice note/ }).click();
          assert.match(await page.getByRole('dialog').innerText(), /Check the denominator first/);
          await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
          await page.evaluate(() => {
            const id = AuthManager.getCurrentUserSync().id;
            localStorage.setItem('laqutum_socio_conns_' + id, JSON.stringify([{ id: 'test-link', from_user: id, to_user: 'demo1', status: 'accepted' }]));
          });
          await page.locator('.socio-tab[data-tab="partners"]').click();
          await page.locator('[data-chat="demo1"] button').click();
          await page.locator('#socio-chat-input').fill('Practice together?');
          await page.locator('#socio-chat-input').press('Enter');
          await page.locator('.socio-msg.received').waitFor();
          await page.locator('#socio-chat-close').click();
        }
        if (target === 'screen-battle') {
          const code = await page.locator('#btn-copy-code').innerText();
          await page.locator('#app-nav-battle').click();
          assert.equal(await page.locator('#btn-copy-code').innerText(), code);
          await page.locator('#btn-join-room').click();
          assert.match(await page.locator('#join-error-msg').innerText(), /enter a room code/i);
          await page.locator('#join-room-input').fill(code.match(/LQ-[A-Z0-9]{4}/)[0]);
          await page.locator('#join-room-input').press('Enter');
          assert.match(await page.locator('#join-error-msg').innerText(), /your own room/i);
          await page.locator('#join-room-input').fill(code.includes('LQ-ABCD') ? 'LQ-ABCE' : 'LQ-ABCD');
          await page.locator('#btn-join-room').click();
          await page.locator('#cancel-room-join').click();
          await page.locator('#join-room-input').waitFor();
          await page.locator('#app-nav-ask').click();
          await page.locator('.ai-welcome-title').waitFor();
          assert.equal(await page.locator('.ai-msg-row').count(), 0);
        }
      }
      assert.deepEqual(failures, []);
      results.push({ width: viewport.width, flows: '47 topic round trips, branch exit, practice hints and feedback, saved lesson resume, plan, notebook, guide, tutor reset, notes, challenge retries', ok: true });
      await context.close();
    }
    const pricing = await browser.newPage();
    await pricing.goto(base, { waitUntil: 'networkidle' });
    await pricing.locator('#app-nav-access').waitFor();
    await pricing.evaluate(() => {
      const learner = AuthManager.getCurrentUserSync();
      Object.assign(learner, { isAdmin: false, unlockedTopics: [], topicProgress: {} });
      learner.confidenceStates = ConfidenceTracker.getAllStates();
      ConfidenceTracker.init();
      AuthManager.updateCurrentUser = async changes => Object.assign(learner, changes);
      PreviewApp.renderPostResultsChoice();
    });
    await pricing.locator('#app-nav-access').click();
    await pricing.locator('#paywall-view-coverage-btn').click();
    await pricing.locator('#coverage-back-btn').click();
    await pricing.locator('.dashboard-topic-card').first().click();
    await pricing.evaluate(completeLesson);
    await pricing.locator('#back-to-patterns').click();
    await pricing.locator('.dashboard-topic-card').nth(1).click();
    await pricing.locator('#pv-back').click();
    await pricing.locator('.dashboard-topic-card').nth(2).click();
    assert.match(await pricing.locator('.pricing-intro').innerText(), /included/);
    await pricing.locator('.pricing-topic').nth(1).click();
    await pricing.evaluate(() => {
      for (let step = 0; step < 100 && !document.querySelector('.pricing-page'); step++) {
        for (const selector of ['[data-comp="understood"]', '#btn-practice-independently', '.practice-option-btn', '#practice-submit-btn', '#practice-next-btn']) {
          document.querySelector('.preview-screen.active ' + selector)?.click();
        }
      }
    });
    assert.match(await pricing.locator('.pricing-intro').innerText(), /finished both/);
    await pricing.evaluate(() => {
      window.orders = 0;
      window.verified = false;
      SecureAPI.call = async (name, body) => {
        if (name !== 'payments') throw Error('Unexpected service');
        if (body.action === 'create') {
          window.orders++;
          return { amount: 149900, currency: 'INR', key: 'rzp_test_fixture', orderId: 'order_fixture' };
        }
        if (!window.verified) throw Error('Interrupted verification');
        AuthManager.getCurrentUserSync().isPaidTier = true;
        return { verified: true };
      };
      window.Razorpay = class {
        constructor(options) { window.checkoutOptions = options; }
        on() {}
        open() {}
      };
    });
    await pricing.locator('#paywall-upgrade-btn').click();
    await pricing.evaluate(() => window.checkoutOptions.modal.ondismiss());
    await pricing.locator('#paywall-upgrade-btn').click();
    await pricing.evaluate(() => window.checkoutOptions.handler({ razorpay_payment_id: 'pay_fixture', razorpay_order_id: 'order_fixture', razorpay_signature: 'fixture' }));
    await pricing.getByRole('button', { name: 'Retry verification' }).waitFor();
    await pricing.evaluate(() => { window.verified = true; });
    await pricing.locator('#paywall-upgrade-btn').click();
    await pricing.getByText('All topics unlocked').waitFor();
    assert.equal(await pricing.evaluate(() => window.orders), 2);
    await pricing.locator('#paywall-close-btn').click();
    await pricing.locator('.dashboard-topic-card').nth(2).click();
    await pricing.locator('#screen-lesson.active, #screen-quiz.active').first().waitFor();
    await pricing.close();
    results.push({ flow: 'pricing, two free topics, third-topic gate, checkout dismissal, verification retry and paid access', ok: true });
    const plan = await browser.newPage();
    await plan.goto(base);
    await plan.locator('[data-dtab="route"]').click();
    for (let day = 1; day <= 14; day++) {
      const resume = plan.locator('#resume-today-btn');
      assert.match(await resume.innerText(), new RegExp(`day ${day}\\b`));
      await resume.click();
      if (day === 1) {
        for (let question = 0; question < 7; question++) {
          await plan.locator('#quiz-content .option-card').first().click();
          await plan.locator('.preview-check-btn').click();
          await plan.locator('.feedback-btn:visible').click();
        }
        await plan.locator('#genuine-yes-btn').click();
        await plan.locator('#results-continue-btn').click();
      } else if ([9, 14].includes(day)) {
        await plan.locator('#cp-mark-review-btn').click();
        await plan.locator('#cp-next-btn').click();
        await plan.locator('#cp-prev-btn').click();
        for (let question = 0; question < (day === 9 ? 10 : 12); question++) {
          await plan.locator('.cp-option-btn').first().click();
          await plan.locator('#cp-next-btn').click();
        }
        await plan.locator('#cp-return-route-btn').click();
      } else if (day === 10) {
        await plan.getByRole('button', { name: 'Finish review and return to my plan' }).click();
      } else if (day === 13) {
        await plan.locator('.practice-option-btn').first().click();
        await plan.locator('#practice-submit-btn').click();
        await plan.locator('#practice-next-btn').click();
      } else {
        await plan.locator('#screen-quiz.active, #screen-lesson.active').first().waitFor();
        // Run the full lesson through its DOM controls. Bound iterations and reject
        // repeated progress labels so an accidental navigation cycle fails promptly.
        await plan.evaluate(completeLesson);
        await plan.locator('#back-to-patterns').click();
      }
    }
    await plan.getByRole('heading', { name: 'Study plan complete' }).waitFor();
    assert.equal(await plan.locator('#resume-today-btn').count(), 0);
    assert.equal(await plan.locator('.route-action-btn').count(), 14);
    await plan.locator('[data-dtab="patterns"]').click();
    const catalog = plan.locator('.dashboard-topic-card');
    const catalogIds = await catalog.evaluateAll(nodes => nodes.map(node => node.dataset.topic));
    let workedExamples = 0;
    for (const id of catalogIds) {
      await plan.locator(`.dashboard-topic-card[data-topic="${id}"]`).click();
      await plan.locator('#screen-lesson.active, #screen-quiz.active, #study-complete-btn').first().waitFor();
      if (await plan.locator('#study-complete-btn:visible').count()) {
        await plan.locator('#study-complete-btn').click();
        await plan.locator('#study-complete-btn').click();
      } else {
        workedExamples += await plan.evaluate(completeLesson);
        await plan.locator('#back-to-patterns').click();
      }
      assert.equal(await plan.locator(`.dashboard-topic-card[data-topic="${id}"] .topic-state`).innerText(), 'Completed');
    }
    results.push({ flow: 'every catalog lesson to completion', topics: catalogIds.length, workedExamples, ok: true });
    await plan.close();
    results.push({ flow: '14-day plan from diagnostic to final checkpoint, including every scheduled lesson question', ok: true });
    // Two independent pages exchange the same broadcast events as the hosted
    // transport. Keep matchmaking entirely on this machine.
    const match = await browser.newContext();
    const players = await Promise.all([match.newPage(), match.newPage()]);
    const matchErrors = [];
    await Promise.all(players.map(async (page, index) => {
      page.on('pageerror', error => matchErrors.push(error.message));
      await page.goto(base);
      await page.evaluate(index => {
        Object.assign(AuthManager.getCurrentUserSync(), { id: 'player-' + index, name: 'Player ' + index });
        supabaseClient.channel = name => {
          const bus = new BroadcastChannel(name);
          const handlers = new Map();
          const channel = {
            on(type, filter, callback) { handlers.set(filter.event, callback); return channel; },
            subscribe(callback) { callback('SUBSCRIBED'); return channel; },
            async send(event) { bus.postMessage(event); return 'ok'; },
            unsubscribe() { bus.close(); }
          };
          bus.onmessage = ({ data }) => handlers.get(data.event)?.(data);
          return channel;
        };
        supabaseClient.removeChannel = channel => channel.unsubscribe();
      }, index);
      await page.locator('#app-nav-battle').click();
    }));
    const [host, guest] = players;
    const room = (await host.locator('#btn-copy-code').innerText()).match(/LQ-[A-Z0-9]{4}/)[0];
    await guest.locator('#join-room-input').fill(room);
    await guest.locator('#btn-join-room').click();
    await Promise.all(players.map(async page => {
      for (let q = 0; q < 5; q++) {
        await page.locator('.battle-opt-btn').first().click();
      }
      await page.locator('.showdown-outcome-banner').waitFor();
    }));
    const outcomes = await Promise.all(players.map(page => page.locator('.showdown-outcome-banner').getAttribute('class')));
    assert.ok(['draw,draw', 'victory,defeat', 'defeat,victory'].includes(outcomes.map(value => value.split(' ').at(-1)).join(',')));
    await host.locator('#btn-play-again').click();
    await guest.locator('#btn-battle-home').click();
    await guest.locator('.dashboard-topic-card').first().waitFor();
    await host.locator('#join-room-input').fill('LQ-ZZZZ' === room ? 'LQ-YYYY' : 'LQ-ZZZZ');
    await host.locator('#btn-join-room').click();
    await host.locator('#join-error-msg').filter({ hasText: 'Room unavailable' }).waitFor({ timeout: 20000 });
    assert.deepEqual(matchErrors, []);
    await match.close();
    results.push({ flow: 'two-player local challenge, scoring, rematch lobby, return to topics, absent host timeout', ok: true });
    const auth = await browser.newPage();
    await auth.goto(new URL('/', base).href, { waitUntil: 'networkidle' });
    await auth.locator('#authModalOverlay:not(.hidden)').waitFor();
    await auth.locator('#switchToSignin').click();
    assert.equal(await auth.locator('#formSignin').isVisible(), true);
    await auth.locator('#switchToSignup').click();
    assert.equal(await auth.locator('#formSignup').isVisible(), true);
    results.push({ flow: 'sign-up/sign-in switching', ok: true });
    await auth.close();
  } finally { await browser.close(); }
  console.log(JSON.stringify(results, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
