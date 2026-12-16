import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBaguigoldAmount,
  computeCustomerCampaignEligibility,
  executeFourWinnerDrawWebCrypto,
  findDuplicateCustomer,
  isDuplicateReference,
  maskContact,
  maskCustomerName,
  normalizePhone,
  parsePurchaseCsv,
} from '../src/lib/qualificationEngine.ts';
import { selectFourUniqueWinnersCSPRNG } from '../server.ts';
import type { BonusEntry, Campaign, Customer, Purchase } from '../src/types/rewards.ts';

const baseCampaign: Campaign = {
  campaignId: 'cmp_test_1',
  name: 'Baguigold ₱1000 Test Campaign',
  description: 'Test',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  status: 'active',
  qualificationMode: 'accumulated',
  pesoPerEntry: 1000,
  productFilter: 'Baguigold',
  tiers: [
    { minAmount: 1000, entries: 1 },
    { minAmount: 2000, entries: 3 },
    { minAmount: 5000, entries: 10 },
  ],
  prizes: ['Grand', '2nd', '3rd', '4th'],
  winnerCount: 4,
  bonusRuleNote: '',
  isDemo: false,
  createdBy: 'admin_1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const baseCustomer: Customer = {
  customerId: 'cust_1',
  fullName: 'Juan Dela Cruz',
  contactNumber: '0917-555-1234',
  normalizedPhone: '09175551234',
  email: 'juan@example.com',
  status: 'active',
  isDemo: false,
  createdBy: 'staff_1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function makePurchase(overrides: Partial<Purchase>): Purchase {
  return {
    purchaseId: 'pur_1',
    customerId: 'cust_1',
    customerName: 'Juan Dela Cruz',
    campaignId: 'cmp_test_1',
    referenceNumber: 'REF-001',
    purchaseDate: '2026-06-15',
    items: [{ name: 'Baguigold Pack', quantity: 1, unitPrice: 1000, subtotal: 1000 }],
    totalQuantity: 1,
    totalAmount: 1000,
    baguigoldAmount: 1000,
    paymentStatus: 'paid',
    verificationStatus: 'verified',
    receiptRef: 'OR-1',
    notes: '',
    registeredBy: 'staff_1',
    registeredByName: 'Staff',
    verifiedBy: 'admin_1',
    isDemo: false,
    createdAt: '2026-06-15T00:00:00Z',
    updatedAt: '2026-06-15T00:00:00Z',
    ...overrides,
  };
}

test('Purchase engine: ₱1,000 verified Baguigold = 1 entry, accumulated mode combines purchases', () => {
  const p1 = makePurchase({ purchaseId: 'p1', referenceNumber: 'R1', baguigoldAmount: 500, items: [{ name: 'Baguigold', quantity: 1, unitPrice: 500, subtotal: 500 }], totalAmount: 500 });
  const p2 = makePurchase({ purchaseId: 'p2', referenceNumber: 'R2', baguigoldAmount: 1500, items: [{ name: 'Baguigold', quantity: 1, unitPrice: 1500, subtotal: 1500 }], totalAmount: 1500 });
  const res = computeCustomerCampaignEligibility(baseCustomer, baseCampaign, [p1, p2], []);
  assert.equal(res.eligibleAmount, 2000);
  assert.equal(res.standardEntries, 2);
  assert.equal(res.totalEntries, 2);
});

test('Purchase engine: Mode A (single) and Mode C (tiered) calculate accurately', () => {
  const p1 = makePurchase({ purchaseId: 'p1', referenceNumber: 'R1', baguigoldAmount: 1500, items: [{ name: 'Baguigold', quantity: 1, unitPrice: 1500, subtotal: 1500 }], totalAmount: 1500 });
  const p2 = makePurchase({ purchaseId: 'p2', referenceNumber: 'R2', baguigoldAmount: 1500, items: [{ name: 'Baguigold', quantity: 1, unitPrice: 1500, subtotal: 1500 }], totalAmount: 1500 });

  const singleRes = computeCustomerCampaignEligibility(
    baseCustomer,
    { ...baseCampaign, qualificationMode: 'single' },
    [p1, p2],
    []
  );
  assert.equal(singleRes.standardEntries, 2); // floor(1500/1000) + floor(1500/1000)

  const tieredRes = computeCustomerCampaignEligibility(
    baseCustomer,
    { ...baseCampaign, qualificationMode: 'tiered' },
    [p1, p2],
    []
  );
  assert.equal(tieredRes.standardEntries, 3); // 3000 >= 2000 tier => 3 entries
});

test('Purchase engine: excludes unverified, pending, refunded, cancelled, and non-Baguigold items', () => {
  const unverified = makePurchase({ purchaseId: 'p1', verificationStatus: 'pending' });
  const refunded = makePurchase({ purchaseId: 'p2', referenceNumber: 'R2', paymentStatus: 'refunded' });
  const nonBg = computeBaguigoldAmount([{ name: 'Merch Cap', quantity: 1, unitPrice: 2000, subtotal: 2000 }], 'Baguigold');
  assert.equal(nonBg, 0);

  const res = computeCustomerCampaignEligibility(baseCustomer, baseCampaign, [unverified, refunded], []);
  assert.equal(res.eligibleAmount, 0);
  assert.equal(res.standardEntries, 0);
});

test('Bonus slots: approved bonuses add entries; revoked bonuses add zero', () => {
  const b1: BonusEntry = {
    bonusId: 'b1',
    customerId: 'cust_1',
    customerName: 'Juan Dela Cruz',
    campaignId: 'cmp_test_1',
    entries: 3,
    category: 'vip',
    reason: 'VIP Launch',
    referenceId: 'BON-1',
    approvalStatus: 'approved',
    issuedBy: 'admin_1',
    issuedByName: 'Admin',
    revokedBy: '',
    revokeReason: '',
    isDemo: false,
    createdAt: '2026-06-15T00:00:00Z',
    updatedAt: '2026-06-15T00:00:00Z',
  };
  const b2: BonusEntry = { ...b1, bonusId: 'b2', referenceId: 'BON-2', approvalStatus: 'revoked' };
  const p = makePurchase({});
  const res = computeCustomerCampaignEligibility(baseCustomer, baseCampaign, [p], [b1, b2]);
  assert.equal(res.standardEntries, 1);
  assert.equal(res.bonusEntries, 3);
  assert.equal(res.totalEntries, 4);
});

test('Duplicate customer & transaction reference detection + privacy masking + CSV parser', () => {
  assert.equal(normalizePhone('+63 917 555 1234'), '09175551234');
  assert.ok(findDuplicateCustomer([baseCustomer], 'Juan Dela Cruz', '09175551234', 'strict_phone_and_name'));
  assert.ok(isDuplicateReference([makePurchase({ referenceNumber: 'ref-001' })], 'REF-001'));
  assert.equal(maskCustomerName('Juan Dela Cruz'), 'J**n D**a C**z');
  assert.equal(maskContact('0917-555-1234'), '09***-***-1234');

  const rows = parsePurchaseCsv('0917-555-1234,BG-99,2026-12-16,Baguigold,2,1000,paid,OR99');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].error, undefined);
  assert.equal(rows[0].quantity, 2);
});

test('Four-Winner CSPRNG Engine: selects exactly 4 unique winners and blocks < 4 customers', () => {
  assert.throws(
    () =>
      selectFourUniqueWinnersCSPRNG(
        [
          { customerId: 'c1', customerName: 'A', totalEntries: 5 },
          { customerId: 'c2', customerName: 'B', totalEntries: 3 },
          { customerId: 'c3', customerName: 'C', totalEntries: 2 },
        ],
        ['P1', 'P2', 'P3', 'P4'],
        'cmp_1',
        'draw_test'
      ),
    /At least 4 unique eligible customers/
  );

  const pool = [
    { customerId: 'cA', customerName: 'Customer A', totalEntries: 10 },
    { customerId: 'cB', customerName: 'Customer B', totalEntries: 5 },
    { customerId: 'cC', customerName: 'Customer C', totalEntries: 3 },
    { customerId: 'cD', customerName: 'Customer D', totalEntries: 2 },
    { customerId: 'cE', customerName: 'Customer E', totalEntries: 1 },
  ];

  const draw = selectFourUniqueWinnersCSPRNG(pool, ['P1', 'P2', 'P3', 'P4'], 'cmp_1', 'draw_1');
  assert.equal(draw.winners.length, 4);
  const uniqueIds = new Set(draw.winners.map((w) => w.customerId));
  assert.equal(uniqueIds.size, 4);
  assert.deepEqual(
    draw.winners.map((w) => w.position),
    [1, 2, 3, 4]
  );
  assert.equal(draw.snapshots.length, 5);
  assert.ok(draw.selectionProof.length >= 32);

  // Statistical fairness sanity check: 10-entry customer wins #1 far more often than 1-entry customer
  let winsA = 0;
  let winsE = 0;
  for (let i = 0; i < 600; i++) {
    const sim = selectFourUniqueWinnersCSPRNG(pool, ['P1', 'P2', 'P3', 'P4'], 'cmp_1', `sim_${i}`);
    if (sim.winners[0].customerId === 'cA') winsA += 1;
    if (sim.winners[0].customerId === 'cE') winsE += 1;
  }
  assert.ok(winsA > winsE * 3, `Expected weighted leader cA (${winsA}) >> cE (${winsE})`);
});

test('Web Crypto CSPRNG Fallback & Quoted CSV Parser: enforces 4 unique winners and RFC-4180 quotes', async () => {
  const quoted = parsePurchaseCsv('"Dela Cruz, Juan",BG-101,2026-12-16,"Baguigold, Gold Reserve",2,1000,paid,OR-101');
  assert.equal(quoted.length, 1);
  assert.equal(quoted[0].customerPhoneOrName, 'Dela Cruz, Juan');
  assert.equal(quoted[0].productName, 'Baguigold, Gold Reserve');
  assert.equal(quoted[0].error, undefined);

  const pool = [
    { customerId: 'c1', customerName: 'Alpha', totalEntries: 5 },
    { customerId: 'c2', customerName: 'Beta', totalEntries: 3 },
    { customerId: 'c3', customerName: 'Gamma', totalEntries: 2 },
    { customerId: 'c4', customerName: 'Delta', totalEntries: 1 },
  ];
  const draw = await executeFourWinnerDrawWebCrypto(pool, ['P1', 'P2', 'P3', 'P4'], 'cmp_fallback');
  assert.equal(draw.winners.length, 4);
  assert.equal(new Set(draw.winners.map((w) => w.customerId)).size, 4);
  assert.ok(draw.selectionProof.length === 64);
});
