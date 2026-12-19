import type { ImageQualityMetrics, ProcessedImagePayload } from '../types/insidex';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_RAW_FILE_BYTES = 25 * 1024 * 1024; // 25 MB raw cap
const MAX_AI_DIMENSION = 896;
const MAX_THUMBNAIL_DIMENSION = 320;

export class ImageValidationError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = 'ImageValidationError';
    this.code = code;
  }
}

export function validateImageFile(file: File): 'image/jpeg' | 'image/png' | 'image/webp' {
  if (!file) {
    throw new ImageValidationError('No file was selected.', 'EMPTY_IMAGE');
  }
  if (file.size === 0) {
    throw new ImageValidationError('The selected image file is empty (0 bytes).', 'EMPTY_IMAGE');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new ImageValidationError(
      'Image exceeds the 25 MB maximum file size. Please select a smaller image.',
      'FILE_TOO_LARGE',
    );
  }

  const normalizedMime = file.type.toLowerCase();
  if (ALLOWED_MIME_TYPES.has(normalizedMime)) {
    return normalizedMime as 'image/jpeg' | 'image/png' | 'image/webp';
  }

  // Fallback extension check when browser omits MIME type
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';

  throw new ImageValidationError(
    `Unsupported format (${file.type || file.name}). Please upload a JPG, JPEG, PNG, or WEBP image.`,
    'UNSUPPORTED_FORMAT',
  );
}

function loadHtmlImage(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new ImageValidationError(
          'Unable to decode image. The file may be corrupted or not a valid image.',
          'CORRUPTED_IMAGE',
        ),
      );
    img.src = objectUrl;
  });
}

function computeQualityMetrics(
  imageData: ImageData,
  origWidth: number,
  origHeight: number,
): ImageQualityMetrics {
  const { width, height, data } = imageData;
  const totalPixels = width * height;
  if (totalPixels === 0) {
    return {
      width: origWidth,
      height: origHeight,
      blurScore: 0,
      brightness: 0,
      contrast: 0,
      isBlurry: true,
      qualityLabel: 'Blurry / Low Detail',
      summary: 'Empty pixel buffer detected.',
    };
  }

  // Grayscale luminance array
  const gray = new Float32Array(totalPixels);
  let sum = 0;
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    gray[i] = lum;
    sum += lum;
  }

  const brightness = sum / totalPixels;

  // Standard deviation for contrast
  let sqDiffSum = 0;
  for (let i = 0; i < totalPixels; i++) {
    const d = gray[i] - brightness;
    sqDiffSum += d * d;
  }
  const contrast = Math.sqrt(sqDiffSum / totalPixels);

  // Discrete Laplacian variance for sharpness / blur detection
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  for (let y = 1; y < height - 1; y++) {
    const rowOffset = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = rowOffset + x;
      const lap =
        gray[idx - width] +
        gray[idx + width] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount++;
    }
  }

  const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
  const blurScore = lapCount > 0 ? lapSqSum / lapCount - lapMean * lapMean : 0;

  const isLowRes = origWidth < 260 || origHeight < 260;
  const isBlurry = blurScore < 85 || isLowRes;
  const isSoft = !isBlurry && blurScore < 190;

  const qualityLabel: ImageQualityMetrics['qualityLabel'] = isBlurry
    ? 'Blurry / Low Detail'
    : isSoft
      ? 'Soft / Slightly Blurry'
      : 'Sharp';

  const notes: string[] = [];
  if (isLowRes) notes.push(`Low resolution (${origWidth}×${origHeight}px)`);
  if (blurScore < 85) notes.push('High motion or focus blur detected');
  else if (isSoft) notes.push('Moderate softness detected');
  if (brightness < 55) notes.push('Underexposed / dark scene');
  else if (brightness > 215) notes.push('Overexposed / bright scene');
  if (contrast < 28) notes.push('Low tonal contrast');

  const summary =
    notes.length > 0
      ? notes.join(' · ')
      : `Clear ${origWidth}×${origHeight}px frame with balanced exposure and crisp edge detail.`;

  return {
    width: origWidth,
    height: origHeight,
    blurScore: Number(blurScore.toFixed(1)),
    brightness: Number(brightness.toFixed(1)),
    contrast: Number(contrast.toFixed(1)),
    isBlurry,
    qualityLabel,
    summary,
  };
}

function applyUnsharpAndContrastEnhancement(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  metrics: ImageQualityMetrics,
): ImageData {
  const src = ctx.getImageData(0, 0, width, height);
  const srcData = src.data;
  const out = new ImageData(width, height);
  const outData = out.data;

  // Contrast stretch + brightness normalization factor
  const contrastGain = metrics.contrast < 38 ? 1.32 : 1.12;
  const brightnessOffset = metrics.brightness < 75 ? 24 : metrics.brightness > 200 ? -18 : 0;
  const sharpenAmount = metrics.isBlurry ? 0.85 : 0.45;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const center = srcData[idx + c];
        let val = center;
        if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
          const top = srcData[((y - 1) * width + x) * 4 + c];
          const bottom = srcData[((y + 1) * width + x) * 4 + c];
          const left = srcData[(y * width + (x - 1)) * 4 + c];
          const right = srcData[(y * width + (x + 1)) * 4 + c];
          const blurAvg = (top + bottom + left + right) * 0.25;
          val = center + (center - blurAvg) * sharpenAmount;
        }
        val = (val - 128) * contrastGain + 128 + brightnessOffset;
        outData[idx + c] = Math.max(0, Math.min(255, Math.round(val)));
      }
      outData[idx + 3] = 255;
    }
  }
  return out;
}

async function computeBufferHash(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `${buffer.byteLength}-${Date.now()}`;
}

export async function processUploadedImage(
  file: File,
  onStage?: (stage: 'receiving' | 'quality_check' | 'enhancing') => void,
): Promise<ProcessedImagePayload> {
  onStage?.('receiving');
  const mimeType = validateImageFile(file);

  const arrayBuffer = await file.arrayBuffer();
  const hash = await computeBufferHash(arrayBuffer);

  const previewUrl = URL.createObjectURL(file);
  let img: HTMLImageElement;
  try {
    img = await loadHtmlImage(previewUrl);
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw err;
  }

  const origWidth = img.naturalWidth;
  const origHeight = img.naturalHeight;
  if (!origWidth || !origHeight) {
    URL.revokeObjectURL(previewUrl);
    throw new ImageValidationError('Image dimensions are invalid (0px).', 'CORRUPTED_IMAGE');
  }

  onStage?.('quality_check');

  // Resize for AI transmission (max 1280px longest edge)
  const scale = Math.min(1, MAX_AI_DIMENSION / Math.max(origWidth, origHeight));
  const targetWidth = Math.max(1, Math.round(origWidth * scale));
  const targetHeight = Math.max(1, Math.round(origHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    URL.revokeObjectURL(previewUrl);
    throw new ImageValidationError('Browser 2D canvas context unavailable.', 'CANVAS_ERROR');
  }

  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  // Sample metrics at <= 480px for fast, consistent blur/contrast calculation
  const metricScale = Math.min(1, 480 / Math.max(targetWidth, targetHeight));
  const mw = Math.max(16, Math.round(targetWidth * metricScale));
  const mh = Math.max(16, Math.round(targetHeight * metricScale));
  const metricCanvas = document.createElement('canvas');
  metricCanvas.width = mw;
  metricCanvas.height = mh;
  const mCtx = metricCanvas.getContext('2d')!;
  mCtx.drawImage(canvas, 0, 0, mw, mh);
  const qualityMetrics = computeQualityMetrics(
    mCtx.getImageData(0, 0, mw, mh),
    origWidth,
    origHeight,
  );

  // Encode resized primary image as compact JPEG (or preserve webp) for fast AI vision processing
  const outputMime: ProcessedImagePayload['mimeType'] =
    mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const dataUrl = canvas.toDataURL(outputMime, 0.82);
  const base64 = dataUrl.split(',')[1] || '';

  if (!base64) {
    URL.revokeObjectURL(previewUrl);
    throw new ImageValidationError('Failed to encode image payload.', 'ENCODE_ERROR');
  }

  // Generate compact thumbnail for Firestore history (< 100KB)
  const thumbScale = Math.min(1, MAX_THUMBNAIL_DIMENSION / Math.max(origWidth, origHeight));
  const tw = Math.max(1, Math.round(origWidth * thumbScale));
  const th = Math.max(1, Math.round(origHeight * thumbScale));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = tw;
  thumbCanvas.height = th;
  const tCtx = thumbCanvas.getContext('2d')!;
  tCtx.drawImage(img, 0, 0, tw, th);
  const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);

  // Enhance when blurry, dim, or low-contrast
  let enhancedBase64: string | undefined;
  let enhancedPreviewUrl: string | undefined;
  const needsEnhancement =
    qualityMetrics.isBlurry ||
    qualityMetrics.contrast < 34 ||
    qualityMetrics.brightness < 65 ||
    qualityMetrics.brightness > 210;

  if (needsEnhancement) {
    onStage?.('enhancing');
    const enhScale = Math.min(1, 768 / Math.max(targetWidth, targetHeight));
    const ew = Math.max(1, Math.round(targetWidth * enhScale));
    const eh = Math.max(1, Math.round(targetHeight * enhScale));
    const enhCanvas = document.createElement('canvas');
    enhCanvas.width = ew;
    enhCanvas.height = eh;
    const enhCtx = enhCanvas.getContext('2d')!;
    enhCtx.drawImage(canvas, 0, 0, ew, eh);
    const enhancedData = applyUnsharpAndContrastEnhancement(
      enhCtx,
      ew,
      eh,
      qualityMetrics,
    );
    enhCtx.putImageData(enhancedData, 0, 0);
    const enhUrl = enhCanvas.toDataURL('image/jpeg', 0.78);
    enhancedBase64 = enhUrl.split(',')[1] || undefined;
    enhancedPreviewUrl = enhUrl;
  }

  return {
    hash,
    fileName: file.name,
    fileSizeBytes: file.size,
    mimeType: outputMime,
    previewUrl,
    base64,
    thumbnailDataUrl,
    enhancedBase64,
    enhancedPreviewUrl,
    qualityMetrics,
    wasEnhanced: Boolean(enhancedBase64),
  };
}
