import { useMemo, useState } from 'react';
import { Send, Shield, Sparkles } from 'lucide-react';
import { auth } from '../lib/firebase';
import { computeCampaignParticipantPool } from '../lib/qualificationEngine';
import type {
  AuditLog,
  BonusEntry,
  Campaign,
  Customer,
  DrawSession,
  DrawWinner,
  Purchase,
  UserProfile,
} from '../types/rewards';

interface AiAssistantViewProps {
  actor: UserProfile;
  customers: Customer[];
  campaigns: Campaign[];
  purchases: Purchase[];
  bonusEntries: BonusEntry[];
  drawSessions: DrawSession[];
  drawWinners: DrawWinner[];
  auditLogs: AuditLog[];
  activeCampaignId: string;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

const SUGGESTED_PROMPTS = [
  'Who are the qualified customers and how many entries does each have?',
  'Which purchases are still pending verification?',
  'How many bonus slots were issued this week?',
  'Show the four winners of the previous campaign.',
  'Generate a campaign performance report with anomaly checks.',
];

export function AiAssistantView({
  actor,
  customers,
  campaigns,
  purchases,
  bonusEntries,
  drawSessions,
  drawWinners,
  auditLogs,
  activeCampaignId,
}: AiAssistantViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      text: 'Purchase Rewards Intelligence is ready. Ask about customer eligibility, pending Baguigold verifications, bonus slot audits, anomaly checks, or campaign performance based strictly on live records.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeCampaign = useMemo(
    () => campaigns.find((c) => c.campaignId === activeCampaignId) || campaigns[0],
    [campaigns, activeCampaignId]
  );

  // Build compact grounded snapshot from actual authorized Firestore records (zero PII phone/email leakage if viewer)
  const contextSnapshot = useMemo(() => {
    const includeContact = actor.role === 'super_admin' || actor.role === 'admin' || actor.role === 'staff';
    const pool = activeCampaign
      ? computeCampaignParticipantPool(customers, activeCampaign, purchases, bonusEntries)
      : [];

    return {
      generatedAt: new Date().toISOString(),
      operatorRole: actor.role,
      activeCampaign: activeCampaign
        ? {
            campaignId: activeCampaign.campaignId,
            name: activeCampaign.name,
            status: activeCampaign.status,
            qualificationMode: activeCampaign.qualificationMode,
            pesoPerEntry: activeCampaign.pesoPerEntry,
            productFilter: activeCampaign.productFilter,
          }
        : null,
      counts: {
        customers: customers.length,
        campaigns: campaigns.length,
        purchases: purchases.length,
        pendingVerifications: purchases.filter((p) => p.verificationStatus === 'pending' && p.paymentStatus !== 'cancelled').length,
        approvedBonuses: bonusEntries.filter((b) => b.approvalStatus === 'approved').length,
        completedDraws: drawSessions.length,
      },
      qualifiedParticipants: pool.slice(0, 60).map((p) => ({
        customerId: p.customerId,
        customerName: p.customerName,
        eligibleBaguigoldAmount: p.eligibleAmount,
        standardEntries: p.standardEntries,
        bonusEntries: p.bonusEntries,
        totalEntries: p.totalEntries,
        probabilityPct: p.probabilityPct,
        rule: p.calculationDetail,
      })),
      customers: customers.slice(0, 60).map((c) => ({
        customerId: c.customerId,
        fullName: c.fullName,
        status: c.status,
        ...(includeContact ? { contactNumber: c.contactNumber } : {}),
      })),
      purchases: purchases.slice(0, 80).map((p) => ({
        referenceNumber: p.referenceNumber,
        customerId: p.customerId,
        customerName: p.customerName,
        campaignId: p.campaignId,
        purchaseDate: p.purchaseDate,
        totalAmount: p.totalAmount,
        baguigoldAmount: p.baguigoldAmount,
        paymentStatus: p.paymentStatus,
        verificationStatus: p.verificationStatus,
      })),
      bonusEntries: bonusEntries.slice(0, 60).map((b) => ({
        referenceId: b.referenceId,
        customerName: b.customerName,
        entries: b.entries,
        category: b.category,
        approvalStatus: b.approvalStatus,
        reason: b.reason,
        createdAt: b.createdAt,
      })),
      drawWinners: drawWinners.slice(0, 20).map((w) => ({
        drawReference: w.drawReference,
        campaignName: w.campaignName,
        position: w.position,
        customerName: w.customerName,
        prize: w.prize,
        entriesAtDraw: w.entriesAtDraw,
        probabilityPct: w.probabilityPct,
        selectedAt: w.selectedAt,
      })),
      recentAuditActions: auditLogs.slice(0, 20).map((a) => ({
        actionType: a.actionType,
        actorName: a.actorName,
        summary: a.summary,
        createdAt: a.createdAt,
      })),
    };
  }, [actor.role, activeCampaign, customers, campaigns, purchases, bonusEntries, drawSessions, drawWinners, auditLogs]);

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;
    setErrorMsg(null);
    const nextHistory = [...messages, { role: 'user' as const, text: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Authentication session required.');

      const res = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          question: trimmed,
          contextSnapshot,
          history: nextHistory.slice(-6),
        }),
      });

      const rawText = await res.text();
      let data: { answer?: string; error?: string } | null = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!data) {
        throw new Error(
          `AI Assistant backend is unavailable in this preview mode (HTTP ${res.status}). Open the live Development URL to query Gemini.`
        );
      }
      if (!res.ok) {
        throw new Error(data.error || `AI Assistant request failed (HTTP ${res.status}).`);
      }
      if (!data.answer) {
        throw new Error('AI Assistant returned an empty answer.');
      }

      setMessages((prev) => [...prev, { role: 'assistant', text: data.answer as string }]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach AI Assistant.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#0C2618] border border-[#D4AF37]/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#113221] border border-[#D4AF37]/40 flex items-center justify-center">
            <Sparkles className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-[#FAF3E0]">
              Purchase Rewards Intelligence
            </h2>
            <p className="text-xs text-[#B7C4BA]">
              Grounded read-only analyst · Never fabricates records or influences draw randomness
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-emerald-400">
          <Shield className="w-3.5 h-3.5" />
          <span>Authorized Snapshot Bound</span>
        </div>
      </div>

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-2">
        {SUGGESTED_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => sendQuestion(q)}
            className="px-3 py-1.5 rounded-lg bg-[#0C2618] border border-[#1D4A31] hover:border-[#D4AF37]/50 text-xs text-[#FAF3E0] transition-colors cursor-pointer text-left"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Chat Thread */}
      <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl flex flex-col h-[500px]">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-3xl rounded-xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[#D4AF37] text-[#071910] font-medium'
                    : 'bg-[#071910] border border-[#1D4A31] text-[#FAF3E0]'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="bg-[#071910] border border-[#1D4A31] rounded-xl px-4 py-3 text-xs text-[#D4AF37] font-mono">
                Analyzing live database snapshot...
              </div>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="px-5 py-2 bg-red-950/50 border-t border-red-500/40 text-xs text-red-200">
            {errorMsg}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          className="p-4 border-t border-[#1D4A31] flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about eligibility, pending verifications, bonus slots, or campaign performance..."
            className="flex-1 px-4 py-2.5 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] focus:outline-none focus:border-[#D4AF37]"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-semibold hover:bg-[#E5C158] disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
}
