import { admin, json, remote, required, serve } from '../_shared/http.ts';

const REGULAR_AMOUNT = 149900;
const OFFER_AMOUNT = 29980;
const OFFER_START = Date.parse('2026-12-22T00:00:00+05:30');
const OFFER_END = Date.parse('2026-12-24T00:00:00+05:30');

function priceAt(now = Date.now()) {
  const active = now >= OFFER_START && now < OFFER_END;
  return { amount: active ? OFFER_AMOUNT : REGULAR_AMOUNT,
    offerEndsAt: active ? new Date(OFFER_END).toISOString() : null };
}
// Public merchant ID from the existing LaquTum checkout. Never embed the secret.
const LIVE_KEY_ID = 'rzp_live_TbyTRoh7PHZNPf';
function merchantKey() {
  const id = Deno.env.get('RAZORPAY_KEY_ID') || LIVE_KEY_ID;
  if (id !== LIVE_KEY_ID && !id.startsWith('rzp_test_')) throw new Error('Unexpected merchant account');
  return id;
}
async function razor(path: string, options: RequestInit = {}) {
  return remote('https://api.razorpay.com/v1/' + path, {
    ...options, headers: { 'Content-Type': 'application/json',
      Authorization: 'Basic ' + btoa(merchantKey() + ':' + required('RAZORPAY_KEY_SECRET')) },
  });
}
serve(async (req, user) => {
  const body = await req.json();
  if (body.action === 'quote') return json(priceAt());
  if (body.action === 'create') {
    const { amount } = priceAt();
    // Never trust a client-supplied price or allow a changed quote to open checkout.
    if (body.expectedAmount !== undefined && body.expectedAmount !== amount) {
      return json({ error: 'The price has changed. Refresh pricing and try again.' }, 409);
    }
    const order = await razor('orders', { method: 'POST', body: JSON.stringify({ amount: amount, currency: 'INR',
      receipt: crypto.randomUUID(), notes: { user_id: user.id, product: 'placement_pass_6months' } }) });
    await admin('payment_orders', { method: 'POST', body: JSON.stringify({ id: order.id, user_id: user.id, amount: amount }) });
    return json({ orderId: order.id, key: merchantKey(), amount: amount, currency: 'INR' });
  }
  if (body.action !== 'verify') return json({ error: 'Invalid action' }, 400);
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = body;
  if (!/^order_[a-zA-Z0-9]+$/.test(orderId || '') || !/^pay_[a-zA-Z0-9]+$/.test(paymentId || '') || !/^[a-f0-9]{64}$/i.test(signature || '')) throw new Error('Invalid payment');
  const orders = await admin(`payment_orders?id=eq.${orderId}&user_id=eq.${user.id}&select=*`);
  if (orders.length !== 1) throw new Error('Order does not belong to this user');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(required('RAZORPAY_KEY_SECRET')), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const signatureBytes = Uint8Array.from(signature.match(/../g), (x: string) => parseInt(x, 16));
  if (!await crypto.subtle.verify('HMAC', key, signatureBytes, new TextEncoder().encode(orderId + '|' + paymentId))) throw new Error('Invalid signature');
  const payment = await razor('payments/' + paymentId);
  if (payment.order_id !== orderId || payment.status !== 'captured' || ![REGULAR_AMOUNT, OFFER_AMOUNT].includes(orders[0].amount) || payment.amount !== orders[0].amount || payment.currency !== 'INR' || payment.amount_refunded > 0) throw new Error('Payment is not captured');
  // Atomic and idempotent: a repeated callback never extends the expiry.
  await admin('rpc/fulfill_placement_pass', { method: 'POST', body: JSON.stringify({ order_ref: orderId, payment_ref: paymentId, learner: user.id }) });
  return json({ verified: true });
});
