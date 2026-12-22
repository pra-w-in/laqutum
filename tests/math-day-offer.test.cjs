const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('offer badge, displayed price, checkout and expiry use the confirmed quote', async () => {
  const end = Date.parse('2026-12-24T00:00:00+05:30');
  let now = end - 1000;
  const user = { id: 'learner', unlockedTopics: [] };
  const nodes = {};
  const ids = ['app-nav-access', 'math-day-nav-badge', 'math-day-nav-caption', 'math-day-price-promo', 'pass-price', 'paywall-upgrade-btn'];
  for (const id of ids) nodes[id] = { hidden: true, dataset: {}, isConnected: true, classList: {
    toggle: (_, active) => { nodes[id].glowing = active; }
  }};
  let expiry, checkout, created;
  const context = vm.createContext({
    console, Date: class extends Date { static now() { return now; } },
    document: { getElementById: id => nodes[id] || null },
    AuthManager: { getCurrentUserSync: () => user },
    UserStorage: { read: () => null },
    SecureAPI: { call: async (_, body) => {
      if (body.action === 'quote') return { amount: 29980, offerEndsAt: new Date(end).toISOString() };
      created = body;
      return { amount: 29980, orderId: 'order_fixture', key: 'rzp_test_fixture', currency: 'INR' };
    }},
    window: { Razorpay: class { constructor(options) { checkout = options; } on() {} open() {} } },
    location: { hostname: 'localhost' },
    setTimeout: fn => { expiry = fn; return 1; }, clearTimeout: () => {}
  });
  const source = fs.readFileSync(path.join(__dirname, '../preview.js'), 'utf8');
  // Expose private functions only inside this isolated fixture.
  vm.runInContext(source.replace(/return \{\s+open,\s+close,/, 'return { refreshPassOffer, startCheckout, open, close,'), context);
  const app = vm.runInContext('PreviewApp', context);
  app.refreshPassOffer();
  assert.equal(nodes['paywall-upgrade-btn'].disabled, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(nodes['app-nav-access'].glowing, true);
  assert.equal(nodes['math-day-nav-badge'].hidden, false);
  assert.equal(nodes['math-day-price-promo'].hidden, false);
  assert.equal(nodes['pass-price'].textContent, '₹299.80');
  assert.equal(nodes['paywall-upgrade-btn'].textContent, 'Pay ₹299.80');
  await app.startCheckout(user, nodes['paywall-upgrade-btn'], {});
  assert.equal(created.expectedAmount, 29980);
  assert.equal(checkout.amount, 29980);
  checkout.modal.ondismiss();
  now = end;
  expiry();
  assert.equal(nodes['app-nav-access'].glowing, false);
  assert.equal(nodes['math-day-price-promo'].hidden, true);
  assert.equal(nodes['pass-price'].textContent, '₹1,499');
  assert.equal(nodes['paywall-upgrade-btn'].textContent, 'Pay ₹1,499');
});
