import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  Columns2,
  Crosshair,
  Download,
  Eye,
  GitBranch,
  Image as ImageIcon,
  Info,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Tag,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AnalysisApiError,
  generateExplodedViewBlueprint,
} from '../services/analysisApi';
import {
  exportExplodedImageWithLabelsPng,
  renderExplodedCadNative4K,
  renderExplodedCadPreview,
  UHD_HEIGHT,
  UHD_WIDTH,
} from '../utils/explodedCadRenderer';
import type {
  EvidenceType,
  ExplodedBackgroundConfig,
  ExplodedBackgroundPreset,
  ExplodedViewBlueprint,
  ExplodedViewPart,
  ObjectAnalysisResult,
  ProcessedImagePayload,
  RenderedExplodedView,
} from '../types/insidex';

interface ExplodedViewGeneratorProps {
  imagePayload: ProcessedImagePayload | null;
  analysis: ObjectAnalysisResult | null;
  onOpenInteractive3D: () => void;
  onSwitchTo2D: () => void;
}

const EVIDENCE_GROUPS: Array<{
  type: EvidenceType;
  label: string;
  badgeClass: string;
  dotClass: string;
}> = [
  {
    type: 'visible_in_image',
    label: 'Visually Identified in Photo',
    badgeClass: 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60',
    dotClass: 'bg-emerald-400',
  },
  {
    type: 'reference_knowledge',
    label: 'Reference-Verified Internal Components',
    badgeClass: 'bg-cyan-950/60 text-cyan-300 border-cyan-700/60',
    dotClass: 'bg-cyan-400',
  },
  {
    type: 'conceptual_estimate',
    label: 'AI-Generated Conceptual Components',
    badgeClass: 'bg-amber-950/60 text-amber-300 border-amber-700/60',
    dotClass: 'bg-amber-400',
  },
  {
    type: 'unknown',
    label: 'Unknown / Unverified Regions',
    badgeClass: 'bg-slate-800/80 text-slate-300 border-slate-700',
    dotClass: 'bg-slate-400',
  },
];

const BACKGROUND_PRESETS: Array<{
  preset: ExplodedBackgroundPreset;
  label: string;
  swatchHex: string;
}> = [
  { preset: 'pure_white', label: 'Pure White', swatchHex: '#FFFFFF' },
  { preset: 'studio_grey', label: 'Studio Grey', swatchHex: '#F2F4F8' },
  { preset: 'engineering_slate', label: 'Slate', swatchHex: '#CBD5E1' },
  { preset: 'dark_cad', label: 'Dark CAD', swatchHex: '#0F172A' },
];

function formatArrangementLabel(style: string): string {
  switch (style) {
    case 'vertical_stack':
      return 'Vertical Stack Breakdown';
    case 'isometric_radial':
      return 'Isometric Radial Dispersion';
    case 'longitudinal_chassis':
      return 'Longitudinal Chassis Axis';
    case 'concentric_optical':
      return 'Concentric Optical Axis';
    case 'planar_layered':
      return 'Planar Layered Assembly';
    default:
      return 'Engineering Exploded Axis';
  }
}

export const ExplodedViewGenerator: React.FC<ExplodedViewGeneratorProps> = ({
  imagePayload,
  analysis,
  onOpenInteractive3D,
  onSwitchTo2D,
}) => {
  const [rendered, setRendered] = useState<RenderedExplodedView | null>(null);
  const [loadingStage, setLoadingStage] = useState<'idle' | 'blueprint' | 'preview'>('idle');
  const [isRendering4K, setIsRendering4K] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [variationIndex, setVariationIndex] = useState(0);

  // Background customization
  const [bgConfig, setBgConfig] = useState<ExplodedBackgroundConfig>({
    preset: 'studio_grey',
    customHex: '#EEF2F7',
  });

  // Interactive viewer controls
  const [viewMode, setViewMode] = useState<'exploded' | 'compare' | 'original'>('exploded');
  const [compareSplit, setCompareSplit] = useState(52);
  const [showLabels, setShowLabels] = useState(true);
  const [showComponentInfo, setShowComponentInfo] = useState(true);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDownloading, setIsDownloading] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [prefer4KPreview, setPrefer4KPreview] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );

  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const activeUhdUrlRef = useRef<string | null>(null);
  const blueprintRef = useRef<ExplodedViewBlueprint | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const generationSeqRef = useRef(0);
  const lastAutoKeyRef = useRef<string>('');

  const revokeUhdBlob = useCallback(() => {
    if (activeUhdUrlRef.current && activeUhdUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(activeUhdUrlRef.current);
      activeUhdUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeUhdBlob();
    };
  }, [revokeUhdBlob]);

  // Listen to native fullscreen exits (Esc key)
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const renderPreviewAndUpgradeTo4K = useCallback(
    async (
      blueprint: ExplodedViewBlueprint,
      angleIdx: number,
      bg: ExplodedBackgroundConfig,
      seq: number,
    ) => {
      revokeUhdBlob();
      blueprintRef.current = blueprint;
      setLoadingStage('preview');
      const preview = await renderExplodedCadPreview(blueprint, angleIdx, bg);
      if (generationSeqRef.current !== seq) return;

      setRendered(preview);
      setSelectedPartId((prev) =>
        prev && preview.blueprint.parts.some((p) => p.id === prev)
          ? prev
          : preview.blueprint.parts[0]?.id || null,
      );
      setLoadingStage('idle');

      // Render native 3840x2160 4K UHD asynchronously without blocking initial UI display
      setIsRendering4K(true);
      try {
        // Yield a frame so mobile UI paints the fast preview cleanly first
        await new Promise((r) => window.setTimeout(r, 40));
        if (generationSeqRef.current !== seq) return;
        const uhdResult = await renderExplodedCadNative4K(preview, angleIdx, bg);
        if (generationSeqRef.current !== seq) {
          if (uhdResult.uhdBlobUrl?.startsWith('blob:')) {
            URL.revokeObjectURL(uhdResult.uhdBlobUrl);
          }
          return;
        }
        activeUhdUrlRef.current = uhdResult.uhdBlobUrl;
        setRendered(uhdResult);
      } finally {
        if (generationSeqRef.current === seq) {
          setIsRendering4K(false);
        }
      }
    },
    [revokeUhdBlob],
  );

  const runGeneration = useCallback(
    async (
      payload: ProcessedImagePayload,
      context: ObjectAnalysisResult | null,
      nextVariation: number,
      bg: ExplodedBackgroundConfig,
      bypassCache: boolean,
    ) => {
      const seq = ++generationSeqRef.current;
      setError(null);
      setIsRendering4K(false);
      setLoadingStage('blueprint');

      try {
        const blueprint = await generateExplodedViewBlueprint(
          payload,
          context,
          nextVariation,
          { bypassCache },
        );
        if (generationSeqRef.current !== seq) return;

        setViewMode('exploded');
        setZoom(1);
        setPan({ x: 0, y: 0 });
        await renderPreviewAndUpgradeTo4K(blueprint, nextVariation, bg, seq);
      } catch (err) {
        if (generationSeqRef.current !== seq) return;
        setLoadingStage('idle');
        setIsRendering4K(false);
        if (err instanceof AnalysisApiError) {
          setError(err.message);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to generate the 4K exploded-view illustration. Please retry.',
          );
        }
      }
    },
    [renderPreviewAndUpgradeTo4K],
  );

  useEffect(() => {
    if (!imagePayload || !analysis) {
      if (!imagePayload) {
        generationSeqRef.current += 1;
        revokeUhdBlob();
        blueprintRef.current = null;
        setRendered(null);
        setError(null);
        setLoadingStage('idle');
        setIsRendering4K(false);
        lastAutoKeyRef.current = '';
      }
      return;
    }

    const autoKey = `${imagePayload.hash}::${analysis.objectName}`;
    if (lastAutoKeyRef.current === autoKey) return;
    lastAutoKeyRef.current = autoKey;
    setVariationIndex(0);
    void runGeneration(imagePayload, analysis, 0, bgConfig, false);
  }, [imagePayload, analysis, bgConfig, revokeUhdBlob, runGeneration]);

  const handleBackgroundChange = (nextBg: ExplodedBackgroundConfig) => {
    setBgConfig(nextBg);
    if (!blueprintRef.current || loadingStage !== 'idle') return;
    const seq = ++generationSeqRef.current;
    void renderPreviewAndUpgradeTo4K(blueprintRef.current, variationIndex, nextBg, seq);
  };

  const handleRegenerate = () => {
    if (!imagePayload || loadingStage !== 'idle') return;
    const nextVar = (variationIndex + 1) % 3;
    setVariationIndex(nextVar);
    void runGeneration(imagePayload, analysis, nextVar, bgConfig, true);
  };

  const handleRetry = () => {
    if (!imagePayload || loadingStage !== 'idle') return;
    void runGeneration(imagePayload, analysis, variationIndex, bgConfig, true);
  };

  const handleDownload4K = async () => {
    if (!rendered || isDownloading) return;
    setIsDownloading(true);
    try {
      const exported = await exportExplodedImageWithLabelsPng(
        rendered,
        showLabels,
        variationIndex,
        bgConfig,
      );
      const link = document.createElement('a');
      const slug = rendered.blueprint.objectName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      link.href = exported.url;
      link.download = `${slug || 'object'}-exploded-${exported.width}x${exported.height}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (exported.shouldRevoke) {
        window.setTimeout(() => URL.revokeObjectURL(exported.url), 1500);
      }
    } finally {
      setIsDownloading(false);
    }
  };

  const handleZoomIn = () => {
    setZoom((z) => {
      const next = Math.min(5, Number((z + 0.5).toFixed(2)));
      if (next > 1.5 && rendered?.uhdBlobUrl) {
        setPrefer4KPreview(true);
      }
      return next;
    });
  };

  const handleZoomOut = () => {
    setZoom((z) => {
      const next = Math.max(1, Number((z - 0.5).toFixed(2)));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleResetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const focusOnPart = (partId: string) => {
    if (!rendered) return;
    const match = rendered.projectedParts.find((p) => p.part.id === partId);
    setSelectedPartId(partId);
    setViewMode('exploded');
    if (rendered.uhdBlobUrl) {
      setPrefer4KPreview(true);
    }
    if (!match || !stageContainerRef.current) return;

    const rect = stageContainerRef.current.getBoundingClientRect();
    const targetZoom = 2.8;
    const offsetX = ((50 - match.anchorXPercent) / 100) * rect.width * 0.85;
    const offsetY = ((50 - match.anchorYPercent) / 100) * rect.height * 0.85;
    setZoom(targetZoom);
    setPan({ x: offsetX, y: offsetY });
  };

  const toggleFullscreen = async () => {
    if (!isFullscreen) {
      if (rendered?.uhdBlobUrl) {
        setPrefer4KPreview(true);
      }
      setIsFullscreen(true);
      try {
        await stageContainerRef.current?.requestFullscreen?.();
      } catch {
        // Safe fallback: fixed viewport overlay handles fullscreen inside iframes
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || zoom <= 1) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const limit = (zoom - 1) * 420;
    setPan({
      x: Math.max(-limit, Math.min(limit, dragRef.current.originX + dx)),
      y: Math.max(-limit, Math.min(limit, dragRef.current.originY + dy)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.active) {
      dragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const selectedPart: ExplodedViewPart | null = useMemo(() => {
    if (!rendered || !selectedPartId) return null;
    return rendered.blueprint.parts.find((p) => p.id === selectedPartId) || null;
  }, [rendered, selectedPartId]);

  const groupedParts = useMemo(() => {
    const parts = rendered?.blueprint.parts || [];
    return EVIDENCE_GROUPS.map((group) => ({
      ...group,
      items: parts.filter((p) => p.evidenceType === group.type),
    }));
  }, [rendered]);

  if (!imagePayload) {
    return null;
  }

  const isBusy = loadingStage !== 'idle';
  const activeExplodedSrc =
    rendered && prefer4KPreview && rendered.uhdBlobUrl
      ? rendered.uhdBlobUrl
      : rendered?.previewDataUrl || '';

  return (
    <section
      id="exploded-generator-section"
      aria-label="AI Exploded View Generator"
      className="bg-[#0F1420] border border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-800/80">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-400 font-medium">
            <Layers className="w-3.5 h-3.5" />
            <span>AI EXPLODED VIEW GENERATOR</span>
            <span className="px-1.5 py-0.5 rounded bg-cyan-950/70 border border-cyan-700/60 text-[10px] font-mono text-cyan-300">
              {UHD_WIDTH}×{UHD_HEIGHT} 4K UHD
            </span>
            {rendered && (
              <>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="text-slate-300">
                  {formatArrangementLabel(rendered.blueprint.arrangementStyle)}
                </span>
              </>
            )}
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-100 mt-1">
            4K Studio CAD Product Breakdown
            {rendered ? ` — ${rendered.blueprint.objectName}` : ''}
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            {rendered
              ? rendered.blueprint.arrangementRationale
              : 'Renders a photorealistic 3840×2160 CAD exploded breakdown tailored to your uploaded object, with fast preview loading on mobile and full 4K detail inspection.'}
          </p>
        </div>

        {/* Cross-viewer shortcuts */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenInteractive3D}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Box className="w-3.5 h-3.5" />
            Open Interactive 3D Exploration
          </button>
          <button
            type="button"
            onClick={onSwitchTo2D}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <GitBranch className="w-3.5 h-3.5" />
            Switch to 2D Diagram
          </button>
        </div>
      </div>

      {/* Honesty & Accuracy Banner */}
      {rendered && (
        <div
          className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
            rendered.blueprint.isConceptualVisualization
              ? 'bg-amber-950/30 border-amber-700/50 text-amber-200'
              : 'bg-emerald-950/30 border-emerald-700/50 text-emerald-200'
          }`}
        >
          <div className="flex items-start gap-2.5 flex-1 min-w-[240px]">
            {rendered.blueprint.isConceptualVisualization ? (
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            )}
            <div>
              <span className="font-semibold">
                {rendered.blueprint.isConceptualVisualization
                  ? 'Conceptual Exploded Visualization: '
                  : 'Visually Grounded Breakdown: '}
              </span>
              <span>{rendered.blueprint.honestyNote}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-mono shrink-0">
            {isRendering4K ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900/80 text-cyan-300 border border-cyan-800/60">
                <Loader2 className="w-3 h-3 animate-spin" />
                Rendering Native 4K…
              </span>
            ) : rendered.isNative4KReady ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-700/50">
                <Sparkles className="w-3 h-3" />
                Native 4K Ready ({UHD_WIDTH}×{UHD_HEIGHT})
              </span>
            ) : null}
          </div>
        </div>
      )}

      {/* Primary Interactive Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[#080B12] border border-slate-800 rounded-lg p-2">
        {/* View Mode + Background Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setViewMode('exploded')}
            disabled={!rendered}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'exploded'
                ? 'bg-cyan-400 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white bg-slate-900'
            } disabled:opacity-45`}
          >
            <Layers className="w-3.5 h-3.5" />
            Exploded
          </button>
          <button
            type="button"
            onClick={() => setViewMode('compare')}
            disabled={!rendered}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'compare'
                ? 'bg-cyan-400 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white bg-slate-900'
            } disabled:opacity-45`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            Compare
          </button>
          <button
            type="button"
            onClick={() => setViewMode('original')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'original'
                ? 'bg-cyan-400 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white bg-slate-900'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Original
          </button>

          {viewMode === 'exploded' && rendered && (
            <button
              type="button"
              onClick={() => setShowLabels((s) => !s)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                showLabels
                  ? 'bg-cyan-950/60 text-cyan-300 border-cyan-600/60'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:text-white'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              {showLabels ? 'Labels: On' : 'Labels: Off'}
            </button>
          )}

          {/* Background Customizer */}
          <div
            className="inline-flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-md px-1.5 py-1"
            title="Studio background"
          >
            <span className="text-[10px] text-slate-400 mr-0.5 hidden sm:inline">BG:</span>
            {BACKGROUND_PRESETS.map((item) => (
              <button
                key={item.preset}
                type="button"
                aria-label={`Background ${item.label}`}
                title={item.label}
                disabled={isBusy}
                onClick={() =>
                  handleBackgroundChange({ ...bgConfig, preset: item.preset })
                }
                style={{ backgroundColor: item.swatchHex }}
                className={`w-4 h-4 rounded-sm border transition-transform cursor-pointer ${
                  bgConfig.preset === item.preset
                    ? 'border-cyan-400 scale-110 ring-1 ring-cyan-400'
                    : 'border-slate-500/70 hover:scale-105'
                }`}
              />
            ))}
            <label
              className="w-4 h-4 rounded-sm border border-slate-500/70 overflow-hidden cursor-pointer relative"
              title="Custom background color"
            >
              <input
                type="color"
                aria-label="Custom background color"
                value={bgConfig.customHex || '#EEF2F7'}
                disabled={isBusy}
                onChange={(e) =>
                  handleBackgroundChange({ preset: 'custom', customHex: e.target.value })
                }
                className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
              />
              <span
                className="block w-full h-full"
                style={{
                  background:
                    bgConfig.preset === 'custom'
                      ? bgConfig.customHex
                      : 'conic-gradient(#f43f5e, #eab308, #22c55e, #06b6d4, #8b5cf6, #f43f5e)',
                }}
              />
            </label>
          </div>
        </div>

        {/* Zoom + Preview Quality + Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 4K vs Fast Preview Toggle (Mobile-optimized default) */}
          {rendered && (
            <button
              type="button"
              disabled={!rendered.uhdBlobUrl}
              onClick={() => setPrefer4KPreview((v) => !v)}
              title={
                rendered.uhdBlobUrl
                  ? 'Toggle between Fast 900p mobile preview and Native 4K UHD preview'
                  : 'Rendering Native 4K UHD master…'
              }
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-mono rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                prefer4KPreview && rendered.uhdBlobUrl
                  ? 'bg-emerald-950/60 text-emerald-300 border-emerald-600/60'
                  : 'bg-slate-900 text-slate-300 border-slate-700'
              } disabled:opacity-50`}
            >
              {prefer4KPreview && rendered.uhdBlobUrl ? '4K Preview' : 'Fast 900p'}
            </button>
          )}

          {/* Deep Zoom Controls (up to 500%) */}
          <div className="inline-flex items-center bg-slate-900 border border-slate-800 rounded-md">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoom <= 1}
              aria-label="Zoom out"
              className="p-1.5 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[11px] font-mono text-slate-300 min-w-[44px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoom >= 5}
              aria-label="Zoom in"
              className="p-1.5 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            {zoom > 1 && (
              <button
                type="button"
                onClick={handleResetZoom}
                aria-label="Reset zoom"
                className="p-1.5 text-cyan-400 hover:text-cyan-300 border-l border-slate-800 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            disabled={!rendered}
            aria-label="Full screen viewing"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Full Screen</span>
          </button>

          <button
            type="button"
            onClick={() => setShowComponentInfo((v) => !v)}
            disabled={!rendered}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
              showComponentInfo
                ? 'bg-slate-800 text-slate-100 border-slate-600'
                : 'bg-slate-900 text-slate-300 border-slate-700 hover:text-white'
            } disabled:opacity-45`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {showComponentInfo ? 'Hide Info' : 'Component Info'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownload4K()}
            disabled={!rendered || isDownloading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            {isDownloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            {isDownloading ? 'Exporting 4K…' : 'Download 4K PNG'}
          </button>

          <button
            type="button"
            onClick={handleRegenerate}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-800/60 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
            Regenerate
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && !isBusy && (
        <div
          role="alert"
          className="rounded-xl border border-rose-700/60 bg-rose-950/30 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-rose-100 font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry Generation
          </button>
        </div>
      )}

      {/* Main Viewport + Component List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div
          ref={stageContainerRef}
          className={`${
            isFullscreen
              ? 'fixed inset-0 z-50 w-screen h-screen rounded-none'
              : `${
                  showComponentInfo && rendered ? 'lg:col-span-8' : 'lg:col-span-12'
                } relative rounded-xl border border-slate-700/70`
          } overflow-hidden select-none flex items-center justify-center`}
          style={{
            backgroundColor: rendered?.backgroundHex || '#F2F4F8',
            aspectRatio: isFullscreen ? undefined : '16 / 9',
            touchAction: zoom > 1 ? 'none' : 'pan-y',
            cursor: zoom > 1 ? 'grab' : 'default',
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {/* Fullscreen Floating Controls */}
          {isFullscreen && (
            <div className="absolute top-3 left-3 right-3 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
              <div className="pointer-events-auto inline-flex items-center gap-2 bg-slate-950/90 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 shadow-lg">
                <span className="font-semibold">{rendered?.blueprint.objectName}</span>
                <span className="font-mono text-[10px] text-cyan-300">
                  {prefer4KPreview && rendered?.uhdBlobUrl
                    ? `${UHD_WIDTH}×${UHD_HEIGHT} 4K`
                    : '1600×900 Preview'}
                </span>
              </div>

              <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 bg-slate-950/90 border border-slate-700 rounded-lg p-1.5 shadow-lg">
                <button
                  type="button"
                  onClick={() => setShowLabels((s) => !s)}
                  className={`px-2.5 py-1 text-xs rounded font-medium cursor-pointer ${
                    showLabels ? 'bg-cyan-400 text-slate-950' : 'text-slate-200 bg-slate-800'
                  }`}
                >
                  {showLabels ? 'Labels: On' : 'Labels: Off'}
                </button>
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={zoom <= 1}
                  className="p-1 text-slate-200 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono text-slate-200 px-1">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={zoom >= 5}
                  className="p-1 text-slate-200 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                {zoom > 1 && (
                  <button
                    type="button"
                    onClick={handleResetZoom}
                    className="p-1 text-cyan-400 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDownload4K()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded bg-cyan-400 text-slate-950 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  4K PNG
                </button>
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-slate-800 text-slate-100 border border-slate-600 cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  Exit
                </button>
              </div>
            </div>
          )}

          {/* Loading Overlay */}
          {isBusy && (
            <div className="absolute inset-0 z-20 bg-slate-950/75 flex flex-col items-center justify-center p-6 text-center">
              <Loader2 className="w-8 h-8 animate-spin text-cyan-400 mb-3" />
              <div className="text-sm font-semibold text-slate-100">
                {loadingStage === 'blueprint'
                  ? 'Analyzing object architecture & designing 4K CAD arrangement…'
                  : 'Rendering studio-lit preview & native 3840×2160 4K breakdown…'}
              </div>
              <div className="text-xs text-slate-400 mt-1 max-w-md">
                Separating external housings, internal assemblies, fasteners, and technical leader lines.
              </div>
            </div>
          )}

          {/* Zoomable Stage Content */}
          <div
            className="w-full h-full relative origin-center transition-transform duration-150 ease-out"
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            }}
          >
            {viewMode === 'original' ? (
              <div className="w-full h-full bg-[#0B101B] flex items-center justify-center p-4">
                <img
                  src={imagePayload.previewUrl}
                  alt={analysis?.objectName || 'Uploaded physical object'}
                  className="max-w-full max-h-full object-contain rounded-lg"
                  draggable={false}
                />
              </div>
            ) : viewMode === 'compare' && rendered ? (
              <div className="w-full h-full relative">
                {/* Base: 4K Exploded CAD */}
                <img
                  src={activeExplodedSrc}
                  alt={`4K exploded view of ${rendered.blueprint.objectName}`}
                  className="w-full h-full object-contain"
                  draggable={false}
                />
                {/* Clipped Left: Original Uploaded Photo */}
                <div
                  className="absolute inset-0 bg-[#0B101B] flex items-center justify-center overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
                >
                  <img
                    src={imagePayload.previewUrl}
                    alt={analysis?.objectName || 'Original photo'}
                    className="max-w-full max-h-full object-contain p-4"
                    draggable={false}
                  />
                </div>
                {/* Vertical Split Divider + Slider */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-cyan-400 shadow-[0_0_8px_rgba(6,182,212,0.9)] pointer-events-none"
                  style={{ left: `${compareSplit}%` }}
                >
                  <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 bg-slate-950 text-cyan-300 border border-cyan-400 rounded-full px-2 py-1 text-[10px] font-bold shadow-md">
                    ↔
                  </div>
                </div>
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={compareSplit}
                  aria-label="Original versus exploded comparison slider"
                  onChange={(e) => setCompareSplit(Number(e.target.value))}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-10"
                />
                <span className="absolute top-2.5 left-3 z-10 px-2 py-0.5 rounded bg-slate-950/80 text-slate-200 text-[10px] font-semibold">
                  ORIGINAL
                </span>
                <span className="absolute top-2.5 right-3 z-10 px-2 py-0.5 rounded bg-cyan-950/85 text-cyan-300 border border-cyan-700/60 text-[10px] font-semibold">
                  4K EXPLODED CAD
                </span>
              </div>
            ) : rendered ? (
              <>
                <img
                  src={activeExplodedSrc}
                  alt={`4K studio CAD exploded view of ${rendered.blueprint.objectName}`}
                  className="w-full h-full object-contain"
                  draggable={false}
                />

                {/* Technical Leader Lines & Interactive Numbered Labels */}
                {showLabels && (
                  <div className="absolute inset-0 pointer-events-none">
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="w-full h-full absolute inset-0"
                    >
                      {rendered.projectedParts.map((item) => {
                        const isSelected = selectedPartId === item.part.id;
                        const elbowX =
                          item.labelXPercent +
                          (item.anchorXPercent < item.labelXPercent ? -2.2 : 2.2);
                        const strokeDefault = rendered.isDarkBackground ? '#38BDF8' : '#334155';
                        return (
                          <g key={item.part.id}>
                            <polyline
                              points={`${item.anchorXPercent},${item.anchorYPercent} ${elbowX},${item.labelYPercent} ${item.labelXPercent},${item.labelYPercent}`}
                              fill="none"
                              stroke={isSelected ? '#0284C7' : strokeDefault}
                              strokeWidth={isSelected ? 0.38 : 0.22}
                              strokeOpacity={isSelected ? 0.98 : 0.65}
                            />
                            <circle
                              cx={item.anchorXPercent}
                              cy={item.anchorYPercent}
                              r={isSelected ? 0.85 : 0.58}
                              fill={isSelected ? '#06B6D4' : '#0284C7'}
                              stroke="#FFFFFF"
                              strokeWidth={0.25}
                            />
                          </g>
                        );
                      })}
                    </svg>

                    {rendered.projectedParts.map((item) => {
                      const isSelected = selectedPartId === item.part.id;
                      const numStr = String(item.part.number).padStart(2, '0');
                      return (
                        <button
                          key={item.part.id}
                          type="button"
                          onClick={() => setSelectedPartId(item.part.id)}
                          onDoubleClick={() => focusOnPart(item.part.id)}
                          style={{
                            left: `${item.labelXPercent}%`,
                            top: `${item.labelYPercent}%`,
                            transform: 'translate(-50%, -50%)',
                          }}
                          className={`pointer-events-auto absolute inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-medium shadow-sm border transition-all cursor-pointer max-w-[168px] truncate ${
                            isSelected
                              ? 'bg-slate-900 text-cyan-300 border-cyan-400 ring-2 ring-cyan-400/35 z-10 scale-105'
                              : 'bg-white/95 text-slate-800 border-slate-300 hover:border-cyan-500 hover:text-slate-950'
                          }`}
                          title={`${numStr}. ${item.part.name} (double-click to zoom in)`}
                        >
                          <span
                            className={`font-mono font-bold px-1 rounded text-[9px] shrink-0 ${
                              isSelected
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-800 text-slate-100'
                            }`}
                          >
                            {numStr}
                          </span>
                          <span className="truncate">{item.part.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-slate-500 text-xs">
                Preparing 4K studio CAD exploded view…
              </div>
            )}
          </div>

          {/* Selected Component Callout Card */}
          {viewMode === 'exploded' && selectedPart && (
            <div className="absolute bottom-2.5 left-2.5 right-2.5 sm:right-auto sm:max-w-md z-10 bg-slate-950/92 text-slate-100 border border-slate-700/80 rounded-lg px-3 py-2 text-xs shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-cyan-300 truncate">
                  <span className="font-mono bg-cyan-400 text-slate-950 px-1.5 py-0.5 rounded text-[10px] font-bold">
                    #{String(selectedPart.number).padStart(2, '0')}
                  </span>
                  <span className="truncate">{selectedPart.name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">
                    {selectedPart.materialLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => focusOnPart(selectedPart.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-800/60 text-[10px] font-semibold cursor-pointer"
                    title="Zoom into this component"
                  >
                    <Crosshair className="w-3 h-3" />
                    Inspect Detail
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-300 mt-1 leading-snug">
                {selectedPart.shortDescription}
              </p>
            </div>
          )}
        </div>

        {/* Component Information Breakdown Panel */}
        {showComponentInfo && rendered && !isFullscreen && (
          <div className="lg:col-span-4 bg-[#080B12] border border-slate-800 rounded-xl p-3.5 space-y-3 max-h-[520px] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                Component Identification ({rendered.blueprint.parts.length})
              </h3>
              <span className="text-[11px] text-slate-400">Tap to inspect</span>
            </div>

            {groupedParts.map((group) => {
              if (group.items.length === 0) return null;
              return (
                <div key={group.type} className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                    <span className={`w-2 h-2 rounded-full ${group.dotClass}`} />
                    <span>{group.label}</span>
                  </div>
                  <div className="space-y-1.5">
                    {group.items.map((part) => {
                      const isSelected = selectedPartId === part.id;
                      const numStr = String(part.number).padStart(2, '0');
                      return (
                        <button
                          key={part.id}
                          type="button"
                          onClick={() => focusOnPart(part.id)}
                          className={`w-full text-left rounded-lg border p-2.5 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-cyan-950/35 border-cyan-500/70'
                              : 'bg-[#0F1420] border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                  isSelected
                                    ? 'bg-cyan-400 text-slate-950'
                                    : 'bg-slate-800 text-slate-200'
                                }`}
                              >
                                {numStr}
                              </span>
                              <span className="text-xs font-semibold text-slate-100 truncate">
                                {part.name}
                              </span>
                            </div>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 capitalize ${group.badgeClass}`}
                            >
                              {part.category}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                            {part.shortDescription}
                          </p>
                          <div className="text-[10px] text-slate-500 mt-1">
                            Material: {part.materialLabel}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
