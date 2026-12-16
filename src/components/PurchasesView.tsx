import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  createPurchaseAndRecalculate,
  updatePurchaseAndRecalculate,
} from '../lib/firestoreService';
import { downloadCsv, downloadPdfReport } from '../lib/exportUtils';
import {
  computeBaguigoldAmount,
  formatPeso,
  isDuplicateReference,
  normalizePhone,
  parsePurchaseCsv,
  type ParsedCsvPurchaseRow,
} from '../lib/qualificationEngine';
import type {
  AuditLog,
  BonusEntry,
  Campaign,
  Customer,
  PaymentStatus,
  Purchase,
  PurchaseItem,
  UserProfile,
  VerificationStatus,
} from '../types/rewards';

interface PurchasesViewProps {
  mode: 'register' | 'logs';
  actor: UserProfile;
  customers: Customer[];
  campaigns: Campaign[];
  purchases: Purchase[];
  bonusEntries: BonusEntry[];
  auditLogs: AuditLog[];
  activeCampaignId: string;
  onChanged: () => Promise<void>;
}

export function PurchasesView({
  mode,
  actor,
  customers,
  campaigns,
  purchases,
  bonusEntries,
  auditLogs,
  activeCampaignId,
  onChanged,
}: PurchasesViewProps) {
  const canEncode = actor.role === 'super_admin' || actor.role === 'admin' || actor.role === 'staff';
  const isAdmin = actor.role === 'super_admin' || actor.role === 'admin';

  // Form state
  const [customerId, setCustomerId] = useState('');
  const [campaignId, setCampaignId] = useState(activeCampaignId || campaigns[0]?.campaignId || '');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [items, setItems] = useState<PurchaseItem[]>([
    { name: 'Baguigold', quantity: 1, unitPrice: 1000, subtotal: 1000 },
  ]);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('paid');
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>(
    isAdmin ? 'verified' : 'pending'
  );
  const [receiptRef, setReceiptRef] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // CSV Import state
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvCampaignId, setCsvCampaignId] = useState(activeCampaignId || campaigns[0]?.campaignId || '');
  const [parsedRows, setParsedRows] = useState<ParsedCsvPurchaseRow[]>([]);

  // Logs filter/sort/pagination state
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | VerificationStatus | 'refunded' | 'cancelled'>('all');
  const [sortBy, setSortBy] = useState<'date_desc' | 'amount_desc' | 'amount_asc'>('date_desc');
  const [page, setPage] = useState(1);
  const pageSize = 12;

  // Edit / Verify / Audit modal
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [editPayment, setEditPayment] = useState<PaymentStatus>('paid');
  const [editVerify, setEditVerify] = useState<VerificationStatus>('pending');
  const [editAmount, setEditAmount] = useState(1000);
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [inspectingPurchase, setInspectingPurchase] = useState<Purchase | null>(null);

  useEffect(() => {
    if (!campaignId || !campaigns.some((c) => c.campaignId === campaignId)) {
      setCampaignId(activeCampaignId || campaigns[0]?.campaignId || '');
    }
    if (!csvCampaignId || !campaigns.some((c) => c.campaignId === csvCampaignId)) {
      setCsvCampaignId(activeCampaignId || campaigns[0]?.campaignId || '');
    }
  }, [activeCampaignId, campaigns, campaignId, csvCampaignId]);

  const selectedCampaign = useMemo(
    () => campaigns.find((c) => c.campaignId === (campaignId || activeCampaignId)) || campaigns[0],
    [campaigns, campaignId, activeCampaignId]
  );

  const dupRefMatch = useMemo(
    () => isDuplicateReference(purchases, referenceNumber),
    [purchases, referenceNumber]
  );

  const formTotals = useMemo(() => {
    const totalAmount = items.reduce((s, it) => s + (Number(it.subtotal) || 0), 0);
    const baguigoldAmount = computeBaguigoldAmount(
      items,
      selectedCampaign?.productFilter || 'Baguigold'
    );
    const estEntries = Math.floor(
      baguigoldAmount / Math.max(1, selectedCampaign?.pesoPerEntry || 1000)
    );
    return { totalAmount, baguigoldAmount, estEntries };
  }, [items, selectedCampaign]);

  const handleItemChange = (idx: number, patch: Partial<PurchaseItem>) => {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        next.subtotal = Math.max(0, Number(next.quantity) || 0) * Math.max(0, Number(next.unitPrice) || 0);
        return next;
      })
    );
  };

  const handleRegisterPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const customer = customers.find((c) => c.customerId === customerId);
    if (!customer) {
      setFeedback({ type: 'err', text: 'Please select a registered customer.' });
      return;
    }
    if (!selectedCampaign) {
      setFeedback({ type: 'err', text: 'Please create or select an active campaign first.' });
      return;
    }
    if (!referenceNumber.trim()) {
      setFeedback({ type: 'err', text: 'Purchase reference number is required.' });
      return;
    }
    if (dupRefMatch) {
      setFeedback({
        type: 'err',
        text: `Duplicate reference detected (${dupRefMatch.referenceNumber} already logged for ${dupRefMatch.customerName}).`,
      });
      return;
    }

    setSubmitting(true);
    try {
      await createPurchaseAndRecalculate(
        actor,
        {
          customer,
          campaign: selectedCampaign,
          referenceNumber: referenceNumber.trim(),
          purchaseDate,
          items,
          paymentStatus,
          verificationStatus,
          receiptRef,
          notes,
        },
        purchases,
        bonusEntries
      );
      setReferenceNumber('');
      setReceiptRef('');
      setNotes('');
      setItems([{ name: 'Baguigold', quantity: 1, unitPrice: 1000, subtotal: 1000 }]);
      setFeedback({
        type: 'ok',
        text: isAdmin && verificationStatus === 'verified' && paymentStatus === 'paid'
          ? 'Purchase registered, verified, and spin entries recalculated.'
          : 'Purchase registered and queued for administrator verification.',
      });
      await onChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to log purchase.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickVerify = async (p: Purchase, nextVerification: VerificationStatus, nextPayment?: PaymentStatus) => {
    const cust = customers.find((c) => c.customerId === p.customerId);
    const cmp = campaigns.find((c) => c.campaignId === p.campaignId);
    if (!cust || !cmp) {
      setFeedback({ type: 'err', text: 'Linked customer or campaign record was not found for this purchase.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await updatePurchaseAndRecalculate(
        actor,
        p,
        {
          referenceNumber: p.referenceNumber,
          purchaseDate: p.purchaseDate,
          items: p.items,
          paymentStatus: nextPayment || p.paymentStatus,
          verificationStatus: nextVerification,
          receiptRef: p.receiptRef,
          notes: p.notes,
          reason: `Admin marked ${nextPayment || p.paymentStatus} / ${nextVerification}`,
        },
        cust,
        cmp,
        purchases,
        bonusEntries
      );
      await onChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Verification failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (p: Purchase) => {
    setEditingPurchase(p);
    setEditPayment(p.paymentStatus);
    setEditVerify(p.verificationStatus);
    setEditAmount(p.baguigoldAmount || p.totalAmount);
    setEditNotes(p.notes);
    setEditReason('');
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPurchase) return;
    setEditError(null);
    const cust = customers.find((c) => c.customerId === editingPurchase.customerId);
    const cmp = campaigns.find((c) => c.campaignId === editingPurchase.campaignId);
    if (!cust || !cmp) {
      setEditError('Linked customer or campaign record was not found.');
      return;
    }

    setSubmitting(true);
    try {
      const filterKw = cmp.productFilter || 'Baguigold';
      const firstItemName = editingPurchase.items[0]?.name || filterKw;
      const matchesFilter =
        filterKw.toLowerCase() === 'all' ||
        firstItemName.toLowerCase().includes(filterKw.toLowerCase());
      const updatedItems: PurchaseItem[] = [
        {
          name: matchesFilter ? firstItemName : filterKw,
          quantity: editingPurchase.totalQuantity || 1,
          unitPrice: Math.max(0, editAmount) / Math.max(1, editingPurchase.totalQuantity || 1),
          subtotal: Math.max(0, editAmount),
        },
      ];
      await updatePurchaseAndRecalculate(
        actor,
        editingPurchase,
        {
          referenceNumber: editingPurchase.referenceNumber,
          purchaseDate: editingPurchase.purchaseDate,
          items: updatedItems,
          paymentStatus: editPayment,
          verificationStatus: editVerify,
          receiptRef: editingPurchase.receiptRef,
          notes: editNotes,
          reason: editReason.trim() || 'Authorized purchase adjustment',
        },
        cust,
        cmp,
        purchases,
        bonusEntries
      );
      setEditingPurchase(null);
      await onChanged();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleParseCsv = () => {
    setParsedRows(parsePurchaseCsv(csvText));
  };

  const handleCommitCsv = async () => {
    const cmp = campaigns.find((c) => c.campaignId === csvCampaignId) || campaigns[0];
    if (!cmp) return;
    setSubmitting(true);
    let importedCount = 0;
    let skippedCount = 0;

    try {
      const seenRefs = new Set<string>();
      for (const row of parsedRows) {
        if (row.error) {
          skippedCount += 1;
          continue;
        }
        const normRef = row.referenceNumber.trim().toUpperCase();
        const matchedCustomer = customers.find(
          (c) =>
            c.normalizedPhone === normalizePhone(row.customerPhoneOrName) ||
            c.fullName.toLowerCase() === row.customerPhoneOrName.toLowerCase()
        );
        if (!matchedCustomer || seenRefs.has(normRef) || isDuplicateReference(purchases, row.referenceNumber)) {
          skippedCount += 1;
          continue;
        }
        seenRefs.add(normRef);

        await createPurchaseAndRecalculate(
          actor,
          {
            customer: matchedCustomer,
            campaign: cmp,
            referenceNumber: row.referenceNumber,
            purchaseDate: row.purchaseDate,
            items: [
              {
                name: row.productName,
                quantity: row.quantity,
                unitPrice: row.unitPrice,
                subtotal: row.quantity * row.unitPrice,
              },
            ],
            paymentStatus: row.paymentStatus,
            verificationStatus: 'pending',
            receiptRef: row.receiptRef,
            notes: 'Imported via CSV batch',
          },
          purchases,
          bonusEntries
        );
        importedCount += 1;
      }
      setShowCsvModal(false);
      setCsvText('');
      setParsedRows([]);
      setFeedback({
        type: 'ok',
        text: `CSV import finished: ${importedCount} queued as pending verification, ${skippedCount} skipped (unmatched or duplicate).`,
      });
      await onChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'CSV import failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  // Filtered & sorted logs
  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = purchases.filter((p) => {
      if (statusFilter === 'refunded' && p.paymentStatus !== 'refunded') return false;
      if (statusFilter === 'cancelled' && p.paymentStatus !== 'cancelled') return false;
      if (
        (statusFilter === 'pending' || statusFilter === 'verified' || statusFilter === 'rejected') &&
        p.verificationStatus !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.customerName.toLowerCase().includes(q) ||
        p.referenceNumber.toLowerCase().includes(q) ||
        p.purchaseId.toLowerCase().includes(q) ||
        p.receiptRef.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'amount_desc') return b.baguigoldAmount - a.baguigoldAmount;
      if (sortBy === 'amount_asc') return a.baguigoldAmount - b.baguigoldAmount;
      return b.purchaseDate.localeCompare(a.purchaseDate) || b.createdAt.localeCompare(a.createdAt);
    });
  }, [purchases, search, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const pagedLogs = filteredLogs.slice((page - 1) * pageSize, page * pageSize);

  const handleExportLogsCsv = () => {
    downloadCsv(
      `malacanang-vices-purchases-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Transaction ID',
        'Reference #',
        'Date',
        'Customer',
        'Campaign ID',
        'Total Amount (PHP)',
        'Baguigold Amount (PHP)',
        'Payment Status',
        'Verification Status',
        'Receipt Ref',
        'Registered By',
      ],
      filteredLogs.map((p) => [
        p.purchaseId,
        p.referenceNumber,
        p.purchaseDate,
        p.customerName,
        p.campaignId,
        p.totalAmount,
        p.baguigoldAmount,
        p.paymentStatus,
        p.verificationStatus,
        p.receiptRef,
        p.registeredByName,
      ])
    );
  };

  const handleExportLogsPdf = () => {
    downloadPdfReport({
      filename: `malacanang-vices-purchases-${new Date().toISOString().slice(0, 10)}.pdf`,
      title: 'Purchase Transaction Ledger',
      subtitle: `${filteredLogs.length} Records`,
      headers: ['Ref #', 'Date', 'Customer', 'Total (PHP)', 'Baguigold (PHP)', 'Payment', 'Verification'],
      rows: filteredLogs.map((p) => [
        p.referenceNumber,
        p.purchaseDate,
        p.customerName,
        formatPeso(p.totalAmount),
        formatPeso(p.baguigoldAmount),
        p.paymentStatus,
        p.verificationStatus,
      ]),
    });
  };

  return (
    <div className="space-y-6">
      {mode === 'register' && canEncode && (
        <form
          onSubmit={handleRegisterPurchase}
          className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1D4A31] pb-4">
            <div>
              <h2 className="text-base font-display font-bold text-[#FAF3E0]">
                Register Baguigold Purchase
              </h2>
              <p className="text-xs text-[#B7C4BA]">
                Default qualification: ₱{(selectedCampaign?.pesoPerEntry || 1000).toLocaleString()} worth of verified {selectedCampaign?.productFilter || 'Baguigold'} = 1 spin entry
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCsvModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4AF37]/40 text-[#D4AF37] text-xs font-semibold hover:bg-[#113221] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV Batch
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Customer *</label>
              <select
                required
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] focus:outline-none focus:border-[#D4AF37]"
              >
                <option value="">Select customer...</option>
                {customers
                  .filter((c) => c.status === 'active')
                  .map((c) => (
                    <option key={c.customerId} value={c.customerId}>
                      {c.fullName} ({c.contactNumber})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Campaign *</label>
              <select
                required
                value={campaignId || activeCampaignId || campaigns[0]?.campaignId || ''}
                onChange={(e) => setCampaignId(e.target.value)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] focus:outline-none focus:border-[#D4AF37]"
              >
                {campaigns.length === 0 ? (
                  <option value="">No campaigns yet</option>
                ) : (
                  campaigns.map((cmp) => (
                    <option key={cmp.campaignId} value={cmp.campaignId}>
                      {cmp.name} ({cmp.status})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Purchase Reference # *</label>
              <input
                type="text"
                required
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="e.g. BG-2026-0042"
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Purchase Date *</label>
              <input
                type="date"
                required
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0] tabular-nums focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>

          {dupRefMatch && (
            <div className="bg-red-950/50 border border-red-500/40 rounded-lg p-3 text-xs text-red-200">
              Duplicate reference number detected: <strong>{dupRefMatch.referenceNumber}</strong> already belongs to {dupRefMatch.customerName}.
            </div>
          )}

          {/* Line Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#D4AF37]">Purchased Products / Services</span>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [...prev, { name: 'Baguigold', quantity: 1, unitPrice: 1000, subtotal: 1000 }])
                }
                className="text-xs text-[#D4AF37] hover:underline cursor-pointer"
              >
                + Add Line Item
              </button>
            </div>
            {items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  required
                  value={item.name}
                  onChange={(e) => handleItemChange(idx, { name: e.target.value })}
                  placeholder="Product (e.g. Baguigold)"
                  className="col-span-5 px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                />
                <input
                  type="number"
                  min={1}
                  required
                  value={item.quantity}
                  onChange={(e) => handleItemChange(idx, { quantity: Number(e.target.value) })}
                  className="col-span-2 px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0] tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={item.unitPrice}
                  onChange={(e) => handleItemChange(idx, { unitPrice: Number(e.target.value) })}
                  className="col-span-2 px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0] tabular-nums"
                />
                <div className="col-span-2 text-right font-mono text-sm text-[#D4AF37] tabular-nums">
                  {formatPeso(item.subtotal)}
                </div>
                <div className="col-span-1 text-right">
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 text-[#B7C4BA] hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Payment Status</label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
              >
                <option value="paid">Paid</option>
                <option value="pending">Pending Payment</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Verification Status</label>
              <select
                disabled={!isAdmin}
                value={isAdmin ? verificationStatus : 'pending'}
                onChange={(e) => setVerificationStatus(e.target.value as VerificationStatus)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] disabled:opacity-60"
              >
                <option value="pending">Pending Verification</option>
                {isAdmin && <option value="verified">Verified (Admin)</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Receipt Ref / Attachment Note</label>
              <input
                type="text"
                value={receiptRef}
                onChange={(e) => setReceiptRef(e.target.value)}
                placeholder="GCash Ref / OR# / Receipt URL"
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional remarks"
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#1D4A31]">
            <div className="text-xs font-mono text-[#B7C4BA] tabular-nums">
              Total: <span className="text-[#FAF3E0] font-semibold">{formatPeso(formTotals.totalAmount)}</span> · Eligible Baguigold:{' '}
              <span className="text-[#D4AF37] font-semibold">{formatPeso(formTotals.baguigoldAmount)}</span> · Est. Entries:{' '}
              <span className="text-[#D4AF37] font-semibold">{formTotals.estEntries}</span>
            </div>
            <button
              type="submit"
              disabled={submitting || Boolean(dupRefMatch)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-semibold hover:bg-[#E5C158] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {submitting ? 'Recording...' : 'Record Purchase'}
            </button>
          </div>

          {feedback && (
            <p className={`text-xs ${feedback.type === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>
              {feedback.text}
            </p>
          )}
        </form>
      )}

      {/* Searchable Purchase Logs & Verification Queue */}
      <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#B7C4BA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search customer, ref #, receipt..."
              className="pl-9 pr-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] w-64 focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#071910] border border-[#1D4A31] rounded-lg">
            {(['all', 'pending', 'verified', 'rejected', 'refunded', 'cancelled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-[#D4AF37] text-[#071910]'
                    : 'text-[#B7C4BA] hover:text-[#FAF3E0]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-xs text-[#FAF3E0]"
          >
            <option value="date_desc">Newest Date</option>
            <option value="amount_desc">Highest Amount</option>
            <option value="amount_asc">Lowest Amount</option>
          </select>
          <button
            type="button"
            onClick={handleExportLogsCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4AF37]/40 text-[#D4AF37] text-xs font-semibold hover:bg-[#113221] cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={handleExportLogsPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-xs font-semibold hover:bg-[#E5C158] cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            PDF
          </button>
        </div>
      </div>

      {/* Purchase Table */}
      <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1D4A31] text-xs text-[#B7C4BA] bg-[#092014]">
                <th className="py-3 px-4 font-medium">Reference &amp; Date</th>
                <th className="py-3 px-4 font-medium">Customer</th>
                <th className="py-3 px-4 font-medium">Items / Receipt</th>
                <th className="py-3 px-4 font-medium text-right">Baguigold (₱)</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D4A31] text-sm">
              {pagedLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#B7C4BA]">
                    No purchase transactions match the current filter.
                  </td>
                </tr>
              ) : (
                pagedLogs.map((p) => (
                  <tr key={p.purchaseId} className="hover:bg-[#113221]/60 transition-colors">
                    <td className="py-3 px-4">
                      <p className="font-mono font-semibold text-[#FAF3E0] tabular-nums">{p.referenceNumber}</p>
                      <p className="text-xs font-mono text-[#B7C4BA] tabular-nums">{p.purchaseDate} · {p.registeredByName}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#FAF3E0]">{p.customerName}</p>
                      <p className="text-xs font-mono text-[#B7C4BA]">{p.purchaseId}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#B7C4BA]">
                      <p className="text-[#FAF3E0] truncate max-w-xs">
                        {p.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                      </p>
                      {p.receiptRef && <p className="font-mono truncate max-w-xs">Receipt: {p.receiptRef}</p>}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <p className="font-semibold text-[#D4AF37]">{formatPeso(p.baguigoldAmount)}</p>
                      <p className="text-xs text-[#B7C4BA]">Total {formatPeso(p.totalAmount)}</p>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={`font-semibold capitalize ${
                          p.paymentStatus === 'refunded' || p.paymentStatus === 'cancelled' || p.verificationStatus === 'rejected'
                            ? 'text-red-400'
                            : p.verificationStatus === 'verified' && p.paymentStatus === 'paid'
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                        }`}
                      >
                        {p.paymentStatus} · {p.verificationStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {isAdmin && p.verificationStatus === 'pending' && p.paymentStatus === 'paid' && (
                          <>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleQuickVerify(p, 'verified', 'paid')}
                              className="p-1.5 rounded-md bg-emerald-900/50 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-800/60 cursor-pointer"
                              title="Verify Purchase"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleQuickVerify(p, 'rejected')}
                              className="p-1.5 rounded-md bg-red-900/50 border border-red-500/40 text-red-300 hover:bg-red-800/60 cursor-pointer"
                              title="Reject Purchase"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {(isAdmin || (canEncode && p.verificationStatus === 'pending')) && (
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="p-1.5 rounded-md border border-[#1D4A31] text-[#B7C4BA] hover:text-[#D4AF37] cursor-pointer"
                            title="Edit / Adjust Purchase"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setInspectingPurchase(p)}
                          className="px-2 py-1 rounded-md border border-[#1D4A31] text-[11px] text-[#B7C4BA] hover:text-[#FAF3E0] cursor-pointer"
                        >
                          Audit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-[#1D4A31] flex items-center justify-between text-xs text-[#B7C4BA]">
            <span className="tabular-nums">
              Page {page} of {totalPages} ({filteredLogs.length} transactions)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1 rounded border border-[#1D4A31] disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded border border-[#1D4A31] disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Edit / Refund Modal */}
      {editingPurchase && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-[#0C2618] border border-[#D4AF37]/40 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-[#FAF3E0]">
                Adjust Purchase · {editingPurchase.referenceNumber}
              </h3>
              <button type="button" onClick={() => setEditingPurchase(null)} className="text-[#B7C4BA] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Baguigold Amount (₱)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={editAmount}
                  onChange={(e) => setEditAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Payment Status</label>
                <select
                  value={editPayment}
                  onChange={(e) => setEditPayment(e.target.value as PaymentStatus)}
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                >
                  <option value="pending">Pending</option>
                  <option value="paid">Paid</option>
                  {isAdmin && <option value="refunded">Refunded</option>}
                  {isAdmin && <option value="cancelled">Cancelled</option>}
                </select>
              </div>
              {isAdmin && (
                <div>
                  <label className="block text-xs text-[#B7C4BA] mb-1">Verification Status</label>
                  <select
                    value={editVerify}
                    onChange={(e) => setEditVerify(e.target.value as VerificationStatus)}
                    className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                  >
                    <option value="pending">Pending</option>
                    <option value="verified">Verified</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Notes</label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Mandatory Audit Reason *</label>
                <input
                  type="text"
                  required
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="e.g. Verified GCash receipt / Customer refund"
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                />
              </div>
              {editError && <p className="text-xs text-red-400">{editError}</p>}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPurchase(null)}
                className="px-4 py-2 rounded-lg border border-[#1D4A31] text-xs text-[#B7C4BA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-xs font-semibold hover:bg-[#E5C158] cursor-pointer"
              >
                Save &amp; Recalculate
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Audit Trail Modal for Purchase */}
      {inspectingPurchase && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#0C2618] border border-[#D4AF37]/40 rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#1D4A31] pb-3">
              <div>
                <h3 className="text-base font-display font-bold text-[#FAF3E0]">
                  Transaction Audit Trail · {inspectingPurchase.referenceNumber}
                </h3>
                <p className="text-xs font-mono text-[#B7C4BA]">{inspectingPurchase.purchaseId}</p>
              </div>
              <button type="button" onClick={() => setInspectingPurchase(null)} className="text-[#B7C4BA] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-[#1D4A31]">
              {auditLogs.filter((l) => l.recordId === inspectingPurchase.purchaseId).length === 0 ? (
                <p className="text-xs text-[#B7C4BA] py-3">No audit events found for this record.</p>
              ) : (
                auditLogs
                  .filter((l) => l.recordId === inspectingPurchase.purchaseId)
                  .map((l) => (
                    <div key={l.auditId} className="py-3 space-y-1 text-xs">
                      <p className="font-semibold text-[#D4AF37]">{l.actionType} · {l.actorName}</p>
                      <p className="text-[#FAF3E0]">{l.summary}</p>
                      {l.previousSummary && <p className="text-[#B7C4BA]">Before: {l.previousSummary}</p>}
                      {l.updatedSummary && <p className="text-[#B7C4BA]">After: {l.updatedSummary}</p>}
                      {l.reason && <p className="text-[#B7C4BA]">Reason: {l.reason}</p>}
                      <p className="font-mono text-[#B7C4BA]/70">{new Date(l.createdAt).toLocaleString()}</p>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {showCsvModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#0C2618] border border-[#D4AF37]/40 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-[#FAF3E0]">CSV Purchase Import</h3>
              <button type="button" onClick={() => setShowCsvModal(false)} className="text-[#B7C4BA] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#B7C4BA]">
              Paste CSV rows using format: <code className="font-mono text-[#D4AF37]">customerPhoneOrName,referenceNumber,YYYY-MM-DD,Baguigold,quantity,unitPrice,paid|pending,receiptRef</code>
            </p>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Target Campaign</label>
              <select
                value={csvCampaignId || campaigns[0]?.campaignId || ''}
                onChange={(e) => setCsvCampaignId(e.target.value)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
              >
                {campaigns.map((c) => (
                  <option key={c.campaignId} value={c.campaignId}>{c.name}</option>
                ))}
              </select>
            </div>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="0917-555-0101,BG-2026-9001,2026-12-16,Baguigold,2,1000,paid,GCASH-8812"
              className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-xs font-mono text-[#FAF3E0]"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleParseCsv}
                className="px-3.5 py-2 rounded-lg border border-[#D4AF37]/40 text-[#D4AF37] text-xs font-semibold cursor-pointer"
              >
                Preview Rows
              </button>
              {parsedRows.length > 0 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCommitCsv}
                  className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-xs font-semibold cursor-pointer"
                >
                  {submitting ? 'Importing...' : `Import ${parsedRows.filter((r) => !r.error).length} Valid Rows`}
                </button>
              )}
            </div>
            {parsedRows.length > 0 && (
              <div className="border border-[#1D4A31] rounded-lg divide-y divide-[#1D4A31] text-xs">
                {parsedRows.map((r) => (
                  <div key={r.rowNumber} className="p-2 flex justify-between gap-2">
                    <span className="font-mono text-[#FAF3E0]">
                      #{r.rowNumber} {r.customerPhoneOrName} · {r.referenceNumber} · {r.quantity}×{r.unitPrice}
                    </span>
                    <span className={r.error ? 'text-red-400' : 'text-emerald-400'}>
                      {r.error || 'Ready (Pending Verification)'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
