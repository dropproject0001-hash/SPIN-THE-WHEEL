export type UserRole = 'super_admin' | 'admin' | 'staff' | 'viewer';

export type NavSection =
  | 'dashboard'
  | 'customers'
  | 'purchases'
  | 'purchase_logs'
  | 'qualified_participants'
  | 'bonus_slots'
  | 'campaigns'
  | 'spin_wheel'
  | 'winners'
  | 'draw_history'
  | 'reports'
  | 'ai_assistant'
  | 'settings';

export type CustomerStatus = 'active' | 'suspended' | 'archived';

export type CampaignStatus =
  | 'draft'
  | 'active'
  | 'paused'
  | 'closed'
  | 'draw_pending'
  | 'draw_completed';

export type QualificationMode = 'single' | 'accumulated' | 'tiered';

export type PaymentStatus = 'pending' | 'paid' | 'refunded' | 'cancelled';

export type VerificationStatus = 'pending' | 'verified' | 'rejected';

export type BonusCategory =
  | 'promotional'
  | 'vip'
  | 'special_purchase'
  | 'event'
  | 'admin_adjustment';

export type BonusApprovalStatus = 'approved' | 'revoked';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  customerId: string;
  fullName: string;
  contactNumber: string;
  normalizedPhone: string;
  email: string;
  status: CustomerStatus;
  isDemo: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface TierRule {
  minAmount: number;
  entries: number;
}

export interface Campaign {
  campaignId: string;
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  status: CampaignStatus;
  qualificationMode: QualificationMode;
  pesoPerEntry: number;
  productFilter: string;
  tiers: TierRule[];
  prizes: string[]; // Always length 4: Winner #1..#4
  winnerCount: number; // Always 4
  bonusRuleNote: string;
  isDemo: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseItem {
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface Purchase {
  purchaseId: string;
  customerId: string;
  customerName: string;
  campaignId: string;
  referenceNumber: string;
  purchaseDate: string;
  items: PurchaseItem[];
  totalQuantity: number;
  totalAmount: number;
  baguigoldAmount: number;
  paymentStatus: PaymentStatus;
  verificationStatus: VerificationStatus;
  receiptRef: string;
  notes: string;
  registeredBy: string;
  registeredByName: string;
  verifiedBy: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BonusEntry {
  bonusId: string;
  customerId: string;
  customerName: string;
  campaignId: string;
  entries: number;
  category: BonusCategory;
  reason: string;
  referenceId: string;
  approvalStatus: BonusApprovalStatus;
  issuedBy: string;
  issuedByName: string;
  revokedBy: string;
  revokeReason: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EligibleEntry {
  entryId: string;
  campaignId: string;
  customerId: string;
  customerName: string;
  eligibleAmount: number;
  standardEntries: number;
  bonusEntries: number;
  totalEntries: number;
  calculationDetail: string;
  isDemo: boolean;
  lastCalculatedAt: string;
}

export interface DrawSession {
  drawId: string;
  drawReference: string;
  campaignId: string;
  campaignName: string;
  status: 'completed';
  algorithmVersion: string;
  totalEligibleCustomers: number;
  totalEligibleEntries: number;
  selectionProof: string;
  prizes: string[];
  executedBy: string;
  executedByName: string;
  isDemo: boolean;
  executedAt: string;
}

export interface DrawEntrySnapshot {
  snapshotId: string;
  drawId: string;
  campaignId: string;
  customerId: string;
  customerName: string;
  standardEntries: number;
  bonusEntries: number;
  totalEntries: number;
  probabilityPct: number;
  isDemo: boolean;
  createdAt: string;
}

export interface DrawWinner {
  winnerId: string;
  drawId: string;
  drawReference: string;
  campaignId: string;
  campaignName: string;
  position: number;
  customerId: string;
  customerName: string;
  contactMasked: string;
  prize: string;
  entriesAtDraw: number;
  probabilityPct: number;
  selectionSeedHash: string;
  isDemo: boolean;
  selectedAt: string;
}

export interface AuditLog {
  auditId: string;
  actionType: string;
  actorUid: string;
  actorName: string;
  recordId: string;
  recordType: string;
  summary: string;
  previousSummary: string;
  updatedSummary: string;
  reason: string;
  isDemo: boolean;
  createdAt: string;
}

export interface SystemSettings {
  settingId: string;
  defaultPesoPerEntry: number;
  defaultProductFilter: string;
  duplicateCheckMode: 'strict_phone_and_name' | 'phone_only';
  publicMaskNames: boolean;
  demoLoaded: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface DrawParticipantInput {
  customerId: string;
  customerName: string;
  contactMasked: string;
  standardEntries: number;
  bonusEntries: number;
  totalEntries: number;
}

export interface DrawExecutionResult {
  drawId: string;
  drawReference: string;
  algorithmVersion: string;
  totalEligibleCustomers: number;
  totalEligibleEntries: number;
  selectionProof: string;
  snapshots: Array<{
    snapshotId: string;
    customerId: string;
    customerName: string;
    standardEntries: number;
    bonusEntries: number;
    totalEntries: number;
    probabilityPct: number;
  }>;
  winners: Array<{
    winnerId: string;
    position: number;
    customerId: string;
    customerName: string;
    contactMasked: string;
    prize: string;
    entriesAtDraw: number;
    probabilityPct: number;
    selectionSeedHash: string;
  }>;
}
