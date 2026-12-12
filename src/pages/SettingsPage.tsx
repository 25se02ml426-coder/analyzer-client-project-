import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Save, Loader2, CheckCircle2, ShieldCheck, LogOut } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';

export function SettingsPage() {
  const { user, profile, saveProfileSettings, logout } = useAuth();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [defaultCurrency, setDefaultCurrency] = useState('USD');
  const [defaultHourlyRate, setDefaultHourlyRate] = useState('0');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setCompanyName(profile.companyName || '');
      setDefaultCurrency(profile.defaultCurrency || 'USD');
      setDefaultHourlyRate(String(profile.defaultHourlyRate ?? 0));
    }
  }, [profile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setErrorMsg(null);
    try {
      await saveProfileSettings({
        displayName: displayName.trim() || 'Freelancer',
        companyName: companyName.trim(),
        defaultCurrency: defaultCurrency.trim() || 'USD',
        defaultHourlyRate: Number(defaultHourlyRate) || 0,
      });
      setSavedMsg('Workspace settings saved.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell breadcrumb="Settings">
      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Account &amp; Workspace Settings
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage your freelancer profile used in exported project briefs and scope approval records.
          </p>
        </div>

        {savedMsg && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{savedMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Signed-In Email
            </label>
            <input
              type="text"
              value={profile?.email || user?.email || ''}
              disabled
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Display Name (used on approvals &amp; PDFs)
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#1E40AF]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Studio / Business Name (optional)
            </label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Northwind Product Studio"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#1E40AF]"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Default Currency
              </label>
              <select
                value={defaultCurrency}
                onChange={(e) => setDefaultCurrency(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
              >
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
                <option value="CAD">CAD ($)</option>
                <option value="AUD">AUD ($)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Reference Hourly Rate (optional)
              </label>
              <input
                type="number"
                min={0}
                max={10000}
                value={defaultHourlyRate}
                onChange={(e) => setDefaultHourlyRate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 tabular-nums"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </div>
        </form>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start gap-3 text-xs text-slate-600">
          <ShieldCheck className="w-5 h-5 text-[#1E40AF] shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-900">Data Isolation &amp; AI Safeguards</div>
            <p className="mt-1 leading-relaxed">
              Projects, requirements, tasks, and feedback records are scoped strictly to your verified account. All AI analyses run server-side and never auto-approve client scope changes.
            </p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
