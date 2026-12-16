import { useState } from 'react';
import { CheckCircle, Edit3, Plus, Trophy, X } from 'lucide-react';
import { createCampaignRecord, updateCampaignRecord } from '../lib/firestoreService';
import { DEFAULT_PESO_PER_ENTRY, DEFAULT_PRODUCT_FILTER } from '../lib/qualificationEngine';
import type {
  Campaign,
  CampaignStatus,
  QualificationMode,
  TierRule,
  UserProfile,
} from '../types/rewards';

interface CampaignsViewProps {
  actor: UserProfile;
  campaigns: Campaign[];
  activeCampaignId: string;
  onSelectActiveCampaign: (campaignId: string) => void;
  onChanged: () => Promise<void>;
}

export function CampaignsView({
  actor,
  campaigns,
  activeCampaignId,
  onSelectActiveCampaign,
  onChanged,
}: CampaignsViewProps) {
  const isAdmin = actor.role === 'super_admin' || actor.role === 'admin';

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  const [status, setStatus] = useState<CampaignStatus>('active');
  const [qualificationMode, setQualificationMode] = useState<QualificationMode>('accumulated');
  const [pesoPerEntry, setPesoPerEntry] = useState(DEFAULT_PESO_PER_ENTRY);
  const [productFilter, setProductFilter] = useState(DEFAULT_PRODUCT_FILTER);
  const [tiers, setTiers] = useState<TierRule[]>([
    { minAmount: 1000, entries: 1 },
    { minAmount: 2000, entries: 3 },
    { minAmount: 5000, entries: 8 },
  ]);
  const [prizes, setPrizes] = useState<string[]>([
    '₱20,000 Grand Prize + Gold Reserve',
    '₱10,000 Cash + Baguigold Set',
    '₱5,000 Cash + Merch Bundle',
    '₱2,500 Cash + VIP Voucher',
  ]);
  const [bonusRuleNote, setBonusRuleNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [editing, setEditing] = useState<Campaign | null>(null);
  const [editStatus, setEditStatus] = useState<CampaignStatus>('active');
  const [editPeso, setEditPeso] = useState(1000);
  const [editMode, setEditMode] = useState<QualificationMode>('accumulated');
  const [editPrizes, setEditPrizes] = useState<string[]>(['', '', '', '']);
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!name.trim()) {
      setFeedback({ type: 'err', text: 'Campaign name is required.' });
      return;
    }

    setSubmitting(true);
    try {
      const id = await createCampaignRecord(actor, {
        name: name.trim(),
        description: description.trim(),
        startDate,
        endDate,
        status,
        qualificationMode,
        pesoPerEntry,
        productFilter: productFilter.trim() || DEFAULT_PRODUCT_FILTER,
        tiers: qualificationMode === 'tiered' ? tiers : [],
        prizes,
        bonusRuleNote: bonusRuleNote.trim(),
      });
      setName('');
      setDescription('');
      setBonusRuleNote('');
      onSelectActiveCampaign(id);
      setFeedback({ type: 'ok', text: 'Campaign created and isolated rule engine configured.' });
      await onChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create campaign.' });
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (c: Campaign) => {
    setEditing(c);
    setEditStatus(c.status);
    setEditPeso(c.pesoPerEntry);
    setEditMode(c.qualificationMode);
    setEditPrizes([...c.prizes]);
    setEditReason('');
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError(null);
    setSubmitting(true);
    try {
      await updateCampaignRecord(
        actor,
        editing,
        {
          status: editStatus,
          pesoPerEntry: editPeso,
          qualificationMode: editMode,
          prizes: editPrizes,
        },
        editReason.trim() || 'Campaign rule update'
      );
      setEditing(null);
      await onChanged();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update campaign.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {isAdmin && (
        <form
          onSubmit={handleCreate}
          className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-[#1D4A31] pb-3">
            <div>
              <h2 className="text-base font-display font-bold text-[#FAF3E0]">
                Create Independent Rewards Campaign
              </h2>
              <p className="text-xs text-[#B7C4BA]">
                Every campaign isolates its own purchases, bonus slots, qualified pool, and 4-winner draw history.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs text-[#B7C4BA] mb-1">Campaign Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. December Baguigold Grand Spin"
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Initial Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as CampaignStatus)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
              >
                <option value="draft">Draft</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Start Date</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">End Date</label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Qualification Mode</label>
              <select
                value={qualificationMode}
                onChange={(e) => setQualificationMode(e.target.value as QualificationMode)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
              >
                <option value="accumulated">Mode B — Accumulated Purchase</option>
                <option value="single">Mode A — Single Transaction</option>
                <option value="tiered">Mode C — Tiered Rewards</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">₱ per Entry ({productFilter})</label>
              <input
                type="number"
                min={1}
                required
                value={pesoPerEntry}
                onChange={(e) => setPesoPerEntry(Number(e.target.value))}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0]"
              />
            </div>
          </div>

          {qualificationMode === 'tiered' && (
            <div className="bg-[#071910] border border-[#1D4A31] rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#D4AF37]">Tiered Thresholds (Mode C)</span>
                <button
                  type="button"
                  onClick={() => setTiers((prev) => [...prev, { minAmount: 10000, entries: 18 }])}
                  className="text-xs text-[#D4AF37] hover:underline cursor-pointer"
                >
                  + Add Tier
                </button>
              </div>
              {tiers.map((t, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-3 items-center">
                  <input
                    type="number"
                    min={1}
                    value={t.minAmount}
                    onChange={(e) =>
                      setTiers((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, minAmount: Number(e.target.value) } : x))
                      )
                    }
                    placeholder="Min ₱ Amount"
                    className="col-span-5 px-3 py-1.5 bg-[#0C2618] border border-[#1D4A31] rounded text-xs font-mono text-[#FAF3E0]"
                  />
                  <input
                    type="number"
                    min={1}
                    value={t.entries}
                    onChange={(e) =>
                      setTiers((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, entries: Number(e.target.value) } : x))
                      )
                    }
                    placeholder="Entries Earned"
                    className="col-span-5 px-3 py-1.5 bg-[#0C2618] border border-[#1D4A31] rounded text-xs font-mono text-[#FAF3E0]"
                  />
                  <div className="col-span-2 text-right">
                    {tiers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setTiers((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-xs text-red-400 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Qualifying Product Keyword</label>
              <input
                type="text"
                required
                value={productFilter}
                onChange={(e) => setProductFilter(e.target.value)}
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#B7C4BA] mb-1">Description / Rules Summary</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Campaign mechanics & promo period details"
                className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#D4AF37]">
              Official 4-Winner Prize Lineup (Locked to 4 Unique Winners)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {prizes.map((pr, idx) => (
                <div key={idx}>
                  <span className="block text-[11px] text-[#B7C4BA] mb-1">Winner #{idx + 1} Prize</span>
                  <input
                    type="text"
                    required
                    value={pr}
                    onChange={(e) =>
                      setPrizes((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                    }
                    className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-xs text-[#FAF3E0]"
                  />
                </div>
              ))}
            </div>
          </div>

          {feedback && (
            <p className={`text-xs ${feedback.type === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>
              {feedback.text}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-semibold hover:bg-[#E5C158] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {submitting ? 'Creating...' : 'Create Campaign'}
            </button>
          </div>
        </form>
      )}

      {/* Campaign List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {campaigns.length === 0 ? (
          <div className="lg:col-span-2 bg-[#0C2618] border border-[#1D4A31] rounded-xl p-8 text-center text-sm text-[#B7C4BA]">
            No campaigns created yet. Use the form above or enable Demo Data on the Dashboard.
          </div>
        ) : (
          campaigns.map((cmp) => {
            const isSelected = cmp.campaignId === activeCampaignId;
            return (
              <div
                key={cmp.campaignId}
                className={`bg-[#0C2618] border rounded-xl p-5 space-y-4 ${
                  isSelected ? 'border-[#D4AF37]' : 'border-[#1D4A31]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-display font-bold text-[#FAF3E0]">{cmp.name}</h3>
                    <p className="text-xs font-mono text-[#B7C4BA] tabular-nums">
                      {cmp.startDate} to {cmp.endDate} · {cmp.status.replace('_', ' ').toUpperCase()}
                      {cmp.isDemo ? ' · DEMO' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectActiveCampaign(cmp.campaignId)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        isSelected
                          ? 'bg-[#D4AF37] text-[#071910]'
                          : 'border border-[#1D4A31] text-[#B7C4BA] hover:text-[#FAF3E0]'
                      }`}
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      {isSelected ? 'Focused' : 'Focus'}
                    </button>
                    {isAdmin && cmp.status !== 'draw_completed' && (
                      <button
                        type="button"
                        onClick={() => openEdit(cmp)}
                        className="p-1.5 rounded-lg border border-[#1D4A31] text-[#B7C4BA] hover:text-[#D4AF37] cursor-pointer"
                        title="Edit Campaign Rules"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {cmp.description && <p className="text-xs text-[#B7C4BA]">{cmp.description}</p>}

                <div className="text-xs font-mono text-[#FAF3E0] bg-[#071910] border border-[#1D4A31] rounded-lg p-3 flex flex-wrap gap-4 tabular-nums">
                  <span>Mode: {cmp.qualificationMode}</span>
                  <span>Rule: ₱{cmp.pesoPerEntry.toLocaleString()} {cmp.productFilter} = 1 entry</span>
                  <span>Winners: 4 Unique</span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  {cmp.prizes.map((pr, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-[#B7C4BA]">
                      <Trophy className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                      <span className="truncate">
                        <strong className="text-[#FAF3E0]">#{idx + 1}:</strong> {pr}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-[#0C2618] border border-[#D4AF37]/40 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-[#FAF3E0]">Configure Campaign</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-[#B7C4BA] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as CampaignStatus)}
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                >
                  <option value="draft">Draft</option>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="closed">Closed</option>
                  <option value="draw_pending">Draw Pending</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Qualification Mode</label>
                <select
                  value={editMode}
                  onChange={(e) => setEditMode(e.target.value as QualificationMode)}
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                >
                  <option value="accumulated">Mode B — Accumulated</option>
                  <option value="single">Mode A — Single Transaction</option>
                  <option value="tiered">Mode C — Tiered</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">₱ per Entry</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={editPeso}
                  onChange={(e) => setEditPeso(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0]"
                />
              </div>
              {editPrizes.map((p, idx) => (
                <div key={idx}>
                  <label className="block text-xs text-[#B7C4BA] mb-1">Winner #{idx + 1} Prize</label>
                  <input
                    type="text"
                    required
                    value={p}
                    onChange={(e) =>
                      setEditPrizes((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                    }
                    className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-xs text-[#FAF3E0]"
                  />
                </div>
              ))}
              <div>
                <label className="block text-xs text-[#B7C4BA] mb-1">Audit Reason</label>
                <input
                  type="text"
                  required
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="Reason for rule update"
                  className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
                />
              </div>
              {editError && <p className="text-xs text-red-400">{editError}</p>}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-lg border border-[#1D4A31] text-xs text-[#B7C4BA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-xs font-semibold cursor-pointer"
              >
                Save Campaign
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
