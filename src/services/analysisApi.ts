import type {
  DiscoveredComponent,
  ExplanationLevel,
  ExplodedViewBlueprint,
  ObjectAnalysisResult,
  ObjectAnimationSequence,
  ProcessedImagePayload,
  UserHints,
} from '../types/insidex';

export class AnalysisApiError extends Error {
  code: string;
  status: number;
  retryable: boolean;

  constructor(message: string, code: string, status: number, retryable = true) {
    super(message);
    this.name = 'AnalysisApiError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

const analysisCache = new Map<string, ObjectAnalysisResult>();
let activeAnalyzeController: AbortController | null = null;
let activeAnalyzeKey: string | null = null;
let activeAnalyzePromise: Promise<{ analysis: ObjectAnalysisResult; fromCache: boolean }> | null = null;

function buildCacheKey(hash: string, hints?: UserHints): string {
  const hintPart = hints
    ? `${hints.objectName || ''}|${hints.modelNumber || ''}|${hints.additionalNotes || ''}`
    : '';
  return `${hash}::${hintPart}`;
}

const explodedCache = new Map<string, ExplodedViewBlueprint>();
let activeExplodedController: AbortController | null = null;
let activeExplodedKey: string | null = null;
let activeExplodedPromise: Promise<ExplodedViewBlueprint> | null = null;

const animationCache = new Map<string, ObjectAnimationSequence>();
let activeAnimController: AbortController | null = null;
let activeAnimKey: string | null = null;
let activeAnimPromise: Promise<ObjectAnimationSequence> | null = null;

export function abortPendingAnalysis(): void {
  if (activeAnalyzeController) {
    activeAnalyzeController.abort();
    activeAnalyzeController = null;
  }
  activeAnalyzeKey = null;
  activeAnalyzePromise = null;

  if (activeExplodedController) {
    activeExplodedController.abort();
    activeExplodedController = null;
  }
  activeExplodedKey = null;
  activeExplodedPromise = null;

  if (activeAnimController) {
    activeAnimController.abort();
    activeAnimController = null;
  }
  activeAnimKey = null;
  activeAnimPromise = null;
}

export function abortPendingExplodedView(): void {
  if (activeExplodedController) {
    activeExplodedController.abort();
    activeExplodedController = null;
  }
  activeExplodedKey = null;
  activeExplodedPromise = null;
}

export async function analyzeObjectImage(
  payload: ProcessedImagePayload,
  userHints?: UserHints,
  options?: { bypassCache?: boolean },
): Promise<{ analysis: ObjectAnalysisResult; fromCache: boolean }> {
  const cacheKey = buildCacheKey(payload.hash, userHints);
  if (!options?.bypassCache && analysisCache.has(cacheKey)) {
    return {
      analysis: analysisCache.get(cacheKey)!,
      fromCache: true,
    };
  }

  // Deduplicate rapid repeated clicks on Retry for the exact same image & hints
  if (activeAnalyzePromise && activeAnalyzeKey === cacheKey) {
    return activeAnalyzePromise;
  }

  abortPendingAnalysis();
  const controller = new AbortController();
  activeAnalyzeController = controller;
  activeAnalyzeKey = cacheKey;

  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 120000);

  const runRequest = async (): Promise<{ analysis: ObjectAnalysisResult; fromCache: boolean }> => {
    try {
      const maxClientNetworkAttempts = 2;
      let response: Response | null = null;

      for (let attempt = 0; attempt < maxClientNetworkAttempts; attempt++) {
        try {
          response = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              imageBase64: payload.base64,
              mimeType: payload.mimeType,
              enhancedImageBase64: payload.enhancedBase64,
              enhancedMimeType: payload.enhancedBase64 ? 'image/jpeg' : undefined,
              qualityMetrics: payload.qualityMetrics,
              userHints,
            }),
          });
          break;
        } catch (fetchErr) {
          if (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') {
            throw fetchErr;
          }
          if (attempt + 1 < maxClientNetworkAttempts) {
            await new Promise((r) => window.setTimeout(r, 1200));
            continue;
          }
          throw fetchErr;
        }
      }

      if (!response) {
        throw new AnalysisApiError(
          'Network error while connecting to the analysis server. Please check your connection and retry.',
          'NETWORK_ERROR',
          0,
          true,
        );
      }

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const message =
          data?.error || `Analysis request failed with status ${response.status}.`;
        const code = data?.code || 'API_ERROR';
        const retryable = response.status >= 500 || response.status === 429;
        throw new AnalysisApiError(message, code, response.status, retryable);
      }

      if (!data?.analysis?.objectName || !Array.isArray(data.analysis.components)) {
        throw new AnalysisApiError(
          'Received an incomplete analysis payload from the server.',
          'INVALID_AI_RESPONSE',
          502,
          true,
        );
      }

      // Keep bounded cache of up to 12 analyzed objects
      if (analysisCache.size >= 12) {
        const oldestKey = analysisCache.keys().next().value;
        if (oldestKey) analysisCache.delete(oldestKey);
      }
      analysisCache.set(cacheKey, data.analysis);

      return { analysis: data.analysis, fromCache: false };
    } catch (err) {
      if (err instanceof AnalysisApiError) {
        throw err;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (timedOut) {
          throw new AnalysisApiError(
            'Image analysis timed out. Your uploaded image is preserved — please click Retry.',
            'TIMEOUT',
            504,
            true,
          );
        }
        throw new AnalysisApiError(
          'Analysis request was cancelled.',
          'REQUEST_CANCELLED',
          499,
          true,
        );
      }
      throw new AnalysisApiError(
        'Network error while connecting to the analysis server. Please check your connection and retry.',
        'NETWORK_ERROR',
        0,
        true,
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (activeAnalyzeController === controller) {
        activeAnalyzeController = null;
        activeAnalyzeKey = null;
        activeAnalyzePromise = null;
      }
    }
  };

  activeAnalyzePromise = runRequest();
  return activeAnalyzePromise;
}

export async function askContextualQuestion(params: {
  question: string;
  objectContext: ObjectAnalysisResult;
  selectedComponent: DiscoveredComponent | null;
  explanationLevel: ExplanationLevel;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  signal?: AbortSignal;
}): Promise<string> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 50000);

  if (params.signal) {
    params.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  try {
    const response = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        question: params.question,
        objectContext: {
          objectName: params.objectContext.objectName,
          objectCategory: params.objectContext.objectCategory,
          confidence: params.objectContext.confidence,
          description: params.objectContext.description,
          workingPrinciple: params.objectContext.workingPrinciple,
          components: params.objectContext.components,
        },
        selectedComponent: params.selectedComponent,
        explanationLevel: params.explanationLevel,
        history: params.history,
      }),
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new AnalysisApiError(
        data?.error || `Question failed (${response.status})`,
        data?.code || 'ASK_ERROR',
        response.status,
      );
    }
    if (!data?.answer) {
      throw new AnalysisApiError(
        'Empty response received from explanation engine.',
        'EMPTY_ANSWER',
        502,
      );
    }
    return data.answer;
  } catch (err) {
    if (err instanceof AnalysisApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new AnalysisApiError('Question timed out. Please try again.', 'TIMEOUT', 504);
    }
    throw new AnalysisApiError(
      'Unable to reach the explanation service. Check your connection.',
      'NETWORK_ERROR',
      0,
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export async function generateExplodedViewBlueprint(
  payload: ProcessedImagePayload,
  analysisContext?: ObjectAnalysisResult | null,
  variationIndex = 0,
  options?: { bypassCache?: boolean },
): Promise<ExplodedViewBlueprint> {
  const key = `${payload.hash}::v${variationIndex % 3}::${analysisContext?.objectName || ''}`;

  if (!options?.bypassCache && explodedCache.has(key)) {
    return explodedCache.get(key)!;
  }

  if (activeExplodedPromise && activeExplodedKey === key) {
    return activeExplodedPromise;
  }

  abortPendingExplodedView();
  const controller = new AbortController();
  activeExplodedController = controller;
  activeExplodedKey = key;

  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 120000);

  const runRequest = async (): Promise<ExplodedViewBlueprint> => {
    try {
      const response = await fetch('/api/exploded-view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: payload.base64,
          mimeType: payload.mimeType,
          variationIndex,
          analysisContext: analysisContext
            ? {
                objectName: analysisContext.objectName,
                objectCategory: analysisContext.objectCategory,
                components: analysisContext.components,
              }
            : undefined,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new AnalysisApiError(
          data?.error || `Exploded-view request failed (${response.status}).`,
          data?.code || 'EXPLODED_VIEW_ERROR',
          response.status,
          response.status >= 500 || response.status === 429,
        );
      }

      if (!data?.blueprint?.objectName || !Array.isArray(data.blueprint.parts)) {
        throw new AnalysisApiError(
          'Received an incomplete exploded-view blueprint from the server.',
          'INVALID_AI_RESPONSE',
          502,
          true,
        );
      }

      if (explodedCache.size >= 16) {
        const oldestKey = explodedCache.keys().next().value;
        if (oldestKey) explodedCache.delete(oldestKey);
      }
      explodedCache.set(key, data.blueprint);
      return data.blueprint;
    } catch (err) {
      if (err instanceof AnalysisApiError) throw err;
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (timedOut) {
          throw new AnalysisApiError(
            'Exploded-view generation timed out. Your uploaded image is preserved — please retry.',
            'TIMEOUT',
            504,
            true,
          );
        }
        throw new AnalysisApiError(
          'Exploded-view generation was cancelled.',
          'REQUEST_CANCELLED',
          499,
          true,
        );
      }
      throw new AnalysisApiError(
        'Network error while generating the exploded view. Please retry.',
        'NETWORK_ERROR',
        0,
        true,
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (activeExplodedController === controller) {
        activeExplodedController = null;
        activeExplodedKey = null;
        activeExplodedPromise = null;
      }
    }
  };

  activeExplodedPromise = runRequest();
  return activeExplodedPromise;
}

export async function generateAnimationSequence(
  analysis: ObjectAnalysisResult,
  options?: { bypassCache?: boolean },
): Promise<ObjectAnimationSequence> {
  const key = `${analysis.objectName}::${analysis.components.map((c) => c.id).join(',')}`;
  if (!options?.bypassCache && animationCache.has(key)) {
    return animationCache.get(key)!;
  }
  if (activeAnimPromise && activeAnimKey === key) {
    return activeAnimPromise;
  }

  if (activeAnimController) {
    activeAnimController.abort();
  }
  const controller = new AbortController();
  activeAnimController = controller;
  activeAnimKey = key;

  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 110000);

  const runRequest = async (): Promise<ObjectAnimationSequence> => {
    try {
      const response = await fetch('/api/animation-sequence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          objectName: analysis.objectName,
          objectCategory: analysis.objectCategory,
          description: analysis.description,
          workingPrinciple: analysis.workingPrinciple,
          safetyClassification: analysis.safetyClassification,
          components: analysis.components,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new AnalysisApiError(
          data?.error || `Animation sequence request failed (${response.status}).`,
          data?.code || 'ANIMATION_SEQUENCE_ERROR',
          response.status,
          response.status >= 500 || response.status === 429,
        );
      }
      if (!data?.sequence?.assemblySteps || !data?.sequence?.disassemblySteps) {
        throw new AnalysisApiError(
          'Received an incomplete animation sequence from the server.',
          'INVALID_AI_RESPONSE',
          502,
          true,
        );
      }
      if (animationCache.size >= 12) {
        const oldest = animationCache.keys().next().value;
        if (oldest) animationCache.delete(oldest);
      }
      animationCache.set(key, data.sequence);
      return data.sequence;
    } catch (err) {
      if (err instanceof AnalysisApiError) throw err;
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (timedOut) {
          throw new AnalysisApiError(
            'Animation sequence generation timed out. Please retry.',
            'TIMEOUT',
            504,
            true,
          );
        }
        throw new AnalysisApiError(
          'Animation sequence request cancelled.',
          'REQUEST_CANCELLED',
          499,
          true,
        );
      }
      throw new AnalysisApiError(
        'Network error while creating animation sequence.',
        'NETWORK_ERROR',
        0,
        true,
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (activeAnimController === controller) {
        activeAnimController = null;
        activeAnimKey = null;
        activeAnimPromise = null;
      }
    }
  };

  activeAnimPromise = runRequest();
  return activeAnimPromise;
}

export async function transcodeWebmToMp4(webmBlob: Blob): Promise<Blob> {
  const response = await fetch('/api/export-mp4', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: webmBlob,
  });
  if (!response.ok) {
    throw new Error(`MP4 export failed (${response.status}).`);
  }
  return response.blob();
}

