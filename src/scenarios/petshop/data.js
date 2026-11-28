// SAMPLE DATA. A fictional small online pet shop. Every name, order and
// message below is made up for the demo.
export const TODAY = '2026-11-20';
export const SHOP = { name: 'Happy Paws Corner (sample shop)', owner: 'the owner' };

export const CATALOG = {
  'kibble-2kg': { name: 'Kibble 2 kg', price: 24.9, words: ['kibble', 'dry food'] },
  'sachet-salmon-12': { name: 'Salmon sachets, box of 12', price: 14.4, words: ['salmon'] },
  'sachet-chicken-12': { name: 'Chicken sachets, box of 12', price: 14.4, words: ['chicken'] },
  'collar-s': { name: 'Padded collar S', price: 18, words: ['collar s', 'size s', ' s collar', 'small collar'] },
  'collar-m': { name: 'Padded collar M', price: 18, words: ['collar m', 'size m', ' m collar', 'medium collar'] },
  'leash-std': { name: 'Leash 1.5 m', price: 21, words: ['leash'] },
  'toy-rope': { name: 'Rope toy', price: 9.5, words: ['rope toy', 'rope'] },
  'toy-duck': { name: 'Squeaky duck', price: 7.9, words: ['duck', 'squeaky'] },
  'bed-m': { name: 'Cozy bed M', price: 49, words: ['bed m', ' m bed', 'medium bed'] },
  'bed-l': { name: 'Cozy bed L', price: 59, words: ['bed l', ' l bed', 'large bed'] },
};

export const CUSTOMERS = {
  c01: { name: 'Ana Bell', first_name: 'Ana', pet: 'Batatinha', pet_kind: 'cat' },
  c02: { name: 'Carla Moreau', first_name: 'Carla', pet: 'Paçoca', pet_kind: 'cat' },
  c03: { name: 'Rafael Ortiz', first_name: 'Rafael', pet: 'Pipoca', pet_kind: 'dog' },
  c04: { name: 'Bruno Klein', first_name: 'Bruno', pet: 'Bolinha', pet_kind: 'dog' },
  c05: { name: 'Julia Park', first_name: 'Julia', pet: 'Mel', pet_kind: 'cat' },
  c06: { name: 'Pedro Lang', first_name: 'Pedro', pet: 'Nescau', pet_kind: 'dog' },
  c07: { name: 'Livia Hart', first_name: 'Livia', pet: 'Fubá', pet_kind: 'cat' },
  c08: { name: 'Mark Dalton', first_name: 'Mark', pet: 'Thor', pet_kind: 'dog' },
  c09: { name: 'Sofia Reyes', first_name: 'Sofia', pet: 'Biscoito', pet_kind: 'dog' },
  c10: { name: 'Tom Weber', first_name: 'Tom', pet: 'Pudim', pet_kind: 'cat' },
  c11: { name: 'Nina Cole', first_name: 'Nina', pet: 'Amendoim', pet_kind: 'dog' },
  c12: { name: 'Leo Grant', first_name: 'Leo', pet: 'Cocada', pet_kind: 'cat' },
  c13: { name: 'Maya Fox', first_name: 'Maya', pet: 'Farofa', pet_kind: 'dog' },
  c14: { name: 'Owen Brooks', first_name: 'Owen', pet: 'Tapioca', pet_kind: 'cat' },
  c15: { name: 'Iris Vale', first_name: 'Iris', pet: 'Brigadeiro', pet_kind: 'dog' },
};

// [id, customer, [[sku, qty]...], placed, eta, carrier, tracking status, new eta]
const RAW_ORDERS = [
  ['1041', 'c03', [['toy-rope', 1], ['leash-std', 1]], '2026-11-08', '2026-11-14', 'SwiftPost', 'in_transit', '2026-11-22'],
  ['1043', 'c02', [['sachet-salmon-12', 2], ['toy-duck', 1]], '2026-11-12', '2026-11-17', 'SwiftPost', 'delivered', null],
  ['1050', 'c04', [['kibble-2kg', 1], ['toy-duck', 1]], '2026-11-09', '2026-11-15', 'ParcelGo', 'in_transit', '2026-11-23'],
  ['1051', 'c06', [['collar-m', 1]], '2026-11-12', '2026-11-18', 'SwiftPost', 'in_transit', '2026-11-21'],
  ['1052', 'c07', [['collar-s', 1], ['toy-rope', 1]], '2026-11-10', '2026-11-16', 'ParcelGo', 'delivered', null],
  ['1053', 'c09', [['bed-l', 1]], '2026-11-11', '2026-11-17', 'SwiftPost', 'delivered', null],
  ['1055', 'c08', [['bed-l', 1], ['toy-duck', 1]], '2026-11-10', '2026-11-16', 'ParcelGo', 'delivered', null],
  // history (past weeks)
  ['1001', 'c10', [['toy-duck', 2]], '2026-10-01', '2026-10-06', 'SwiftPost', 'in_transit', '2026-10-11'],
  ['1002', 'c11', [['leash-std', 1]], '2026-10-02', '2026-10-07', 'ParcelGo', 'in_transit', '2026-10-12'],
  ['1003', 'c12', [['kibble-2kg', 2]], '2026-10-03', '2026-10-08', 'SwiftPost', 'in_transit', '2026-10-13'],
  ['1004', 'c13', [['toy-rope', 1]], '2026-10-05', '2026-10-10', 'ParcelGo', 'in_transit', '2026-10-16'],
  ['1005', 'c14', [['collar-s', 1]], '2026-10-06', '2026-10-11', 'SwiftPost', 'in_transit', '2026-10-18'],
  ['1006', 'c15', [['bed-m', 1]], '2026-10-07', '2026-10-12', 'ParcelGo', 'in_transit', '2026-10-17'],
  ['1007', 'c02', [['toy-duck', 1]], '2026-10-08', '2026-10-13', 'SwiftPost', 'in_transit', '2026-10-15'],
  ['1008', 'c05', [['leash-std', 1]], '2026-10-09', '2026-10-14', 'ParcelGo', 'in_transit', '2026-10-20'],
  ['1009', 'c04', [['kibble-2kg', 1]], '2026-10-12', '2026-10-17', 'SwiftPost', 'in_transit', '2026-10-24'],
  ['1010', 'c06', [['toy-rope', 2]], '2026-10-13', '2026-10-18', 'ParcelGo', 'in_transit', '2026-10-25'],
  ['1011', 'c10', [['sachet-salmon-12', 1]], '2026-10-14', '2026-10-19', 'SwiftPost', 'delivered', null],
  ['1012', 'c11', [['collar-m', 1], ['toy-duck', 1]], '2026-10-15', '2026-10-20', 'ParcelGo', 'delivered', null],
  ['1013', 'c12', [['sachet-salmon-12', 3]], '2026-10-16', '2026-10-21', 'SwiftPost', 'delivered', null],
  ['1014', 'c13', [['collar-s', 1]], '2026-10-17', '2026-10-22', 'ParcelGo', 'delivered', null],
  ['1015', 'c14', [['bed-l', 1]], '2026-10-18', '2026-10-23', 'SwiftPost', 'delivered', null],
  ['1016', 'c15', [['toy-rope', 1], ['toy-duck', 1]], '2026-10-19', '2026-10-24', 'ParcelGo', 'delivered', null],
  ['1017', 'c03', [['kibble-2kg', 1]], '2026-10-20', '2026-10-25', 'SwiftPost', 'delivered', null],
  ['1018', 'c07', [['sachet-chicken-12', 2]], '2026-10-21', '2026-10-26', 'ParcelGo', 'delivered', null],
  ['1019', 'c09', [['collar-m', 1]], '2026-10-22', '2026-10-27', 'SwiftPost', 'delivered', null],
];

export function buildOrders() {
  const out = {};
  for (const [id, cust, lines, placed, eta, carrier, status, newEta] of RAW_ORDERS) {
    const items = lines.map(([sku, qty]) => ({ sku, name: CATALOG[sku].name, qty, price: CATALOG[sku].price }));
    const total = Math.round(items.reduce((s, it) => s + it.price * it.qty, 0) * 100) / 100;
    out[id] = { id, customer_id: cust, items, total, placed, eta, carrier, tracking: status, new_eta: newEta, tags: [] };
  }
  return out;
}

// The usual monthly basket. `last_total` is what was charged last month.
// Julia's salmon sachets cost $13.20 last month and $14.40 now: her quote changes.
export const USUAL = {
  c01: { items: [{ sku: 'kibble-2kg', qty: 1 }, { sku: 'sachet-salmon-12', qty: 1 }], summary: '2 kg kibble + 12 salmon sachets', last_total: 39.3 },
  c05: { items: [{ sku: 'sachet-salmon-12', qty: 2 }], summary: '24 salmon sachets', last_total: 26.4 },
  c11: { items: [{ sku: 'kibble-2kg', qty: 2 }], summary: '2 bags of 2 kg kibble', last_total: 49.8 },
  c12: { items: [{ sku: 'sachet-salmon-12', qty: 1 }, { sku: 'toy-duck', qty: 1 }], summary: '12 salmon sachets + a squeaky duck', last_total: 22.3 },
  c13: { items: [{ sku: 'kibble-2kg', qty: 1 }], summary: '2 kg kibble', last_total: 24.9 },
  c14: { items: [{ sku: 'sachet-chicken-12', qty: 2 }], summary: '24 chicken sachets', last_total: 28.8 },
  c15: { items: [{ sku: 'kibble-2kg', qty: 1 }, { sku: 'sachet-chicken-12', qty: 1 }], summary: '2 kg kibble + 12 chicken sachets', last_total: 39.3 },
  c10: { items: [{ sku: 'sachet-salmon-12', qty: 1 }], summary: '12 salmon sachets', last_total: 14.4 },
};
