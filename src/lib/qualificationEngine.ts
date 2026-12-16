import type {
  BonusEntry,
  Campaign,
  Customer,
  EligibleEntry,
  Purchase,
  PurchaseItem,
  TierRule,
} from '../types/rewards';

export const DEFAULT_PESO_PER_ENTRY = 1000;
export const DEFAULT_PRODUCT_FILTER = 'Baguigold';

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('63') && digits.length >= 12) {
    return '0' + digits.slice(2);
  }
  return digits || phone.trim().toLowerCase();
}

export function maskContact(contact: string): string {
  const clean = contact.trim();
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 2)}***-***-${clean.slice(-4)}`;
}

export function maskCustomerName(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .map((part) => {
      if (part.length <= 1) return part;
      if (part.length === 2) return `${part[0]}*`;
      return `${part[0]}${'*'.repeat(Math.min(part.length - 2, 4))}${part[part.length - 1]}`;
    })
    .join(' ');
}

export function formatPeso(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

export function findDuplicateCustomer(
  customers: Customer[],
  fullName: string,
  contactNumber: string,
  mode: 'strict_phone_and_name' | 'phone_only',
  excludeCustomerId?: string
): Customer | undefined {
  const targetPhone = normalizePhone(contactNumber);
  const targetName = fullName.trim().toLowerCase().replace(/\s+/g, ' ');
  return customers.find((c) => {
    if (excludeCustomerId && c.customerId === excludeCustomerId) return false;
    if (c.status === 'archived') return false;
    const samePhone = c.normalizedPhone === targetPhone && targetPhone.length >= 5;
    const sameName = c.fullName.trim().toLowerCase().replace(/\s+/g, ' ') === targetName;
    if (mode === 'phone_only') return samePhone;
    return samePhone || (sameName && targetPhone.length > 0 && c.normalizedPhone.slice(-4) === targetPhone.slice(-4));
  });
}

export function isDuplicateReference(
  purchases: Purchase[],
  referenceNumber: string,
  excludePurchaseId?: string
): Purchase | undefined {
  const norm = referenceNumber.trim().toUpperCase();
  if (!norm) return undefined;
  return purchases.find(
    (p) =>
      p.purchaseId !== excludePurchaseId &&
      p.referenceNumber.trim().toUpperCase() === norm &&
      p.paymentStatus !== 'cancelled'
  );
}

export function computeBaguigoldAmount(items: PurchaseItem[], productFilter: string): number {
  const filter = productFilter.trim().toLowerCase();
  return items.reduce((sum, item) => {
    const subtotal = Number(item.subtotal) || Number(item.quantity) * Number(item.unitPrice) || 0;
    if (!filter || filter === 'all') return sum + subtotal;
    if (item.name.toLowerCase().includes(filter)) {
      return sum + subtotal;
    }
    return sum;
  }, 0);
}

export function isPurchaseEligible(purchase: Purchase, campaign?: Campaign): boolean {
  if (purchase.paymentStatus !== 'paid' || purchase.verificationStatus !== 'verified') {
    return false;
  }
  if (campaign) {
    const pDate = purchase.purchaseDate.slice(0, 10);
    if (campaign.startDate && pDate < campaign.startDate.slice(0, 10)) return false;
    if (campaign.endDate && pDate > campaign.endDate.slice(0, 10)) return false;
  }
  return purchase.baguigoldAmount > 0;
}

export function calculateTierEntries(amount: number, tiers: TierRule[]): number {
  if (!tiers || tiers.length === 0) return 0;
  const sorted = [...tiers].sort((a, b) => b.minAmount - a.minAmount);
  for (const tier of sorted) {
    if (amount >= tier.minAmount) {
      return Math.max(0, Math.floor(tier.entries));
    }
  }
  return 0;
}

export function computeCustomerCampaignEligibility(
  customer: Customer,
  campaign: Campaign,
  purchases: Purchase[],
  bonuses: BonusEntry[]
): EligibleEntry {
  const pesoThreshold = Math.max(1, Number(campaign.pesoPerEntry) || DEFAULT_PESO_PER_ENTRY);
  const customerPurchases = purchases.filter(
    (p) => p.customerId === customer.customerId && p.campaignId === campaign.campaignId
  );

  const eligiblePurchases =
    customer.status === 'active'
      ? customerPurchases.filter((p) => isPurchaseEligible(p, campaign))
      : [];

  let eligibleAmount = 0;
  let standardEntries = 0;
  let calculationDetail = '';

  if (customer.status !== 'active') {
    calculationDetail = `Customer status is ${customer.status}; ineligible.`;
  } else if (campaign.qualificationMode === 'single') {
    for (const p of eligiblePurchases) {
      const amt = computeBaguigoldAmount(p.items, campaign.productFilter) || p.baguigoldAmount;
      eligibleAmount += amt;
      standardEntries += Math.floor(amt / pesoThreshold);
    }
    calculationDetail = `Mode A (Single Tx): ${eligiblePurchases.length} verified tx, ₱${pesoThreshold.toLocaleString()}/entry`;
  } else if (campaign.qualificationMode === 'tiered') {
    for (const p of eligiblePurchases) {
      const amt = computeBaguigoldAmount(p.items, campaign.productFilter) || p.baguigoldAmount;
      eligibleAmount += amt;
    }
    standardEntries = calculateTierEntries(eligibleAmount, campaign.tiers);
    calculationDetail = `Mode C (Tiered): ₱${eligibleAmount.toLocaleString()} verified Baguigold`;
  } else {
    // Mode B: Accumulated Purchase (Default)
    for (const p of eligiblePurchases) {
      const amt = computeBaguigoldAmount(p.items, campaign.productFilter) || p.baguigoldAmount;
      eligibleAmount += amt;
    }
    standardEntries = Math.floor(eligibleAmount / pesoThreshold);
    calculationDetail = `Mode B (Accumulated): ₱${eligibleAmount.toLocaleString()} ÷ ₱${pesoThreshold.toLocaleString()}/entry`;
  }

  const activeBonuses =
    customer.status === 'active'
      ? bonuses.filter(
          (b) =>
            b.customerId === customer.customerId &&
            b.campaignId === campaign.campaignId &&
            b.approvalStatus === 'approved'
        )
      : [];

  const bonusEntries = activeBonuses.reduce((sum, b) => sum + Math.max(0, Math.floor(b.entries)), 0);
  const totalEntries = standardEntries + bonusEntries;

  return {
    entryId: `${campaign.campaignId}_${customer.customerId}`,
    campaignId: campaign.campaignId,
    customerId: customer.customerId,
    customerName: customer.fullName,
    eligibleAmount,
    standardEntries,
    bonusEntries,
    totalEntries,
    calculationDetail,
    isDemo: campaign.isDemo || customer.isDemo,
    lastCalculatedAt: new Date().toISOString(),
  };
}

export function computeCampaignParticipantPool(
  customers: Customer[],
  campaign: Campaign,
  purchases: Purchase[],
  bonuses: BonusEntry[]
): Array<EligibleEntry & { probabilityPct: number; contactMasked: string }> {
  const rows = customers
    .map((c) => {
      const entry = computeCustomerCampaignEligibility(c, campaign, purchases, bonuses);
      return {
        ...entry,
        contactMasked: maskContact(c.contactNumber),
      };
    })
    .filter((e) => e.totalEntries > 0);

  const totalPoolEntries = rows.reduce((sum, r) => sum + r.totalEntries, 0);
  return rows
    .map((r) => ({
      ...r,
      probabilityPct: totalPoolEntries > 0 ? Number(((r.totalEntries / totalPoolEntries) * 100).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.totalEntries - a.totalEntries || a.customerName.localeCompare(b.customerName));
}

export interface ParsedCsvPurchaseRow {
  rowNumber: number;
  customerPhoneOrName: string;
  referenceNumber: string;
  purchaseDate: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  paymentStatus: 'pending' | 'paid';
  receiptRef: string;
  error?: string;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parsePurchaseCsv(csvText: string): ParsedCsvPurchaseRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const startIdx = lines[0].toLowerCase().includes('reference') ? 1 : 0;
  const results: ParsedCsvPurchaseRow[] = [];

  for (let i = startIdx; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const [
      customerPhoneOrName = '',
      referenceNumber = '',
      purchaseDate = new Date().toISOString().slice(0, 10),
      productName = 'Baguigold',
      qtyRaw = '1',
      priceRaw = '1000',
      paymentRaw = 'paid',
      receiptRef = '',
    ] = cols;

    const quantity = Math.max(1, Number(qtyRaw) || 1);
    const unitPrice = Math.max(0, Number(priceRaw) || 0);
    const paymentStatus = paymentRaw.toLowerCase() === 'pending' ? 'pending' : 'paid';

    let error: string | undefined;
    if (!customerPhoneOrName) error = 'Missing customer identifier';
    else if (!referenceNumber) error = 'Missing reference number';
    else if (unitPrice <= 0) error = 'Unit price must be > 0';

    results.push({
      rowNumber: i + 1,
      customerPhoneOrName,
      referenceNumber,
      purchaseDate,
      productName: productName || 'Baguigold',
      quantity,
      unitPrice,
      paymentStatus,
      receiptRef,
      error,
    });
  }

  return results;
}

function getUnbiasedRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new Error('maxExclusive must be a positive integer.');
  }
  if (maxExclusive === 1) return 0;
  const webCrypto = globalThis.crypto;
  if (!webCrypto?.getRandomValues) {
    throw new Error('Cryptographic random generator is unavailable in this environment.');
  }
  const maxUint32 = 0xffffffff;
  const limit = maxUint32 - (maxUint32 % maxExclusive);
  const buf = new Uint32Array(1);
  while (true) {
    webCrypto.getRandomValues(buf);
    if (buf[0] < limit) {
      return buf[0] % maxExclusive;
    }
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback only if subtle crypto is absent in an insecure local test context
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= bytes[i] + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.repeat(4);
}

export async function executeFourWinnerDrawWebCrypto(
  participants: Array<{
    customerId: string;
    customerName: string;
    contactMasked?: string;
    standardEntries?: number;
    bonusEntries?: number;
    totalEntries: number;
  }>,
  prizes: string[],
  campaignId: string,
  drawId?: string
) {
  const resolvedDrawId =
    drawId ||
    `draw_${Date.now()}_${Array.from(globalThis.crypto.getRandomValues(new Uint8Array(3)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')}`;

  const uniqueMap = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      contactMasked: string;
      standardEntries: number;
      bonusEntries: number;
      totalEntries: number;
    }
  >();

  for (const p of participants) {
    const entries = Math.floor(Number(p.totalEntries));
    if (Number.isInteger(entries) && entries >= 1 && p.customerId && p.customerName && !uniqueMap.has(p.customerId)) {
      uniqueMap.set(p.customerId, {
        customerId: String(p.customerId),
        customerName: String(p.customerName),
        contactMasked: String(p.contactMasked || '****'),
        standardEntries: Math.max(0, Math.floor(Number(p.standardEntries) || 0)),
        bonusEntries: Math.max(0, Math.floor(Number(p.bonusEntries) || 0)),
        totalEntries: entries,
      });
    }
  }

  const deduplicatedPool = Array.from(uniqueMap.values());
  if (deduplicatedPool.length < 4) {
    throw new Error(
      `Draw blocked: At least 4 unique eligible customers are required, but only ${deduplicatedPool.length} found.`
    );
  }

  const totalEligibleEntries = deduplicatedPool.reduce((sum, p) => sum + p.totalEntries, 0);
  if (totalEligibleEntries < 4) {
    throw new Error('Draw blocked: Total eligible entries must be at least 4.');
  }

  const snapshots = deduplicatedPool.map((p) => ({
    snapshotId: `${resolvedDrawId}_${p.customerId}`,
    customerId: p.customerId,
    customerName: p.customerName,
    standardEntries: p.standardEntries,
    bonusEntries: p.bonusEntries,
    totalEntries: p.totalEntries,
    probabilityPct: Number(((p.totalEntries / totalEligibleEntries) * 100).toFixed(2)),
  }));

  const remainingPool = [...deduplicatedPool];
  const winners: Array<{
    winnerId: string;
    position: number;
    customerId: string;
    customerName: string;
    contactMasked: string;
    prize: string;
    entriesAtDraw: number;
    probabilityPct: number;
    selectionSeedHash: string;
  }> = [];

  for (let pos = 1; pos <= 4; pos++) {
    const remainingWeight = remainingPool.reduce((sum, item) => sum + item.totalEntries, 0);
    const ticket = getUnbiasedRandomInt(remainingWeight);
    let cumulative = 0;
    let chosenIndex = 0;
    for (let i = 0; i < remainingPool.length; i++) {
      cumulative += remainingPool[i].totalEntries;
      if (ticket < cumulative) {
        chosenIndex = i;
        break;
      }
    }

    const chosen = remainingPool.splice(chosenIndex, 1)[0];
    const nonceBytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const nonce = Array.from(nonceBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const selectionSeedHash = (
      await sha256Hex(
        `${resolvedDrawId}:${campaignId}:pos=${pos}:ticket=${ticket}/${remainingWeight}:${chosen.customerId}:${nonce}`
      )
    ).slice(0, 32);

    winners.push({
      winnerId: `${resolvedDrawId}_W${pos}`,
      position: pos,
      customerId: chosen.customerId,
      customerName: chosen.customerName,
      contactMasked: chosen.contactMasked,
      prize: String(prizes[pos - 1] || `Winner #${pos} Prize`).trim() || `Winner #${pos} Prize`,
      entriesAtDraw: chosen.totalEntries,
      probabilityPct: Number(((chosen.totalEntries / totalEligibleEntries) * 100).toFixed(2)),
      selectionSeedHash,
    });
  }

  const selectionProof = await sha256Hex(
    JSON.stringify({
      drawId: resolvedDrawId,
      campaignId,
      algorithmVersion: 'weighted-webcrypto-csprng-v1',
      totalEligibleCustomers: deduplicatedPool.length,
      totalEligibleEntries,
      winners: winners.map((w) => ({
        pos: w.position,
        id: w.customerId,
        hash: w.selectionSeedHash,
      })),
    })
  );

  return {
    drawId: resolvedDrawId,
    drawReference: `DRW-${resolvedDrawId.slice(-6).toUpperCase()}`,
    algorithmVersion: 'weighted-webcrypto-csprng-v1',
    totalEligibleCustomers: deduplicatedPool.length,
    totalEligibleEntries,
    selectionProof,
    snapshots,
    winners,
  };
}
