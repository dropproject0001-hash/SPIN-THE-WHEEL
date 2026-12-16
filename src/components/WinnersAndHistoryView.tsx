import { useMemo, useState } from 'react';
import { Award, Download, Eye, Printer, ShieldCheck, Trophy, X } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { downloadCsv, downloadPdfReport } from '../lib/exportUtils';
import { maskCustomerName } from '../lib/qualificationEngine';
import type {
  DrawEntrySnapshot,
  DrawSession,
  DrawWinner,
  SystemSettings,
} from '../types/rewards';

interface WinnersAndHistoryViewProps {
  mode: 'winners' | 'history';
  drawSessions: DrawSession[];
  drawSnapshots: DrawEntrySnapshot[];
  drawWinners: DrawWinner[];
  settings: SystemSettings;
}

export function WinnersAndHistoryView({
  mode,
  drawSessions,
  drawSnapshots,
  drawWinners,
  settings,
}: WinnersAndHistoryViewProps) {
  const [selectedDrawId, setSelectedDrawId] = useState<string>('all');
  const [publicDisplay, setPublicDisplay] = useState(false);
  const [inspectDraw, setInspectDraw] = useState<DrawSession | null>(null);

  const filteredWinners = useMemo(() => {
    const list =
      selectedDrawId === 'all'
        ? drawWinners
        : drawWinners.filter((w) => w.drawId === selectedDrawId);
    return [...list].sort(
      (a, b) => b.selectedAt.localeCompare(a.selectedAt) || a.position - b.position
    );
  }, [drawWinners, selectedDrawId]);

  const handleExportWinnersCsv = () => {
    downloadCsv(
      `malacanang-vices-winners-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Draw Reference',
        'Campaign',
        'Position',
        'Winner Name',
        'Contact (Masked)',
        'Prize',
        'Entries at Draw',
        'Win Odds (%)',
        'Seed Hash',
        'Timestamp',
      ],
      filteredWinners.map((w) => [
        w.drawReference,
        w.campaignName,
        `Winner #${w.position}`,
        w.customerName,
        w.contactMasked,
        w.prize,
        w.entriesAtDraw,
        w.probabilityPct,
        w.selectionSeedHash,
        w.selectedAt,
      ])
    );
  };

  const handleExportWinnersPdf = () => {
    downloadPdfReport({
      filename: `malacanang-vices-official-winners-${new Date().toISOString().slice(0, 10)}.pdf`,
      title: 'Official Four-Winner Draw Results',
      subtitle: `${filteredWinners.length} Winner Records`,
      headers: ['Draw Ref', 'Campaign', 'Pos', 'Winner', 'Prize', 'Entries', 'Odds %', 'Timestamp'],
      rows: filteredWinners.map((w) => [
        w.drawReference,
        w.campaignName,
        `#${w.position}`,
        w.customerName,
        w.prize,
        w.entriesAtDraw,
        `${w.probabilityPct}%`,
        new Date(w.selectedAt).toLocaleString(),
      ]),
    });
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedDrawId}
            onChange={(e) => setSelectedDrawId(e.target.value)}
            className="px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
          >
            <option value="all">All Completed Draws ({drawSessions.length})</option>
            {drawSessions.map((d) => (
              <option key={d.drawId} value={d.drawId}>
                {d.drawReference} · {d.campaignName}
              </option>
            ))}
          </select>

          {mode === 'winners' && (
            <button
              type="button"
              onClick={() => setPublicDisplay((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                publicDisplay
                  ? 'bg-[#D4AF37] border-[#D4AF37] text-[#071910]'
                  : 'border-[#1D4A31] text-[#FAF3E0] hover:border-[#D4AF37]/50'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              {publicDisplay ? 'Exit Public Showcase' : 'Public Display Showcase'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1D4A31] text-xs text-[#FAF3E0] hover:border-[#D4AF37]/50 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
          <button
            type="button"
            onClick={handleExportWinnersCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4AF37]/40 text-xs font-semibold text-[#D4AF37] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={handleExportWinnersPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            PDF
          </button>
        </div>
      </div>

      {mode === 'winners' ? (
        publicDisplay ? (
          <div className="bg-[#0C2618] border-2 border-[#D4AF37] rounded-2xl p-8 space-y-6 text-center">
            <div className="flex flex-col items-center gap-3">
              <BrandMark className="w-28 h-28" />
              <h2 className="text-2xl font-display font-bold text-[#D4AF37]">
                Official Winners Announcement
              </h2>
              <p className="text-xs text-[#B7C4BA]">
                Malacañang Vices · Buong N.E. — Trusted Plug
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-left">
              {filteredWinners.slice(0, 8).map((w) => (
                <div
                  key={w.winnerId}
                  className="bg-[#071910] border border-[#D4AF37]/40 rounded-xl p-5 space-y-1.5"
                >
                  <p className="text-xs font-mono font-bold text-[#D4AF37]">
                    WINNER #{w.position} · {w.drawReference}
                  </p>
                  <p className="text-xl font-display font-bold text-[#FAF3E0]">
                    {settings.publicMaskNames ? maskCustomerName(w.customerName) : w.customerName}
                  </p>
                  <p className="text-sm text-[#D4AF37] font-semibold">{w.prize}</p>
                  <p className="text-xs text-[#B7C4BA]">
                    {w.campaignName} · {new Date(w.selectedAt).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredWinners.length === 0 ? (
              <div className="md:col-span-2 bg-[#0C2618] border border-[#1D4A31] rounded-xl p-8 text-center text-sm text-[#B7C4BA]">
                No official winners recorded yet. Complete a 4-winner draw on the Spin the Wheel page.
              </div>
            ) : (
              filteredWinners.map((w) => (
                <div
                  key={w.winnerId}
                  className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 flex items-start justify-between gap-4 print-only-light"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-mono text-[#D4AF37]">
                      <Award className="w-4 h-4" />
                      <span className="font-bold">WINNER #{w.position}</span>
                      <span>· {w.drawReference}</span>
                    </div>
                    <h3 className="text-lg font-display font-bold text-[#FAF3E0]">
                      {w.customerName}
                    </h3>
                    <p className="text-sm font-semibold text-[#D4AF37]">{w.prize}</p>
                    <p className="text-xs text-[#B7C4BA]">
                      {w.campaignName} · Contact {w.contactMasked}
                    </p>
                    <p className="text-[11px] font-mono text-[#B7C4BA]/80 tabular-nums">
                      Selected {new Date(w.selectedAt).toLocaleString()} · Seed {w.selectionSeedHash.slice(0, 12)}
                    </p>
                  </div>
                  <div className="text-right font-mono text-xs tabular-nums shrink-0">
                    <p className="text-[#FAF3E0] font-semibold">{w.entriesAtDraw} entries</p>
                    <p className="text-[#B7C4BA]">{w.probabilityPct}% odds</p>
                  </div>
                </div>
              ))
            )}
          </div>
        )
      ) : (
        /* Draw History Archive */
        <div className="space-y-4">
          {drawSessions.length === 0 ? (
            <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-8 text-center text-sm text-[#B7C4BA]">
              No completed draws archived yet.
            </div>
          ) : (
            drawSessions.map((session) => {
              const sessionWinners = drawWinners
                .filter((w) => w.drawId === session.drawId)
                .sort((a, b) => a.position - b.position);
              return (
                <div
                  key={session.drawId}
                  className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1D4A31] pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                        <h3 className="text-base font-display font-bold text-[#FAF3E0]">
                          {session.drawReference} · {session.campaignName}
                        </h3>
                      </div>
                      <p className="text-xs font-mono text-[#B7C4BA] tabular-nums mt-0.5">
                        Executed {new Date(session.executedAt).toLocaleString()} by {session.executedByName} · {session.algorithmVersion}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInspectDraw(session)}
                      className="px-3 py-1.5 rounded-lg border border-[#D4AF37]/40 text-xs font-semibold text-[#D4AF37] hover:bg-[#113221] cursor-pointer shrink-0"
                    >
                      Inspect Frozen Snapshot ({session.totalEligibleCustomers})
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {sessionWinners.map((w) => (
                      <div
                        key={w.winnerId}
                        className="bg-[#071910] border border-[#1D4A31] rounded-lg p-3 space-y-1"
                      >
                        <p className="text-[11px] font-mono font-bold text-[#D4AF37]">
                          <Trophy className="w-3 h-3 inline mr-1" />
                          WINNER #{w.position}
                        </p>
                        <p className="text-sm font-semibold text-[#FAF3E0]">{w.customerName}</p>
                        <p className="text-xs text-[#B7C4BA] truncate">{w.prize}</p>
                      </div>
                    ))}
                  </div>

                  <p className="text-[11px] font-mono text-[#B7C4BA] break-all">
                    Selection Proof: {session.selectionProof}
                  </p>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Frozen Snapshot Inspector Modal */}
      {inspectDraw && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#0C2618] border border-[#D4AF37]/40 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#1D4A31] pb-3">
              <div>
                <h3 className="text-base font-display font-bold text-[#FAF3E0]">
                  Frozen Participant Snapshot · {inspectDraw.drawReference}
                </h3>
                <p className="text-xs font-mono text-[#B7C4BA] tabular-nums">
                  {inspectDraw.totalEligibleCustomers} unique participants · {inspectDraw.totalEligibleEntries} total entries
                </p>
              </div>
              <button type="button" onClick={() => setInspectDraw(null)} className="text-[#B7C4BA] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1D4A31] text-[#B7C4BA]">
                  <th className="py-2">Customer</th>
                  <th className="py-2 text-right">Standard</th>
                  <th className="py-2 text-right">Bonus</th>
                  <th className="py-2 text-right">Total</th>
                  <th className="py-2 text-right">Odds %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D4A31] font-mono tabular-nums">
                {drawSnapshots
                  .filter((s) => s.drawId === inspectDraw.drawId)
                  .sort((a, b) => b.totalEntries - a.totalEntries)
                  .map((s) => (
                    <tr key={s.snapshotId}>
                      <td className="py-2 font-sans text-[#FAF3E0]">{s.customerName}</td>
                      <td className="py-2 text-right text-[#B7C4BA]">{s.standardEntries}</td>
                      <td className="py-2 text-right text-[#B7C4BA]">{s.bonusEntries}</td>
                      <td className="py-2 text-right text-[#D4AF37] font-bold">{s.totalEntries}</td>
                      <td className="py-2 text-right text-[#FAF3E0]">{s.probabilityPct}%</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
