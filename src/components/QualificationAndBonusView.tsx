import { useEffect, useMemo, useState } from 'react';
import { Ban, Download, Gift, Plus, Search } from 'lucide-react';
import {
  issueBonusSlotAndRecalculate,
  revokeBonusSlotAndRecalculate,
} from '../lib/firestoreService';
import { downloadCsv } from '../lib/exportUtils';
import { computeCampaignParticipantPool, formatPeso } from '../lib/qualificationEngine';
import type {
  BonusCategory,
  BonusEntry,
  Campaign,
  Customer,
  Purchase,
  UserProfile,
} from '../types/rewards';

interface QualificationAndBonusViewProps {
  tab: 'qualified' | 'bonuses';
  actor: UserProfile;
  customers: Customer[];
  campaigns: Campaign[];
  purchases: Purchase[];
  bonusEntries: BonusEntry[];
  activeCampaignId: string;
  onChanged: () => Promise<void>;
}

export function QualificationAndBonusView({
  tab,
  actor,
  customers,
  campaigns,
  purchases,
  bonusEntries,
  activeCampaignId,
  onChanged,
}: QualificationAndBonusViewProps) {
  const isAdmin = actor.role === 'super_admin' || actor.role === 'admin';
  const [selectedCmpId, setSelectedCmpId] = useState(activeCampaignId || campaigns[0]?.campaignId || '');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!selectedCmpId || !campaigns.some((c) => c.campaignId === selectedCmpId)) {
      setSelectedCmpId(activeCampaignId || campaigns[0]?.campaignId || '');
    }
  }, [activeCampaignId, campaigns, selectedCmpId]);

  // Bonus form state
  const [bonusCustomerId, setBonusCustomerId] = useState('');
  const [bonusCount, setBonusCount] = useState(1);
  const [bonusCategory, setBonusCategory] = useState<BonusCategory>('promotional');
  const [bonusReason, setBonusReason] = useState('');
  const [bonusRef, setBonusRef] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedCampaign = useMemo(
    () => campaigns.find((c) => c.campaignId === (selectedCmpId || activeCampaignId)) || campaigns[0],
    [campaigns, selectedCmpId, activeCampaignId]
  );

  const pool = useMemo(() => {
    if (!selectedCampaign) return [];
    const list = computeCampaignParticipantPool(customers, selectedCampaign, purchases, bonusEntries);
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(
      (item) =>
        item.customerName.toLowerCase().includes(q) ||
        item.customerId.toLowerCase().includes(q)
    );
  }, [customers, selectedCampaign, purchases, bonusEntries, search]);

  const totalPoolEntries = pool.reduce((s, p) => s + p.totalEntries, 0);

  const filteredBonuses = useMemo(() => {
    return bonusEntries.filter((b) => {
      if (selectedCampaign && b.campaignId !== selectedCampaign.campaignId) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        b.customerName.toLowerCase().includes(q) ||
        b.referenceId.toLowerCase().includes(q) ||
        b.reason.toLowerCase().includes(q)
      );
    });
  }, [bonusEntries, selectedCampaign, search]);

  const handleIssueBonus = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const customer = customers.find((c) => c.customerId === bonusCustomerId);
    if (!customer || !selectedCampaign) {
      setFeedback({ type: 'err', text: 'Select both a valid customer and campaign.' });
      return;
    }
    if (bonusReason.trim().length < 3 || bonusRef.trim().length < 2) {
      setFeedback({ type: 'err', text: 'Bonus reason (3+ chars) and reference ID (2+ chars) are mandatory.' });
      return;
    }

    setSubmitting(true);
    try {
      await issueBonusSlotAndRecalculate(
        actor,
        {
          customer,
          campaign: selectedCampaign,
          entries: bonusCount,
          category: bonusCategory,
          reason: bonusReason.trim(),
          referenceId: bonusRef.trim(),
        },
        purchases,
        bonusEntries
      );
      setBonusReason('');
      setBonusRef('');
      setBonusCount(1);
      setFeedback({ type: 'ok', text: 'Bonus entries issued and logged to audit history.' });
      await onChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to issue bonus entries.' });
    } finally {
      setSubmitting(false);
    }
  };

  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokeReasonText, setRevokeReasonText] = useState('');

  const handleRevokeBonus = async (b: BonusEntry) => {
    if (revokeReasonText.trim().length < 3) {
      setFeedback({ type: 'err', text: 'Please enter a mandatory revocation reason (3+ chars).' });
      return;
    }
    const cust = customers.find((c) => c.customerId === b.customerId);
    const cmp = campaigns.find((c) => c.campaignId === b.campaignId);
    if (!cust || !cmp) return;

    setSubmitting(true);
    try {
      await revokeBonusSlotAndRecalculate(
        actor,
        b,
        revokeReasonText.trim(),
        cust,
        cmp,
        purchases,
        bonusEntries
      );
      setRevokingId(null);
      setRevokeReasonText('');
      setFeedback({ type: 'ok', text: 'Bonus entries revoked and participant balance updated.' });
      await onChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to revoke bonus.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportQualified = () => {
    downloadCsv(
      `malacanang-vices-qualified-${selectedCampaign?.campaignId || 'all'}.csv`,
      [
        'Customer ID',
        'Customer Name',
        'Verified Baguigold (PHP)',
        'Standard Entries',
        'Bonus Entries',
        'Total Entries',
        'Win Probability (%)',
        'Calculation Rule',
      ],
      pool.map((p) => [
        p.customerId,
        p.customerName,
        p.eligibleAmount,
        p.standardEntries,
        p.bonusEntries,
        p.totalEntries,
        p.probabilityPct,
        p.calculationDetail,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Campaign & Search Selector */}
      <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedCampaign?.campaignId || ''}
            onChange={(e) => setSelectedCmpId(e.target.value)}
            className="px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] focus:outline-none focus:border-[#D4AF37]"
          >
            {campaigns.length === 0 ? (
              <option value="">No campaigns available</option>
            ) : (
              campaigns.map((c) => (
                <option key={c.campaignId} value={c.campaignId}>
                  {c.name} ({c.qualificationMode.toUpperCase()} · ₱{c.pesoPerEntry}/entry)
                </option>
              ))
            )}
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-[#B7C4BA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter participant or reference..."
              className="pl-9 pr-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] w-64"
            />
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono text-[#B7C4BA] tabular-nums">
          <span>
            Qualified: <strong className="text-[#FAF3E0]">{pool.length}</strong>
          </span>
          <span>
            Total Entries: <strong className="text-[#D4AF37]">{totalPoolEntries}</strong>
          </span>
          {tab === 'qualified' && (
            <button
              type="button"
              onClick={handleExportQualified}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4AF37]/40 text-[#D4AF37] font-sans font-semibold hover:bg-[#113221] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
        </div>
      </div>

      {tab === 'qualified' ? (
        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1D4A31] text-xs text-[#B7C4BA] bg-[#092014]">
                  <th className="py-3 px-4 font-medium">Participant</th>
                  <th className="py-3 px-4 font-medium text-right">Verified Baguigold</th>
                  <th className="py-3 px-4 font-medium text-right">Standard</th>
                  <th className="py-3 px-4 font-medium text-right">Bonus</th>
                  <th className="py-3 px-4 font-medium text-right">Total Entries</th>
                  <th className="py-3 px-4 font-medium text-right">Draw Odds</th>
                  <th className="py-3 px-4 font-medium">Rule Breakdown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D4A31] text-sm">
                {pool.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#B7C4BA]">
                      No qualified participants in this campaign yet. Verify paid Baguigold purchases of ₱{selectedCampaign?.pesoPerEntry.toLocaleString() || 1000}+ or issue bonus slots.
                    </td>
                  </tr>
                ) : (
                  pool.map((row) => (
                    <tr key={row.customerId} className="hover:bg-[#113221]/60 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#FAF3E0]">{row.customerName}</p>
                        <p className="text-xs font-mono text-[#B7C4BA]">{row.contactMasked} · {row.customerId}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[#FAF3E0] tabular-nums">
                        {formatPeso(row.eligibleAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[#B7C4BA] tabular-nums">
                        {row.standardEntries}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[#B7C4BA] tabular-nums">
                        {row.bonusEntries}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-[#D4AF37] tabular-nums">
                        {row.totalEntries}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[#FAF3E0] tabular-nums">
                        {row.probabilityPct}%
                      </td>
                      <td className="py-3 px-4 text-xs text-[#B7C4BA]">{row.calculationDetail}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {isAdmin && (
            <form
              onSubmit={handleIssueBonus}
              className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Gift className="w-4 h-4 text-[#D4AF37]" />
                <h2 className="text-base font-display font-bold text-[#FAF3E0]">
                  Issue Authorized Bonus Slots
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs text-[#B7C4BA] mb-1">Customer *</label>
                  <select
                    required
                    value={bonusCustomerId}
                    onChange={(e) => setBonusCustomerId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                  >
                    <option value="">Select active customer...</option>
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
                  <label className="block text-xs text-[#B7C4BA] mb-1">Bonus Entries *</label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    required
                    value={bonusCount}
                    onChange={(e) => setBonusCount(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0] tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#B7C4BA] mb-1">Category *</label>
                  <select
                    value={bonusCategory}
                    onChange={(e) => setBonusCategory(e.target.value as BonusCategory)}
                    className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                  >
                    <option value="promotional">Promotional Bonus</option>
                    <option value="vip">VIP Bonus</option>
                    <option value="special_purchase">Special Purchase Bonus</option>
                    <option value="event">Event Participation</option>
                    <option value="admin_adjustment">Admin Adjustment</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[#B7C4BA] mb-1">Reference ID *</label>
                  <input
                    type="text"
                    required
                    value={bonusRef}
                    onChange={(e) => setBonusRef(e.target.value)}
                    placeholder="e.g. VIP-2026-09"
                    className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0]"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="flex-1">
                  <label className="block text-xs text-[#B7C4BA] mb-1">Mandatory Justification / Reason *</label>
                  <input
                    type="text"
                    required
                    value={bonusReason}
                    onChange={(e) => setBonusReason(e.target.value)}
                    placeholder="Explain why these bonus slots are authorized..."
                    className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || !selectedCampaign}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-semibold hover:bg-[#E5C158] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Issue Bonus Entries
                </button>
              </div>

              {feedback && (
                <p className={`text-xs ${feedback.type === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>
                  {feedback.text}
                </p>
              )}
            </form>
          )}

          {/* Bonus Ledger */}
          <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1D4A31] text-xs text-[#B7C4BA] bg-[#092014]">
                    <th className="py-3 px-4 font-medium">Reference &amp; Date</th>
                    <th className="py-3 px-4 font-medium">Customer</th>
                    <th className="py-3 px-4 font-medium">Category &amp; Reason</th>
                    <th className="py-3 px-4 font-medium text-right">Entries</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D4A31] text-sm">
                  {filteredBonuses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-[#B7C4BA]">
                        No bonus entry allocations recorded for this campaign.
                      </td>
                    </tr>
                  ) : (
                    filteredBonuses.map((b) => (
                      <tr key={b.bonusId} className="hover:bg-[#113221]/60 transition-colors">
                        <td className="py-3 px-4">
                          <p className="font-mono text-[#FAF3E0]">{b.referenceId}</p>
                          <p className="text-xs font-mono text-[#B7C4BA]">{b.createdAt.slice(0, 10)} · {b.issuedByName}</p>
                        </td>
                        <td className="py-3 px-4 font-medium text-[#FAF3E0]">{b.customerName}</td>
                        <td className="py-3 px-4 text-xs">
                          <p className="text-[#FAF3E0] capitalize">{b.category.replace('_', ' ')}</p>
                          <p className="text-[#B7C4BA]">{b.reason}</p>
                          {b.revokeReason && <p className="text-red-300">Revoked: {b.revokeReason}</p>}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-[#D4AF37] tabular-nums">
                          +{b.entries}
                        </td>
                        <td className="py-3 px-4 text-xs capitalize">
                          <span className={b.approvalStatus === 'approved' ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                            {b.approvalStatus}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isAdmin && b.approvalStatus === 'approved' && (
                            revokingId === b.bonusId ? (
                              <div className="flex items-center justify-end gap-2">
                                <input
                                  type="text"
                                  value={revokeReasonText}
                                  onChange={(e) => setRevokeReasonText(e.target.value)}
                                  placeholder="Revoke reason..."
                                  className="px-2 py-1 bg-[#071910] border border-red-500/40 rounded text-xs text-[#FAF3E0] w-36"
                                />
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleRevokeBonus(b)}
                                  className="px-2 py-1 rounded bg-red-600 text-white text-xs cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRevokingId(null)}
                                  className="px-2 py-1 rounded border border-[#1D4A31] text-xs text-[#B7C4BA] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setRevokingId(b.bonusId);
                                  setRevokeReasonText('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-500/40 text-red-300 text-xs hover:bg-red-950/50 cursor-pointer"
                              >
                                <Ban className="w-3 h-3" />
                                Revoke
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
