import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Download,
  RefreshCw,
  Search,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { computeCampaignParticipantPool, formatPeso } from '../lib/qualificationEngine';
import { downloadCsv } from '../lib/exportUtils';
import type {
  AuditLog,
  BonusEntry,
  Campaign,
  Customer,
  DrawSession,
  DrawWinner,
  NavSection,
  Purchase,
  SystemSettings,
  UserRole,
} from '../types/rewards';

interface DashboardViewProps {
  customers: Customer[];
  campaigns: Campaign[];
  purchases: Purchase[];
  bonusEntries: BonusEntry[];
  drawSessions: DrawSession[];
  drawWinners: DrawWinner[];
  auditLogs: AuditLog[];
  settings: SystemSettings;
  activeCampaignId: string;
  userRole: UserRole;
  demoBusy: boolean;
  onToggleDemoData: (load: boolean) => void;
  onNavigate: (section: NavSection) => void;
  onRefresh: () => void;
}

export function DashboardView({
  customers,
  campaigns,
  purchases,
  bonusEntries,
  drawSessions,
  drawWinners,
  auditLogs,
  settings,
  activeCampaignId,
  userRole,
  demoBusy,
  onToggleDemoData,
  onNavigate,
  onRefresh,
}: DashboardViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const activeCampaign = useMemo(
    () =>
      campaigns.find((c) => c.campaignId === activeCampaignId) ||
      campaigns.find((c) => c.status === 'active') ||
      campaigns[0],
    [campaigns, activeCampaignId]
  );

  const filteredPurchases = useMemo(() => {
    return purchases.filter((p) => {
      const d = p.purchaseDate.slice(0, 10);
      if (dateFrom && d < dateFrom) return false;
      if (dateTo && d > dateTo) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          p.customerName.toLowerCase().includes(q) ||
          p.referenceNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [purchases, dateFrom, dateTo, searchTerm]);

  const stats = useMemo(() => {
    const verifiedPurchases = filteredPurchases.filter(
      (p) => p.paymentStatus === 'paid' && p.verificationStatus === 'verified'
    );
    const verifiedRevenue = verifiedPurchases.reduce((s, p) => s + p.totalAmount, 0);
    const pendingVerifications = filteredPurchases.filter(
      (p) => p.verificationStatus === 'pending' && p.paymentStatus !== 'cancelled'
    );

    let totalStandardEntries = 0;
    let totalBonusEntries = 0;
    let qualifiedCount = 0;
    let pool: ReturnType<typeof computeCampaignParticipantPool> = [];

    if (activeCampaign) {
      pool = computeCampaignParticipantPool(customers, activeCampaign, purchases, bonusEntries);
      qualifiedCount = pool.length;
      totalStandardEntries = pool.reduce((s, p) => s + p.standardEntries, 0);
      totalBonusEntries = pool.reduce((s, p) => s + p.bonusEntries, 0);
    } else {
      totalBonusEntries = bonusEntries
        .filter((b) => b.approvalStatus === 'approved')
        .reduce((s, b) => s + b.entries, 0);
    }

    return {
      totalCustomers: customers.filter((c) => c.status !== 'archived').length,
      totalTransactions: filteredPurchases.length,
      verifiedRevenue,
      qualifiedCount,
      totalStandardEntries,
      totalBonusEntries,
      totalCampaignEntries: totalStandardEntries + totalBonusEntries,
      completedDraws: drawSessions.length,
      totalWinners: drawWinners.length,
      pendingVerifications,
      pool,
    };
  }, [customers, filteredPurchases, purchases, bonusEntries, activeCampaign, drawSessions, drawWinners]);

  const canManage = userRole === 'super_admin' || userRole === 'admin';

  const handleExportSummary = () => {
    downloadCsv(
      `malacanang-vices-summary-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Metric', 'Value'],
      [
        ['Total Active Customers', stats.totalCustomers],
        ['Transactions (Filtered)', stats.totalTransactions],
        ['Verified Revenue (PHP)', stats.verifiedRevenue],
        ['Qualified Participants (Active Campaign)', stats.qualifiedCount],
        ['Standard Entries', stats.totalStandardEntries],
        ['Bonus Entries', stats.totalBonusEntries],
        ['Completed Draws', stats.completedDraws],
        ['Total Official Winners', stats.totalWinners],
      ]
    );
  };

  return (
    <div className="space-y-6">
      {/* Toolbar & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-[#0C2618] border border-[#D4AF37]/20 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#B7C4BA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search customer or reference..."
              className="pl-9 pr-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] placeholder:text-[#B7C4BA]/60 focus:outline-none focus:border-[#D4AF37] w-64"
            />
          </div>
          <div className="flex items-center gap-2 text-xs text-[#B7C4BA]">
            <Calendar className="w-4 h-4 text-[#D4AF37]" />
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Date from"
              className="bg-[#071910] border border-[#1D4A31] rounded-lg px-2.5 py-1.5 text-xs text-[#FAF3E0] tabular-nums focus:outline-none focus:border-[#D4AF37]"
            />
            <span>to</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Date to"
              className="bg-[#071910] border border-[#1D4A31] rounded-lg px-2.5 py-1.5 text-xs text-[#FAF3E0] tabular-nums focus:outline-none focus:border-[#D4AF37]"
            />
            {(dateFrom || dateTo || searchTerm) && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                  setSearchTerm('');
                }}
                className="text-xs text-[#D4AF37] hover:underline cursor-pointer whitespace-nowrap"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canManage && (
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => onToggleDemoData(!settings.demoLoaded)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                settings.demoLoaded
                  ? 'bg-[#1D4A31] border-[#D4AF37]/40 text-[#FAF3E0] hover:bg-[#275F40]'
                  : 'bg-[#071910] border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#113221]'
              }`}
            >
              {demoBusy
                ? 'Updating Demo Data...'
                : settings.demoLoaded
                  ? 'Clear Demo Data'
                  : 'Load Demo Data'}
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#071910] border border-[#1D4A31] text-[#FAF3E0] hover:border-[#D4AF37]/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Records
          </button>
          <button
            type="button"
            onClick={handleExportSummary}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#071910] hover:bg-[#E5C158] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Empty Workspace Onboarding Banner */}
      {customers.length === 0 && campaigns.length === 0 && (
        <div className="bg-[#0C2618] border border-[#D4AF37]/30 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-lg font-display font-bold text-[#FAF3E0]">
              Clean Production Workspace Ready
            </h2>
            <p className="text-sm text-[#B7C4BA] max-w-2xl">
              No live customers or campaigns have been recorded yet. Create your first Baguigold rewards campaign (₱1,000 = 1 entry) or load the isolated Demo Dataset to test the four-winner spin wheel immediately.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {canManage && (
              <>
                <button
                  type="button"
                  disabled={demoBusy}
                  onClick={() => onToggleDemoData(true)}
                  className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-semibold hover:bg-[#E5C158] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {demoBusy ? 'Loading...' : 'Load Demo Data'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('campaigns')}
                  className="px-4 py-2 rounded-lg border border-[#D4AF37]/40 text-[#FAF3E0] text-sm font-medium hover:bg-[#113221] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Create Campaign
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* KPI Grid (9 core metrics from database) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-1">
          <p className="text-xs text-[#B7C4BA]">Total Customers · Active Directory</p>
          <p className="text-2xl font-mono font-bold text-[#FAF3E0] tabular-nums">
            {stats.totalCustomers.toLocaleString()}
          </p>
          <p className="text-xs text-[#B7C4BA]/80">Verified customer records</p>
        </div>

        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-1">
          <p className="text-xs text-[#B7C4BA]">Verified Purchase Revenue</p>
          <p className="text-2xl font-mono font-bold text-[#D4AF37] tabular-nums">
            {formatPeso(stats.verifiedRevenue)}
          </p>
          <p className="text-xs text-[#B7C4BA]/80 tabular-nums">
            {stats.totalTransactions} logged transactions · {stats.pendingVerifications.length} pending
          </p>
        </div>

        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-1">
          <p className="text-xs text-[#B7C4BA]">Qualified Participants</p>
          <p className="text-2xl font-mono font-bold text-[#FAF3E0] tabular-nums">
            {stats.qualifiedCount.toLocaleString()}
          </p>
          <p className="text-xs text-[#B7C4BA]/80">
            {activeCampaign ? `${activeCampaign.name}` : 'No active campaign selected'}
          </p>
        </div>

        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-1">
          <p className="text-xs text-[#B7C4BA]">Standard Spin Entries (₱1,000 Baguigold)</p>
          <p className="text-2xl font-mono font-bold text-[#FAF3E0] tabular-nums">
            {stats.totalStandardEntries.toLocaleString()}
          </p>
          <p className="text-xs text-[#B7C4BA]/80">Earned from verified Baguigold purchases</p>
        </div>

        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-1">
          <p className="text-xs text-[#B7C4BA]">Promotional Bonus Slots</p>
          <p className="text-2xl font-mono font-bold text-[#FAF3E0] tabular-nums">
            {stats.totalBonusEntries.toLocaleString()}
          </p>
          <p className="text-xs text-[#B7C4BA]/80 tabular-nums">
            Combined campaign pool: {stats.totalCampaignEntries.toLocaleString()} entries
          </p>
        </div>

        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-1">
          <p className="text-xs text-[#B7C4BA]">Completed Draws &amp; Official Winners</p>
          <p className="text-2xl font-mono font-bold text-[#D4AF37] tabular-nums">
            {stats.completedDraws} Draws · {stats.totalWinners} Winners
          </p>
          <p className="text-xs text-[#B7C4BA]/80">4 unique winners per completed draw</p>
        </div>
      </div>

      {/* Quick Action Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('customers')}
          className="flex items-center justify-between p-4 bg-[#113221] border border-[#1D4A31] hover:border-[#D4AF37]/50 rounded-xl text-left transition-colors cursor-pointer"
        >
          <div>
            <p className="text-sm font-semibold text-[#FAF3E0]">Register Customer</p>
            <p className="text-xs text-[#B7C4BA]">Add &amp; verify customer profile</p>
          </div>
          <Users className="w-4 h-4 text-[#D4AF37] shrink-0" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('purchases')}
          className="flex items-center justify-between p-4 bg-[#113221] border border-[#1D4A31] hover:border-[#D4AF37]/50 rounded-xl text-left transition-colors cursor-pointer"
        >
          <div>
            <p className="text-sm font-semibold text-[#FAF3E0]">Encode Baguigold Purchase</p>
            <p className="text-xs text-[#B7C4BA]">₱1,000 = 1 entry (default)</p>
          </div>
          <ArrowRight className="w-4 h-4 text-[#D4AF37] shrink-0" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('spin_wheel')}
          className="flex items-center justify-between p-4 bg-[#113221] border border-[#D4AF37]/40 hover:bg-[#17412B] rounded-xl text-left transition-colors cursor-pointer"
        >
          <div>
            <p className="text-sm font-semibold text-[#D4AF37]">Launch Spin the Wheel</p>
            <p className="text-xs text-[#B7C4BA]">
              {stats.qualifiedCount >= 4 ? `${stats.qualifiedCount} ready for 4-winner draw` : 'Requires 4+ qualified customers'}
            </p>
          </div>
          <Trophy className="w-4 h-4 text-[#D4AF37] shrink-0" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('ai_assistant')}
          className="flex items-center justify-between p-4 bg-[#113221] border border-[#1D4A31] hover:border-[#D4AF37]/50 rounded-xl text-left transition-colors cursor-pointer"
        >
          <div>
            <p className="text-sm font-semibold text-[#FAF3E0]">Ask Rewards Intelligence</p>
            <p className="text-xs text-[#B7C4BA]">Analyze eligibility &amp; anomalies</p>
          </div>
          <Sparkles className="w-4 h-4 text-[#D4AF37] shrink-0" />
        </button>
      </div>

      {/* Activity Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pending Verification & Recent Purchases */}
        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1D4A31] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#FAF3E0]">Recent Purchases &amp; Pending Verification</h3>
              <p className="text-xs text-[#B7C4BA]">
                {stats.pendingVerifications.length} awaiting verification
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('purchase_logs')}
              className="text-xs font-medium text-[#D4AF37] hover:underline cursor-pointer"
            >
              View All Logs
            </button>
          </div>
          <div className="divide-y divide-[#1D4A31]">
            {filteredPurchases.slice(0, 6).length === 0 ? (
              <p className="p-5 text-sm text-[#B7C4BA]">No purchase transactions recorded yet.</p>
            ) : (
              filteredPurchases.slice(0, 6).map((p) => (
                <div key={p.purchaseId} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#FAF3E0] truncate">{p.customerName}</p>
                    <p className="text-xs text-[#B7C4BA] font-mono tabular-nums truncate">
                      {p.referenceNumber} · {p.purchaseDate} · {p.paymentStatus} / {p.verificationStatus}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-mono font-semibold text-[#D4AF37] tabular-nums">
                      {formatPeso(p.baguigoldAmount)}
                    </p>
                    <p className="text-xs text-[#B7C4BA] tabular-nums">
                      Total {formatPeso(p.totalAmount)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Qualified Leaderboard & Recent Audit Activity */}
        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1D4A31] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#FAF3E0]">Top Qualified Participants &amp; Odds</h3>
              <p className="text-xs text-[#B7C4BA]">
                {activeCampaign ? activeCampaign.name : 'Select an active campaign'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('qualified_participants')}
              className="text-xs font-medium text-[#D4AF37] hover:underline cursor-pointer"
            >
              Full Roster
            </button>
          </div>
          <div className="divide-y divide-[#1D4A31]">
            {stats.pool.slice(0, 6).length === 0 ? (
              <p className="p-5 text-sm text-[#B7C4BA]">
                No qualified participants yet. Verify paid Baguigold purchases of ₱1,000+ or issue bonus slots.
              </p>
            ) : (
              stats.pool.slice(0, 6).map((entry) => (
                <div key={entry.customerId} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#FAF3E0] truncate">{entry.customerName}</p>
                    <p className="text-xs text-[#B7C4BA] font-mono tabular-nums">
                      {entry.standardEntries} std · {entry.bonusEntries} bonus · {formatPeso(entry.eligibleAmount)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-mono font-semibold text-[#D4AF37] tabular-nums">
                      {entry.totalEntries} entries
                    </p>
                    <p className="text-xs text-[#B7C4BA] font-mono tabular-nums">
                      {entry.probabilityPct}% odds
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Winners & Admin Audit Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1D4A31] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#FAF3E0]">Recent Draw Winners</h3>
            <button
              type="button"
              onClick={() => onNavigate('winners')}
              className="text-xs font-medium text-[#D4AF37] hover:underline cursor-pointer"
            >
              Winners Board
            </button>
          </div>
          <div className="divide-y divide-[#1D4A31]">
            {drawWinners.slice(0, 4).length === 0 ? (
              <p className="p-5 text-sm text-[#B7C4BA]">No completed draw winners recorded yet.</p>
            ) : (
              drawWinners.slice(0, 4).map((w) => (
                <div key={w.winnerId} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-[#FAF3E0]">
                      Winner #{w.position} · {w.customerName}
                    </p>
                    <p className="text-xs text-[#B7C4BA]">
                      {w.campaignName} · {w.drawReference}
                    </p>
                  </div>
                  <p className="text-xs font-semibold text-[#D4AF37] text-right">{w.prize}</p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1D4A31] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#FAF3E0]">Recent Administrative Audit Log</h3>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-xs font-medium text-[#D4AF37] hover:underline cursor-pointer"
            >
              Audit Explorer
            </button>
          </div>
          <div className="divide-y divide-[#1D4A31]">
            {auditLogs.slice(0, 4).length === 0 ? (
              <p className="p-5 text-sm text-[#B7C4BA]">Audit trail will populate automatically as actions occur.</p>
            ) : (
              auditLogs.slice(0, 4).map((log) => (
                <div key={log.auditId} className="px-5 py-3 space-y-0.5">
                  <p className="text-sm text-[#FAF3E0] truncate">{log.summary}</p>
                  <p className="text-xs text-[#B7C4BA] font-mono tabular-nums">
                    {log.actionType} · {log.actorName} · {new Date(log.createdAt).toLocaleString()}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
