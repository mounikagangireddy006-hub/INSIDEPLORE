import React, { useCallback, useEffect, useState } from 'react';
import { Lock, LogIn, Trash2, FolderOpen, Loader2, RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  deleteUserExploration,
  listUserExplorations,
} from '../services/firestoreService';
import type { SavedExploration } from '../types/insidex';

interface HistoryViewProps {
  onLoadExploration: (record: SavedExploration) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({ onLoadExploration }) => {
  const {
    user,
    authReady,
    authLoading,
    signInWithGoogle,
    resendVerificationEmail,
    refreshUserSession,
  } = useAuth();
  const [items, setItems] = useState<SavedExploration[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);

  const fetchHistory = useCallback(async () => {
    if (!authReady || !user || !user.emailVerified) {
      setItems([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const records = await listUserExplorations(user.uid);
      setItems(records);
    } catch (err) {
      setError(
        err instanceof Error
          ? 'Could not load saved explorations. Check your permissions or connection.'
          : 'Failed to load history.',
      );
    } finally {
      setLoading(false);
    }
  }, [authReady, user]);

  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);

  const handleDelete = async (explorationId: string) => {
    if (!user) return;
    try {
      await deleteUserExploration(user.uid, explorationId);
      setItems((prev) => prev.filter((item) => item.id !== explorationId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete saved exploration.');
    }
  };

  // Protected route gate when signed out
  if (!authReady) {
    return (
      <div className="bg-[#0F1420] border border-slate-800 rounded-xl p-10 text-center">
        <Loader2 className="w-6 h-6 animate-spin text-cyan-400 mx-auto mb-2" />
        <p className="text-sm text-slate-300">Verifying session…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <section
        aria-label="Protected Exploration History"
        className="bg-[#0F1420] border border-slate-800 rounded-xl p-8 sm:p-12 text-center max-w-xl mx-auto"
      >
        <div className="w-12 h-12 rounded-xl bg-slate-800/90 border border-slate-700 flex items-center justify-center text-cyan-400 mx-auto mb-4">
          <Lock className="w-5 h-5" />
        </div>
        <h2 className="text-xl font-semibold text-slate-100">
          Sign in to access saved explorations
        </h2>
        <p className="text-sm text-slate-400 mt-2 max-w-md mx-auto leading-relaxed">
          Your saved object analyses, component hierarchies, and assembly sequences are private to your account.
        </p>
        <button
          type="button"
          disabled={authLoading}
          onClick={() => void signInWithGoogle()}
          className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
        >
          <LogIn className="w-4 h-4" />
          {authLoading ? 'Signing in…' : 'Sign in with Google'}
        </button>
      </section>
    );
  }

  if (!user.emailVerified) {
    return (
      <section
        aria-label="Email Verification Required"
        className="bg-[#0F1420] border border-cyan-500/30 rounded-xl p-8 sm:p-12 text-center max-w-xl mx-auto"
      >
        <div className="w-12 h-12 rounded-xl bg-cyan-500/10 border border-cyan-400/30 flex items-center justify-center text-cyan-300 mx-auto mb-4">
          <Lock className="w-5 h-5" />
        </div>
        <h2 className="text-xl font-semibold text-slate-100">
          Verify your email to unlock Saved Explorations
        </h2>
        <p className="text-sm text-slate-400 mt-2 max-w-md mx-auto leading-relaxed">
          We sent a verification link to <span className="text-slate-200">{user.email}</span>. Open the link in your inbox, then refresh your status below.
        </p>
        {verifyMsg && (
          <p className="mt-3 text-xs text-cyan-300">{verifyMsg}</p>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            disabled={verifyBusy}
            onClick={async () => {
              setVerifyBusy(true);
              const res = await resendVerificationEmail();
              setVerifyMsg(res.info || res.error || null);
              setVerifyBusy(false);
            }}
            className="px-4 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            Resend Verification Email
          </button>
          <button
            type="button"
            disabled={verifyBusy}
            onClick={async () => {
              setVerifyBusy(true);
              const ok = await refreshUserSession();
              setVerifyMsg(
                ok
                  ? 'Email verified! Loading your saved explorations…'
                  : 'Still awaiting verification. Please click the link in your email first.',
              );
              setVerifyBusy(false);
            }}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifyBusy ? 'animate-spin' : ''}`} />
            Refresh Status
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Saved Explorations"
      className="bg-[#0F1420] border border-slate-800 rounded-xl p-4 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Saved Explorations</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Signed in as {user.email} · Up to 25 recent explorations
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void fetchHistory()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-lg border border-slate-700 transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-700/60 bg-rose-950/35 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400 mx-auto mb-2" />
          <p className="text-xs">Loading saved explorations…</p>
        </div>
      ) : items.length === 0 ? (
        <div className="py-12 text-center text-slate-400">
          <p className="text-sm text-slate-300">No saved explorations yet.</p>
          <p className="text-xs text-slate-500 mt-1">
            Analyze an object in the Explorer tab and click Save Exploration to store it here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => (
            <div
              key={item.id}
              className="bg-[#080B12]/80 border border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="h-36 bg-[#05070B] border-b border-slate-800 flex items-center justify-center overflow-hidden">
                  {item.thumbnailDataUrl ? (
                    <img
                      src={item.thumbnailDataUrl}
                      alt={item.objectName}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-500">No thumbnail</span>
                  )}
                </div>
                <div className="p-3.5">
                  <h3 className="text-sm font-semibold text-slate-100 truncate">
                    {item.objectName}
                  </h3>
                  <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5">
                    <span>{item.objectCategory}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.analysisData.components.length} components</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{item.confidence} confidence</span>
                  </div>
                  <p className="text-xs text-slate-300 mt-2 line-clamp-2 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </div>

              <div className="px-3.5 pb-3.5 pt-2 flex items-center justify-between gap-2 border-t border-slate-800/70">
                <button
                  type="button"
                  onClick={() => onLoadExploration(item)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md transition-colors cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Open Workbench
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(item.id)}
                  aria-label={`Delete ${item.objectName}`}
                  className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 rounded-md transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
