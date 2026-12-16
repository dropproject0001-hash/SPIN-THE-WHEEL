import { useEffect, useMemo, useState } from 'react';
import { Database, Download, Save, Search, Shield, Users } from 'lucide-react';
import { saveSystemSettings, updateOperatorRole } from '../lib/firestoreService';
import type {
  AuditLog,
  BonusEntry,
  Campaign,
  Customer,
  DrawSession,
  DrawWinner,
  Purchase,
  SystemSettings,
  UserProfile,
  UserRole,
} from '../types/rewards';

interface SettingsAndAuditViewProps {
  actor: UserProfile;
  settings: SystemSettings;
  users: UserProfile[];
  auditLogs: AuditLog[];
  customers: Customer[];
  campaigns: Campaign[];
  purchases: Purchase[];
  bonusEntries: BonusEntry[];
  drawSessions: DrawSession[];
  drawWinners: DrawWinner[];
  demoBusy: boolean;
  onToggleDemoData: (load: boolean) => void;
  onChanged: () => Promise<void>;
}

export function SettingsAndAuditView({
  actor,
  settings,
  users,
  auditLogs,
  customers,
  campaigns,
  purchases,
  bonusEntries,
  drawSessions,
  drawWinners,
  demoBusy,
  onToggleDemoData,
  onChanged,
}: SettingsAndAuditViewProps) {
  const isAdmin = actor.role === 'super_admin' || actor.role === 'admin';
  const isSuperAdmin = actor.role === 'super_admin';

  const [defaultPeso, setDefaultPeso] = useState(settings.defaultPesoPerEntry);
  const [defaultFilter, setDefaultFilter] = useState(settings.defaultProductFilter);
  const [dupMode, setDupMode] = useState(settings.duplicateCheckMode);
  const [publicMask, setPublicMask] = useState(settings.publicMaskNames);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [auditSearch, setAuditSearch] = useState('');

  useEffect(() => {
    setDefaultPeso(settings.defaultPesoPerEntry);
    setDefaultFilter(settings.defaultProductFilter);
    setDupMode(settings.duplicateCheckMode);
    setPublicMask(settings.publicMaskNames);
  }, [settings]);

  const filteredAudits = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (a) =>
        a.actionType.toLowerCase().includes(q) ||
        a.actorName.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.recordId.toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveSystemSettings(actor, {
        settingId: 'global',
        defaultPesoPerEntry: Math.max(1, Number(defaultPeso) || 1000),
        defaultProductFilter: defaultFilter.trim() || 'Baguigold',
        duplicateCheckMode: dupMode,
        publicMaskNames: publicMask,
        demoLoaded: settings.demoLoaded,
      });
      setFeedback('System settings saved and logged to audit trail.');
      await onChanged();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleRoleChange = async (target: UserProfile, nextRole: UserRole, nextActive: boolean) => {
    if (!isSuperAdmin) return;
    setSaving(true);
    try {
      await updateOperatorRole(actor, target, nextRole, nextActive);
      await onChanged();
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      exportedBy: actor.email,
      settings,
      campaigns,
      customers,
      purchases,
      bonusEntries,
      drawSessions,
      drawWinners,
      auditLogs,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `malacanang-vices-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Global System Configuration */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-[#0C2618] border border-[#1D4A31] rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-[#1D4A31] pb-3">
          <div>
            <h2 className="text-base font-display font-bold text-[#FAF3E0]">
              Qualification &amp; System Defaults
            </h2>
            <p className="text-xs text-[#B7C4BA]">
              Controls default Baguigold threshold, duplicate customer rules, and public display privacy
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4AF37]/40 text-xs font-semibold text-[#D4AF37] hover:bg-[#113221] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download JSON Backup
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-[#B7C4BA] mb-1">Default ₱ per Entry</label>
            <input
              type="number"
              min={1}
              disabled={!isAdmin}
              value={defaultPeso}
              onChange={(e) => setDefaultPeso(Number(e.target.value))}
              className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm font-mono text-[#FAF3E0]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#B7C4BA] mb-1">Default Product Keyword</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={defaultFilter}
              onChange={(e) => setDefaultFilter(e.target.value)}
              className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#B7C4BA] mb-1">Duplicate Customer Check</label>
            <select
              disabled={!isAdmin}
              value={dupMode}
              onChange={(e) => setDupMode(e.target.value as SystemSettings['duplicateCheckMode'])}
              className="w-full px-3 py-2 bg-[#071910] border border-[#1D4A31] rounded-lg text-sm text-[#FAF3E0]"
            >
              <option value="strict_phone_and_name">Phone + Matching Name</option>
              <option value="phone_only">Phone Number Only</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
          <label className="inline-flex items-center gap-2 text-xs text-[#FAF3E0] cursor-pointer">
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={publicMask}
              onChange={(e) => setPublicMask(e.target.checked)}
              className="accent-[#D4AF37]"
            />
            Mask customer full names in Public Display Showcase
          </label>

          <div className="flex items-center gap-3">
            {isAdmin && (
              <>
                <button
                  type="button"
                  disabled={demoBusy}
                  onClick={() => onToggleDemoData(!settings.demoLoaded)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#1D4A31] text-xs font-semibold text-[#FAF3E0] hover:border-[#D4AF37]/50 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-[#D4AF37]" />
                  {demoBusy ? 'Updating...' : settings.demoLoaded ? 'Clear Demo Data' : 'Load Demo Data'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#071910] text-xs font-semibold hover:bg-[#E5C158] cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Settings
                </button>
              </>
            )}
          </div>
        </div>
        {feedback && <p className="text-xs text-[#D4AF37]">{feedback}</p>}
      </form>

      {/* Role-Based Access Control (Super Admin) */}
      {isSuperAdmin && (
        <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1D4A31] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#D4AF37]" />
            <div>
              <h3 className="text-sm font-semibold text-[#FAF3E0]">Operator Roles &amp; Permissions</h3>
              <p className="text-xs text-[#B7C4BA]">Super Admin RBAC control (new Google sign-ins default to Viewer)</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1D4A31] bg-[#092014] text-[#B7C4BA]">
                  <th className="py-3 px-4">Operator</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Account Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D4A31]">
                {users.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-3 px-4 font-medium text-[#FAF3E0]">{u.displayName}</td>
                    <td className="py-3 px-4 font-mono text-[#B7C4BA]">{u.email}</td>
                    <td className="py-3 px-4">
                      <select
                        disabled={saving || u.uid === actor.uid}
                        value={u.role}
                        onChange={(e) => handleRoleChange(u, e.target.value as UserRole, u.active)}
                        className="px-2.5 py-1 bg-[#071910] border border-[#1D4A31] rounded text-xs text-[#FAF3E0]"
                      >
                        <option value="super_admin">Super Admin</option>
                        <option value="admin">Admin</option>
                        <option value="staff">Staff</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <input
                        type="checkbox"
                        disabled={saving || u.uid === actor.uid}
                        checked={u.active}
                        onChange={(e) => handleRoleChange(u, u.role, e.target.checked)}
                        className="accent-[#D4AF37]"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Immutable Audit Log Explorer */}
      <div className="bg-[#0C2618] border border-[#1D4A31] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1D4A31] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#D4AF37]" />
            <div>
              <h3 className="text-sm font-semibold text-[#FAF3E0]">Immutable System Audit Trail</h3>
              <p className="text-xs text-[#B7C4BA]">Append-only record of registrations, verifications, bonuses, and draws</p>
            </div>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-[#B7C4BA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Search audit events..."
              className="pl-9 pr-3 py-1.5 bg-[#071910] border border-[#1D4A31] rounded-lg text-xs text-[#FAF3E0] w-60"
            />
          </div>
        </div>

        <div className="divide-y divide-[#1D4A31] max-h-[420px] overflow-y-auto">
          {filteredAudits.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#B7C4BA]">No audit records match your filter.</p>
          ) : (
            filteredAudits.map((log) => (
              <div key={log.auditId} className="px-5 py-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[#D4AF37]">
                    {log.actionType} · {log.recordType} ({log.recordId})
                  </span>
                  <span className="font-mono text-[#B7C4BA] tabular-nums">
                    {log.actorName} · {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-[#FAF3E0]">{log.summary}</p>
                {(log.previousSummary || log.updatedSummary || log.reason) && (
                  <p className="text-[#B7C4BA]">
                    {log.previousSummary ? `Before: ${log.previousSummary} · ` : ''}
                    {log.updatedSummary ? `After: ${log.updatedSummary} · ` : ''}
                    {log.reason ? `Reason: ${log.reason}` : ''}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
