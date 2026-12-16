import { useEffect, useMemo, useState } from 'react';
import { Download, FileText, Printer } from 'lucide-react';
import { downloadCsv, downloadPdfReport } from '../lib/exportUtils';
import { computeCampaignParticipantPool, formatPeso } from '../lib/qualificationEngine';
import type {
  AuditLog,
  BonusEntry,
  Campaign,
  Customer,
  DrawWinner,
  Purchase,
} from '../types/rewards';

type ReportKind =
  | 'customer_purchases'
  | 'qualified_participants'
  | 'bonus_entries'
  | 'campaign_performance'
  | 'winners'
  | 'transaction_history'
  | 'audit_logs';

interface ReportsViewProps {
  customers: Customer[];
  campaigns: Campaign[];
  purchases: Purchase[];
  bonusEntries: BonusEntry[];
  drawWinners: DrawWinner[];
  auditLogs: AuditLog[];
  activeCampaignId: string;
}

const REPORT_LABELS: Record<ReportKind, string> = {
  customer_purchases: 'Customer Purchase Report',
  qualified_participants: 'Qualified Participant Report',
  bonus_entries: 'Bonus Entry Report',
  campaign_performance: 'Campaign Performance Report',
  winners: 'Official Winners Report',
  transaction_history: 'Transaction History Report',
  audit_logs: 'Administrative Audit Report',
};

export function ReportsView({
  customers,
  campaigns,
  purchases,
  bonusEntries,
  drawWinners,
  auditLogs,
  activeCampaignId,
}: ReportsViewProps) {
  const [reportKind, setReportKind] = useState<ReportKind>('qualified_participants');
  const [selectedCmpId, setSelectedCmpId] = useState(activeCampaignId || campaigns[0]?.campaignId || '');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    if (!selectedCmpId || !campaigns.some((c) => c.campaignId === selectedCmpId)) {
      setSelectedCmpId(activeCampaignId || campaigns[0]?.campaignId || '');
    }
  }, [activeCampaignId, campaigns, selectedCmpId]);

  const campaign = useMemo(
    () => campaigns.find((c) => c.campaignId === selectedCmpId) || campaigns[0],
    [campaigns, selectedCmpId]
  );

  const reportData = useMemo(() => {
    const inRange = (isoOrDate: string) => {
      const d = isoOrDate.slice(0, 10);
      if (dateFrom && d < dateFrom) return false;
      if (dateTo && d > dateTo) return false;
      return true;
    };

    if (reportKind === 'customer_purchases') {
      const rows = customers.map((c) => {
        const custP = purchases.filter((p) => p.customerId === c.customerId && inRange(p.purchaseDate));
        const verifiedAmt = custP
          .filter((p) => p.paymentStatus === 'paid' && p.verificationStatus === 'verified')
          .reduce((s, p) => s + p.baguigoldAmount, 0);
        return [c.customerId, c.fullName, c.contactNumber, custP.length, formatPeso(verifiedAmt), c.status];
      });
      return {
        headers: ['Customer ID', 'Customer Name', 'Contact', 'Tx Count', 'Verified Baguigold', 'Status'],
        rows,
      };
    }

    if (reportKind === 'qualified_participants') {
      const pool = campaign
        ? computeCampaignParticipantPool(customers, campaign, purchases, bonusEntries)
        : [];
      return {
        headers: ['Customer', 'Verified Baguigold', 'Standard Entries', 'Bonus Entries', 'Total Entries', 'Odds %'],
        rows: pool.map((p) => [
          p.customerName,
          formatPeso(p.eligibleAmount),
          p.standardEntries,
          p.bonusEntries,
          p.totalEntries,
          `${p.probabilityPct}%`,
        ]),
      };
    }

    if (reportKind === 'bonus_entries') {
      const filtered = bonusEntries.filter((b) => inRange(b.createdAt));
      return {
        headers: ['Reference', 'Customer', 'Category', 'Entries', 'Status', 'Issued By', 'Reason'],
        rows: filtered.map((b) => [
          b.referenceId,
          b.customerName,
          b.category,
          b.entries,
          b.approvalStatus,
          b.issuedByName,
          b.reason,
        ]),
      };
    }

    if (reportKind === 'campaign_performance') {
      return {
        headers: ['Campaign', 'Status', 'Mode', 'Verified Revenue', 'Qualified Customers', 'Total Entries', 'Winners'],
        rows: campaigns.map((cmp) => {
          const cmpPurchases = purchases.filter(
            (p) => p.campaignId === cmp.campaignId && p.paymentStatus === 'paid' && p.verificationStatus === 'verified'
          );
          const rev = cmpPurchases.reduce((s, p) => s + p.totalAmount, 0);
          const pool = computeCampaignParticipantPool(customers, cmp, purchases, bonusEntries);
          const entries = pool.reduce((s, x) => s + x.totalEntries, 0);
          const wins = drawWinners.filter((w) => w.campaignId === cmp.campaignId).length;
          return [cmp.name, cmp.status, cmp.qualificationMode, formatPeso(rev), pool.length, entries, wins];
        }),
      };
    }

    if (reportKind === 'winners') {
      const filtered = drawWinners.filter((w) => inRange(w.selectedAt));
      return {
        headers: ['Draw Ref', 'Campaign', 'Position', 'Winner', 'Prize', 'Entries', 'Odds %'],
        rows: filtered.map((w) => [
          w.drawReference,
          w.campaignName,
          `Winner #${w.position}`,
          w.customerName,
          w.prize,
          w.entriesAtDraw,
          `${w.probabilityPct}%`,
        ]),
      };
    }

    if (reportKind === 'transaction_history') {
      const filtered = purchases.filter((p) => inRange(p.purchaseDate));
      return {
        headers: ['Ref #', 'Date', 'Customer', 'Total (₱)', 'Baguigold (₱)', 'Payment', 'Verification'],
        rows: filtered.map((p) => [
          p.referenceNumber,
          p.purchaseDate,
          p.customerName,
          formatPeso(p.totalAmount),
          formatPeso(p.baguigoldAmount),
          p.paymentStatus,
          p.verificationStatus,
        ]),
      };
    }

    const filteredAudits = auditLogs.filter((a) => inRange(a.createdAt));
    return {
      headers: ['Timestamp', 'Action', 'Actor', 'Record Type', 'Summary', 'Reason'],
      rows: filteredAudits.map((a) => [
        new Date(a.createdAt).toLocaleString(),
        a.actionType,
        a.actorName,
        a.recordType,
        a.summary,
        a.reason || '-',
      ]),
    };
  }, [reportKind, customers, campaigns, purchases, bonusEntries, drawWinners, auditLogs, campaign, dateFrom, dateTo]);

  return (
    <div className="space-y-6">
      <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-4 space-y-4 no-print">
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(REPORT_LABELS) as ReportKind[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setReportKind(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                reportKind === key
                  ? 'bg-[#D4AF37] text-[#071910] font-semibold'
                  : 'bg-[#071910] border border-[#1D4A31] text-[#B7C4BA] hover:text-[#FAF3E0]'
              }`}
            >
              {REPORT_LABELS[key]}
            </button>
          ))}
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-[#1D4A31]">
          <div className="flex flex-wrap items-center gap-3">
            {reportKind === 'qualified_participants' && (
              <select
                value={campaign?.campaignId || ''}
                onChange={(e) => setSelectedCmpId(e.target.value)}
                className="px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-xs text-[#FAF3E0]"
              >
                {campaigns.map((c) => (
                  <option key={c.campaignId} value={c.campaignId}>{c.name}</option>
                ))}
              </select>
            )}
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Report start date"
              className="px-2.5 py-1.5 bg-[#071910] border border-[#1D4A31] rounded-lg text-xs text-[#FAF3E0] font-mono"
            />
            <span className="text-xs text-[#B7C4BA]">to</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Report end date"
              className="px-2.5 py-1.5 bg-[#071910] border border-[#1D4A31] rounded-lg text-xs text-[#FAF3E0] font-mono"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1D4A31] text-xs text-[#FAF3E0] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Report
            </button>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  `malacanang-vices-${reportKind}-${new Date().toISOString().slice(0, 10)}.csv`,
                  reportData.headers,
                  reportData.rows
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4AF37]/40 text-xs font-semibold text-[#D4AF37] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() =>
                downloadPdfReport({
                  filename: `malacanang-vices-${reportKind}-${new Date().toISOString().slice(0, 10)}.pdf`,
                  title: REPORT_LABELS[reportKind],
                  subtitle: `${reportData.rows.length} Records`,
                  headers: reportData.headers,
                  rows: reportData.rows,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-xs font-semibold cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Export PDF
            </button>
          </div>
        </div>
      </div>

      <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden print-only-light">
        <div className="px-5 py-4 border-b border-[#1D4A31] flex items-center justify-between">
          <div>
            <h2 className="text-base font-display font-bold text-[#FAF3E0]">
              {REPORT_LABELS[reportKind]}
            </h2>
            <p className="text-xs text-[#B7C4BA] tabular-nums">
              {reportData.rows.length} actual database records
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1D4A31] bg-[#092014] text-[#B7C4BA]">
                {reportData.headers.map((h) => (
                  <th key={h} className="py-3 px-4 font-semibold whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D4A31] font-mono tabular-nums">
              {reportData.rows.length === 0 ? (
                <tr>
                  <td colSpan={reportData.headers.length} className="py-8 text-center font-sans text-[#B7C4BA]">
                    No database records available for this report.
                  </td>
                </tr>
              ) : (
                reportData.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-[#113221]/50">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="py-2.5 px-4 text-[#FAF3E0]">
                        {String(cell)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
