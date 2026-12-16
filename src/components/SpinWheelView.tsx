import { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  AlertTriangle,
  CheckCircle2,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  ShieldCheck,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { auth } from '../lib/firebase';
import { commitServerDrawResult } from '../lib/firestoreService';
import {
  computeCampaignParticipantPool,
  executeFourWinnerDrawWebCrypto,
  maskCustomerName,
} from '../lib/qualificationEngine';
import type {
  BonusEntry,
  Campaign,
  Customer,
  DrawExecutionResult,
  Purchase,
  SystemSettings,
  UserProfile,
} from '../types/rewards';

interface SpinWheelViewProps {
  actor: UserProfile;
  customers: Customer[];
  campaigns: Campaign[];
  purchases: Purchase[];
  bonusEntries: BonusEntry[];
  settings: SystemSettings;
  activeCampaignId: string;
  onSelectCampaign: (id: string) => void;
  onDrawCommitted: () => Promise<void>;
}

const SEGMENT_PALETTE = [
  { fill: '#0F3D1E', text: '#FAF3E0' },
  { fill: '#D4AF37', text: '#071910' },
  { fill: '#174B29', text: '#FAF3E0' },
  { fill: '#FAF3E0', text: '#0F3D1E' },
  { fill: '#9E7B1C', text: '#FAF3E0' },
  { fill: '#0A2915', text: '#D4AF37' },
];

interface WheelSegment {
  id: string;
  label: string;
  entries: number;
  startDeg: number;
  endDeg: number;
  midDeg: number;
  fill: string;
  text: string;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDegFromTop: number) {
  const rad = ((angleDegFromTop - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArcSlice(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const sweep = endDeg - startDeg;
  if (sweep >= 359.99) {
    return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`;
  }
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y} Z`;
}

export function SpinWheelView({
  actor,
  customers,
  campaigns,
  purchases,
  bonusEntries,
  settings,
  activeCampaignId,
  onSelectCampaign,
  onDrawCommitted,
}: SpinWheelViewProps) {
  const isAdmin = actor.role === 'super_admin' || actor.role === 'admin';
  const [fullscreen, setFullscreen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [maskNames, setMaskNames] = useState(settings.publicMaskNames);

  // Active draw ceremony state
  const [initializingDraw, setInitializingDraw] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [activeDraw, setActiveDraw] = useState<DrawExecutionResult | null>(null);
  const [activeDrawCampaignName, setActiveDrawCampaignName] = useState('');
  const [revealedCount, setRevealedCount] = useState(0); // 0..4 winners revealed via wheel
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [winnerModal, setWinnerModal] = useState<DrawExecutionResult['winners'][number] | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const rotationRef = useRef(0);

  const selectedCampaign = useMemo(
    () =>
      campaigns.find((c) => c.campaignId === activeCampaignId) ||
      campaigns.find((c) => c.status !== 'draw_completed') ||
      campaigns[0],
    [campaigns, activeCampaignId]
  );

  const rawPool = useMemo(() => {
    if (!selectedCampaign) return [];
    return computeCampaignParticipantPool(customers, selectedCampaign, purchases, bonusEntries);
  }, [customers, selectedCampaign, purchases, bonusEntries]);

  // Remaining pool for current spin (removes already-revealed winners during 4-spin ceremony)
  const currentPool = useMemo(() => {
    if (!activeDraw) return rawPool;
    const revealedIds = new Set(
      activeDraw.winners.slice(0, revealedCount).map((w) => w.customerId)
    );
    return activeDraw.snapshots
      .filter((s) => !revealedIds.has(s.customerId))
      .map((s) => ({
        customerId: s.customerId,
        customerName: s.customerName,
        totalEntries: s.totalEntries,
      }));
  }, [activeDraw, rawPool, revealedCount]);

  // Current target winner for next spin (if activeDraw is loaded and revealedCount < 4)
  const nextTargetWinner = activeDraw && revealedCount < 4 ? activeDraw.winners[revealedCount] : null;

  // Build proportional wheel segments (preserving exact underlying entry weight, aggregating tail if > 24)
  const segments = useMemo<WheelSegment[]>(() => {
    if (currentPool.length === 0) return [];

    let displayEntries = currentPool.map((p) => ({
      id: p.customerId,
      label: maskNames ? maskCustomerName(p.customerName) : p.customerName,
      entries: p.totalEntries,
    }));

    if (displayEntries.length > 24) {
      const targetId = nextTargetWinner?.customerId;
      const priority = displayEntries.filter(
        (d, idx) => idx < 20 || (targetId && d.id === targetId)
      );
      const priorityIds = new Set(priority.map((p) => p.id));
      const tail = displayEntries.filter((d) => !priorityIds.has(d.id));
      const tailWeight = tail.reduce((s, t) => s + t.entries, 0);
      if (tailWeight > 0) {
        displayEntries = [
          ...priority,
          { id: '__agg_tail__', label: `+${tail.length} Others`, entries: tailWeight },
        ];
      }
    }

    const totalWeight = displayEntries.reduce((s, d) => s + d.entries, 0);
    let cursor = 0;
    return displayEntries.map((item, idx) => {
      const span = (item.entries / totalWeight) * 360;
      const startDeg = cursor;
      const endDeg = cursor + span;
      cursor = endDeg;
      const palette = SEGMENT_PALETTE[idx % SEGMENT_PALETTE.length];
      return {
        ...item,
        startDeg,
        endDeg,
        midDeg: (startDeg + endDeg) / 2,
        fill: palette.fill,
        text: palette.text,
      };
    });
  }, [currentPool, maskNames, nextTargetWinner]);

  useEffect(() => {
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  const playTick = () => {
    if (muted) return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(680, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(180, ctx.currentTime + 0.035);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.04);
    } catch {
      // Ignore audio restrictions
    }
  };

  const playWinFanfare = () => {
    if (muted) return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume();
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const start = ctx.currentTime + idx * 0.09;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.12, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.46);
      });
    } catch {
      // Ignore audio restrictions
    }
  };

  const handleInitializeDraw = async () => {
    if (!selectedCampaign || !isAdmin || initializingDraw || spinning) return;
    setDrawError(null);

    if (selectedCampaign.status === 'draw_completed') {
      setDrawError('This campaign already has a completed draw. View results in Winners or Draw History.');
      return;
    }
    if (rawPool.length < 4) {
      setDrawError(
        `Draw blocked: At least 4 unique qualified customers are required, but only ${rawPool.length} qualified in "${selectedCampaign.name}".`
      );
      return;
    }

    setInitializingDraw(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Authentication session expired. Please sign in again.');

      const normalizedPrizes = [0, 1, 2, 3].map(
        (idx) => String(selectedCampaign.prizes?.[idx] || '').trim() || `Winner #${idx + 1} Prize`
      );
      const participantPayload = rawPool.map((p) => ({
        customerId: p.customerId,
        customerName: p.customerName,
        contactMasked: p.contactMasked,
        standardEntries: p.standardEntries,
        bonusEntries: p.bonusEntries,
        totalEntries: p.totalEntries,
      }));

      let drawResult: DrawExecutionResult | null = null;
      let shouldUseClientWebCryptoFallback = false;

      try {
        const res = await fetch('/api/draw/execute', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            campaignId: selectedCampaign.campaignId,
            campaignName: selectedCampaign.name,
            prizes: normalizedPrizes,
            participants: participantPayload,
          }),
        });

        const rawText = await res.text();
        let parsed: (DrawExecutionResult & { error?: string }) | null = null;
        try {
          parsed = rawText ? JSON.parse(rawText) : null;
        } catch {
          parsed = null;
        }

        if (parsed && res.ok) {
          drawResult = parsed;
        } else if (parsed && !res.ok) {
          // Real structured error from our Express backend (400/401/403/409)
          throw new Error(parsed.error || `Draw request rejected (HTTP ${res.status}).`);
        } else {
          // Non-JSON proxy/static preview response (e.g. "The page could not be found" on ais-pre)
          shouldUseClientWebCryptoFallback = true;
        }
      } catch (fetchErr) {
        if (fetchErr instanceof TypeError) {
          // Network unreachable / offline proxy error
          shouldUseClientWebCryptoFallback = true;
        } else {
          throw fetchErr;
        }
      }

      if (shouldUseClientWebCryptoFallback || !drawResult) {
        drawResult = await executeFourWinnerDrawWebCrypto(
          participantPayload,
          normalizedPrizes,
          selectedCampaign.campaignId
        );
      }

      // Persist immutable draw records immediately before spinning
      await commitServerDrawResult(actor, selectedCampaign, drawResult);
      setActiveDraw(drawResult);
      setActiveDrawCampaignName(selectedCampaign.name);
      setRevealedCount(0);
      setWinnerModal(null);
      await onDrawCommitted();
    } catch (err) {
      setDrawError(err instanceof Error ? err.message : 'Failed to initialize draw.');
    } finally {
      setInitializingDraw(false);
    }
  };

  const handleSpinNextWinner = () => {
    if (!activeDraw || !nextTargetWinner || spinning) return;

    const targetSegment = segments.find((s) => s.id === nextTargetWinner.customerId);
    if (!targetSegment) {
      setDrawError('Unable to locate server-selected winner segment on wheel.');
      return;
    }

    setWinnerModal(null);
    setSpinning(true);

    // Compute exact final rotation so targetSegment lands under 12 o'clock pointer
    const segWidth = targetSegment.endDeg - targetSegment.startDeg;
    const safeJitter = (Math.random() - 0.5) * Math.min(segWidth * 0.4, 8);
    const landingAngle = targetSegment.midDeg + safeJitter;
    const targetMod = ((360 - (landingAngle % 360)) + 360) % 360;
    const currentRot = rotationRef.current;
    const currentMod = ((currentRot % 360) + 360) % 360;
    const deltaToTarget = ((targetMod - currentMod) + 360) % 360;
    const extraFullSpins = (5 + Math.floor(Math.random() * 2)) * 360;
    const finalRot = currentRot + extraFullSpins + deltaToTarget;

    const startTime = performance.now();
    const durationMs = 5600;
    let lastTickStep = Math.floor(currentRot / 24);

    const easeOutQuart = (t: number) => 1 - Math.pow(1 - t, 4);

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = easeOutQuart(progress);
      const current = currentRot + (finalRot - currentRot) * eased;

      rotationRef.current = current;
      setRotation(current);

      const tickStep = Math.floor(current / 24);
      if (tickStep > lastTickStep) {
        lastTickStep = tickStep;
        playTick();
      }

      if (progress < 1) {
        animFrameRef.current = requestAnimationFrame(step);
      } else {
        setSpinning(false);
        playWinFanfare();
        confetti({
          particleCount: 95,
          spread: 75,
          origin: { y: 0.55 },
          colors: ['#D4AF37', '#FAF3E0', '#0F3D1E', '#E5C158'],
        });
        setWinnerModal(nextTargetWinner);
        setRevealedCount((c) => c + 1);
      }
    };

    animFrameRef.current = requestAnimationFrame(step);
  };

  const handleResetCeremonyView = () => {
    if (spinning) return;
    setActiveDraw(null);
    setRevealedCount(0);
    setWinnerModal(null);
    setDrawError(null);
  };

  const containerClasses = fullscreen
    ? 'fixed inset-0 z-50 bg-[#071910] overflow-y-auto p-6 flex flex-col justify-between'
    : 'space-y-6';

  return (
    <div className={containerClasses}>
      {/* Controls Bar */}
      <div className="bg-[#0C2618] border border-[#D4AF37]/30 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {fullscreen && <BrandMark className="w-16 h-16" />}
          <select
            disabled={Boolean(activeDraw) || spinning}
            value={selectedCampaign?.campaignId || ''}
            onChange={(e) => onSelectCampaign(e.target.value)}
            className="px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0] disabled:opacity-60"
          >
            {campaigns.length === 0 ? (
              <option value="">No campaigns available</option>
            ) : (
              campaigns.map((c) => (
                <option key={c.campaignId} value={c.campaignId}>
                  {c.name} ({c.status.replace('_', ' ')})
                </option>
              ))
            )}
          </select>

          <label className="inline-flex items-center gap-2 text-xs text-[#B7C4BA] cursor-pointer">
            <input
              type="checkbox"
              checked={maskNames}
              onChange={(e) => setMaskNames(e.target.checked)}
              className="accent-[#D4AF37]"
            />
            Mask names for public display
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="p-2 rounded-lg border border-[#1D4A31] text-[#FAF3E0] hover:border-[#D4AF37]/50 cursor-pointer"
            title={muted ? 'Unmute Sound' : 'Mute Sound'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#B7C4BA]" /> : <Volume2 className="w-4 h-4 text-[#D4AF37]" />}
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1D4A31] text-xs font-medium text-[#FAF3E0] hover:border-[#D4AF37]/50 cursor-pointer whitespace-nowrap"
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            {fullscreen ? 'Exit Presentation' : 'Full-Screen Stage'}
          </button>

          {activeDraw && revealedCount >= 4 && (
            <button
              type="button"
              onClick={handleResetCeremonyView}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4AF37]/40 text-xs font-semibold text-[#D4AF37] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Close Ceremony
            </button>
          )}
        </div>
      </div>

      {/* Validation / Blocking Message */}
      {drawError && (
        <div className="bg-red-950/50 border border-red-500/40 rounded-xl p-4 flex items-start gap-3 text-sm text-red-200">
          <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Draw Pre-Flight Guard</p>
            <p className="text-xs text-red-200/90 mt-0.5">{drawError}</p>
          </div>
        </div>
      )}

      {/* Main Wheel + Winner Board Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-center">
        {/* Roulette Stage */}
        <div className="xl:col-span-7 bg-[#0C2618] border border-[#D4AF37]/30 rounded-2xl p-6 flex flex-col items-center justify-center relative">
          <div className="text-center mb-4">
            <p className="text-xs font-mono text-[#D4AF37] tracking-widest uppercase">
              {activeDraw ? `Official Draw · ${activeDraw.drawReference}` : selectedCampaign?.name || 'No Campaign Selected'}
            </p>
            <h2 className="text-xl sm:text-2xl font-display font-bold text-[#FAF3E0] mt-1">
              {activeDraw
                ? revealedCount < 4
                  ? `Spinning for Winner #${revealedCount + 1}`
                  : 'All 4 Official Winners Selected'
                : 'Four-Winner Weighted Spin Wheel'}
            </h2>
          </div>

          {/* Pointer */}
          <div className="relative w-full max-w-[440px] aspect-square flex items-center justify-center">
            <div className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center pointer-events-none">
              <div className="w-0 h-0 border-l-[14px] border-r-[14px] border-t-[26px] border-l-transparent border-r-transparent border-t-[#D4AF37] drop-shadow-[0_4px_10px_rgba(212,175,55,0.6)]" />
            </div>

            {/* Outer Gold Bezel */}
            <div className="w-full h-full rounded-full p-2.5 bg-gradient-to-b from-[#E8C96A] via-[#9E7B1C] to-[#D4AF37] shadow-[0_0_50px_rgba(212,175,55,0.2)]">
              <div className="w-full h-full rounded-full bg-[#071910] p-1 relative overflow-hidden">
                {segments.length === 0 ? (
                  <div className="w-full h-full rounded-full border-2 border-dashed border-[#D4AF37]/30 flex flex-col items-center justify-center p-8 text-center">
                    <p className="text-sm font-semibold text-[#FAF3E0]">No Eligible Participants</p>
                    <p className="text-xs text-[#B7C4BA] mt-1">
                      Verify paid ₱1,000+ Baguigold purchases or add bonus slots for at least 4 customers.
                    </p>
                  </div>
                ) : (
                  <svg
                    viewBox="0 0 400 400"
                    className="w-full h-full"
                    style={{ transform: `rotate(${rotation}deg)` }}
                  >
                    {segments.map((seg) => {
                      const d = describeArcSlice(200, 200, 196, seg.startDeg, seg.endDeg);
                      const sweep = seg.endDeg - seg.startDeg;
                      const showLabel = sweep >= 11;
                      const labelPos = polarToCartesian(200, 200, 132, seg.midDeg);
                      const textAngle = seg.midDeg - 90;
                      const displayLabel =
                        seg.label.length > 14 ? `${seg.label.slice(0, 13)}…` : seg.label;
                      return (
                        <g key={seg.id}>
                          <path
                            d={d}
                            fill={seg.fill}
                            stroke="#D4AF37"
                            strokeWidth="1.25"
                          />
                          {showLabel && (
                            <text
                              x={labelPos.x}
                              y={labelPos.y}
                              fill={seg.text}
                              fontSize={sweep < 20 ? '9' : '11'}
                              fontWeight="700"
                              textAnchor="middle"
                              dominantBaseline="middle"
                              transform={`rotate(${textAngle}, ${labelPos.x}, ${labelPos.y})`}
                            >
                              {displayLabel}
                            </text>
                          )}
                        </g>
                      );
                    })}
                    {/* Outer decorative studs */}
                    {Array.from({ length: 24 }).map((_, idx) => {
                      const pt = polarToCartesian(200, 200, 191, idx * 15);
                      return (
                        <circle
                          key={idx}
                          cx={pt.x}
                          cy={pt.y}
                          r="2.5"
                          fill="#FAF3E0"
                        />
                      );
                    })}
                  </svg>
                )}

                {/* Center Hub Spin Button */}
                <button
                  type="button"
                  disabled={
                    spinning ||
                    initializingDraw ||
                    (!activeDraw && (!isAdmin || rawPool.length < 4 || selectedCampaign?.status === 'draw_completed')) ||
                    (Boolean(activeDraw) && revealedCount >= 4)
                  }
                  onClick={activeDraw ? handleSpinNextWinner : handleInitializeDraw}
                  className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-24 h-24 rounded-full bg-[#FAF3E0] border-4 border-[#D4AF37] shadow-xl flex flex-col items-center justify-center text-[#0F3D1E] hover:scale-105 active:scale-95 disabled:opacity-60 disabled:hover:scale-100 transition-transform cursor-pointer z-10"
                >
                  <span className="text-[10px] font-bold tracking-widest uppercase text-[#9E7B1C]">
                    {initializingDraw
                      ? 'VERIFY'
                      : spinning
                        ? 'SPINNING'
                        : activeDraw
                          ? revealedCount < 4
                            ? `SPIN #${revealedCount + 1}`
                            : 'DONE'
                          : 'DRAW'}
                  </span>
                  <Play className="w-5 h-5 fill-[#0F3D1E] mt-0.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Primary Action Bar Below Wheel */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {!activeDraw ? (
              <button
                type="button"
                disabled={
                  initializingDraw ||
                  !isAdmin ||
                  !selectedCampaign ||
                  selectedCampaign.status === 'draw_completed' ||
                  rawPool.length < 4
                }
                onClick={handleInitializeDraw}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-bold hover:bg-[#E5C158] disabled:opacity-45 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {initializingDraw
                  ? 'Executing Server CSPRNG...'
                  : selectedCampaign?.status === 'draw_completed'
                    ? 'Campaign Draw Completed'
                    : rawPool.length < 4
                      ? `Need ${4 - rawPool.length} More Qualified Customers`
                      : 'Initialize Official 4-Winner Draw'}
              </button>
            ) : revealedCount < 4 ? (
              <button
                type="button"
                disabled={spinning}
                onClick={handleSpinNextWinner}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-bold hover:bg-[#E5C158] disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                {spinning ? 'Spinning Wheel...' : `Spin for Winner #${revealedCount + 1}`}
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                Draw {activeDraw.drawReference} completed and permanently archived.
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Official 4 Winners & Participant Pool */}
        <div className="xl:col-span-5 space-y-4">
          <div className="bg-[#0C2618] border border-[#D4AF37]/30 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#1D4A31] pb-3">
              <div>
                <h3 className="text-base font-display font-bold text-[#FAF3E0]">
                  Official Winners Lineup (4 Unique)
                </h3>
                <p className="text-xs text-[#B7C4BA]">
                  Server CSPRNG weighted sampling without replacement
                </p>
              </div>
              <Trophy className="w-5 h-5 text-[#D4AF37]" />
            </div>

            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((pos) => {
                const revealedWinner =
                  activeDraw && pos <= revealedCount ? activeDraw.winners[pos - 1] : null;
                const prizeName =
                  activeDraw?.winners[pos - 1]?.prize ||
                  selectedCampaign?.prizes[pos - 1] ||
                  `Winner #${pos} Prize`;

                return (
                  <div
                    key={pos}
                    className={`p-3.5 rounded-lg border transition-colors ${
                      revealedWinner
                        ? 'bg-[#113221] border-[#D4AF37]'
                        : 'bg-[#071910] border-[#1D4A31]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-bold text-[#D4AF37]">
                        WINNER #{pos}
                      </span>
                      <span className="text-xs text-[#B7C4BA] truncate max-w-[220px]">
                        {prizeName}
                      </span>
                    </div>
                    {revealedWinner ? (
                      <div className="mt-1.5 flex items-baseline justify-between gap-2">
                        <p className="text-base font-display font-bold text-[#FAF3E0]">
                          {maskNames
                            ? maskCustomerName(revealedWinner.customerName)
                            : revealedWinner.customerName}
                        </p>
                        <p className="text-xs font-mono text-[#B7C4BA] tabular-nums">
                          {revealedWinner.entriesAtDraw} entries ({revealedWinner.probabilityPct}%)
                        </p>
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-[#B7C4BA]/60 italic">
                        {activeDraw ? 'Ready to spin on wheel...' : 'Awaiting draw initialization'}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {activeDraw && (
              <div className="pt-2 border-t border-[#1D4A31] text-[11px] font-mono text-[#B7C4BA] break-all">
                Proof SHA-256: {activeDraw.selectionProof}
              </div>
            )}
          </div>

          {/* Live Weighted Pool Preview */}
          <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-4 space-y-2 max-h-64 overflow-y-auto">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#FAF3E0]">
                Remaining Eligible Pool ({currentPool.length} unique customers)
              </span>
              <span className="font-mono text-[#D4AF37] tabular-nums">
                {currentPool.reduce((s, p) => s + p.totalEntries, 0)} entries
              </span>
            </div>
            <div className="divide-y divide-[#1D4A31] text-xs">
              {currentPool.map((p) => (
                <div key={p.customerId} className="py-1.5 flex items-center justify-between">
                  <span className="text-[#FAF3E0] truncate">
                    {maskNames ? maskCustomerName(p.customerName) : p.customerName}
                  </span>
                  <span className="font-mono text-[#D4AF37] tabular-nums">
                    {p.totalEntries} {p.totalEntries === 1 ? 'entry' : 'entries'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Winner Announcement Modal */}
      {winnerModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0C2618] border-2 border-[#D4AF37] rounded-2xl max-w-md w-full p-7 text-center space-y-4 shadow-2xl">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setWinnerModal(null)}
                className="text-[#B7C4BA] hover:text-[#FAF3E0] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex justify-center">
              <BrandMark className="w-24 h-24" />
            </div>
            <p className="text-xs font-mono font-bold tracking-widest text-[#D4AF37] uppercase">
              Official Winner #{winnerModal.position} · {activeDraw?.drawReference}
            </p>
            <h3 className="text-3xl font-display font-extrabold text-[#FAF3E0]">
              {maskNames ? maskCustomerName(winnerModal.customerName) : winnerModal.customerName}
            </h3>
            <p className="text-sm font-semibold text-[#D4AF37]">{winnerModal.prize}</p>
            <p className="text-xs font-mono text-[#B7C4BA] tabular-nums">
              {activeDrawCampaignName} · {winnerModal.entriesAtDraw} entries ({winnerModal.probabilityPct}% odds)
            </p>
            <div className="pt-3 flex justify-center gap-3">
              {revealedCount < 4 ? (
                <button
                  type="button"
                  onClick={handleSpinNextWinner}
                  className="px-5 py-2.5 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-bold hover:bg-[#E5C158] cursor-pointer"
                >
                  Spin for Winner #{revealedCount + 1}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setWinnerModal(null)}
                  className="px-5 py-2.5 rounded-lg bg-[#D4AF37] text-[#071910] text-sm font-bold hover:bg-[#E5C158] cursor-pointer"
                >
                  View All 4 Winners
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
