import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookmarkCheck,
  BookmarkPlus,
  Box,
  GitBranch,
  Loader2,
  LogIn,
  LogOut,
  MailCheck,
  RefreshCw,
} from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AuthBackdrop3D } from './components/AuthBackdrop3D';
import { WelcomePage } from './components/WelcomePage';
import { AuthScreen, type AuthMode } from './components/AuthScreen';
import { InsidexLogo } from './components/InsidexLogo';
import { ImageUploader } from './components/ImageUploader';
import { Viewer2D } from './components/Viewer2D';
import type { ViewLayerMode } from './components/Viewer3D';
import { ComponentInspector } from './components/ComponentInspector';
import { AssemblyStudio } from './components/AssemblyStudio';
import { ExplanationsPanel } from './components/ExplanationsPanel';
import { ExplodedViewGenerator } from './components/ExplodedViewGenerator';
import {
  ImageValidationError,
  processUploadedImage,
} from './utils/imageProcessor';
import {
  abortPendingAnalysis,
  AnalysisApiError,
  analyzeObjectImage,
} from './services/analysisApi';
import { saveExplorationToFirestore } from './services/firestoreService';
import type {
  AnalysisStage,
  ObjectAnalysisResult,
  ProcessedImagePayload,
  SavedExploration,
  UserHints,
} from './types/insidex';

const LazyViewer3D = lazy(() =>
  import('./components/Viewer3D').then((m) => ({ default: m.Viewer3D })),
);
const LazyHistoryView = lazy(() =>
  import('./components/HistoryView').then((m) => ({ default: m.HistoryView })),
);

type ActiveTab = 'explorer' | 'history';
type ViewerMode = '3d' | '2d';

function InsidexWorkspace() {
  const {
    user,
    authLoading,
    authError,
    signInWithGoogle,
    resendVerificationEmail,
    refreshUserSession,
    logout,
    clearAuthError,
  } = useAuth();

  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('explorer');
  const [viewerMode, setViewerMode] = useState<ViewerMode>('3d');

  // Image & Analysis State
  const [imagePayload, setImagePayload] = useState<ProcessedImagePayload | null>(null);
  const [stage, setStage] = useState<AnalysisStage>('idle');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ObjectAnalysisResult | null>(null);
  const [savedRecordPreview, setSavedRecordPreview] = useState<{
    objectName: string;
    thumbnailDataUrl: string;
  } | null>(null);

  // Synchronized Exploration State
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(null);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [hiddenComponentIds, setHiddenComponentIds] = useState<Set<string>>(new Set());
  const [viewLayerMode, setViewLayerMode] = useState<ViewLayerMode>('full');
  const [activeStepComponentId, setActiveStepComponentId] = useState<string | null>(null);

  // Save to Firestore state
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Track active preview URL for cleanup on unmount/replace
  const activePreviewUrlRef = useRef<string | null>(null);
  const runIdRef = useRef(0);
  const isAnalyzingRef = useRef(false);
  const lastHintsRef = useRef<UserHints | undefined>(undefined);

  const revokeCurrentPreview = useCallback(() => {
    if (activePreviewUrlRef.current) {
      URL.revokeObjectURL(activePreviewUrlRef.current);
      activePreviewUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      abortPendingAnalysis();
      revokeCurrentPreview();
    };
  }, [revokeCurrentPreview]);

  const resetExplorationState = useCallback(() => {
    setAnalysis(null);
    setSelectedComponentId(null);
    setExplodeFactor(0);
    setHiddenComponentIds(new Set());
    setViewLayerMode('full');
    setActiveStepComponentId(null);
    setSavedId(null);
    setSaveError(null);
    setSavedRecordPreview(null);
  }, []);

  const executeAnalysis = useCallback(
    async (
      payload: ProcessedImagePayload,
      runId: number,
      hints?: UserHints,
      bypassCache = false,
    ) => {
      isAnalyzingRef.current = true;
      lastHintsRef.current = hints;
      setStage('analyzing_ai');
      setUploadError(null);
      try {
        const { analysis: result } = await analyzeObjectImage(payload, hints, {
          bypassCache,
        });
        if (runIdRef.current !== runId) return;

        setStage('preparing_views');
        setAnalysis(result);
        setSelectedComponentId(result.components[0]?.id || null);
        setActiveStepComponentId(null);
        setExplodeFactor(0);
        setHiddenComponentIds(new Set());
        setViewLayerMode('full');
        setSavedId(null);
        setStage('ready');
      } catch (err) {
        if (runIdRef.current !== runId) return;
        setStage('error');
        if (err instanceof AnalysisApiError) {
          setUploadError(err.message);
        } else {
          setUploadError(
            err instanceof Error ? err.message : 'Unexpected failure during AI analysis.',
          );
        }
      } finally {
        if (runIdRef.current === runId) {
          isAnalyzingRef.current = false;
        }
      }
    },
    [],
  );

  const handleFileSelected = useCallback(
    async (file: File) => {
      const currentRun = ++runIdRef.current;
      isAnalyzingRef.current = false;
      lastHintsRef.current = undefined;
      abortPendingAnalysis();
      revokeCurrentPreview();
      resetExplorationState();
      setUploadError(null);
      setImagePayload(null);
      setStage('receiving');

      try {
        const processed = await processUploadedImage(file, (procStage) => {
          if (runIdRef.current === currentRun) {
            setStage(procStage);
          }
        });

        if (runIdRef.current !== currentRun) {
          URL.revokeObjectURL(processed.previewUrl);
          return;
        }

        activePreviewUrlRef.current = processed.previewUrl;
        setImagePayload(processed);
        await executeAnalysis(processed, currentRun);
      } catch (err) {
        if (runIdRef.current !== currentRun) return;
        setStage('error');
        if (err instanceof ImageValidationError) {
          setUploadError(err.message);
        } else {
          setUploadError(
            err instanceof Error ? err.message : 'Unable to process the selected image.',
          );
        }
      }
    },
    [executeAnalysis, resetExplorationState, revokeCurrentPreview],
  );

  const handleRemoveImage = useCallback(() => {
    runIdRef.current += 1;
    isAnalyzingRef.current = false;
    lastHintsRef.current = undefined;
    abortPendingAnalysis();
    revokeCurrentPreview();
    setImagePayload(null);
    setStage('idle');
    setUploadError(null);
    resetExplorationState();
  }, [resetExplorationState, revokeCurrentPreview]);

  const handleRetryAnalysis = useCallback(() => {
    if (!imagePayload || isAnalyzingRef.current) return;
    const currentRun = ++runIdRef.current;
    void executeAnalysis(imagePayload, currentRun, lastHintsRef.current, true);
  }, [executeAnalysis, imagePayload]);

  const handleReanalyzeWithHints = useCallback(
    (hints: UserHints) => {
      if (!imagePayload || isAnalyzingRef.current) return;
      const currentRun = ++runIdRef.current;
      void executeAnalysis(imagePayload, currentRun, hints, true);
    },
    [executeAnalysis, imagePayload],
  );

  const handleToggleVisibility = useCallback((componentId: string) => {
    setHiddenComponentIds((prev) => {
      const next = new Set(prev);
      if (next.has(componentId)) next.delete(componentId);
      else next.add(componentId);
      return next;
    });
  }, []);

  const handleStepVisualSync = useCallback((componentId: string, nextExplode: number) => {
    if (componentId) {
      setSelectedComponentId(componentId);
      setActiveStepComponentId(componentId);
    }
    setExplodeFactor(nextExplode);
  }, []);

  const handleSaveExploration = async () => {
    if (!analysis) return;
    if (!user) {
      await signInWithGoogle();
      return;
    }
    if (!user.emailVerified) {
      setSaveError(
        'Please verify your email address (check your inbox or use the banner above) before saving explorations to the cloud.',
      );
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const id = await saveExplorationToFirestore({
        userId: user.uid,
        analysis,
        imageQuality: imagePayload?.qualityMetrics || {
          width: 0,
          height: 0,
          blurScore: 0,
          brightness: 0,
          contrast: 0,
          isBlurry: false,
          qualityLabel: 'Sharp',
          summary: 'Loaded from saved record.',
        },
        thumbnailDataUrl:
          imagePayload?.thumbnailDataUrl || savedRecordPreview?.thumbnailDataUrl || '',
      });
      setSavedId(id);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to save exploration to your account.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleLoadSavedExploration = (record: SavedExploration) => {
    abortPendingAnalysis();
    revokeCurrentPreview();
    setImagePayload(null);
    setUploadError(null);
    setSavedRecordPreview({
      objectName: record.objectName,
      thumbnailDataUrl: record.thumbnailDataUrl,
    });
    const hydrated: ObjectAnalysisResult = {
      objectName: record.objectName,
      objectCategory: record.objectCategory,
      description: record.description,
      confidence: record.confidence,
      workingPrinciple: record.workingPrinciple,
      ...record.analysisData,
    };
    setAnalysis(hydrated);
    setSelectedComponentId(hydrated.components[0]?.id || null);
    setExplodeFactor(0);
    setHiddenComponentIds(new Set());
    setViewLayerMode('full');
    setActiveStepComponentId(null);
    setSavedId(record.id);
    setStage('ready');
    setActiveTab('explorer');
  };

  const navigateToSection = (sectionId: string) => {
    setActiveTab('explorer');
    window.setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const selectedComponent = useMemo(() => {
    if (!analysis || !selectedComponentId) return null;
    return analysis.components.find((c) => c.id === selectedComponentId) || null;
  }, [analysis, selectedComponentId]);

  return (
    <div className="min-h-screen bg-[#080B12] text-slate-100 flex flex-col">
      {/* Top Bar Contract: 1-row, 3-zone */}
      <header className="sticky top-0 z-30 bg-[#080B12]/95 border-b border-slate-800/80">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('explorer')}
            className="font-display text-lg font-bold tracking-tight text-slate-100 hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            INSIDEX
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="Primary Navigation"
            className="flex items-center gap-5 sm:gap-7 text-xs sm:text-sm font-medium text-slate-400 overflow-x-auto"
          >
            <button
              type="button"
              onClick={() => setActiveTab('explorer')}
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
                activeTab === 'explorer'
                  ? 'text-cyan-400 border-b border-cyan-400'
                  : ''
              }`}
            >
              Explorer
            </button>
            <button
              type="button"
              onClick={() => navigateToSection('exploded-generator-section')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer hidden md:inline-block"
            >
              Exploded CAD
            </button>
            <button
              type="button"
              onClick={() => navigateToSection('components-section')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer hidden sm:inline-block"
            >
              Components
            </button>
            <button
              type="button"
              onClick={() => navigateToSection('assembly-section')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer hidden sm:inline-block"
            >
              Assembly
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
                activeTab === 'history'
                  ? 'text-cyan-400 border-b border-cyan-400'
                  : ''
              }`}
            >
              History
            </button>
          </nav>

          {/* Zone 3: User indicator & primary sign-out action */}
          <div className="flex items-center gap-2.5 shrink-0">
            {user ? (
              <>
                <span
                  title={user.email || user.displayName || 'Account'}
                  className="hidden md:inline-block max-w-[140px] truncate text-xs text-slate-300 font-medium"
                >
                  {user.displayName || user.email?.split('@')[0] || 'Explorer'}
                </span>
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void signInWithGoogle()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                {authLoading ? 'Signing in…' : 'Sign In'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {user && !user.emailVerified && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-500/35 bg-cyan-950/30 px-4 py-3 text-xs text-cyan-100"
          >
            <div className="flex items-start gap-2.5">
              <MailCheck className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-white">Verify your email to enable cloud saving.</span>{' '}
                <span className="text-cyan-100/80">
                  We sent a link to {user.email}. You can explore right away while verifying.
                </span>
                {verifyNotice && (
                  <p className="text-cyan-300 mt-1">{verifyNotice}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={verifyBusy}
                onClick={async () => {
                  setVerifyBusy(true);
                  const res = await resendVerificationEmail();
                  setVerifyNotice(res.info || res.error || null);
                  setVerifyBusy(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-900/70 hover:bg-slate-800 border border-cyan-400/35 text-xs font-medium text-cyan-100 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                Resend Email
              </button>
              <button
                type="button"
                disabled={verifyBusy}
                onClick={async () => {
                  setVerifyBusy(true);
                  const verified = await refreshUserSession();
                  setVerifyNotice(
                    verified
                      ? 'Email verified! Cloud saving is now unlocked.'
                      : 'Still awaiting verification. Click the link in your inbox first.',
                  );
                  setVerifyBusy(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-xs font-semibold text-slate-950 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${verifyBusy ? 'animate-spin' : ''}`} />
                Refresh Status
              </button>
            </div>
          </div>
        )}

        {authError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-lg border border-amber-700/60 bg-amber-950/35 px-4 py-2.5 text-xs text-amber-200"
          >
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="text-amber-100 underline hover:no-underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'history' ? (
          <Suspense
            fallback={
              <div className="bg-[#0F1420] border border-slate-800 rounded-xl p-10 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-cyan-400 mx-auto" />
              </div>
            }
          >
            <LazyHistoryView onLoadExploration={handleLoadSavedExploration} />
          </Suspense>
        ) : (
          <>
            {/* Hero Intro & Upload */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100 text-balance max-w-3xl">
                    Universal AI Object Exploration & Internal Architecture
                  </h1>
                  <p className="text-sm text-slate-400 mt-1 max-w-2xl">
                    Upload any physical object to inspect its internal components, working principles, educational assembly sequence, and interactive 2D/3D structure.
                  </p>
                </div>

                {analysis && (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={saving || Boolean(savedId)}
                      onClick={() => void handleSaveExploration()}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        savedId
                          ? 'bg-emerald-950/50 text-emerald-300 border border-emerald-700/60'
                          : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
                      }`}
                    >
                      {savedId ? (
                        <>
                          <BookmarkCheck className="w-4 h-4" />
                          Saved to History
                        </>
                      ) : (
                        <>
                          <BookmarkPlus className="w-4 h-4" />
                          {saving
                            ? 'Saving…'
                            : user
                              ? 'Save Exploration'
                              : 'Sign in to Save'}
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {saveError && (
                <div className="rounded-lg border border-rose-700/60 bg-rose-950/35 px-3.5 py-2 text-xs text-rose-200">
                  {saveError}
                </div>
              )}

              <ImageUploader
                imagePayload={imagePayload}
                stage={stage}
                uploadError={uploadError}
                onFileSelected={handleFileSelected}
                onRemoveImage={handleRemoveImage}
                onRetryAnalysis={handleRetryAnalysis}
              />

              {savedRecordPreview && !imagePayload && (
                <div className="flex items-center gap-3 bg-[#0F1420] border border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-300">
                  {savedRecordPreview.thumbnailDataUrl && (
                    <img
                      src={savedRecordPreview.thumbnailDataUrl}
                      alt={savedRecordPreview.objectName}
                      className="w-12 h-12 rounded object-contain bg-[#080B12] border border-slate-800"
                    />
                  )}
                  <div>
                    <div className="font-semibold text-slate-100">
                      Loaded saved exploration: {savedRecordPreview.objectName}
                    </div>
                    <div className="text-slate-400">
                      Upload a new image above at any time to start a fresh inspection.
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Active Analysis Results */}
            {analysis && (
              <div className="space-y-6">
                {/* Object Identification Header + 2D/3D Interactive Viewport */}
                <section
                  id="spatial-viewer-section"
                  aria-label="Object Summary and Spatial Visualization"
                  className="bg-[#0F1420] border border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-800/80">
                    <div className="max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span>{analysis.objectCategory}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            analysis.confidence === 'high'
                              ? 'text-emerald-400'
                              : analysis.confidence === 'medium'
                                ? 'text-cyan-400'
                                : 'text-amber-400'
                          }
                        >
                          Confidence: {analysis.confidence.toUpperCase()}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{analysis.components.length} Components</span>
                      </div>
                      <h2 className="text-xl sm:text-2xl font-bold text-slate-100 mt-1">
                        {analysis.objectName}
                      </h2>
                      <p className="text-sm text-slate-300 mt-1.5 leading-relaxed">
                        {analysis.description}
                      </p>
                    </div>

                    {/* 3D / 2D Viewer Toggle */}
                    <div className="flex items-center gap-1 bg-[#080B12] border border-slate-800 rounded-lg p-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewerMode('3d')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          viewerMode === '3d'
                            ? 'bg-cyan-400 text-slate-950 font-semibold'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Box className="w-3.5 h-3.5" />
                        3D Model
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewerMode('2d')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          viewerMode === '2d'
                            ? 'bg-cyan-400 text-slate-950 font-semibold'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        2D Schematic
                      </button>
                    </div>
                  </div>

                  {viewerMode === '3d' ? (
                    <Suspense
                      fallback={
                        <div className="w-full h-[460px] sm:h-[520px] bg-[#080B12] rounded-xl border border-slate-800 flex flex-col items-center justify-center text-slate-400">
                          <Loader2 className="w-6 h-6 animate-spin text-cyan-400 mb-2" />
                          <span className="text-xs">Initializing 3D Spatial Engine…</span>
                        </div>
                      }
                    >
                      <LazyViewer3D
                        analysis={analysis}
                        selectedComponentId={selectedComponentId}
                        onSelectComponent={setSelectedComponentId}
                        explodeFactor={explodeFactor}
                        onExplodeChange={setExplodeFactor}
                        hiddenComponentIds={hiddenComponentIds}
                        viewLayerMode={viewLayerMode}
                        onViewLayerModeChange={setViewLayerMode}
                        activeStepComponentId={activeStepComponentId}
                      />
                    </Suspense>
                  ) : (
                    <Viewer2D
                      analysis={analysis}
                      selectedComponentId={selectedComponentId}
                      onSelectComponent={setSelectedComponentId}
                      explodeFactor={explodeFactor}
                      onExplodeChange={setExplodeFactor}
                      hiddenComponentIds={hiddenComponentIds}
                      activeStepComponentId={activeStepComponentId}
                    />
                  )}
                </section>

                {/* AI Exploded View Generator (Studio CAD Breakdown) */}
                {imagePayload && (
                  <ExplodedViewGenerator
                    imagePayload={imagePayload}
                    analysis={analysis}
                    onOpenInteractive3D={() => {
                      setViewerMode('3d');
                      setExplodeFactor((prev) => (prev < 0.35 ? 0.75 : prev));
                      navigateToSection('spatial-viewer-section');
                    }}
                    onSwitchTo2D={() => {
                      setViewerMode('2d');
                      navigateToSection('spatial-viewer-section');
                    }}
                  />
                )}

                {/* Component Hierarchy */}
                <ComponentInspector
                  components={analysis.components}
                  selectedComponentId={selectedComponentId}
                  onSelectComponent={setSelectedComponentId}
                  hiddenComponentIds={hiddenComponentIds}
                  onToggleVisibility={handleToggleVisibility}
                  onShowAllComponents={() => setHiddenComponentIds(new Set())}
                />

                {/* Educational Assembly & Disassembly */}
                <AssemblyStudio
                  analysis={analysis}
                  imageHash={imagePayload?.hash}
                  onStepVisualSync={handleStepVisualSync}
                />

                {/* Multi-Level Explanations & Contextual Q&A */}
                <ExplanationsPanel
                  analysis={analysis}
                  selectedComponent={selectedComponent}
                  onReanalyzeWithHints={handleReanalyzeWithHints}
                  isReanalyzing={stage === 'analyzing_ai'}
                />
              </div>
            )}
          </>
        )}
      </main>

      <footer className="border-t border-slate-800/70 py-4 px-6 text-center text-xs text-slate-500">
        INSIDEX · Conceptual AI Object Exploration Workbench · Educational Visualizations
      </footer>
    </div>
  );
}

type UnauthView = 'welcome' | AuthMode;

function readInitialUnauthView(): UnauthView {
  if (typeof window === 'undefined') return 'welcome';
  const hash = window.location.hash.replace('#', '').toLowerCase();
  if (hash === 'login' || hash === 'register' || hash === 'forgot') {
    return hash;
  }
  return 'welcome';
}

function AuthGate() {
  const { user, authReady } = useAuth();
  const [unauthView, setUnauthView] = useState<UnauthView>(readInitialUnauthView);

  const navigateUnauth = useCallback((next: UnauthView) => {
    setUnauthView(next);
    if (typeof window !== 'undefined') {
      const targetHash = next === 'welcome' ? '#welcome' : `#${next}`;
      if (window.location.hash !== targetHash) {
        window.history.pushState(null, '', targetHash);
      }
    }
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      if (!user) {
        setUnauthView(readInitialUnauthView());
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('popstate', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('popstate', handleHashChange);
    };
  }, [user]);

  useEffect(() => {
    if (user && typeof window !== 'undefined') {
      const h = window.location.hash.replace('#', '').toLowerCase();
      if (h === 'welcome' || h === 'login' || h === 'register' || h === 'forgot') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } else if (authReady && !user) {
      setUnauthView(readInitialUnauthView());
    }
  }, [user, authReady]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#050811] text-slate-100 flex flex-col items-center justify-center relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(34,211,238,0.12),transparent_60%)] pointer-events-none" />
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="relative flex flex-col items-center gap-4"
        >
          <InsidexLogo size="lg" animate />
          <div className="text-center">
            <div className="font-display text-xl font-bold tracking-[0.14em] text-white">
              INSIDEX
            </div>
            <div className="mt-2 inline-flex items-center gap-2 text-xs text-cyan-300/90">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Restoring session…
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative min-h-screen bg-[#050811] text-slate-100 overflow-x-hidden">
        <AuthBackdrop3D focus={unauthView === 'welcome' ? 'welcome' : 'auth'} />
        <AnimatePresence mode="wait">
          {unauthView === 'welcome' ? (
            <WelcomePage
              key="welcome"
              onGetStarted={() => navigateUnauth('register')}
              onLogin={() => navigateUnauth('login')}
            />
          ) : (
            <AuthScreen
              key="auth-screen"
              mode={unauthView}
              onModeChange={(next) => navigateUnauth(next)}
              onBackToWelcome={() => navigateUnauth('welcome')}
            />
          )}
        </AnimatePresence>
      </div>
    );
  }

  return <InsidexWorkspace />;
}

export default function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}
