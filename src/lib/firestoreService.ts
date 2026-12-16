import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType, tsToIso } from './firebase';
import {
  computeBaguigoldAmount,
  computeCustomerCampaignEligibility,
  DEFAULT_PESO_PER_ENTRY,
  DEFAULT_PRODUCT_FILTER,
  normalizePhone,
} from './qualificationEngine';
import type {
  AuditLog,
  BonusCategory,
  BonusEntry,
  Campaign,
  Customer,
  DrawEntrySnapshot,
  DrawExecutionResult,
  DrawSession,
  DrawWinner,
  EligibleEntry,
  PaymentStatus,
  Purchase,
  PurchaseItem,
  SystemSettings,
  UserProfile,
  UserRole,
  VerificationStatus,
} from '../types/rewards';

export const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'dropproject0001@gmail.com';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

function clampStr(value: string, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function appendAuditToBatch(
  batch: WriteBatch,
  params: {
    actionType: string;
    actorUid: string;
    actorName: string;
    recordId: string;
    recordType: string;
    summary: string;
    previousSummary?: string;
    updatedSummary?: string;
    reason?: string;
    isDemo?: boolean;
  }
) {
  const auditId = makeId('aud');
  batch.set(doc(db, 'audit_logs', auditId), {
    auditId,
    actionType: clampStr(params.actionType, 64),
    actorUid: clampStr(params.actorUid, 128),
    actorName: clampStr(params.actorName || 'System', 120),
    recordId: clampStr(params.recordId, 160),
    recordType: clampStr(params.recordType, 64),
    summary: clampStr(params.summary, 400),
    previousSummary: clampStr(params.previousSummary || '', 400),
    updatedSummary: clampStr(params.updatedSummary || '', 400),
    reason: clampStr(params.reason || '', 300),
    isDemo: Boolean(params.isDemo),
    createdAt: serverTimestamp(),
  });
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const d = snap.data();
      return {
        uid: d.uid,
        displayName: d.displayName,
        email: d.email,
        role: d.role,
        active: d.active,
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      };
    }

    const email = clampStr(user.email || 'unknown@user', 200);
    const isBootstrap = email.toLowerCase() === BOOTSTRAP_SUPER_ADMIN_EMAIL.toLowerCase();
    const role: UserRole = isBootstrap ? 'super_admin' : 'viewer';
    const displayName = clampStr(user.displayName || email.split('@')[0] || 'Operator', 120);

    await setDoc(ref, {
      uid: user.uid,
      displayName,
      email,
      role,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: user.uid,
      displayName,
      email,
      role,
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllTeamData(isSuperAdmin: boolean) {
  try {
    const [
      customersSnap,
      campaignsSnap,
      purchasesSnap,
      bonusesSnap,
      eligibleSnap,
      drawsSnap,
      snapshotsSnap,
      winnersSnap,
      auditsSnap,
      settingsSnap,
      usersSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'customers'), orderBy('createdAt', 'desc'), limit(300))),
      getDocs(query(collection(db, 'campaigns'), orderBy('createdAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'purchases'), orderBy('createdAt', 'desc'), limit(500))),
      getDocs(query(collection(db, 'bonus_entries'), orderBy('createdAt', 'desc'), limit(300))),
      getDocs(query(collection(db, 'eligible_entries'), limit(500))),
      getDocs(query(collection(db, 'draw_sessions'), orderBy('executedAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'draw_entry_snapshots'), limit(500))),
      getDocs(query(collection(db, 'draw_winners'), orderBy('selectedAt', 'desc'), limit(200))),
      getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(300))),
      getDoc(doc(db, 'system_settings', 'global')),
      isSuperAdmin
        ? getDocs(query(collection(db, 'users'), limit(100)))
        : Promise.resolve(null),
    ]);

    const customers: Customer[] = customersSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        customerId: d.customerId,
        fullName: d.fullName,
        contactNumber: d.contactNumber,
        normalizedPhone: d.normalizedPhone,
        email: d.email || '',
        status: d.status,
        isDemo: Boolean(d.isDemo),
        createdBy: d.createdBy,
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      };
    });

    const campaigns: Campaign[] = campaignsSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        campaignId: d.campaignId,
        name: d.name,
        description: d.description || '',
        startDate: d.startDate,
        endDate: d.endDate,
        status: d.status,
        qualificationMode: d.qualificationMode,
        pesoPerEntry: Number(d.pesoPerEntry) || DEFAULT_PESO_PER_ENTRY,
        productFilter: d.productFilter || DEFAULT_PRODUCT_FILTER,
        tiers: Array.isArray(d.tiers) ? d.tiers : [],
        prizes: Array.isArray(d.prizes) ? d.prizes : ['Grand Prize', '2nd Prize', '3rd Prize', '4th Prize'],
        winnerCount: 4,
        bonusRuleNote: d.bonusRuleNote || '',
        isDemo: Boolean(d.isDemo),
        createdBy: d.createdBy,
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      };
    });

    const purchases: Purchase[] = purchasesSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        purchaseId: d.purchaseId,
        customerId: d.customerId,
        customerName: d.customerName,
        campaignId: d.campaignId,
        referenceNumber: d.referenceNumber,
        purchaseDate: d.purchaseDate,
        items: Array.isArray(d.items) ? d.items : [],
        totalQuantity: Number(d.totalQuantity) || 1,
        totalAmount: Number(d.totalAmount) || 0,
        baguigoldAmount: Number(d.baguigoldAmount) || 0,
        paymentStatus: d.paymentStatus,
        verificationStatus: d.verificationStatus,
        receiptRef: d.receiptRef || '',
        notes: d.notes || '',
        registeredBy: d.registeredBy,
        registeredByName: d.registeredByName,
        verifiedBy: d.verifiedBy || '',
        isDemo: Boolean(d.isDemo),
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      };
    });

    const bonusEntries: BonusEntry[] = bonusesSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        bonusId: d.bonusId,
        customerId: d.customerId,
        customerName: d.customerName,
        campaignId: d.campaignId,
        entries: Number(d.entries) || 0,
        category: d.category,
        reason: d.reason,
        referenceId: d.referenceId,
        approvalStatus: d.approvalStatus,
        issuedBy: d.issuedBy,
        issuedByName: d.issuedByName,
        revokedBy: d.revokedBy || '',
        revokeReason: d.revokeReason || '',
        isDemo: Boolean(d.isDemo),
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      };
    });

    const eligibleEntries: EligibleEntry[] = eligibleSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        entryId: d.entryId,
        campaignId: d.campaignId,
        customerId: d.customerId,
        customerName: d.customerName,
        eligibleAmount: Number(d.eligibleAmount) || 0,
        standardEntries: Number(d.standardEntries) || 0,
        bonusEntries: Number(d.bonusEntries) || 0,
        totalEntries: Number(d.totalEntries) || 0,
        calculationDetail: d.calculationDetail || '',
        isDemo: Boolean(d.isDemo),
        lastCalculatedAt: tsToIso(d.lastCalculatedAt),
      };
    });

    const drawSessions: DrawSession[] = drawsSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        drawId: d.drawId,
        drawReference: d.drawReference,
        campaignId: d.campaignId,
        campaignName: d.campaignName,
        status: d.status,
        algorithmVersion: d.algorithmVersion,
        totalEligibleCustomers: Number(d.totalEligibleCustomers) || 0,
        totalEligibleEntries: Number(d.totalEligibleEntries) || 0,
        selectionProof: d.selectionProof,
        prizes: Array.isArray(d.prizes) ? d.prizes : [],
        executedBy: d.executedBy,
        executedByName: d.executedByName,
        isDemo: Boolean(d.isDemo),
        executedAt: tsToIso(d.executedAt),
      };
    });

    const drawSnapshots: DrawEntrySnapshot[] = snapshotsSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        snapshotId: d.snapshotId,
        drawId: d.drawId,
        campaignId: d.campaignId,
        customerId: d.customerId,
        customerName: d.customerName,
        standardEntries: Number(d.standardEntries) || 0,
        bonusEntries: Number(d.bonusEntries) || 0,
        totalEntries: Number(d.totalEntries) || 0,
        probabilityPct: Number(d.probabilityPct) || 0,
        isDemo: Boolean(d.isDemo),
        createdAt: tsToIso(d.createdAt),
      };
    });

    const drawWinners: DrawWinner[] = winnersSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        winnerId: d.winnerId,
        drawId: d.drawId,
        drawReference: d.drawReference,
        campaignId: d.campaignId,
        campaignName: d.campaignName,
        position: Number(d.position) || 1,
        customerId: d.customerId,
        customerName: d.customerName,
        contactMasked: d.contactMasked || '',
        prize: d.prize,
        entriesAtDraw: Number(d.entriesAtDraw) || 0,
        probabilityPct: Number(d.probabilityPct) || 0,
        selectionSeedHash: d.selectionSeedHash,
        isDemo: Boolean(d.isDemo),
        selectedAt: tsToIso(d.selectedAt),
      };
    });

    const auditLogs: AuditLog[] = auditsSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        auditId: d.auditId,
        actionType: d.actionType,
        actorUid: d.actorUid,
        actorName: d.actorName,
        recordId: d.recordId,
        recordType: d.recordType,
        summary: d.summary,
        previousSummary: d.previousSummary || '',
        updatedSummary: d.updatedSummary || '',
        reason: d.reason || '',
        isDemo: Boolean(d.isDemo),
        createdAt: tsToIso(d.createdAt),
      };
    });

    const defaultSettings: SystemSettings = {
      settingId: 'global',
      defaultPesoPerEntry: DEFAULT_PESO_PER_ENTRY,
      defaultProductFilter: DEFAULT_PRODUCT_FILTER,
      duplicateCheckMode: 'strict_phone_and_name',
      publicMaskNames: false,
      demoLoaded: false,
      updatedBy: '',
      updatedAt: new Date().toISOString(),
    };

    const settings: SystemSettings = settingsSnap.exists()
      ? {
          settingId: settingsSnap.data().settingId,
          defaultPesoPerEntry: Number(settingsSnap.data().defaultPesoPerEntry) || DEFAULT_PESO_PER_ENTRY,
          defaultProductFilter: settingsSnap.data().defaultProductFilter || DEFAULT_PRODUCT_FILTER,
          duplicateCheckMode: settingsSnap.data().duplicateCheckMode || 'strict_phone_and_name',
          publicMaskNames: Boolean(settingsSnap.data().publicMaskNames),
          demoLoaded: Boolean(settingsSnap.data().demoLoaded),
          updatedBy: settingsSnap.data().updatedBy || '',
          updatedAt: tsToIso(settingsSnap.data().updatedAt),
        }
      : defaultSettings;

    const users: UserProfile[] = usersSnap
      ? usersSnap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            uid: d.uid,
            displayName: d.displayName,
            email: d.email,
            role: d.role,
            active: d.active,
            createdAt: tsToIso(d.createdAt),
            updatedAt: tsToIso(d.updatedAt),
          };
        })
      : [];

    return {
      customers,
      campaigns,
      purchases,
      bonusEntries,
      eligibleEntries,
      drawSessions,
      drawSnapshots,
      drawWinners,
      auditLogs,
      settings,
      users,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'dashboard_sync');
  }
}

export async function createCustomerRecord(
  actor: UserProfile,
  input: { fullName: string; contactNumber: string; email: string }
): Promise<string> {
  const customerId = makeId('cust');
  const batch = writeBatch(db);
  const fullName = clampStr(input.fullName, 120);
  const contactNumber = clampStr(input.contactNumber, 40);
  const normalizedPhone = clampStr(normalizePhone(contactNumber), 40);
  const email = clampStr(input.email, 200);

  batch.set(doc(db, 'customers', customerId), {
    customerId,
    fullName,
    contactNumber,
    normalizedPhone,
    email,
    status: 'active',
    isDemo: false,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  appendAuditToBatch(batch, {
    actionType: 'CUSTOMER_REGISTERED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: customerId,
    recordType: 'customer',
    summary: `Registered customer ${fullName} (${contactNumber})`,
    updatedSummary: `Status: active · Phone: ${contactNumber}`,
    reason: 'New customer registration',
  });

  try {
    await batch.commit();
    return customerId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `customers/${customerId}`);
  }
}

export async function updateCustomerRecord(
  actor: UserProfile,
  existing: Customer,
  updates: { fullName: string; contactNumber: string; email: string; status: Customer['status']; reason: string }
) {
  const batch = writeBatch(db);
  const fullName = clampStr(updates.fullName, 120);
  const contactNumber = clampStr(updates.contactNumber, 40);
  const normalizedPhone = clampStr(normalizePhone(contactNumber), 40);
  const email = clampStr(updates.email, 200);

  batch.update(doc(db, 'customers', existing.customerId), {
    fullName,
    contactNumber,
    normalizedPhone,
    email,
    status: updates.status,
    updatedAt: serverTimestamp(),
  });

  appendAuditToBatch(batch, {
    actionType: 'CUSTOMER_UPDATED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: existing.customerId,
    recordType: 'customer',
    summary: `Updated customer ${fullName}`,
    previousSummary: `${existing.fullName} · ${existing.contactNumber} · ${existing.status}`,
    updatedSummary: `${fullName} · ${contactNumber} · ${updates.status}`,
    reason: updates.reason || 'Customer profile update',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `customers/${existing.customerId}`);
  }
}

export async function createCampaignRecord(
  actor: UserProfile,
  input: Omit<Campaign, 'campaignId' | 'createdBy' | 'createdAt' | 'updatedAt' | 'isDemo' | 'winnerCount'>
): Promise<string> {
  const campaignId = makeId('cmp');
  const batch = writeBatch(db);

  const prizes = [0, 1, 2, 3].map((i) => clampStr(input.prizes[i] || `Winner #${i + 1} Prize`, 160));
  batch.set(doc(db, 'campaigns', campaignId), {
    campaignId,
    name: clampStr(input.name, 140),
    description: clampStr(input.description, 600),
    startDate: clampStr(input.startDate, 40),
    endDate: clampStr(input.endDate, 40),
    status: input.status,
    qualificationMode: input.qualificationMode,
    pesoPerEntry: Math.max(1, Number(input.pesoPerEntry) || DEFAULT_PESO_PER_ENTRY),
    productFilter: clampStr(input.productFilter || DEFAULT_PRODUCT_FILTER, 80),
    tiers: input.tiers.slice(0, 20),
    prizes,
    winnerCount: 4,
    bonusRuleNote: clampStr(input.bonusRuleNote, 300),
    isDemo: false,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  appendAuditToBatch(batch, {
    actionType: 'CAMPAIGN_CREATED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: campaignId,
    recordType: 'campaign',
    summary: `Created campaign "${input.name}" (${input.qualificationMode}, ₱${input.pesoPerEntry}/entry)`,
    updatedSummary: `Status: ${input.status} · Product: ${input.productFilter}`,
    reason: 'Campaign initialization',
  });

  try {
    await batch.commit();
    return campaignId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `campaigns/${campaignId}`);
  }
}

export async function updateCampaignRecord(
  actor: UserProfile,
  existing: Campaign,
  updates: Partial<Omit<Campaign, 'campaignId' | 'createdBy' | 'createdAt' | 'updatedAt' | 'isDemo' | 'winnerCount'>>,
  reason: string
) {
  const batch = writeBatch(db);
  const nextPrizes = (updates.prizes || existing.prizes).slice(0, 4);
  while (nextPrizes.length < 4) nextPrizes.push(`Winner #${nextPrizes.length + 1} Prize`);

  const nextStatus = updates.status || existing.status;
  const nextPeso = Math.max(1, Number(updates.pesoPerEntry ?? existing.pesoPerEntry) || DEFAULT_PESO_PER_ENTRY);

  batch.update(doc(db, 'campaigns', existing.campaignId), {
    name: clampStr(updates.name ?? existing.name, 140),
    description: clampStr(updates.description ?? existing.description, 600),
    startDate: clampStr(updates.startDate ?? existing.startDate, 40),
    endDate: clampStr(updates.endDate ?? existing.endDate, 40),
    status: nextStatus,
    qualificationMode: updates.qualificationMode ?? existing.qualificationMode,
    pesoPerEntry: nextPeso,
    productFilter: clampStr(updates.productFilter ?? existing.productFilter, 80),
    tiers: (updates.tiers ?? existing.tiers).slice(0, 20),
    prizes: nextPrizes.map((p) => clampStr(p, 160)),
    winnerCount: 4,
    bonusRuleNote: clampStr(updates.bonusRuleNote ?? existing.bonusRuleNote, 300),
    updatedAt: serverTimestamp(),
  });

  appendAuditToBatch(batch, {
    actionType: 'CAMPAIGN_UPDATED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: existing.campaignId,
    recordType: 'campaign',
    summary: `Updated campaign "${updates.name ?? existing.name}"`,
    previousSummary: `Status: ${existing.status} · Mode: ${existing.qualificationMode} · ₱${existing.pesoPerEntry}`,
    updatedSummary: `Status: ${nextStatus} · Mode: ${updates.qualificationMode ?? existing.qualificationMode} · ₱${nextPeso}`,
    reason: reason || 'Campaign configuration update',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `campaigns/${existing.campaignId}`);
  }
}

export async function createPurchaseAndRecalculate(
  actor: UserProfile,
  params: {
    customer: Customer;
    campaign: Campaign;
    referenceNumber: string;
    purchaseDate: string;
    items: PurchaseItem[];
    paymentStatus: PaymentStatus;
    verificationStatus: VerificationStatus;
    receiptRef: string;
    notes: string;
  },
  allPurchases: Purchase[],
  allBonuses: BonusEntry[]
): Promise<string> {
  const purchaseId = makeId('pur');
  const batch = writeBatch(db);
  const canAutoVerify = actor.role === 'super_admin' || actor.role === 'admin';
  const finalVerification: VerificationStatus = canAutoVerify ? params.verificationStatus : 'pending';

  const cleanItems = params.items.slice(0, 30).map((it) => ({
    name: clampStr(it.name, 100),
    quantity: Math.max(1, Number(it.quantity) || 1),
    unitPrice: Math.max(0, Number(it.unitPrice) || 0),
    subtotal: Math.max(0, Number(it.subtotal) || Number(it.quantity) * Number(it.unitPrice) || 0),
  }));
  const totalQuantity = cleanItems.reduce((s, it) => s + it.quantity, 0);
  const totalAmount = cleanItems.reduce((s, it) => s + it.subtotal, 0);
  const baguigoldAmount = computeBaguigoldAmount(cleanItems, params.campaign.productFilter);

  const isDemoRecord = Boolean(params.campaign.isDemo || params.customer.isDemo);
  const newPurchase: Purchase = {
    purchaseId,
    customerId: params.customer.customerId,
    customerName: params.customer.fullName,
    campaignId: params.campaign.campaignId,
    referenceNumber: clampStr(params.referenceNumber, 100),
    purchaseDate: clampStr(params.purchaseDate, 40),
    items: cleanItems,
    totalQuantity,
    totalAmount,
    baguigoldAmount,
    paymentStatus: params.paymentStatus,
    verificationStatus: finalVerification,
    receiptRef: clampStr(params.receiptRef, 240),
    notes: clampStr(params.notes, 400),
    registeredBy: actor.uid,
    registeredByName: actor.displayName,
    verifiedBy: finalVerification === 'verified' ? actor.uid : '',
    isDemo: isDemoRecord,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  batch.set(doc(db, 'purchases', purchaseId), {
    ...newPurchase,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (canAutoVerify) {
    const computed = computeCustomerCampaignEligibility(
      params.customer,
      params.campaign,
      [newPurchase, ...allPurchases],
      allBonuses
    );
    batch.set(doc(db, 'eligible_entries', computed.entryId), {
      ...computed,
      lastCalculatedAt: serverTimestamp(),
    });
  }

  appendAuditToBatch(batch, {
    actionType: 'PURCHASE_REGISTERED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: purchaseId,
    recordType: 'purchase',
    summary: `Registered purchase ${newPurchase.referenceNumber} for ${params.customer.fullName} (₱${totalAmount.toLocaleString()}, Baguigold ₱${baguigoldAmount.toLocaleString()})`,
    updatedSummary: `Payment: ${params.paymentStatus} · Verification: ${finalVerification}`,
    reason: 'Purchase entry encoded',
    isDemo: isDemoRecord,
  });

  try {
    await batch.commit();
    return purchaseId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `purchases/${purchaseId}`);
  }
}

export async function updatePurchaseAndRecalculate(
  actor: UserProfile,
  existing: Purchase,
  updates: {
    referenceNumber: string;
    purchaseDate: string;
    items: PurchaseItem[];
    paymentStatus: PaymentStatus;
    verificationStatus: VerificationStatus;
    receiptRef: string;
    notes: string;
    reason: string;
  },
  customer: Customer,
  campaign: Campaign,
  allPurchases: Purchase[],
  allBonuses: BonusEntry[]
) {
  const batch = writeBatch(db);
  const isAdmin = actor.role === 'super_admin' || actor.role === 'admin';
  const cleanItems = updates.items.slice(0, 30).map((it) => ({
    name: clampStr(it.name, 100),
    quantity: Math.max(1, Number(it.quantity) || 1),
    unitPrice: Math.max(0, Number(it.unitPrice) || 0),
    subtotal: Math.max(0, Number(it.subtotal) || Number(it.quantity) * Number(it.unitPrice) || 0),
  }));
  const totalQuantity = cleanItems.reduce((s, it) => s + it.quantity, 0);
  const totalAmount = cleanItems.reduce((s, it) => s + it.subtotal, 0);
  const baguigoldAmount = computeBaguigoldAmount(cleanItems, campaign.productFilter);

  const nextVerification = isAdmin ? updates.verificationStatus : existing.verificationStatus;
  const nextVerifiedBy = isAdmin && nextVerification !== 'pending' ? actor.uid : existing.verifiedBy;

  const updatedPurchase: Purchase = {
    ...existing,
    referenceNumber: clampStr(updates.referenceNumber, 100),
    purchaseDate: clampStr(updates.purchaseDate, 40),
    items: cleanItems,
    totalQuantity,
    totalAmount,
    baguigoldAmount,
    paymentStatus: updates.paymentStatus,
    verificationStatus: nextVerification,
    receiptRef: clampStr(updates.receiptRef, 240),
    notes: clampStr(updates.notes, 400),
    verifiedBy: nextVerifiedBy,
  };

  if (isAdmin) {
    batch.update(doc(db, 'purchases', existing.purchaseId), {
      customerId: updatedPurchase.customerId,
      customerName: updatedPurchase.customerName,
      campaignId: updatedPurchase.campaignId,
      referenceNumber: updatedPurchase.referenceNumber,
      purchaseDate: updatedPurchase.purchaseDate,
      items: updatedPurchase.items,
      totalQuantity: updatedPurchase.totalQuantity,
      totalAmount: updatedPurchase.totalAmount,
      baguigoldAmount: updatedPurchase.baguigoldAmount,
      paymentStatus: updatedPurchase.paymentStatus,
      verificationStatus: updatedPurchase.verificationStatus,
      receiptRef: updatedPurchase.receiptRef,
      notes: updatedPurchase.notes,
      verifiedBy: updatedPurchase.verifiedBy,
      updatedAt: serverTimestamp(),
    });

    const nextPurchases = allPurchases.map((p) =>
      p.purchaseId === existing.purchaseId ? updatedPurchase : p
    );
    const computed = computeCustomerCampaignEligibility(customer, campaign, nextPurchases, allBonuses);
    batch.set(doc(db, 'eligible_entries', computed.entryId), {
      ...computed,
      lastCalculatedAt: serverTimestamp(),
    });
  } else {
    batch.update(doc(db, 'purchases', existing.purchaseId), {
      referenceNumber: updatedPurchase.referenceNumber,
      purchaseDate: updatedPurchase.purchaseDate,
      items: updatedPurchase.items,
      totalQuantity: updatedPurchase.totalQuantity,
      totalAmount: updatedPurchase.totalAmount,
      baguigoldAmount: updatedPurchase.baguigoldAmount,
      paymentStatus: updatedPurchase.paymentStatus === 'paid' ? 'paid' : 'pending',
      receiptRef: updatedPurchase.receiptRef,
      notes: updatedPurchase.notes,
      updatedAt: serverTimestamp(),
    });
  }

  appendAuditToBatch(batch, {
    actionType:
      updates.paymentStatus === 'refunded'
        ? 'PURCHASE_REFUNDED'
        : updates.paymentStatus === 'cancelled'
          ? 'PURCHASE_CANCELLED'
          : updates.verificationStatus !== existing.verificationStatus
            ? `PURCHASE_${updates.verificationStatus.toUpperCase()}`
            : 'PURCHASE_EDITED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: existing.purchaseId,
    recordType: 'purchase',
    summary: `Updated purchase ${updatedPurchase.referenceNumber} (${customer.fullName})`,
    previousSummary: `₱${existing.baguigoldAmount.toLocaleString()} · ${existing.paymentStatus}/${existing.verificationStatus}`,
    updatedSummary: `₱${baguigoldAmount.toLocaleString()} · ${updates.paymentStatus}/${nextVerification}`,
    reason: updates.reason || 'Purchase modification',
    isDemo: existing.isDemo,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `purchases/${existing.purchaseId}`);
  }
}

export async function issueBonusSlotAndRecalculate(
  actor: UserProfile,
  params: {
    customer: Customer;
    campaign: Campaign;
    entries: number;
    category: BonusCategory;
    reason: string;
    referenceId: string;
  },
  allPurchases: Purchase[],
  allBonuses: BonusEntry[]
): Promise<string> {
  const bonusId = makeId('bon');
  const batch = writeBatch(db);
  const isDemoRecord = Boolean(params.campaign.isDemo || params.customer.isDemo);
  const newBonus: BonusEntry = {
    bonusId,
    customerId: params.customer.customerId,
    customerName: params.customer.fullName,
    campaignId: params.campaign.campaignId,
    entries: Math.max(1, Math.floor(params.entries)),
    category: params.category,
    reason: clampStr(params.reason, 300),
    referenceId: clampStr(params.referenceId, 100),
    approvalStatus: 'approved',
    issuedBy: actor.uid,
    issuedByName: actor.displayName,
    revokedBy: '',
    revokeReason: '',
    isDemo: isDemoRecord,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  batch.set(doc(db, 'bonus_entries', bonusId), {
    ...newBonus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const computed = computeCustomerCampaignEligibility(
    params.customer,
    params.campaign,
    allPurchases,
    [newBonus, ...allBonuses]
  );
  batch.set(doc(db, 'eligible_entries', computed.entryId), {
    ...computed,
    lastCalculatedAt: serverTimestamp(),
  });

  appendAuditToBatch(batch, {
    actionType: 'BONUS_ISSUED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: bonusId,
    recordType: 'bonus_entry',
    summary: `Issued +${newBonus.entries} bonus entries to ${params.customer.fullName} for ${params.campaign.name}`,
    updatedSummary: `Category: ${params.category} · Ref: ${params.referenceId}`,
    reason: params.reason,
    isDemo: isDemoRecord,
  });

  try {
    await batch.commit();
    return bonusId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `bonus_entries/${bonusId}`);
  }
}

export async function revokeBonusSlotAndRecalculate(
  actor: UserProfile,
  existing: BonusEntry,
  revokeReason: string,
  customer: Customer,
  campaign: Campaign,
  allPurchases: Purchase[],
  allBonuses: BonusEntry[]
) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'bonus_entries', existing.bonusId), {
    approvalStatus: 'revoked',
    revokedBy: actor.uid,
    revokeReason: clampStr(revokeReason, 300),
    updatedAt: serverTimestamp(),
  });

  const nextBonuses = allBonuses.map((b) =>
    b.bonusId === existing.bonusId ? { ...b, approvalStatus: 'revoked' as const } : b
  );
  const computed = computeCustomerCampaignEligibility(customer, campaign, allPurchases, nextBonuses);
  batch.set(doc(db, 'eligible_entries', computed.entryId), {
    ...computed,
    lastCalculatedAt: serverTimestamp(),
  });

  appendAuditToBatch(batch, {
    actionType: 'BONUS_REVOKED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: existing.bonusId,
    recordType: 'bonus_entry',
    summary: `Revoked ${existing.entries} bonus entries from ${existing.customerName}`,
    previousSummary: `Status: approved · +${existing.entries} entries`,
    updatedSummary: `Status: revoked · +0 entries`,
    reason: revokeReason,
    isDemo: existing.isDemo,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bonus_entries/${existing.bonusId}`);
  }
}

export async function commitServerDrawResult(
  actor: UserProfile,
  campaign: Campaign,
  result: DrawExecutionResult
) {
  const mainBatch = writeBatch(db);

  const normalizedPrizes = [0, 1, 2, 3].map((i) =>
    clampStr(campaign.prizes[i] || `Winner #${i + 1} Prize`, 160)
  );

  mainBatch.set(doc(db, 'draw_sessions', result.drawId), {
    drawId: result.drawId,
    drawReference: clampStr(result.drawReference, 80),
    campaignId: campaign.campaignId,
    campaignName: clampStr(campaign.name, 140),
    status: 'completed',
    algorithmVersion: clampStr(result.algorithmVersion, 80),
    totalEligibleCustomers: result.totalEligibleCustomers,
    totalEligibleEntries: result.totalEligibleEntries,
    selectionProof: clampStr(result.selectionProof, 200),
    prizes: normalizedPrizes,
    executedBy: actor.uid,
    executedByName: clampStr(actor.displayName, 120),
    isDemo: campaign.isDemo,
    executedAt: serverTimestamp(),
  });

  for (const w of result.winners) {
    mainBatch.set(doc(db, 'draw_winners', w.winnerId), {
      winnerId: w.winnerId,
      drawId: result.drawId,
      drawReference: clampStr(result.drawReference, 80),
      campaignId: campaign.campaignId,
      campaignName: clampStr(campaign.name, 140),
      position: w.position,
      customerId: w.customerId,
      customerName: clampStr(w.customerName, 120),
      contactMasked: clampStr(w.contactMasked, 40),
      prize: clampStr(w.prize || normalizedPrizes[w.position - 1] || `Winner #${w.position} Prize`, 160),
      entriesAtDraw: w.entriesAtDraw,
      probabilityPct: w.probabilityPct,
      selectionSeedHash: clampStr(w.selectionSeedHash, 128),
      isDemo: campaign.isDemo,
      selectedAt: serverTimestamp(),
    });
  }

  mainBatch.update(doc(db, 'campaigns', campaign.campaignId), {
    status: 'draw_completed',
    updatedAt: serverTimestamp(),
  });

  appendAuditToBatch(mainBatch, {
    actionType: 'DRAW_COMPLETED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: result.drawId,
    recordType: 'draw_session',
    summary: `Completed 4-winner draw ${result.drawReference} for "${campaign.name}" (${result.totalEligibleCustomers} participants, ${result.totalEligibleEntries} entries)`,
    updatedSummary: `Winners: ${result.winners.map((w) => `#${w.position} ${w.customerName}`).join(', ')}`,
    reason: `Algorithm: ${result.algorithmVersion}`,
    isDemo: campaign.isDemo,
  });

  try {
    await mainBatch.commit();

    // Commit frozen snapshots in chunks of 15 to stay under Firestore's 20 existsAfter/batch limit
    for (let i = 0; i < result.snapshots.length; i += 15) {
      const chunk = result.snapshots.slice(i, i + 15);
      const snapBatch = writeBatch(db);
      for (const snap of chunk) {
        snapBatch.set(doc(db, 'draw_entry_snapshots', snap.snapshotId), {
          snapshotId: snap.snapshotId,
          drawId: result.drawId,
          campaignId: campaign.campaignId,
          customerId: snap.customerId,
          customerName: snap.customerName,
          standardEntries: snap.standardEntries,
          bonusEntries: snap.bonusEntries,
          totalEntries: snap.totalEntries,
          probabilityPct: snap.probabilityPct,
          isDemo: campaign.isDemo,
          createdAt: serverTimestamp(),
        });
      }
      await snapBatch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `draw_sessions/${result.drawId}`);
  }
}

export async function saveSystemSettings(actor: UserProfile, settings: Omit<SystemSettings, 'updatedBy' | 'updatedAt'>) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'system_settings', 'global'), {
    ...settings,
    settingId: 'global',
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });

  appendAuditToBatch(batch, {
    actionType: 'SETTINGS_UPDATED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: 'global',
    recordType: 'system_settings',
    summary: `Updated system settings (₱${settings.defaultPesoPerEntry}/entry · ${settings.defaultProductFilter})`,
    updatedSummary: `Duplicate check: ${settings.duplicateCheckMode} · Public mask: ${settings.publicMaskNames}`,
    reason: 'System configuration update',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'system_settings/global');
  }
}

export async function updateOperatorRole(
  actor: UserProfile,
  targetUser: UserProfile,
  role: UserRole,
  active: boolean
) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    role,
    active,
    updatedAt: serverTimestamp(),
  });
  appendAuditToBatch(batch, {
    actionType: 'USER_ROLE_UPDATED',
    actorUid: actor.uid,
    actorName: actor.displayName,
    recordId: targetUser.uid,
    recordType: 'user',
    summary: `Updated operator ${targetUser.email} role to ${role} (${active ? 'active' : 'disabled'})`,
    previousSummary: `Role: ${targetUser.role} · Active: ${targetUser.active}`,
    updatedSummary: `Role: ${role} · Active: ${active}`,
    reason: 'RBAC administration',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

async function deleteExistingDemoDocs() {
  const collectionsToClean = [
    'draw_winners',
    'draw_entry_snapshots',
    'draw_sessions',
    'eligible_entries',
    'bonus_entries',
    'purchases',
    'customers',
    'campaigns',
    'audit_logs',
  ];

  const refsToDelete = [];
  for (const colName of collectionsToClean) {
    const snap = await getDocs(query(collection(db, colName), where('isDemo', '==', true), limit(400)));
    for (const d of snap.docs) {
      refsToDelete.push(d.ref);
    }
  }

  for (let i = 0; i < refsToDelete.length; i += 400) {
    const chunk = refsToDelete.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const ref of chunk) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

export async function loadDemoDataset(actor: UserProfile, existingSettings: SystemSettings) {
  const campaignId = 'cmp_demo_baguigold_2026';
  const today = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  const demoCampaign: Campaign = {
    campaignId,
    name: 'Buong N.E. Baguigold Grand Raffle (Demo)',
    description: 'Demonstration campaign: Every ₱1,000 worth of verified Baguigold purchase earns 1 spin entry. Selects 4 unique winners.',
    startDate: start,
    endDate: end,
    status: 'active',
    qualificationMode: 'accumulated',
    pesoPerEntry: 1000,
    productFilter: 'Baguigold',
    tiers: [
      { minAmount: 1000, entries: 1 },
      { minAmount: 2000, entries: 2 },
      { minAmount: 5000, entries: 6 },
    ],
    prizes: [
      '₱25,000 Cash + Gold Reserve Pack',
      '₱10,000 Cash + Baguigold Collector Box',
      '₱5,000 Cash + Trusted Plug Merch Bundle',
      '₱2,500 Cash + VIP Voucher',
    ],
    winnerCount: 4,
    bonusRuleNote: 'VIP & Early-Bird bonus slots authorized by Admin',
    isDemo: true,
    createdBy: actor.uid,
    createdAt: today,
    updatedAt: today,
  };

  const demoCustomersData = [
    { id: 'cust_demo_01', name: 'Marco Villanueva', phone: '0917-555-0101', email: 'marco.v@example.com', amount: 5000, ref: 'BG-DEMO-1001', pay: 'paid', ver: 'verified', bonus: 2 },
    { id: 'cust_demo_02', name: 'Clarissa Mendoza', phone: '0918-555-0102', email: 'clarissa.m@example.com', amount: 3000, ref: 'BG-DEMO-1002', pay: 'paid', ver: 'verified', bonus: 1 },
    { id: 'cust_demo_03', name: 'Rafael Santos', phone: '0919-555-0103', email: '', amount: 2000, ref: 'BG-DEMO-1003', pay: 'paid', ver: 'verified', bonus: 0 },
    { id: 'cust_demo_04', name: 'Bianca Reyes', phone: '0920-555-0104', email: 'bianca.r@example.com', amount: 1000, ref: 'BG-DEMO-1004', pay: 'paid', ver: 'verified', bonus: 1 },
    { id: 'cust_demo_05', name: 'Dante Pascual', phone: '0921-555-0105', email: '', amount: 4000, ref: 'BG-DEMO-1005', pay: 'paid', ver: 'verified', bonus: 0 },
    { id: 'cust_demo_06', name: 'Elena Bautista', phone: '0922-555-0106', email: '', amount: 2000, ref: 'BG-DEMO-1006', pay: 'paid', ver: 'pending', bonus: 0 },
  ];

  try {
    // Ensure clean slate if demo docs were partially or previously seeded
    await deleteExistingDemoDocs();

    // Batch 1: Campaign + 6 Customers (0 existsAfter calls)
    const batch1 = writeBatch(db);
    batch1.set(doc(db, 'campaigns', campaignId), {
      ...demoCampaign,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const customerRecords: Customer[] = [];
    for (const c of demoCustomersData) {
      const custObj: Customer = {
        customerId: c.id,
        fullName: c.name,
        contactNumber: c.phone,
        normalizedPhone: normalizePhone(c.phone),
        email: c.email,
        status: 'active',
        isDemo: true,
        createdBy: actor.uid,
        createdAt: today,
        updatedAt: today,
      };
      customerRecords.push(custObj);
      batch1.set(doc(db, 'customers', c.id), {
        ...custObj,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch1.commit();

    // Batch 2: 6 Purchases (12 existsAfter calls <= 20 limit)
    const batch2 = writeBatch(db);
    const purchaseRecords: Purchase[] = [];
    for (const c of demoCustomersData) {
      const purId = `pur_${c.id}`;
      const qty = Math.max(1, Math.floor(c.amount / 1000));
      const purchaseObj: Purchase = {
        purchaseId: purId,
        customerId: c.id,
        customerName: c.name,
        campaignId,
        referenceNumber: c.ref,
        purchaseDate: today,
        items: [{ name: 'Baguigold Pack', quantity: qty, unitPrice: 1000, subtotal: c.amount }],
        totalQuantity: qty,
        totalAmount: c.amount,
        baguigoldAmount: c.amount,
        paymentStatus: c.pay as PaymentStatus,
        verificationStatus: c.ver as VerificationStatus,
        receiptRef: `RCPT-${c.ref}`,
        notes: 'Demo Baguigold transaction',
        registeredBy: actor.uid,
        registeredByName: actor.displayName,
        verifiedBy: c.ver === 'verified' ? actor.uid : '',
        isDemo: true,
        createdAt: today,
        updatedAt: today,
      };
      purchaseRecords.push(purchaseObj);
      batch2.set(doc(db, 'purchases', purId), {
        ...purchaseObj,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch2.commit();

    // Batch 3: Bonus entries (6 existsAfter calls <= 20 limit)
    const batch3 = writeBatch(db);
    const bonusRecords: BonusEntry[] = [];
    for (const c of demoCustomersData) {
      if (c.bonus > 0) {
        const bonId = `bon_${c.id}`;
        const bonusObj: BonusEntry = {
          bonusId: bonId,
          customerId: c.id,
          customerName: c.name,
          campaignId,
          entries: c.bonus,
          category: 'vip',
          reason: 'Demo VIP Loyalty Bonus',
          referenceId: `BON-${c.ref}`,
          approvalStatus: 'approved',
          issuedBy: actor.uid,
          issuedByName: actor.displayName,
          revokedBy: '',
          revokeReason: '',
          isDemo: true,
          createdAt: today,
          updatedAt: today,
        };
        bonusRecords.push(bonusObj);
        batch3.set(doc(db, 'bonus_entries', bonId), {
          ...bonusObj,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch3.commit();

    // Batch 4: 6 Eligible entries (12 existsAfter calls) + settings + audit log
    const batch4 = writeBatch(db);
    for (const custObj of customerRecords) {
      const custPurchases = purchaseRecords.filter((p) => p.customerId === custObj.customerId);
      const custBonuses = bonusRecords.filter((b) => b.customerId === custObj.customerId);
      const elig = computeCustomerCampaignEligibility(custObj, demoCampaign, custPurchases, custBonuses);
      batch4.set(doc(db, 'eligible_entries', elig.entryId), {
        ...elig,
        lastCalculatedAt: serverTimestamp(),
      });
    }

    batch4.set(doc(db, 'system_settings', 'global'), {
      ...existingSettings,
      settingId: 'global',
      demoLoaded: true,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    appendAuditToBatch(batch4, {
      actionType: 'DEMO_DATA_LOADED',
      actorUid: actor.uid,
      actorName: actor.displayName,
      recordId: campaignId,
      recordType: 'system_settings',
      summary: 'Loaded isolated Demo Dataset (6 customers, 6 Baguigold purchases, 1 demo campaign)',
      reason: 'Administrator enabled Demo Data toggle',
      isDemo: true,
    });

    await batch4.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'demo_seed');
  }
}

export async function clearDemoDataset(actor: UserProfile, existingSettings: SystemSettings) {
  try {
    await deleteExistingDemoDocs();

    const batch = writeBatch(db);
    batch.set(doc(db, 'system_settings', 'global'), {
      ...existingSettings,
      settingId: 'global',
      demoLoaded: false,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    appendAuditToBatch(batch, {
      actionType: 'DEMO_DATA_CLEARED',
      actorUid: actor.uid,
      actorName: actor.displayName,
      recordId: 'global',
      recordType: 'system_settings',
      summary: 'Cleared all isolated Demo Data records while preserving production records',
      reason: 'Administrator disabled Demo Data toggle',
      isDemo: false,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'demo_clear');
  }
}
