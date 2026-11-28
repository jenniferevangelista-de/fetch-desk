// The pet shop's buttons, as typed tools. The same tools are used when the
// owner teaches, when a recipe runs and (a guarded subset) by the agent.
//   kind: read | write | concession | irreversible
//   mutates: changes the outside world (simulated during backtests)
//   agent: the agent may call it
import { TODAY, CATALOG, CUSTOMERS, USUAL, buildOrders } from './data.js';
import { sha256Hex } from '../../core/sha256.js';
import { addDays, daysBetween, round2, clone } from '../../core/util.js';

const wait = (ms) => (ms ? new Promise((r) => setTimeout(r, ms)) : null);
const code = (prefix, seed) => prefix + '-' + sha256Hex(seed).slice(0, 4).toUpperCase();

/** Catalog products a message mentions that are not already in the usual basket. */
export function extrasIn(message, usualItems) {
  const t = ' ' + String(message).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ') + ' ';
  return Object.entries(CATALOG)
    .filter(([sku, p]) => !usualItems.some((it) => it.sku === sku) && p.words.some((w) => t.includes(w.toLowerCase())))
    .map(([sku]) => sku);
}

export function makePetshop({ latencyMs = 0, orders, today = TODAY } = {}) {
  const db = { orders: orders ? clone(orders) : buildOrders(), outbox: [], coupons: [], shipments: [], labels: [], charges: [], refunds: [] };
  const ctx = { db, today, latencyMs };
  const slow = async () => { await wait(ctx.latencyMs); };
  const order = (id) => {
    const o = db.orders[id];
    if (!o) throw new Error(`order ${id} not found`);
    return o;
  };

  const tools = {
    get_order: {
      kind: 'read', agent: true, label: 'Open order',
      args: { order_id: 'string' },
      async run({ order_id }) {
        await slow();
        const o = order(order_id);
        const c = CUSTOMERS[o.customer_id];
        return { id: o.id, customer_id: o.customer_id, first_name: c.first_name, pet: c.pet, items: clone(o.items), total: o.total, placed: o.placed, eta: o.eta, tracking: o.tracking, tags: [...o.tags] };
      },
    },
    track_order: {
      kind: 'read', agent: true, label: 'Track parcel',
      args: { order_id: 'string' },
      async run({ order_id }) {
        await slow();
        const o = order(order_id);
        const late = o.tracking === 'delivered' ? 0 : Math.max(0, daysBetween(o.eta, ctx.today));
        return { carrier: o.carrier, status: o.tracking, new_eta: o.new_eta, days_late: late };
      },
    },
    find_items_in_message: {
      kind: 'read', agent: true, label: 'Match products in message',
      args: { text: 'string', order_id: 'string' },
      async run({ text, order_id }) {
        await slow();
        const o = order(order_id);
        const t = ' ' + String(text).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ') + ' ';
        const mentioned = Object.entries(CATALOG).filter(([, p]) => p.words.some((w) => t.includes(w.toLowerCase()))).map(([sku]) => sku);
        const lines = o.items.filter((it) => mentioned.includes(it.sku)).map((it) => ({ ...it, line_total: round2(it.price * it.qty) }));
        const extra = mentioned.filter((sku) => !o.items.some((it) => it.sku === sku)).map((sku) => ({ sku, name: CATALOG[sku].name }));
        return { in_order: lines, not_in_order: extra };
      },
    },
    issue_coupon: {
      kind: 'concession', mutates: true, label: 'Give coupon',
      args: { customer_id: 'string', percent: 'number', reason: 'string' },
      async run({ customer_id, percent, reason }) {
        await slow();
        const c = { code: code('PAWS', customer_id + reason + percent), percent, expires: addDays(ctx.today, 60) };
        db.coupons.push({ ...c, customer_id, reason });
        return c;
      },
      simulate: ({ customer_id, percent, reason }) => ({ code: code('PAWS', customer_id + reason + percent), percent, expires: addDays(ctx.today, 60) }),
    },
    ship_item: {
      kind: 'write', mutates: true, label: 'Ship item',
      args: { order_id: 'string', sku: 'string', qty: 'number' },
      async run({ order_id, sku, qty }) {
        await slow();
        const s = { shipment_id: code('SHP', order_id + sku), eta: addDays(ctx.today, 3), sku, qty, value: round2(CATALOG[sku].price * qty) };
        db.shipments.push({ ...s, order_id });
        return s;
      },
      simulate: ({ order_id, sku, qty }) => ({ shipment_id: code('SHP', order_id + sku), eta: addDays(ctx.today, 3), sku, qty, value: round2(CATALOG[sku].price * qty) }),
    },
    create_return_label: {
      kind: 'write', mutates: true, label: 'Return label',
      args: { order_id: 'string', sku: 'string' },
      async run({ order_id, sku }) {
        await slow();
        const l = { label_url: `https://labels.example/RET-${order_id}`, code: `RET-${order_id}` };
        db.labels.push({ ...l, sku });
        return l;
      },
      simulate: ({ order_id }) => ({ label_url: `https://labels.example/RET-${order_id}`, code: `RET-${order_id}` }),
    },
    tag_order: {
      kind: 'write', mutates: true, label: 'Tag order',
      args: { order_id: 'string', tag: 'string' },
      async run({ order_id, tag }) {
        await slow();
        const o = order(order_id);
        if (!o.tags.includes(tag)) o.tags.push(tag);
        return { tags: [...o.tags] };
      },
      simulate: ({ tag }) => ({ tags: [tag] }),
    },
    send_reply: {
      kind: 'write', mutates: true, agent: true, label: 'Send reply',
      args: { to: 'string', text: 'string' },
      async run({ to, text }) {
        await slow();
        db.outbox.push({ to, text });
        return { sent: true, to };
      },
      simulate: ({ to }) => ({ sent: true, to }),
    },
    get_usual_basket: {
      kind: 'read', agent: true, label: 'Open usual basket',
      describe: 'The customer’s usual monthly basket, plus anything extra the message asks for this time (one of each, marked extra).',
      args: { customer_id: 'string', message: 'string' },
      async run({ customer_id, message = '' }) {
        await slow();
        const u = USUAL[customer_id];
        if (!u) return { found: false };
        const c = CUSTOMERS[customer_id];
        const extras = extrasIn(message, u.items);
        const items = [...clone(u.items), ...extras.map((sku) => ({ sku, qty: 1, extra: true }))];
        const summary = [u.summary, ...extras.map((sku) => CATALOG[sku].name.toLowerCase())].join(' + ');
        return { found: true, first_name: c.first_name, pet: c.pet, items, extras: extras.map((sku) => CATALOG[sku].name), summary, last_total: u.last_total };
      },
    },
    quote_basket: {
      kind: 'read', agent: true, label: 'Price basket today',
      describe: 'Prices the basket at today’s prices. price_changed is true when the usual part costs more or less than last month (extras the customer asked for do not count).',
      args: { items: 'array', last_total: 'number' },
      async run({ items, last_total }) {
        await slow();
        const sum = (xs) => round2(xs.reduce((s, it) => s + CATALOG[it.sku].price * it.qty, 0));
        const usual = sum(items.filter((it) => !it.extra));
        const extras = sum(items.filter((it) => it.extra));
        const total = round2(usual + extras);
        const priceChanged = usual !== last_total;
        return { total, usual_total: usual, extras_total: extras, price_changed: priceChanged, change: priceChanged ? round2(usual - last_total) : 0 };
      },
    },
    charge_card: {
      kind: 'irreversible', irreversible: true, mutates: true, label: 'Charge card on file',
      args: { customer_id: 'string', amount: 'number' },
      async run({ customer_id, amount }) {
        await slow();
        const ch = { charge_id: code('CHG', customer_id + amount + ctx.today), amount };
        db.charges.push({ ...ch, customer_id });
        return ch;
      },
      simulate: ({ customer_id, amount }) => ({ charge_id: code('CHG', customer_id + amount + ctx.today), amount }),
    },
    create_shipment: {
      kind: 'write', mutates: true, label: 'Create shipment',
      args: { customer_id: 'string', items: 'array' },
      async run({ customer_id, items }) {
        await slow();
        const s = { shipment_id: code('SHP', customer_id + JSON.stringify(items) + ctx.today), eta: addDays(ctx.today, 4) };
        db.shipments.push({ ...s, customer_id, items });
        return s;
      },
      simulate: ({ customer_id, items }) => ({ shipment_id: code('SHP', customer_id + JSON.stringify(items) + ctx.today), eta: addDays(ctx.today, 4) }),
    },
    refund: {
      kind: 'irreversible', irreversible: true, mutates: true, label: 'Refund',
      args: { order_id: 'string', amount: 'number' },
      async run({ order_id, amount }) {
        await slow();
        const r = { refund_id: code('REF', order_id + amount), amount };
        db.refunds.push({ ...r, order_id });
        return r;
      },
      simulate: ({ order_id, amount }) => ({ refund_id: code('REF', order_id + amount), amount }),
    },
    prepare_options: {
      kind: 'read', agent: true, label: 'Prepare options for the owner',
      describe: 'Up to 3 options. Each option is a list of actions: replace_item (sku, qty), coupon (percent, max 30), partial_refund (percent, optional sku), full_refund. Code prices every option in US dollars from the order; do not put prices in the label.',
      args: { order_id: 'string', options: 'array' },
      schema: {
        options: {
          type: 'array', maxItems: 3,
          items: {
            type: 'object', required: ['label', 'actions'],
            properties: {
              label: { type: 'string' },
              actions: { type: 'array', items: { type: 'object', required: ['type'], properties: {
                type: { type: 'string', enum: ['replace_item', 'coupon', 'partial_refund', 'full_refund'] },
                sku: { type: 'string' }, qty: { type: 'number' }, percent: { type: 'number' },
              } } },
            },
          },
        },
      },
      // The agent proposes; code prices every option from the catalog and the
      // order, so no number in front of the owner was made up by a model.
      async run({ order_id, options }) {
        await slow();
        const o = order(order_id);
        const priced = options.slice(0, 3).map((op, i) => ({ id: 'ABC'[i], ...priceOption(op, o), label: op.label }));
        ctx.pendingOptions = { order_id, customer_id: o.customer_id, options: priced };
        return { order_id, options: priced };
      },
    },
  };

  return { scenario: 'petshop', tools, ctx };
}

/** An option is a list of actions; code prices each one. */
export function priceOption(op, o) {
  let cost = 0;
  const actions = [];
  for (const a of op.actions || []) {
    if (a.type === 'replace_item') {
      const it = o.items.find((x) => x.sku === a.sku) || o.items[0];
      const v = round2(it.price * (a.qty || 1));
      cost += v;
      actions.push({ type: 'replace_item', sku: it.sku, qty: a.qty || 1, cost: v, text: `Send a new ${it.name}` });
    } else if (a.type === 'coupon') {
      const pct = Math.min(Number(a.percent) || 0, 30);
      const v = round2((o.total * pct) / 100);
      cost += v;
      actions.push({ type: 'coupon', percent: pct, cost: v, text: `${pct}% coupon on the next order (about $${v.toFixed(2)} on an order like this one)` });
    } else if (a.type === 'partial_refund') {
      const it = a.sku ? o.items.find((x) => x.sku === a.sku) : null;
      const base = it ? it.price * it.qty : o.total;
      const pct = Math.min(Number(a.percent) || 0, 100);
      const v = round2((base * pct) / 100);
      cost += v;
      actions.push({ type: 'partial_refund', percent: pct, sku: it?.sku, cost: v, text: `Refund ${pct}% of ${it ? it.name : 'the order'}: $${v.toFixed(2)}` });
    } else if (a.type === 'full_refund') {
      cost += o.total;
      actions.push({ type: 'full_refund', cost: o.total, text: `Refund the whole order: $${o.total.toFixed(2)}` });
    }
  }
  return { actions, cost: round2(cost) };
}
