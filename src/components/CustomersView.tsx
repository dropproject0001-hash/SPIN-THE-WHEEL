import { useMemo, useState } from 'react';
import { Download, Edit3, Eye, Plus, Search, UserCheck, X } from 'lucide-react';
import { createCustomerRecord, updateCustomerRecord } from '../lib/firestoreService';
import { downloadCsv } from '../lib/exportUtils';
import {
  computeCustomerCampaignEligibility,
  findDuplicateCustomer,
  formatPeso,
} from '../lib/qualificationEngine';
import type {
  BonusEntry,
  Campaign,
  Customer,
  CustomerStatus,
  DrawWinner,
  Purchase,
  SystemSettings,
  UserProfile,
} from '../types/rewards';

interface CustomersViewProps {
  actor: UserProfile;
  customers: Customer[];
  purchases: Purchase[];
  bonusEntries: BonusEntry[];
  campaigns: Campaign[];
  drawWinners: DrawWinner[];
  settings: SystemSettings;
  onChanged: () => Promise<void>;
}

export function CustomersView({
  actor,
  customers,
  purchases,
  bonusEntries,
  campaigns,
  drawWinners,
  settings,
  onChanged,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CustomerStatus>('all');
  const [fullName, setFullName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [email, setEmail] = useState('');
  const [overrideDuplicate, setOverrideDuplicate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editStatus, setEditStatus] = useState<CustomerStatus>('active');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const canWrite = actor.role === 'super_admin' || actor.role === 'admin' || actor.role === 'staff';

  const duplicateMatch = useMemo(() => {
    if (!fullName.trim() && !contactNumber.trim()) return undefined;
    return findDuplicateCustomer(customers, fullName, contactNumber, settings.duplicateCheckMode);
  }, [customers, fullName, contactNumber, settings.duplicateCheckMode]);

  const customerSummaries = useMemo(() => {
    return customers.map((c) => {
      const custPurchases = purchases.filter((p) => p.customerId === c.customerId);
      const verifiedTotal = custPurchases
        .filter((p) => p.paymentStatus === 'paid' && p.verificationStatus === 'verified')
        .reduce((s, p) => s + p.baguigoldAmount, 0);

      let totalEarned = 0;
      let totalBonus = 0;
      for (const cmp of campaigns) {
        const res = computeCustomerCampaignEligibility(c, cmp, purchases, bonusEntries);
        totalEarned += res.standardEntries;
        totalBonus += res.bonusEntries;
      }

      const winCount = drawWinners.filter((w) => w.customerId === c.customerId).length;
      return {
        customer: c,
        verifiedTotal,
        totalEarned,
        totalBonus,
        totalEntries: totalEarned + totalBonus,
        purchaseCount: custPurchases.length,
        winCount,
      };
    });
  }, [customers, purchases, bonusEntries, campaigns, drawWinners]);

  const filtered = useMemo(() => {
    return customerSummaries.filter(({ customer }) => {
      if (statusFilter !== 'all' && customer.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        customer.fullName.toLowerCase().includes(q) ||
        customer.contactNumber.toLowerCase().includes(q) ||
        customer.customerId.toLowerCase().includes(q) ||
        customer.email.toLowerCase().includes(q)
      );
    });
  }, [customerSummaries, statusFilter, search]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!fullName.trim() || fullName.trim().length < 2) {
      setFeedback({ type: 'err', text: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!contactNumber.trim() || contactNumber.trim().length < 5) {
      setFeedback({ type: 'err', text: 'Please provide a valid contact number.' });
      return;
    }
    if (duplicateMatch && !overrideDuplicate) {
      setFeedback({
        type: 'err',
        text: `Possible duplicate customer found: ${duplicateMatch.fullName} (${duplicateMatch.contactNumber}). Check the administrator override box if this is a distinct record.`,
      });
      return;
    }

    setSubmitting(true);
    try {
      await createCustomerRecord(actor, {
        fullName: fullName.trim(),
        contactNumber: contactNumber.trim(),
        email: email.trim(),
      });
      setFullName('');
      setContactNumber('');
      setEmail('');
      setOverrideDuplicate(false);
      setFeedback({ type: 'ok', text: 'Customer registered and logged to audit trail.' });
      await onChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Registration failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (c: Customer) => {
    setEditingCustomer(c);
    setEditName(c.fullName);
    setEditPhone(c.contactNumber);
    setEditEmail(c.email);
    setEditStatus(c.status);
    setEditReason('');
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setEditError(null);
    setSubmitting(true);
    try {
      await updateCustomerRecord(actor, editingCustomer, {
        fullName: editName.trim(),
        contactNumber: editPhone.trim(),
        email: editEmail.trim(),
        status: editStatus,
        reason: editReason.trim() || 'Customer information updated',
      });
      setEditingCustomer(null);
      await onChanged();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExport = () => {
    downloadCsv(
      `malacanang-vices-customers-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Customer ID',
        'Full Name',
        'Contact Number',
        'Email',
        'Status',
        'Verified Baguigold (PHP)',
        'Standard Entries',
        'Bonus Entries',
        'Total Entries',
        'Past Wins',
        'Registered At',
      ],
      filtered.map((row) => [
        row.customer.customerId,
        row.customer.fullName,
        row.customer.contactNumber,
        row.customer.email,
        row.customer.status,
        row.verifiedTotal,
        row.totalEarned,
        row.totalBonus,
        row.totalEntries,
        row.winCount,
        row.customer.createdAt,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Registration Card */}
      {canWrite && (
        <form
          onSubmit={handleRegister}
          className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-display font-bold text-[#FAF3E0]">
                Register New Customer
              </h2>
              <p className="text-xs text-[#B7C4BA]">
                Duplicate detection active ({settings.duplicateCheckMode === 'phone_only' ? 'Contact number' : 'Contact number + name'})
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Juan Dela Cruz"
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Contact Number *</label>
              <input
                type="text"
                required
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                placeholder="e.g. 0917-123-4567"
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] font-mono focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Email (Optional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="customer@example.com"
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>

          {duplicateMatch && (
            <div className="bg-amber-950/50 border border-amber-500/40 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <p className="text-xs text-amber-200">
                Potential duplicate detected: <strong className="font-semibold">{duplicateMatch.fullName}</strong> ({duplicateMatch.contactNumber} · {duplicateMatch.customerId})
              </p>
              {(actor.role === 'super_admin' || actor.role === 'admin') && (
                <label className="inline-flex items-center gap-2 text-xs text-amber-100 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={overrideDuplicate}
                    onChange={(e) => setOverrideDuplicate(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  Admin verified distinct customer
                </label>
              )}
            </div>
          )}

          {feedback && (
            <p className={`text-xs ${feedback.type === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>
              {feedback.text}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-semibold hover:bg-[#E5C158] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {submitting ? 'Saving...' : 'Register Customer'}
            </button>
          </div>
        </form>
      )}

      {/* Search, Filter, Export */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0C2618] border border-[#1D4A31] rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#B7C4BA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, ID..."
              className="pl-9 pr-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] focus:outline-none focus:border-[#D4AF37] w-64"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#071910] border border-[#1D4A31] rounded-lg">
            {(['all', 'active', 'suspended', 'archived'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer whitespace-nowrap ${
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

        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4AF37]/40 text-[#D4AF37] text-xs font-semibold hover:bg-[#113221] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Export Customers CSV
        </button>
      </div>

      {/* Customers Table */}
      <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1D4A31] text-xs text-[#B7C4BA] bg-[#092014]">
                <th className="py-3 px-4 font-medium">Customer</th>
                <th className="py-3 px-4 font-medium">Contact</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Verified Baguigold</th>
                <th className="py-3 px-4 font-medium text-right">Earned / Bonus</th>
                <th className="py-3 px-4 font-medium text-right">Wins</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D4A31] text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#B7C4BA]">
                    No matching customer records found.
                  </td>
                </tr>
              ) : (
                filtered.map(({ customer, verifiedTotal, totalEarned, totalBonus, totalEntries, winCount }) => (
                  <tr key={customer.customerId} className="hover:bg-[#113221]/60 transition-colors">
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#FAF3E0]">{customer.fullName}</p>
                      <p className="text-xs font-mono text-[#B7C4BA] tabular-nums">{customer.customerId}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-mono text-xs text-[#FAF3E0] tabular-nums">{customer.contactNumber}</p>
                      {customer.email && <p className="text-xs text-[#B7C4BA]">{customer.email}</p>}
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-[#B7C4BA]">
                      <span className={customer.status === 'active' ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                        {customer.status}
                      </span>
                      {customer.isDemo && ' · Demo'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#D4AF37] tabular-nums">
                      {formatPeso(verifiedTotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#FAF3E0] tabular-nums">
                      {totalEntries} ({totalEarned} + {totalBonus})
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#B7C4BA] tabular-nums">
                      {winCount}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedCustomer(customer)}
                          className="p-1.5 rounded-md border border-[#1D4A31] text-[#B7C4BA] hover:text-[#FAF3E0] hover:border-[#D4AF37]/50 cursor-pointer"
                          title="View History"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => openEdit(customer)}
                            className="p-1.5 rounded-md border border-[#1D4A31] text-[#B7C4BA] hover:text-[#D4AF37] hover:border-[#D4AF37]/50 cursor-pointer"
                            title="Edit Customer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Customer Detail Drawer/Modal */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#0C2618] border border-[#D4AF37]/40 rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#1D4A31] pb-4">
              <div>
                <h3 className="text-lg font-display font-bold text-[#FAF3E0]">{selectedCustomer.fullName}</h3>
                <p className="text-xs font-mono text-[#B7C4BA] tabular-nums">
                  {selectedCustomer.customerId} · {selectedCustomer.contactNumber} · Registered {selectedCustomer.createdAt.slice(0, 10)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="p-1.5 rounded-lg border border-[#1D4A31] text-[#B7C4BA] hover:text-[#FAF3E0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider">
                Campaign Qualification &amp; Entry Balance
              </h4>
              {campaigns.length === 0 ? (
                <p className="text-xs text-[#B7C4BA]">No campaigns available.</p>
              ) : (
                <div className="divide-y divide-[#1D4A31] border border-[#1D4A31] rounded-lg">
                  {campaigns.map((cmp) => {
                    const elig = computeCustomerCampaignEligibility(selectedCustomer, cmp, purchases, bonusEntries);
                    return (
                      <div key={cmp.campaignId} className="p-3 flex items-center justify-between gap-4 text-xs">
                        <div>
                          <p className="font-semibold text-[#FAF3E0]">{cmp.name}</p>
                          <p className="text-[#B7C4BA]">{elig.calculationDetail}</p>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <p className="text-[#D4AF37] font-bold">{elig.totalEntries} entries</p>
                          <p className="text-[#B7C4BA]">{elig.standardEntries} std + {elig.bonusEntries} bonus</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider">
                Purchase History
              </h4>
              <div className="divide-y divide-[#1D4A31] border border-[#1D4A31] rounded-lg">
                {purchases.filter((p) => p.customerId === selectedCustomer.customerId).length === 0 ? (
                  <p className="p-3 text-xs text-[#B7C4BA]">No purchases logged for this customer.</p>
                ) : (
                  purchases
                    .filter((p) => p.customerId === selectedCustomer.customerId)
                    .map((p) => (
                      <div key={p.purchaseId} className="p-3 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-mono text-[#FAF3E0]">{p.referenceNumber} · {p.purchaseDate}</p>
                          <p className="text-[#B7C4BA]">{p.paymentStatus} / {p.verificationStatus}</p>
                        </div>
                        <p className="font-mono text-[#D4AF37] tabular-nums">{formatPeso(p.baguigoldAmount)} Baguigold</p>
                      </div>
                    ))
                )}
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider">
                Previous Winning History
              </h4>
              {drawWinners.filter((w) => w.customerId === selectedCustomer.customerId).length === 0 ? (
                <p className="text-xs text-[#B7C4BA]">No prior draw wins.</p>
              ) : (
                <div className="divide-y divide-[#1D4A31] border border-[#1D4A31] rounded-lg">
                  {drawWinners
                    .filter((w) => w.customerId === selectedCustomer.customerId)
                    .map((w) => (
                      <div key={w.winnerId} className="p-3 flex items-center justify-between text-xs">
                        <span>Winner #{w.position} · {w.campaignName} ({w.drawReference})</span>
                        <span className="text-[#D4AF37] font-semibold">{w.prize}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingCustomer && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-[#0C2618] border border-[#D4AF37]/40 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-[#FAF3E0]">Edit Customer Profile</h3>
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="text-[#B7C4BA] hover:text-[#FAF3E0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Contact Number</label>
                <input
                  type="text"
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Email</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Account Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as CustomerStatus)}
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Audit Reason</label>
                <input
                  type="text"
                  required
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="Reason for edit"
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                />
              </div>
              {editError && <p className="text-xs text-red-400">{editError}</p>}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="px-4 py-2 rounded-lg border border-[#1D4A31] text-xs text-[#B7C4BA] hover:text-[#FAF3E0] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-xs font-semibold hover:bg-[#E5C158] cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5" />
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
