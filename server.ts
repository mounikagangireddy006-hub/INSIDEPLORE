import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import type {
  AnimationMotionType,
  AnimationSequenceStep,
  DiscoveredComponent,
  ExplodedPartCategory,
  ExplodedPartDetail,
  ExplodedViewArrangement,
  ExplodedViewBlueprint,
  ExplodedViewPart,
  ImageQualityMetrics,
  ObjectAnalysisResult,
  ObjectAnimationSequence,
  SequenceEvidenceTier,
  UserHints,
} from './src/types/insidex.ts';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const PRIMARY_MODEL_ID = 'gemini-4-hydrogen';
const FALLBACK_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
] as const;
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_BYTES = 12 * 1024 * 1024; // ~12MB base64 ceiling

function getAiClient(timeoutMs = 55000): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: timeoutMs,
    },
  });
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return (min + max) / 2;
  return Math.min(max, Math.max(min, val));
}

function sanitizeVec3(
  arr: unknown,
  fallback: [number, number, number],
  min: number,
  max: number,
): [number, number, number] {
  if (!Array.isArray(arr) || arr.length < 3) return fallback;
  return [
    clamp(Number(arr[0]), min, max),
    clamp(Number(arr[1]), min, max),
    clamp(Number(arr[2]), min, max),
  ];
}

function sanitizeHexColor(hex: unknown): string {
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex.trim())) {
    return hex.trim();
  }
  return '#64748B';
}

function sanitizeConfidence(conf: unknown): ObjectAnalysisResult['confidence'] {
  if (typeof conf === 'string') {
    const lower = conf.toLowerCase().trim();
    if (lower === 'high' || lower === 'medium' || lower === 'low') return lower;
  }
  if (typeof conf === 'number') {
    if (conf >= 0.75) return 'high';
    if (conf >= 0.45) return 'medium';
    return 'low';
  }
  return 'medium';
}

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const firstBracket = candidate.indexOf('[');
  if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
    const lastBracket = candidate.lastIndexOf(']');
    if (lastBracket > firstBracket) return candidate.slice(firstBracket, lastBracket + 1);
  }
  if (firstBrace !== -1) {
    const lastBrace = candidate.lastIndexOf('}');
    if (lastBrace > firstBrace) return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

function sanitizeAnalysisResult(raw: unknown): ObjectAnalysisResult {
  const unwrapped = Array.isArray(raw) ? raw[0] : raw;
  if (!unwrapped || typeof unwrapped !== 'object') {
    throw new Error('INVALID_AI_RESPONSE');
  }
  const data = unwrapped as Partial<ObjectAnalysisResult>;
  if (!data.objectName || !Array.isArray(data.components) || data.components.length === 0) {
    throw new Error('INVALID_AI_RESPONSE');
  }

  const validShapes = new Set(['box', 'cylinder', 'sphere', 'capsule', 'torus', 'prism']);
  const validFinishes = new Set(['metal', 'plastic', 'glass', 'rubber', 'pcb', 'ceramic']);
  const validImportance = new Set(['critical', 'primary', 'secondary']);
  const validEvidence = new Set([
    'visible_in_image',
    'reference_knowledge',
    'conceptual_estimate',
    'unknown',
  ]);

  const components: DiscoveredComponent[] = data.components.slice(0, 14).map((comp, idx) => {
    const vl = comp.visualLayout || ({} as DiscoveredComponent['visualLayout']);
    const angle = (idx / Math.max(1, data.components!.length)) * Math.PI * 2;
    const defaultX = 50 + Math.cos(angle) * 24;
    const defaultY = 50 + Math.sin(angle) * 24;

    return {
      id: typeof comp.id === 'string' && comp.id.trim() ? comp.id.trim() : `comp-${idx + 1}`,
      name: String(comp.name || `Component ${idx + 1}`).slice(0, 120),
      description: String(comp.description || '').slice(0, 1000),
      functionRole: String(comp.functionRole || '').slice(0, 600),
      positionLocation: String(comp.positionLocation || 'Internal').slice(0, 200),
      workingPrinciple: String(comp.workingPrinciple || '').slice(0, 800),
      materials: Array.isArray(comp.materials)
        ? comp.materials.slice(0, 6).map((m) => String(m).slice(0, 100))
        : [],
      connections: Array.isArray(comp.connections)
        ? comp.connections.slice(0, 8).map((c) => String(c).slice(0, 120))
        : [],
      importance: validImportance.has(comp.importance) ? comp.importance : 'primary',
      evidenceType: validEvidence.has(comp.evidenceType)
        ? comp.evidenceType
        : 'conceptual_estimate',
      visualLayout: {
        x2d: clamp(Number(vl.x2d ?? defaultX), 12, 88),
        y2d: clamp(Number(vl.y2d ?? defaultY), 14, 86),
        width2d: clamp(Number(vl.width2d ?? 14), 8, 36),
        height2d: clamp(Number(vl.height2d ?? 10), 6, 30),
        layer3d: clamp(Number(vl.layer3d ?? 0), -4, 4),
        shape3d: validShapes.has(vl.shape3d) ? vl.shape3d : 'box',
        colorHex: sanitizeHexColor(vl.colorHex),
        dimensions3d: sanitizeVec3(vl.dimensions3d, [0.8, 0.3, 0.8], 0.08, 4.5),
        position3d: sanitizeVec3(vl.position3d, [0, idx * 0.25 - 0.8, 0], -3.5, 3.5),
        explodeVector: sanitizeVec3(
          vl.explodeVector,
          [Math.cos(angle) * 0.9, (idx - 3) * 0.45, Math.sin(angle) * 0.9],
          -3.5,
          3.5,
        ),
        materialFinish: validFinishes.has(vl.materialFinish) ? vl.materialFinish : 'plastic',
        isExternal: Boolean(vl.isExternal),
      },
    };
  });

  const componentIdSet = new Set(components.map((c) => c.id));
  const fallbackComp = components[0];

  const disassemblySteps = Array.isArray(data.disassemblySteps)
    ? data.disassemblySteps.slice(0, 12).map((s, idx) => ({
        stepNumber: idx + 1,
        componentId: componentIdSet.has(s.componentId) ? s.componentId : fallbackComp.id,
        componentName: String(s.componentName || fallbackComp.name).slice(0, 120),
        conceptAction: String(s.conceptAction || '').slice(0, 400),
        explanation: String(s.explanation || '').slice(0, 1000),
        relationships: String(s.relationships || '').slice(0, 600),
        safetyNote: String(s.safetyNote || 'Conceptual educational overview only.').slice(0, 400),
        explodeFactor: clamp(Number(s.explodeFactor ?? (idx + 1) / 6), 0, 1),
      }))
    : [];

  const assemblySteps = Array.isArray(data.assemblySteps)
    ? data.assemblySteps.slice(0, 12).map((s, idx) => ({
        stepNumber: idx + 1,
        componentId: componentIdSet.has(s.componentId) ? s.componentId : fallbackComp.id,
        componentName: String(s.componentName || fallbackComp.name).slice(0, 120),
        placementExplanation: String(s.placementExplanation || '').slice(0, 1000),
        connectionExplanation: String(s.connectionExplanation || '').slice(0, 800),
        workingRelationship: String(s.workingRelationship || '').slice(0, 800),
        explodeFactor: clamp(
          Number(s.explodeFactor ?? Math.max(0, 1 - (idx + 1) / 6)),
          0,
          1,
        ),
      }))
    : [];

  const validSafety = new Set(['safe', 'caution', 'hazardous']);

  return {
    objectName: String(data.objectName).slice(0, 200),
    objectCategory: String(data.objectCategory || 'General Object').slice(0, 120),
    description: String(data.description || '').slice(0, 4000),
    confidence: sanitizeConfidence(data.confidence),
    uncertaintyReason: String(data.uncertaintyReason || '').slice(0, 2000),
    needsClearerInput: Boolean(data.needsClearerInput),
    followUpPrompts: Array.isArray(data.followUpPrompts)
      ? data.followUpPrompts.slice(0, 6).map((p) => String(p).slice(0, 300))
      : [],
    workingPrinciple: String(data.workingPrinciple || '').slice(0, 4000),
    materials: Array.isArray(data.materials)
      ? data.materials.slice(0, 15).map((m) => String(m).slice(0, 120))
      : [],
    realWorldApplications: Array.isArray(data.realWorldApplications)
      ? data.realWorldApplications.slice(0, 10).map((a) => String(a).slice(0, 200))
      : [],
    safetyClassification: {
      level: validSafety.has(data.safetyClassification?.level || '')
        ? data.safetyClassification!.level
        : 'caution',
      warnings: Array.isArray(data.safetyClassification?.warnings)
        ? data.safetyClassification!.warnings.slice(0, 8).map((w) => String(w).slice(0, 300))
        : [],
      educationalDisclaimer: String(
        data.safetyClassification?.educationalDisclaimer ||
          'This sequence is an educational conceptual breakdown, not an official manufacturer service manual.',
      ).slice(0, 800),
    },
    components,
    disassemblySteps,
    assemblySteps,
    explanations: {
      beginner: String(data.explanations?.beginner || '').slice(0, 6000),
      intermediate: String(data.explanations?.intermediate || '').slice(0, 6000),
      expert: String(data.explanations?.expert || '').slice(0, 8000),
    },
  };
}

function sanitizeExplodedBlueprint(
  raw: unknown,
  fallbackObjectName: string,
  fallbackCategory: string,
): ExplodedViewBlueprint {
  const unwrapped = Array.isArray(raw) ? raw[0] : raw;
  if (!unwrapped || typeof unwrapped !== 'object') {
    throw new Error('INVALID_AI_RESPONSE');
  }
  const data = unwrapped as Partial<ExplodedViewBlueprint>;
  if (!Array.isArray(data.parts) || data.parts.length === 0) {
    throw new Error('INVALID_AI_RESPONSE');
  }

  const validArrangements = new Set<ExplodedViewArrangement>([
    'vertical_stack',
    'isometric_radial',
    'longitudinal_chassis',
    'concentric_optical',
    'planar_layered',
  ]);
  const validCategories = new Set<ExplodedPartCategory>([
    'casing',
    'internal',
    'fastener',
    'connector',
    'mechanical',
  ]);
  const validEvidence = new Set([
    'visible_in_image',
    'reference_knowledge',
    'conceptual_estimate',
    'unknown',
  ]);
  const validFinishes = new Set(['metal', 'plastic', 'glass', 'rubber', 'pcb', 'ceramic']);
  const validShapes = new Set(['box', 'cylinder', 'sphere', 'capsule', 'torus', 'prism']);
  const validDetails = new Set<ExplodedPartDetail>([
    'beveled_housing',
    'finned_heatsink',
    'cylindrical_shaft',
    'gear_ring',
    'optical_lens',
    'pcb_board',
    'battery_pack',
    'fastener_screws',
    'wire_harness',
    'frame_bracket',
  ]);

  const parts: ExplodedViewPart[] = data.parts.slice(0, 14).map((p, idx) => {
    const angle = (idx / Math.max(1, data.parts!.length)) * Math.PI * 2;
    const defaultY = (idx - (data.parts!.length - 1) / 2) * 0.72;
    const explodePos = sanitizeVec3(
      p.explodePosition3d,
      [Math.cos(angle) * 0.45, defaultY, Math.sin(angle) * 0.45],
      -4.5,
      4.5,
    );
    const axisOrigin = sanitizeVec3(p.axisOrigin3d, [0, 0, 0], -3.0, 3.0);

    return {
      id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `exp-part-${idx + 1}`,
      number: idx + 1,
      name: String(p.name || `Part ${idx + 1}`).slice(0, 110),
      shortDescription: String(p.shortDescription || '').slice(0, 260),
      category: validCategories.has(p.category as ExplodedPartCategory)
        ? (p.category as ExplodedPartCategory)
        : 'internal',
      evidenceType: validEvidence.has(p.evidenceType as string)
        ? p.evidenceType
        : 'conceptual_estimate',
      materialLabel: String(p.materialLabel || 'Engineered Composite').slice(0, 90),
      materialFinish: validFinishes.has(p.materialFinish) ? p.materialFinish : 'metal',
      colorHex: sanitizeHexColor(p.colorHex),
      shape3d: validShapes.has(p.shape3d) ? p.shape3d : 'box',
      partDetail: validDetails.has(p.partDetail as ExplodedPartDetail)
        ? (p.partDetail as ExplodedPartDetail)
        : 'beveled_housing',
      dimensions3d: sanitizeVec3(p.dimensions3d, [0.9, 0.25, 0.8], 0.08, 3.2),
      explodePosition3d: explodePos,
      rotation3d: sanitizeVec3(p.rotation3d, [0, 0, 0], -Math.PI * 2, Math.PI * 2),
      axisOrigin3d: axisOrigin,
      fastenerCount: p.partDetail === 'fastener_screws'
        ? clamp(Number(p.fastenerCount ?? 4), 2, 8)
        : undefined,
    };
  });

  const hasNonVisibleParts = parts.some((p) => p.evidenceType !== 'visible_in_image');

  return {
    objectName: String(data.objectName || fallbackObjectName).slice(0, 180),
    objectCategory: String(data.objectCategory || fallbackCategory).slice(0, 120),
    arrangementStyle: validArrangements.has(data.arrangementStyle as ExplodedViewArrangement)
      ? (data.arrangementStyle as ExplodedViewArrangement)
      : 'vertical_stack',
    arrangementRationale: String(
      data.arrangementRationale ||
        'Parts are separated along primary assembly axes to preserve structural alignment.',
    ).slice(0, 500),
    isConceptualVisualization:
      Boolean(data.isConceptualVisualization) || hasNonVisibleParts,
    honestyNote: String(
      data.honestyNote ||
        'External surfaces reflect the uploaded photograph; internal sub-assemblies and fasteners are a conceptual engineering breakdown rather than manufacturer CAD.',
    ).slice(0, 600),
    parts,
  };
}

function sanitizeAnimationSequence(
  raw: unknown,
  context: {
    objectName: string;
    objectCategory: string;
    safetyLevel: ObjectAnalysisResult['safetyClassification']['level'];
    components: DiscoveredComponent[];
  },
): ObjectAnimationSequence {
  const unwrapped = Array.isArray(raw) ? raw[0] : raw;
  if (!unwrapped || typeof unwrapped !== 'object') {
    throw new Error('INVALID_AI_RESPONSE');
  }
  const data = unwrapped as Partial<ObjectAnimationSequence>;
  const compMap = new Map(context.components.map((c) => [c.id, c]));

  const validTiers = new Set<SequenceEvidenceTier>([
    'verified_assembly',
    'reference_based',
    'conceptual_educational',
  ]);
  const validMotions = new Set<AnimationMotionType>([
    'slide',
    'drop_in',
    'screw_rotate',
    'snap_fit',
    'axial_insert',
  ]);

  const fallbackBase =
    context.components.find((c) => !c.visualLayout.isExternal) || context.components[0];
  const baseComponentId =
    data.baseComponentId && compMap.has(data.baseComponentId)
      ? data.baseComponentId
      : fallbackBase.id;

  const sanitizeStepList = (
    rawList: unknown,
    isAssembly: boolean,
  ): AnimationSequenceStep[] => {
    const items = Array.isArray(rawList) ? rawList.slice(0, 14) : [];
    const seen = new Set<string>();
    const normalized: AnimationSequenceStep[] = [];

    for (const rawStep of items) {
      if (!rawStep || typeof rawStep !== 'object') continue;
      const s = rawStep as Partial<AnimationSequenceStep>;
      const comp =
        (s.componentId && compMap.get(s.componentId)) ||
        context.components.find(
          (c) => c.id !== baseComponentId && !seen.has(c.id),
        );
      if (!comp || seen.has(comp.id)) continue;
      if (isAssembly && comp.id === baseComponentId && context.components.length > 1) {
        continue;
      }
      seen.add(comp.id);

      const targetId =
        s.targetComponentId && compMap.has(s.targetComponentId) && s.targetComponentId !== comp.id
          ? s.targetComponentId
          : baseComponentId !== comp.id
            ? baseComponentId
            : context.components.find((c) => c.id !== comp.id)?.id;

      const defaultOffset: [number, number, number] = [
        comp.visualLayout.explodeVector[0] * 1.35 || 0.9,
        Math.abs(comp.visualLayout.explodeVector[1]) * 1.15 + 0.65,
        comp.visualLayout.explodeVector[2] * 1.35 || 0.7,
      ];

      const targetComp = targetId ? compMap.get(targetId) : undefined;
      const targetName = targetComp?.name || 'primary structure';
      const connText = String(
        s.connectionDetail ||
          (comp.connections.length
            ? `Interfaces mechanically or electrically with ${comp.connections.join(', ')}.`
            : `Mounts onto the ${targetName}.`),
      ).slice(0, 600);
      const motionLabel =
        s.motionType === 'screw_rotate'
          ? 'rotational fastening'
          : s.motionType === 'snap_fit'
            ? 'interlocking snap fit'
            : s.motionType === 'drop_in'
              ? 'vertical seating'
              : s.motionType === 'slide'
                ? 'linear guide slide'
                : 'axial alignment insertion';

      const conceptsRaw = Array.isArray(s.engineeringConcepts)
        ? s.engineeringConcepts
            .map((c) => String(c || '').trim().slice(0, 120))
            .filter(Boolean)
            .slice(0, 5)
        : [];
      const fallbackConcepts = [
        comp.visualLayout.materialFinish
          ? `Material selection (${comp.visualLayout.materialFinish} finish)`
          : 'Structural material selection',
        `Mechanical alignment & ${motionLabel}`,
        isAssembly ? 'Load-path & tolerance transfer' : 'Modular service separation',
      ];

      normalized.push({
        stepNumber: normalized.length + 1,
        componentId: comp.id,
        componentName: String(s.componentName || comp.name).slice(0, 120),
        actionTitle: String(
          s.actionTitle ||
            (isAssembly ? `Connecting ${comp.name}` : `Separating ${comp.name}`),
        ).slice(0, 140),
        whatIsHappening: String(
          s.whatIsHappening ||
            (isAssembly
              ? `${comp.name} moves along its assembly axis into position on the ${context.objectName} and aligns with ${targetName}.`
              : `${comp.name} decouples conceptually from ${targetName} and moves outward along the separation axis for clear inspection.`),
        ).slice(0, 600),
        purpose: String(s.purpose || comp.functionRole || comp.description).slice(0, 600),
        connectionLocation: String(
          s.connectionLocation ||
            `${comp.positionLocation || 'Main body interface'} (mating with ${targetName})`,
        ).slice(0, 400),
        connectionDetail: connText,
        howConnectionWorks: String(
          s.howConnectionWorks ||
            `${connText} Positioned via conceptual ${motionLabel}.`,
        ).slice(0, 600),
        componentFunction: String(
          s.componentFunction || comp.functionRole || comp.description,
        ).slice(0, 600),
        whatHappensAfter: String(
          s.whatHappensAfter ||
            (isAssembly
              ? `Once ${comp.name} is seated, the ${context.objectName} stabilizes this sub-assembly so subsequent outer or mating components can lock into place.`
              : `Separating ${comp.name} exposes internal relationships around ${targetName} and prepares the next layer for visual breakdown.`),
        ).slice(0, 600),
        engineeringConcepts: conceptsRaw.length > 0 ? conceptsRaw : fallbackConcepts,
        targetComponentId: targetId,
        workingPrinciple: String(s.workingPrinciple || comp.workingPrinciple).slice(0, 700),
        beginnerExplanation: String(
          s.beginnerExplanation || `${comp.name} fits into place to help the ${context.objectName} work safely.`,
        ).slice(0, 700),
        intermediateExplanation: String(
          s.intermediateExplanation || comp.functionRole || comp.workingPrinciple,
        ).slice(0, 800),
        expertExplanation: String(
          s.expertExplanation || comp.workingPrinciple || comp.description,
        ).slice(0, 900),
        evidenceTier: validTiers.has(s.evidenceTier as SequenceEvidenceTier)
          ? (s.evidenceTier as SequenceEvidenceTier)
          : comp.evidenceType === 'visible_in_image'
            ? 'reference_based'
            : 'conceptual_educational',
        motionType: validMotions.has(s.motionType as AnimationMotionType)
          ? (s.motionType as AnimationMotionType)
          : 'axial_insert',
        entryOffset3d: sanitizeVec3(s.entryOffset3d, defaultOffset, -4.2, 4.2),
        rotationTurns: clamp(Number(s.rotationTurns ?? 0), 0, 3),
        safetyNote: String(
          s.safetyNote ||
            'Conceptual educational structural visualization — not an operational repair procedure.',
        ).slice(0, 360),
      });
    }

    // Ensure every remaining non-base component appears in the sequence
    const remaining = context.components.filter(
      (c) => !seen.has(c.id) && (!isAssembly || c.id !== baseComponentId || context.components.length === 1),
    );
    const orderedRemaining = isAssembly ? remaining : [...remaining].reverse();
    for (const comp of orderedRemaining) {
      seen.add(comp.id);
      const targetId =
        baseComponentId !== comp.id
          ? baseComponentId
          : context.components.find((c) => c.id !== comp.id)?.id;
      const targetName = compMap.get(targetId || '')?.name || 'primary structure';
      normalized.push({
        stepNumber: normalized.length + 1,
        componentId: comp.id,
        componentName: comp.name,
        actionTitle: isAssembly ? `Connecting ${comp.name}` : `Separating ${comp.name}`,
        whatIsHappening: isAssembly
          ? `${comp.name} aligns and connects onto ${targetName} as part of the ${context.objectName}.`
          : `${comp.name} moves outward away from ${targetName} to reveal its structure.`,
        purpose: comp.functionRole || comp.description,
        connectionLocation: `${comp.positionLocation || 'Assembly interface'} → ${targetName}`,
        connectionDetail: comp.connections.length
          ? `Connects with ${comp.connections.join(', ')}.`
          : `Aligns with ${targetName}.`,
        howConnectionWorks: comp.connections.length
          ? `Conceptual mechanical/functional interface linking ${comp.name} with ${comp.connections.join(', ')}.`
          : `Aligns axially against ${targetName}.`,
        componentFunction: comp.functionRole || comp.description,
        whatHappensAfter: isAssembly
          ? `${comp.name} becomes fixed relative to ${targetName}, ready for the next structural layer.`
          : `${targetName} and neighboring parts become clearly visible for inspection.`,
        engineeringConcepts: [
          `${comp.visualLayout.materialFinish} component properties`,
          'Axial alignment & fit',
          isAssembly ? 'Structural load transfer' : 'Exploded inspection clarity',
        ],
        targetComponentId: targetId,
        workingPrinciple: comp.workingPrinciple || comp.functionRole,
        beginnerExplanation: `${comp.name} ${isAssembly ? 'attaches onto' : 'lifts away from'} the main assembly.`,
        intermediateExplanation: comp.functionRole || comp.workingPrinciple,
        expertExplanation: comp.workingPrinciple || comp.description,
        evidenceTier:
          comp.evidenceType === 'visible_in_image'
            ? 'reference_based'
            : 'conceptual_educational',
        motionType: comp.visualLayout.shape3d === 'cylinder' ? 'screw_rotate' : 'axial_insert',
        entryOffset3d: [
          comp.visualLayout.explodeVector[0] * 1.35 || 0.85,
          Math.abs(comp.visualLayout.explodeVector[1]) * 1.1 + 0.6,
          comp.visualLayout.explodeVector[2] * 1.35 || 0.65,
        ],
        rotationTurns: comp.visualLayout.shape3d === 'cylinder' ? 1 : 0,
        safetyNote:
          'Conceptual educational visualization — refer to official documentation for physical service.',
      });
    }

    return normalized;
  };

  const assemblySteps = sanitizeStepList(data.assemblySteps, true);
  const disassemblySteps = sanitizeStepList(data.disassemblySteps, false);

  const hasConceptual =
    assemblySteps.some((s) => s.evidenceTier === 'conceptual_educational') ||
    context.components.some((c) => c.evidenceType !== 'visible_in_image');

  return {
    objectName: String(data.objectName || context.objectName).slice(0, 180),
    objectCategory: String(data.objectCategory || context.objectCategory).slice(0, 120),
    evidenceTier: validTiers.has(data.evidenceTier as SequenceEvidenceTier)
      ? (data.evidenceTier as SequenceEvidenceTier)
      : hasConceptual
        ? 'conceptual_educational'
        : 'reference_based',
    evidenceSummary: String(
      data.evidenceSummary ||
        'Component placement trajectories and internal steps combine visual evidence with engineering reference patterns as a conceptual educational animation.',
    ).slice(0, 500),
    isConceptualAnimation:
      Boolean(data.isConceptualAnimation) || hasConceptual,
    safetyLevel: context.safetyLevel,
    safetyGuardrailNote: String(
      data.safetyGuardrailNote ||
        (context.safetyLevel === 'hazardous'
          ? 'Restricted to safe conceptual structural visualization. Hazardous electrical, thermal, pressurized, or mechanical teardown procedures are omitted.'
          : 'Educational structural animation demonstrating how sub-assemblies fit together conceptually.'),
    ).slice(0, 500),
    baseComponentId,
    assemblySteps,
    disassemblySteps,
  };
}

async function runWithTimeout<T>(fn: () => Promise<T>, timeoutMs = 28000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('REQUEST_TIMEOUT')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const modelCooldownUntil = new Map<string, number>();

function isModelUnavailableOrQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const statusCode =
    (err as { statusCode?: number; status?: number })?.statusCode ??
    (err as { status?: number })?.status;
  return (
    statusCode === 404 ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('no longer available') ||
    msg.includes('not found for API version') ||
    isQuotaExhaustedError(err)
  );
}

function isFallbackTriggerError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const statusCode =
    (err as { statusCode?: number; status?: number })?.statusCode ??
    (err as { status?: number })?.status;
  return (
    statusCode === 429 ||
    statusCode === 503 ||
    statusCode === 404 ||
    msg === 'REQUEST_TIMEOUT' ||
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('no longer available') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('service_unavailable') ||
    msg.includes('high demand') ||
    msg.includes('Rate limit') ||
    msg.includes('timeout') ||
    isRetryableTransientError(err)
  );
}

type StreamEvent = {
  event_type?: string;
  delta?: { type?: string; text?: string };
  error?: { code?: string; message?: string };
};

async function collectStreamedText(stream: AsyncIterable<StreamEvent>): Promise<string> {
  let output = '';
  for await (const event of stream) {
    if (event.event_type === 'error') {
      const code = event.error?.code || 'STREAM_ERROR';
      const message = event.error?.message || 'AI stream terminated unexpectedly.';
      throw new Error(`${code}: ${message}`);
    }
    if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
      output += event.delta.text;
    }
  }
  if (!output.trim()) {
    throw new Error('STREAM_INCOMPLETE: Empty stream output');
  }
  return output;
}

function isQuotaExhaustedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('requests per day') || msg.includes('limit: 0') || msg.includes('QUOTA_EXHAUSTED');
}

function isFatalAuthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg === 'MISSING_GEMINI_API_KEY' ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API key not valid') ||
    msg.includes('403')
  );
}

function isRetryableTransientError(err: unknown): boolean {
  if (isFatalAuthError(err) || isModelUnavailableOrQuotaError(err)) {
    return false;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('service_unavailable') ||
    msg.includes('high demand') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Rate limit') ||
    msg.includes('STREAM_ERROR') ||
    msg.includes('STREAM_INCOMPLETE') ||
    msg === 'INVALID_AI_RESPONSE' ||
    msg === 'REQUEST_TIMEOUT' ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('EAI_AGAIN') ||
    msg.includes('ENOTFOUND') ||
    msg.includes('fetch failed') ||
    msg.includes('socket hang up') ||
    msg.includes('UND_ERR')
  );
}

async function runFallbackWithRetry<T>(
  createStreamCall: (model: string) => Promise<AsyncIterable<StreamEvent>>,
  perAttemptTimeoutMs: number,
  transform: (rawText: string) => T,
): Promise<T> {
  const backoffMs = [1200, 3000, 6000];
  let lastErr: unknown;
  let retryDelayIdx = 0;

  // Build ordered active fallback list skipping models in active cooldown
  const now = Date.now();
  const activeModels = FALLBACK_MODELS.filter((m) => (modelCooldownUntil.get(m) || 0) <= now);
  const candidates = activeModels.length > 0 ? activeModels : [...FALLBACK_MODELS];

  // Try each healthy fallback model, plus exponential-backoff retries on transient errors (capped at max 4 attempts)
  let totalAttempts = 0;
  const maxAttempts = 4;
  let modelCursor = 0;

  while (totalAttempts < maxAttempts) {
    const model = candidates[modelCursor % candidates.length];
    totalAttempts += 1;
    try {
      return await runWithTimeout(async () => {
        const stream = await createStreamCall(model);
        const rawText = await collectStreamedText(stream);
        return transform(rawText);
      }, perAttemptTimeoutMs);
    } catch (err) {
      lastErr = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      console.warn(
        `Gemini fallback attempt ${totalAttempts}/${maxAttempts} (${model}) failed: ${errMsg.slice(0, 180)}`,
      );

      if (isFatalAuthError(err)) {
        throw err;
      }

      if (isModelUnavailableOrQuotaError(err)) {
        modelCooldownUntil.set(model, Date.now() + 60 * 60 * 1000);
        modelCursor += 1;
        // Try next available model immediately if remaining candidates exist
        if (modelCursor < candidates.length) {
          continue;
        }
        throw err;
      }

      if (isRetryableTransientError(err) && totalAttempts < maxAttempts) {
        modelCursor += 1;
        // Only sleep with exponential backoff once we've cycled or when retrying the same/stressed pool
        const delay = backoffMs[Math.min(retryDelayIdx, backoffMs.length - 1)] + Math.floor(Math.random() * 250);
        retryDelayIdx += 1;
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }

      throw err;
    }
  }
  throw lastErr;
}

async function runInteractionWithModelFallback<T>(
  createStreamCall: (model: string) => Promise<AsyncIterable<StreamEvent>>,
  perAttemptTimeoutMs = 35000,
  transform: (rawText: string) => T,
): Promise<T> {
  const now = Date.now();
  if ((modelCooldownUntil.get(PRIMARY_MODEL_ID) || 0) > now) {
    return await runFallbackWithRetry(createStreamCall, perAttemptTimeoutMs, transform);
  }

  try {
    return await runWithTimeout(async () => {
      const stream = await createStreamCall(PRIMARY_MODEL_ID);
      const rawText = await collectStreamedText(stream);
      return transform(rawText);
    }, 4500);
  } catch (primaryErr) {
    if (isFatalAuthError(primaryErr)) {
      throw primaryErr;
    }
    if (isFallbackTriggerError(primaryErr)) {
      modelCooldownUntil.set(PRIMARY_MODEL_ID, Date.now() + 60 * 60 * 1000);
      const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      console.warn(
        `Primary model ${PRIMARY_MODEL_ID} unavailable (${msg.slice(0, 140)}); routing to fallback vision models.`,
      );
      return await runFallbackWithRetry(createStreamCall, perAttemptTimeoutMs, transform);
    }
    throw primaryErr;
  }
}

function mapGeminiError(err: unknown): { status: number; message: string; code: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg === 'MISSING_GEMINI_API_KEY') {
    return {
      status: 500,
      code: 'MISSING_API_KEY',
      message: 'Gemini API key is not configured. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (
    msg.includes('403') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('API key not valid')
  ) {
    return {
      status: 403,
      code: 'API_KEY_INVALID',
      message: 'Gemini API key is invalid or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('no longer available') ||
    msg.includes('not found for API version')
  ) {
    return {
      status: 502,
      code: 'MODEL_UNAVAILABLE',
      message: 'The configured Gemini vision model is currently unavailable or retired.',
    };
  }
  if (isQuotaExhaustedError(err)) {
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      message: 'Gemini API daily or account quota has been exhausted for this key. Upgrade billing or wait for quota reset, then retry.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Rate limit')) {
    return {
      status: 429,
      code: 'RATE_LIMITED',
      message: 'Gemini API rate limit reached after automatic retries. Please wait a few seconds and click Retry.',
    };
  }
  if (
    msg.includes('503') ||
    msg.includes('service_unavailable') ||
    msg.includes('high demand') ||
    msg.includes('UNAVAILABLE')
  ) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'The AI vision service is experiencing temporary high demand after automatic retries. Your image is preserved — please click Retry in a few seconds.',
    };
  }
  if (
    msg.includes('ECONNRESET') ||
    msg.includes('ENOTFOUND') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('EAI_AGAIN') ||
    msg.includes('fetch failed') ||
    msg.includes('socket hang up') ||
    msg.includes('UND_ERR')
  ) {
    return {
      status: 502,
      code: 'UPSTREAM_NETWORK_ERROR',
      message: 'Network error reaching the Gemini AI service. Please check connectivity and click Retry.',
    };
  }
  if (msg === 'REQUEST_TIMEOUT' || msg.includes('AbortError') || msg.includes('aborted') || msg.includes('timeout')) {
    return {
      status: 504,
      code: 'TIMEOUT',
      message: 'AI vision analysis timed out. Your image is preserved — please click Retry.',
    };
  }
  if (msg === 'INVALID_AI_RESPONSE' || msg.includes('STREAM_INCOMPLETE')) {
    return {
      status: 502,
      code: 'INVALID_AI_RESPONSE',
      message: 'The AI returned an incomplete structural response. Your image is preserved — please click Retry.',
    };
  }
  return {
    status: 500,
    code: 'AI_ERROR',
    message: `Analysis failed: ${msg.slice(0, 220)}`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: PRIMARY_MODEL_ID, fallbackModels: FALLBACK_MODELS });
  });

  app.post('/api/analyze', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        enhancedImageBase64,
        enhancedMimeType,
        qualityMetrics,
        userHints,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        enhancedImageBase64?: string;
        enhancedMimeType?: string;
        qualityMetrics?: ImageQualityMetrics;
        userHints?: UserHints;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'No image data received.', code: 'EMPTY_IMAGE' });
        return;
      }
      if (!mimeType || !ALLOWED_MIMES.has(mimeType)) {
        res.status(400).json({
          error: 'Unsupported image format. Please upload JPG, JPEG, PNG, or WEBP.',
          code: 'UNSUPPORTED_FORMAT',
        });
        return;
      }
      if (imageBase64.length > MAX_BASE64_BYTES) {
        res.status(413).json({
          error: 'Processed image payload exceeds 12MB limit.',
          code: 'PAYLOAD_TOO_LARGE',
        });
        return;
      }

      const ai = getAiClient();

      const hintLines: string[] = [];
      if (userHints?.objectName) hintLines.push(`User suggested object name: ${userHints.objectName}`);
      if (userHints?.modelNumber) hintLines.push(`User provided model/manufacturer: ${userHints.modelNumber}`);
      if (userHints?.additionalNotes) hintLines.push(`User notes: ${userHints.additionalNotes}`);

      const qualityContext = qualityMetrics
        ? `Measured image quality: ${qualityMetrics.width}x${qualityMetrics.height}px, blurScore=${qualityMetrics.blurScore.toFixed(1)}, brightness=${qualityMetrics.brightness.toFixed(0)}/255, contrast=${qualityMetrics.contrast.toFixed(0)}, isBlurry=${qualityMetrics.isBlurry} (${qualityMetrics.qualityLabel}).`
        : 'Image quality metrics not provided.';

      const systemInstruction = `You are INSIDEX, an engineering and science object analyzer. Inspect the uploaded image(s) honestly and return ONLY a single valid JSON object (no markdown). Keep field text crisp and concise (1-2 sentences per field).
Rules:
1. Analyze the actual image + any userHints. Never fabricate serial numbers or certainty on blurry frames.
2. If blurry/unclear: set confidence "low" or "medium", needsClearerInput true, explain in uncertaintyReason, and ask for clearer photo/angle/model in followUpPrompts.
3. Classify each component evidenceType honestly: "visible_in_image" | "reference_knowledge" | "conceptual_estimate" | "unknown".
4. Provide 5-7 object-specific components (combining visible_in_image external parts and reference_knowledge/conceptual_estimate internal parts), each listing 1-3 connected component names in connections, non-overlapping 2D schematic coords (x2d 14..86, y2d 16..84, width2d 10..24, height2d 7..13), and coherent 3D conceptual layout (shape3d: box|cylinder|sphere|capsule|torus|prism, dimensions3d [w,h,d] in 0.15..2.5, position3d [x,y,z] near origin, explodeVector [dx,dy,dz] outward, materialFinish: metal|plastic|glass|rubber|pcb|ceramic, isExternal boolean).
5. Provide 4-6 educational disassemblySteps (explodeFactor 0.2->1.0) and 4-6 reverse assemblySteps (1.0->0.0), plus safetyClassification (safe|caution|hazardous, warnings, educationalDisclaimer).
6. Provide concise 1-paragraph beginner, intermediate, and expert (with physics/materials/equations) explanations.
Required JSON keys: objectName, objectCategory, description, confidence, uncertaintyReason, needsClearerInput, followUpPrompts, workingPrinciple, materials, realWorldApplications, safetyClassification {level,warnings,educationalDisclaimer}, components [{id,name,description,functionRole,positionLocation,workingPrinciple,materials,connections,importance,evidenceType,visualLayout {x2d,y2d,width2d,height2d,layer3d,shape3d,colorHex,dimensions3d,position3d,explodeVector,materialFinish,isExternal}}], disassemblySteps [{stepNumber,componentId,componentName,conceptAction,explanation,relationships,safetyNote,explodeFactor}], assemblySteps [{stepNumber,componentId,componentName,placementExplanation,connectionExplanation,workingRelationship,explodeFactor}], explanations {beginner,intermediate,expert}.`;

      const inputContent: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [
        {
          type: 'image',
          mime_type: mimeType,
          data: imageBase64,
        },
      ];

      if (enhancedImageBase64 && enhancedMimeType && ALLOWED_MIMES.has(enhancedMimeType)) {
        inputContent.push({
          type: 'image',
          mime_type: enhancedMimeType,
          data: enhancedImageBase64,
        });
      }

      inputContent.push({
        type: 'text',
        text: `Analyze this uploaded object image${enhancedImageBase64 ? ' (1st: resized original; 2nd: enhanced frame)' : ''}.
${qualityContext}${hintLines.length ? `\nUser context:\n${hintLines.join('\n')}` : ''}`,
      });

      const sanitized = await runInteractionWithModelFallback(
        (model) =>
          ai.interactions.create({
            model,
            input: inputContent,
            system_instruction: systemInstruction,
            ...(model === PRIMARY_MODEL_ID
              ? { generation_config: { thinking_level: 'low' } }
              : {}),
            response_format: {
              type: 'text',
              mime_type: 'application/json',
            },
            stream: true,
            store: false,
          }),
        35000,
        (rawText) => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(extractJsonText(rawText));
          } catch {
            throw new Error('INVALID_AI_RESPONSE');
          }
          return sanitizeAnalysisResult(parsed);
        },
      );
      res.json({ analysis: sanitized });
    } catch (err) {
      console.error('Analyze endpoint error:', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post('/api/ask', async (req, res) => {
    try {
      const {
        question,
        objectContext,
        selectedComponent,
        explanationLevel,
        history,
      } = req.body as {
        question?: string;
        objectContext?: Partial<ObjectAnalysisResult>;
        selectedComponent?: DiscoveredComponent | null;
        explanationLevel?: 'beginner' | 'intermediate' | 'expert';
        history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      };

      if (!question || typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'Question cannot be empty.', code: 'EMPTY_QUESTION' });
        return;
      }
      if (!objectContext?.objectName) {
        res.status(400).json({ error: 'Object context is missing.', code: 'MISSING_CONTEXT' });
        return;
      }

      const ai = getAiClient();
      const level = explanationLevel || 'intermediate';

      const componentSummary = (objectContext.components || [])
        .map((c) => `- ${c.name} (${c.evidenceType}, ${c.importance}): ${c.functionRole}`)
        .join('\n');

      const selectedText = selectedComponent
        ? `\nCurrently selected component by user:\nName: ${selectedComponent.name}\nLocation: ${selectedComponent.positionLocation}\nFunction: ${selectedComponent.functionRole}\nWorking principle: ${selectedComponent.workingPrinciple}\nMaterials: ${selectedComponent.materials.join(', ')}\nConnections: ${selectedComponent.connections.join(', ')}\nEvidence: ${selectedComponent.evidenceType}`
        : '';

      const historyText = Array.isArray(history) && history.length > 0
        ? `\nRecent conversation:\n${history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? 'User' : 'INSIDEX'}: ${h.text}`)
            .join('\n')}`
        : '';

      const prompt = `Object being explored: ${objectContext.objectName} (${objectContext.objectCategory})
Confidence: ${objectContext.confidence}
Description: ${objectContext.description}
Working Principle: ${objectContext.workingPrinciple}
Components:\n${componentSummary}
${selectedText}
${historyText}

User's explanation level preference: ${level.toUpperCase()}
User Question: ${question.trim()}

Answer clearly, accurately, and concisely for the ${level} level. Always reference this specific object (and the selected component if relevant). If the object identification had uncertainty, acknowledge it honestly.`;

      const answer = (
        await runInteractionWithModelFallback(
          (model) =>
            ai.interactions.create({
              model,
              input: prompt,
              system_instruction:
                'You are INSIDEX, an engineering and science explainer. Keep answers well-structured, concise, and grounded in the analyzed object context.',
              ...(model === PRIMARY_MODEL_ID
                ? { generation_config: { thinking_level: 'low' } }
                : {}),
              stream: true,
              store: false,
            }),
          35000,
          (text) => text.trim(),
        )
      ).trim();

      if (!answer) {
        throw new Error('INVALID_AI_RESPONSE');
      }

      res.json({ answer });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post('/api/exploded-view', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        analysisContext,
        variationIndex,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        analysisContext?: Partial<ObjectAnalysisResult>;
        variationIndex?: number;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'No image data received.', code: 'EMPTY_IMAGE' });
        return;
      }
      if (!mimeType || !ALLOWED_MIMES.has(mimeType)) {
        res.status(400).json({
          error: 'Unsupported image format. Please upload JPG, JPEG, PNG, or WEBP.',
          code: 'UNSUPPORTED_FORMAT',
        });
        return;
      }
      if (imageBase64.length > MAX_BASE64_BYTES) {
        res.status(413).json({
          error: 'Processed image payload exceeds 12MB limit.',
          code: 'PAYLOAD_TOO_LARGE',
        });
        return;
      }

      const ai = getAiClient();
      const objName = analysisContext?.objectName || 'Physical Object';
      const objCat = analysisContext?.objectCategory || 'General Object';
      const compLines = (analysisContext?.components || [])
        .map((c) => `- ${c.name} (${c.evidenceType}, ${c.visualLayout?.isExternal ? 'external' : 'internal'}): ${c.functionRole}`)
        .join('\n');

      const variationHint = Number(variationIndex || 0) % 3;
      const layoutDirective =
        variationHint === 1
          ? 'Use an elevated planar/isometric spatial dispersion with wider separation between housings and internal modules.'
          : variationHint === 2
            ? 'Emphasize radial/axial alignment with clear spacing for fasteners, brackets, and sub-assemblies.'
            : 'Use the most natural CAD engineering exploded-view axis for this specific object type.';

      const systemInstruction = `You are INSIDEX CAD Architect. Inspect the uploaded photograph and design an object-specific 3D exploded-view engineering breakdown JSON object (no markdown) suitable for 4K UHD CAD visualization.
Rules:
1. Tailor arrangementStyle specifically to this object: "vertical_stack" (stacked housings like smartphones/watches), "longitudinal_chassis" (cars/drills/motors), "concentric_optical" (cameras/lenses), "isometric_radial" (robots/engines/bicycles), or "planar_layered" (laptops/PCBs/appliances). ${layoutDirective}
2. Include 8-12 distinct parts covering: main body/external casing, visible mechanical/optical/structural parts, reference-verified internal sub-assemblies, AND relevant fasteners/connectors (screws, bolts, wire harnesses, shafts, gears, bearings, seals) wherever identifiable or structurally standard.
3. Classify every part evidenceType strictly & honestly: "visible_in_image" (clearly visible in the photo), "reference_knowledge" (known standard architecture for this object class), "conceptual_estimate" (plausible internal component), or "unknown". Never claim hidden internal parts are visible in the photo, and never fabricate manufacturer-specific accuracy. Set isConceptualVisualization: true whenever internal parts are not directly visible.
4. Assign well-spaced, non-overlapping explodePosition3d [x,y,z] (in -3.4..3.4) with clear visual gaps (>= 0.55 units between part centers) along coherent structural axes from axisOrigin3d [x,y,z] (-1.2..1.2). Give realistic engineering proportions dimensions3d [w,h,d] (0.14..2.4), realistic metallic/polymer/glass/rubber/PCB colorHex, materialFinish ("metal"|"plastic"|"glass"|"rubber"|"pcb"|"ceramic"), shape3d ("box"|"cylinder"|"sphere"|"capsule"|"torus"|"prism"), and partDetail ("beveled_housing"|"finned_heatsink"|"cylindrical_shaft"|"gear_ring"|"optical_lens"|"pcb_board"|"battery_pack"|"fastener_screws"|"wire_harness"|"frame_bracket").
Required JSON keys: objectName, objectCategory, arrangementStyle, arrangementRationale, isConceptualVisualization, honestyNote, parts [{id,name,shortDescription,category ("casing"|"internal"|"fastener"|"connector"|"mechanical"),evidenceType,materialLabel,materialFinish,colorHex,shape3d,partDetail,dimensions3d,explodePosition3d,rotation3d,axisOrigin3d,fastenerCount}].`;

      const blueprint = await runInteractionWithModelFallback(
        (model) =>
          ai.interactions.create({
            model,
            input: [
              { type: 'image', mime_type: mimeType, data: imageBase64 },
              {
                type: 'text',
                text: `Design a professional CAD exploded-view blueprint for this uploaded object (${objName}, ${objCat}).
Known analyzed components:\n${compLines || 'Derive directly from the uploaded image.'}`,
              },
            ],
            system_instruction: systemInstruction,
            ...(model === PRIMARY_MODEL_ID
              ? { generation_config: { thinking_level: 'low' } }
              : {}),
            response_format: {
              type: 'text',
              mime_type: 'application/json',
            },
            stream: true,
            store: false,
          }),
        35000,
        (rawText) => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(extractJsonText(rawText));
          } catch {
            throw new Error('INVALID_AI_RESPONSE');
          }
          return sanitizeExplodedBlueprint(parsed, objName, objCat);
        },
      );

      res.json({ blueprint });
    } catch (err) {
      console.error('Exploded-view endpoint error:', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post('/api/animation-sequence', async (req, res) => {
    try {
      const {
        objectName,
        objectCategory,
        description,
        workingPrinciple,
        safetyClassification,
        components,
      } = req.body as Partial<ObjectAnalysisResult>;

      if (!objectName || !Array.isArray(components) || components.length === 0) {
        res.status(400).json({
          error: 'Analyzed object components are required to build an animation sequence.',
          code: 'MISSING_COMPONENTS',
        });
        return;
      }

      const ai = getAiClient();
      const compLines = components
        .slice(0, 14)
        .map(
          (c) =>
            `- id="${c.id}", name="${c.name}", external=${c.visualLayout?.isExternal}, evidence=${c.evidenceType}, pos=${JSON.stringify(c.visualLayout?.position3d)}, explode=${JSON.stringify(c.visualLayout?.explodeVector)}, connections=${JSON.stringify(c.connections)}`,
        )
        .join('\n');

      const safetyLevel = safetyClassification?.level || 'caution';

      const systemInstruction = `You are INSIDEX 3D Animation Director. Given an identified physical object and its component IDs, design a structured, object-specific 3D assembly & disassembly learning sequence JSON (no markdown).
Rules:
1. Choose baseComponentId as the core structural chassis/frame/base component ID from the provided list.
2. In assemblySteps, order the remaining components logically from internal core/mounts outward to external housings/fasteners (never repeating an ID). Set targetComponentId to the existing component ID it connects to.
3. In disassemblySteps, order the logical reverse educational separation sequence (outer covers/modules -> core) finishing in an organized exploded layout.
4. SAFETY GUARDRAIL: If safetyLevel is "caution" or "hazardous" (engines, industrial tools, appliances, batteries, robots), provide strictly safe conceptual structural demonstrations — NEVER hazardous operational repair/disassembly instructions.
5. HONESTY: Set evidenceTier accurately ("verified_assembly" | "reference_based" | "conceptual_educational") and isConceptualAnimation: true whenever internal parts or exact fastening steps are inferred. Never claim exact OEM torque/factory steps without proof.
6. For EVERY step include ALL of these crisp, object-specific fields (never generic boilerplate): stepNumber, componentId, componentName, actionTitle (e.g. "Connecting the Optical Lens Barrel"), whatIsHappening (exact physical motion occurring in this step), purpose (why this component is needed), connectionLocation (where it connects on the object), connectionDetail (short mating summary), howConnectionWorks (mechanism of fastening/mating/electrical contact), componentFunction (functional role during operation), whatHappensAfter (state of assembly & what this unlocks next), engineeringConcepts (array of 2-4 crisp engineering concepts e.g. tolerances, thermal path, kinematics, load distribution), targetComponentId, workingPrinciple, beginnerExplanation (simple English with an everyday analogy), intermediateExplanation (technical explanation and component relationships), expertExplanation (detailed engineering principles, materials, tolerances, or design considerations), evidenceTier, motionType ("slide"|"drop_in"|"screw_rotate"|"snap_fit"|"axial_insert"), entryOffset3d ([dx,dy,dz] in -3.2..3.2 showing clean separation vector), rotationTurns (0..2), safetyNote.
Required JSON keys: objectName, objectCategory, evidenceTier, evidenceSummary, isConceptualAnimation, safetyGuardrailNote, baseComponentId, assemblySteps, disassemblySteps.`;

      const sequence = await runInteractionWithModelFallback(
        (model) =>
          ai.interactions.create({
            model,
            input: `Object: ${objectName} (${objectCategory || 'Physical Object'})
Safety Level: ${safetyLevel}
Description: ${description || ''}
Working Principle: ${workingPrinciple || ''}
Components:\n${compLines}`,
            system_instruction: systemInstruction,
            ...(model === PRIMARY_MODEL_ID
              ? { generation_config: { thinking_level: 'low' } }
              : {}),
            response_format: {
              type: 'text',
              mime_type: 'application/json',
            },
            stream: true,
            store: false,
          }),
        35000,
        (rawText) => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(extractJsonText(rawText));
          } catch {
            throw new Error('INVALID_AI_RESPONSE');
          }
          return sanitizeAnimationSequence(parsed, {
            objectName,
            objectCategory: objectCategory || 'General Object',
            safetyLevel,
            components,
          });
        },
      );

      res.json({ sequence });
    } catch (err) {
      console.error('Animation-sequence endpoint error:', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post(
    '/api/export-mp4',
    express.raw({ type: ['video/webm', 'application/octet-stream'], limit: '45mb' }),
    async (req, res) => {
      const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const inPath = path.join(os.tmpdir(), `insidex_in_${uid}.webm`);
      const outPath = path.join(os.tmpdir(), `insidex_out_${uid}.mp4`);

      try {
        if (!Buffer.isBuffer(req.body) || req.body.length < 256) {
          res.status(400).json({ error: 'Invalid video recording payload.' });
          return;
        }
        await fs.writeFile(inPath, req.body);
        await execFileAsync(
          '/usr/bin/ffmpeg',
          [
            '-y',
            '-i',
            inPath,
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '20',
            '-pix_fmt',
            'yuv420p',
            '-movflags',
            '+faststart',
            '-an',
            outPath,
          ],
          { timeout: 60000 },
        );
        const mp4Bytes = await fs.readFile(outPath);
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Content-Disposition', 'attachment; filename="insidex-animation.mp4"');
        res.send(mp4Bytes);
      } catch (err) {
        console.error('MP4 transcode error:', err);
        res.status(500).json({ error: 'Unable to encode MP4 video.' });
      } finally {
        await fs.unlink(inPath).catch(() => {});
        await fs.unlink(outPath).catch(() => {});
      }
    },
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`INSIDEX server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start INSIDEX server:', err);
  process.exit(1);
});
