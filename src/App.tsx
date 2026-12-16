import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  Award,
  BarChart3,
  ClipboardList,
  Disc,
  Gift,
  History,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Receipt,
  Settings,
  ShoppingBag,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AiAssistantView } from './components/AiAssistantView';
import { BrandMark } from './components/BrandMark';
import { CampaignsView } from './components/CampaignsView';
import { CustomersView } from './components/CustomersView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PurchasesView } from './components/PurchasesView';
import { QualificationAndBonusView } from './components/QualificationAndBonusView';
import { ReportsView } from './components/ReportsView';
import { SettingsAndAuditView } from './components/SettingsAndAuditView';
import { SpinWheelView } from './components/SpinWheelView';
import { WinnersAndHistoryView } from './components/WinnersAndHistoryView';
import { auth, googleProvider, testConnection } from './lib/firebase';
import {
  clearDemoDataset,
  ensureUserProfile,
  fetchAllTeamData,
  loadDemoDataset,
} from './lib/firestoreService';
import type {
  AuditLog,
  BonusEntry,
  Campaign,
  Customer,
  DrawEntrySnapshot,
  DrawSession,
  DrawWinner,
  NavSection,
  Purchase,
  SystemSettings,
  UserProfile,
} from './types/rewards';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'purchases', label: 'Purchases', icon: ShoppingBag },
  { id: 'purchase_logs', label: 'Purchase Logs', icon: Receipt },
  { id: 'qualified_participants', label: 'Qualified Participants', icon: UserCheck },
  { id: 'bonus_slots', label: 'Bonus Slots', icon: Gift },
  { id: 'campaigns', label: 'Campaigns', icon: Megaphone },
  { id: 'spin_wheel', label: 'Spin the Wheel', icon: Disc },
  { id: 'winners', label: 'Winners', icon: Award },
  { id: 'draw_history', label: 'Draw History', icon: History },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'ai_assistant', label: 'AI Assistant', icon: Sparkles },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const DEFAULT_SETTINGS: SystemSettings = {
  settingId: 'global',
  defaultPesoPerEntry: 1000,
  defaultProductFilter: 'Baguigold',
  duplicateCheckMode: 'strict_phone_and_name',
  publicMaskNames: false,
  demoLoaded: false,
  updatedBy: '',
  updatedAt: '',
};

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [section, setSection] = useState<NavSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [bonusEntries, setBonusEntries] = useState<BonusEntry[]>([]);
  const [drawSessions, setDrawSessions] = useState<DrawSession[]>([]);
  const [drawSnapshots, setDrawSnapshots] = useState<DrawEntrySnapshot[]>([]);
  const [drawWinners, setDrawWinners] = useState<DrawWinner[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [activeCampaignId, setActiveCampaignId] = useState('');

  const syncData = useCallback(async (userProfile: UserProfile) => {
    setLoadingData(true);
    setActionError(null);
    try {
      const data = await fetchAllTeamData(userProfile.role === 'super_admin');
      setCustomers(data.customers);
      setCampaigns(data.campaigns);
      setPurchases(data.purchases);
      setBonusEntries(data.bonusEntries);
      setDrawSessions(data.drawSessions);
      setDrawSnapshots(data.drawSnapshots);
      setDrawWinners(data.drawWinners);
      setAuditLogs(data.auditLogs);
      setSettings(data.settings);
      setUsers(data.users);
      setActiveCampaignId((prev) => {
        if (prev && data.campaigns.some((c) => c.campaignId === prev)) return prev;
        return (
          data.campaigns.find((c) => c.status === 'active')?.campaignId ||
          data.campaigns[0]?.campaignId ||
          ''
        );
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to sync workspace data.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setAuthError(null);
      if (!firebaseUser) {
        setProfile(null);
        setAuthReady(true);
        return;
      }
      try {
        const p = await ensureUserProfile(firebaseUser);
        setProfile(p);
        setAuthReady(true);
        if (p.active) {
          await syncData(p);
        }
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Unable to verify operator profile.');
        setAuthReady(true);
      }
    });
    return unsub;
  }, [syncData]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setProfile(null);
  };

  const handleToggleDemoData = async (load: boolean) => {
    if (!profile) return;
    setDemoBusy(true);
    setActionError(null);
    try {
      if (load) {
        await loadDemoDataset(profile, settings);
      } else {
        await clearDemoDataset(profile, settings);
      }
      await syncData(profile);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update demo dataset.');
    } finally {
      setDemoBusy(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#071910] text-[#FAF3E0] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <BrandMark className="w-28 h-28 mx-auto" />
          <p className="text-xs font-mono text-[#D4AF37]">Initializing Purchase Rewards Engine...</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-[#071910] text-[#FAF3E0] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#0C2618] border border-[#D4AF37]/40 rounded-2xl p-8 text-center space-y-6 shadow-2xl">
          <div className="flex justify-center">
            <BrandMark className="w-36 h-36" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-display font-bold text-[#FAF3E0]">
              Purchase Rewards &amp; Spin Wheel Console
            </h1>
            <p className="text-sm text-[#B7C4BA]">
              Official customer rewards, ₱1,000 Baguigold qualification, and four-winner weighted draw system for Malacañang Vices.
            </p>
          </div>
          {authError && (
            <div className="bg-red-950/50 border border-red-500/40 rounded-lg p-3 text-xs text-red-200 text-left">
              {authError}
            </div>
          )}
          <button
            type="button"
            disabled={signingIn}
            onClick={handleGoogleSignIn}
            className="w-full py-3 px-5 rounded-xl bg-[#D4AF37] text-[#071910] font-bold text-sm hover:bg-[#E5C158] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {signingIn ? 'Signing In...' : 'Sign In with Google'}
          </button>
          <p className="text-[11px] text-[#B7C4BA]/80">
            Role-based access enforced via Firebase Authentication and Cloud Firestore rules.
          </p>
        </div>
      </div>
    );
  }

  if (!profile.active) {
    return (
      <div className="min-h-screen bg-[#071910] text-[#FAF3E0] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#0C2618] border border-red-500/40 rounded-xl p-6 text-center space-y-4">
          <h2 className="text-lg font-display font-bold text-[#FAF3E0]">Account Deactivated</h2>
          <p className="text-sm text-[#B7C4BA]">
            Your operator account ({profile.email}) is currently inactive. Contact a Super Admin to restore access.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-xs font-semibold cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === section) || NAV_ITEMS[0];

  const renderSection = () => {
    switch (section) {
      case 'dashboard':
        return (
          <DashboardView
            customers={customers}
            campaigns={campaigns}
            purchases={purchases}
            bonusEntries={bonusEntries}
            drawSessions={drawSessions}
            drawWinners={drawWinners}
            auditLogs={auditLogs}
            settings={settings}
            activeCampaignId={activeCampaignId}
            userRole={profile.role}
            demoBusy={demoBusy}
            onToggleDemoData={handleToggleDemoData}
            onNavigate={setSection}
            onRefresh={() => syncData(profile)}
          />
        );
      case 'customers':
        return (
          <CustomersView
            actor={profile}
            customers={customers}
            purchases={purchases}
            bonusEntries={bonusEntries}
            campaigns={campaigns}
            drawWinners={drawWinners}
            settings={settings}
            onChanged={() => syncData(profile)}
          />
        );
      case 'purchases':
        return (
          <PurchasesView
            mode="register"
            actor={profile}
            customers={customers}
            campaigns={campaigns}
            purchases={purchases}
            bonusEntries={bonusEntries}
            auditLogs={auditLogs}
            activeCampaignId={activeCampaignId}
            onChanged={() => syncData(profile)}
          />
        );
      case 'purchase_logs':
        return (
          <PurchasesView
            mode="logs"
            actor={profile}
            customers={customers}
            campaigns={campaigns}
            purchases={purchases}
            bonusEntries={bonusEntries}
            auditLogs={auditLogs}
            activeCampaignId={activeCampaignId}
            onChanged={() => syncData(profile)}
          />
        );
      case 'qualified_participants':
        return (
          <QualificationAndBonusView
            tab="qualified"
            actor={profile}
            customers={customers}
            campaigns={campaigns}
            purchases={purchases}
            bonusEntries={bonusEntries}
            activeCampaignId={activeCampaignId}
            onChanged={() => syncData(profile)}
          />
        );
      case 'bonus_slots':
        return (
          <QualificationAndBonusView
            tab="bonuses"
            actor={profile}
            customers={customers}
            campaigns={campaigns}
            purchases={purchases}
            bonusEntries={bonusEntries}
            activeCampaignId={activeCampaignId}
            onChanged={() => syncData(profile)}
          />
        );
      case 'campaigns':
        return (
          <CampaignsView
            actor={profile}
            campaigns={campaigns}
            activeCampaignId={activeCampaignId}
            onSelectActiveCampaign={setActiveCampaignId}
            onChanged={() => syncData(profile)}
          />
        );
      case 'spin_wheel':
        return (
          <SpinWheelView
            actor={profile}
            customers={customers}
            campaigns={campaigns}
            purchases={purchases}
            bonusEntries={bonusEntries}
            settings={settings}
            activeCampaignId={activeCampaignId}
            onSelectCampaign={setActiveCampaignId}
            onDrawCommitted={() => syncData(profile)}
          />
        );
      case 'winners':
        return (
          <WinnersAndHistoryView
            mode="winners"
            drawSessions={drawSessions}
            drawSnapshots={drawSnapshots}
            drawWinners={drawWinners}
            settings={settings}
          />
        );
      case 'draw_history':
        return (
          <WinnersAndHistoryView
            mode="history"
            drawSessions={drawSessions}
            drawSnapshots={drawSnapshots}
            drawWinners={drawWinners}
            settings={settings}
          />
        );
      case 'reports':
        return (
          <ReportsView
            customers={customers}
            campaigns={campaigns}
            purchases={purchases}
            bonusEntries={bonusEntries}
            drawWinners={drawWinners}
            auditLogs={auditLogs}
            activeCampaignId={activeCampaignId}
          />
        );
      case 'ai_assistant':
        return (
          <AiAssistantView
            actor={profile}
            customers={customers}
            campaigns={campaigns}
            purchases={purchases}
            bonusEntries={bonusEntries}
            drawSessions={drawSessions}
            drawWinners={drawWinners}
            auditLogs={auditLogs}
            activeCampaignId={activeCampaignId}
          />
        );
      case 'settings':
        return (
          <SettingsAndAuditView
            actor={profile}
            settings={settings}
            users={users}
            auditLogs={auditLogs}
            customers={customers}
            campaigns={campaigns}
            purchases={purchases}
            bonusEntries={bonusEntries}
            drawSessions={drawSessions}
            drawWinners={drawWinners}
            demoBusy={demoBusy}
            onToggleDemoData={handleToggleDemoData}
            onChanged={() => syncData(profile)}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#071910] text-[#FAF3E0] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-[260px] shrink-0 bg-[#0A2215] border-r border-[#1D4A31] no-print">
        <div className="p-4 border-b border-[#1D4A31] flex flex-col items-center gap-2">
          <BrandMark className="w-24 h-24" />
          <span className="text-[11px] font-mono text-[#D4AF37] tracking-wider uppercase">
            Purchase Rewards System
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#D4AF37] text-[#071910] font-semibold'
                    : 'text-[#B7C4BA] hover:bg-[#113221] hover:text-[#FAF3E0]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#1D4A31] space-y-2 text-xs">
          <p className="font-semibold text-[#FAF3E0] truncate">{profile.displayName}</p>
          <p className="font-mono text-[#D4AF37] uppercase text-[11px]">
            Role: {profile.role.replace('_', ' ')}
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-[#1D4A31] text-[#B7C4BA] hover:text-[#FAF3E0] hover:border-[#D4AF37]/40 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#0A2215] border-r border-[#1D4A31] flex flex-col h-full">
            <div className="p-4 border-b border-[#1D4A31] flex items-center justify-between">
              <BrandMark className="w-12 h-12" />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-[#B7C4BA] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm cursor-pointer ${
                      active
                        ? 'bg-[#D4AF37] text-[#071910] font-semibold'
                        : 'text-[#B7C4BA] hover:bg-[#113221]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[#1D4A31]">
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-[#1D4A31] text-xs text-[#B7C4BA]"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
          <div className="flex-1 bg-black/70" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (3-zone contract) */}
        <header className="h-16 px-4 sm:px-6 border-b border-[#1D4A31] bg-[#0A2215] flex items-center justify-between gap-6 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-[#1D4A31] text-[#FAF3E0] cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-lg font-display font-bold text-[#FAF3E0] truncate">
              {currentNav.label}
            </h1>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-[#B7C4BA]">
            <ClipboardList className="w-3.5 h-3.5 text-[#D4AF37]" />
            <select
              value={activeCampaignId}
              onChange={(e) => setActiveCampaignId(e.target.value)}
              aria-label="Active campaign selector"
              className="bg-[#071910] border border-[#1D4A31] rounded-lg px-3 py-1.5 text-xs text-[#FAF3E0] max-w-xs"
            >
              {campaigns.length === 0 ? (
                <option value="">No Campaigns Yet</option>
              ) : (
                campaigns.map((c) => (
                  <option key={c.campaignId} value={c.campaignId}>
                    {c.name} ({c.status.replace('_', ' ')})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSection('spin_wheel')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-xs font-bold hover:bg-[#E5C158] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Disc className="w-3.5 h-3.5" />
              Spin Wheel
            </button>
          </div>
        </header>

        {/* Main Scroll Area */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">
          {actionError && (
            <div className="mb-4 bg-red-950/60 border border-red-500/40 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-xs text-red-200">
              <span className="break-all">{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="px-2 py-1 rounded bg-red-900/60 hover:bg-red-800/60 text-red-100 shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
          {loadingData && customers.length === 0 && campaigns.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-28 bg-[#0C2618] border border-[#1D4A31] rounded-xl" />
              ))}
            </div>
          ) : (
            renderSection()
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
