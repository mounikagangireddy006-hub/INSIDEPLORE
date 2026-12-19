import React, { useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  RefreshCw,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Sparkles,
} from 'lucide-react';
import type { AnalysisStage, ProcessedImagePayload } from '../types/insidex';

interface ImageUploaderProps {
  imagePayload: ProcessedImagePayload | null;
  stage: AnalysisStage;
  uploadError: string | null;
  onFileSelected: (file: File) => void;
  onRemoveImage: () => void;
  onRetryAnalysis: () => void;
}

const STAGE_LABEL_MAP: Record<AnalysisStage, { label: string; progress: number }> = {
  idle: { label: 'Ready for image upload', progress: 0 },
  receiving: { label: '1. Receiving image', progress: 18 },
  quality_check: { label: '2. Checking image quality', progress: 34 },
  enhancing: { label: '3. Enhancing blurry or low-contrast frame', progress: 50 },
  analyzing_ai: { label: '4. Identifying object & discovering components', progress: 76 },
  preparing_views: { label: '5. Preparing 2D & 3D visualizations', progress: 92 },
  ready: { label: 'Exploration ready', progress: 100 },
  error: { label: 'Analysis paused due to error', progress: 0 },
};

export const ImageUploader: React.FC<ImageUploaderProps> = ({
  imagePayload,
  stage,
  uploadError,
  onFileSelected,
  onRemoveImage,
  onRetryAnalysis,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showEnhanced, setShowEnhanced] = useState(false);

  const isBusy =
    stage === 'receiving' ||
    stage === 'quality_check' ||
    stage === 'enhancing' ||
    stage === 'analyzing_ai' ||
    stage === 'preparing_views';

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setShowEnhanced(false);
      onFileSelected(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isBusy) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setShowEnhanced(false);
      onFileSelected(file);
    }
  };

  const stageInfo = STAGE_LABEL_MAP[stage];
  const activePreviewUrl =
    showEnhanced && imagePayload?.enhancedPreviewUrl
      ? imagePayload.enhancedPreviewUrl
      : imagePayload?.previewUrl;

  return (
    <section
      aria-label="Object Image Upload"
      className="bg-[#0F1420] border border-slate-800/80 rounded-xl p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            01. Object Capture & Quality Check
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Supports JPG, JPEG, PNG, WEBP up to 25 MB · Automatic blur & exposure inspection
          </p>
        </div>

        {imagePayload && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-lg border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Replace
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={onRemoveImage}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-300 bg-rose-950/40 hover:bg-rose-900/50 disabled:opacity-50 rounded-lg border border-rose-800/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove
            </button>
          </div>
        )}
      </div>

      {/* Hidden inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        onChange={handleInputChange}
        className="hidden"
        aria-label="Upload image file"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={handleInputChange}
        className="hidden"
        aria-label="Capture photo with camera"
      />

      {/* Upload Dropzone or Preview */}
      {!imagePayload ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`relative flex flex-col items-center justify-center text-center rounded-lg border border-dashed px-6 py-10 transition-colors ${
            isDragging
              ? 'border-cyan-400 bg-cyan-950/20'
              : 'border-slate-700 bg-[#080B12]/70 hover:border-slate-600'
          }`}
        >
          <div className="w-11 h-11 rounded-lg bg-slate-800/90 border border-slate-700 flex items-center justify-center text-cyan-400 mb-3">
            <ImagePlus className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-slate-200 max-w-md">
            Drop an object photograph here to inspect its internal architecture
          </p>
          <p className="text-xs text-slate-400 mt-1 mb-5">
            Works on electronics, bicycles, appliances, tools, optical devices, and mechanical parts
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ImagePlus className="w-4 h-4" />
              Select Image
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-lg border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              Use Camera
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Preview Frame */}
          <div className="lg:col-span-5 relative rounded-lg overflow-hidden bg-[#080B12] border border-slate-800 min-h-[210px] flex items-center justify-center">
            {activePreviewUrl && (
              <img
                src={activePreviewUrl}
                alt={`Uploaded preview of ${imagePayload.fileName}`}
                className="w-full h-full max-h-[260px] object-contain"
              />
            )}
            {imagePayload.wasEnhanced && imagePayload.enhancedPreviewUrl && (
              <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 bg-[#080B12]/90 border border-slate-700/80 rounded-lg px-2.5 py-1.5">
                <span className="text-[11px] font-medium text-slate-300 truncate">
                  {showEnhanced ? 'Enhanced (Sharpened + Contrast)' : 'Original Resized Frame'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowEnhanced((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {showEnhanced ? 'View Original' : 'View Enhanced'}
                </button>
              </div>
            )}
          </div>

          {/* Quality Telemetry & Processing Stage */}
          <div className="lg:col-span-7 flex flex-col justify-between gap-3 bg-[#080B12]/70 border border-slate-800/90 rounded-lg p-3.5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80">
                <span className="text-xs font-medium text-slate-200 truncate max-w-[260px]">
                  {imagePayload.fileName}
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {(imagePayload.fileSizeBytes / 1024).toFixed(0)} KB · {imagePayload.mimeType.replace('image/', '').toUpperCase()}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3">
                <div>
                  <div className="text-[11px] text-slate-400">Resolution</div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-slate-100 mt-0.5">
                    {imagePayload.qualityMetrics.width}×{imagePayload.qualityMetrics.height}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Sharpness</div>
                  <div
                    className={`text-sm font-mono tabular-nums font-semibold mt-0.5 ${
                      imagePayload.qualityMetrics.isBlurry ? 'text-amber-400' : 'text-emerald-400'
                    }`}
                  >
                    {imagePayload.qualityMetrics.blurScore}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Brightness</div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-slate-100 mt-0.5">
                    {Math.round(imagePayload.qualityMetrics.brightness)}/255
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Contrast</div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-slate-100 mt-0.5">
                    {Math.round(imagePayload.qualityMetrics.contrast)}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2 text-xs text-slate-300 bg-slate-900/70 border border-slate-800 rounded-lg px-3 py-2">
                {imagePayload.qualityMetrics.isBlurry ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-semibold text-slate-100">
                    {imagePayload.qualityMetrics.qualityLabel}:
                  </span>{' '}
                  <span className="text-slate-300">{imagePayload.qualityMetrics.summary}</span>
                  {imagePayload.wasEnhanced && (
                    <span className="block text-[11px] text-cyan-300 mt-1">
                      <Sparkles className="w-3 h-3 inline mr-1" />
                      Both original and enhanced frames are sent to AI for comparison.
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Real Processing Progress */}
            <div className="pt-2">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-slate-200">{stageInfo.label}</span>
                {stage !== 'error' && (
                  <span className="font-mono tabular-nums text-cyan-400">
                    {stageInfo.progress}%
                  </span>
                )}
              </div>
              <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    stage === 'error'
                      ? 'bg-rose-500 w-full'
                      : stage === 'ready'
                        ? 'bg-emerald-400'
                        : 'bg-cyan-400'
                  }`}
                  style={{ width: stage === 'error' ? '100%' : `${stageInfo.progress}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Validation / API Error Alert */}
      {uploadError && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-700/60 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{uploadError}</span>
          </div>
          {imagePayload && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onRetryAnalysis}
              className="px-3 py-1.5 text-xs font-semibold text-rose-100 bg-rose-800/70 hover:bg-rose-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isBusy ? 'Retrying…' : 'Retry Analysis'}
            </button>
          )}
        </div>
      )}
    </section>
  );
};
