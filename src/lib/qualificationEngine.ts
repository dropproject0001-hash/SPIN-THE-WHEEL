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

export function parsePurchaseCsv(csvText: string): ParsedCsvPurchaseRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const startIdx = lines[0].toLowerCase().includes('reference') ? 1 : 0;
  const results: ParsedCsvPurchaseRow[] = [];

  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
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
