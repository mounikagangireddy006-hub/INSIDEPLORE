export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type EvidenceType =
  | 'visible_in_image'
  | 'reference_knowledge'
  | 'conceptual_estimate'
  | 'unknown';

export type ComponentImportance = 'critical' | 'primary' | 'secondary';

export type Shape3DType =
  | 'box'
  | 'cylinder'
  | 'sphere'
  | 'capsule'
  | 'torus'
  | 'prism';

export type MaterialFinish =
  | 'metal'
  | 'plastic'
  | 'glass'
  | 'rubber'
  | 'pcb'
  | 'ceramic';

export type ExplanationLevel = 'beginner' | 'intermediate' | 'expert';

export type SafetyLevel = 'safe' | 'caution' | 'hazardous';

export interface ImageQualityMetrics {
  width: number;
  height: number;
  blurScore: number;
  brightness: number;
  contrast: number;
  isBlurry: boolean;
  qualityLabel: 'Sharp' | 'Soft / Slightly Blurry' | 'Blurry / Low Detail';
  summary: string;
}

export interface ProcessedImagePayload {
  hash: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  previewUrl: string;
  base64: string;
  thumbnailDataUrl: string;
  enhancedBase64?: string;
  enhancedPreviewUrl?: string;
  qualityMetrics: ImageQualityMetrics;
  wasEnhanced: boolean;
}

export interface ComponentVisualLayout {
  x2d: number;
  y2d: number;
  width2d: number;
  height2d: number;
  layer3d: number;
  shape3d: Shape3DType;
  colorHex: string;
  dimensions3d: [number, number, number];
  position3d: [number, number, number];
  explodeVector: [number, number, number];
  materialFinish: MaterialFinish;
  isExternal: boolean;
}

export interface DiscoveredComponent {
  id: string;
  name: string;
  description: string;
  functionRole: string;
  positionLocation: string;
  workingPrinciple: string;
  materials: string[];
  connections: string[];
  importance: ComponentImportance;
  evidenceType: EvidenceType;
  visualLayout: ComponentVisualLayout;
}

export interface DisassemblyStep {
  stepNumber: number;
  componentId: string;
  componentName: string;
  conceptAction: string;
  explanation: string;
  relationships: string;
  safetyNote: string;
  explodeFactor: number;
}

export interface AssemblyStep {
  stepNumber: number;
  componentId: string;
  componentName: string;
  placementExplanation: string;
  connectionExplanation: string;
  workingRelationship: string;
  explodeFactor: number;
}

export interface SafetyClassification {
  level: SafetyLevel;
  warnings: string[];
  educationalDisclaimer: string;
}

export interface ObjectExplanations {
  beginner: string;
  intermediate: string;
  expert: string;
}

export interface ObjectAnalysisResult {
  objectName: string;
  objectCategory: string;
  description: string;
  confidence: ConfidenceLevel;
  uncertaintyReason: string;
  needsClearerInput: boolean;
  followUpPrompts: string[];
  workingPrinciple: string;
  materials: string[];
  realWorldApplications: string[];
  safetyClassification: SafetyClassification;
  components: DiscoveredComponent[];
  disassemblySteps: DisassemblyStep[];
  assemblySteps: AssemblyStep[];
  explanations: ObjectExplanations;
}

export interface UserHints {
  objectName?: string;
  modelNumber?: string;
  additionalNotes?: string;
}

export type AnalysisStage =
  | 'idle'
  | 'receiving'
  | 'quality_check'
  | 'enhancing'
  | 'analyzing_ai'
  | 'preparing_views'
  | 'ready'
  | 'error';

export interface QAMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  componentContextName?: string;
  level: ExplanationLevel;
  timestamp: number;
}

export interface SavedExploration {
  id: string;
  userId: string;
  objectName: string;
  objectCategory: string;
  description: string;
  confidence: ConfidenceLevel;
  workingPrinciple: string;
  thumbnailDataUrl: string;
  imageQuality: ImageQualityMetrics;
  analysisData: {
    uncertaintyReason: string;
    needsClearerInput: boolean;
    followUpPrompts: string[];
    materials: string[];
    realWorldApplications: string[];
    safetyClassification: SafetyClassification;
    components: DiscoveredComponent[];
    disassemblySteps: DisassemblyStep[];
    assemblySteps: AssemblyStep[];
    explanations: ObjectExplanations;
  };
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ExplodedViewArrangement =
  | 'vertical_stack'
  | 'isometric_radial'
  | 'longitudinal_chassis'
  | 'concentric_optical'
  | 'planar_layered';

export type ExplodedPartDetail =
  | 'beveled_housing'
  | 'finned_heatsink'
  | 'cylindrical_shaft'
  | 'gear_ring'
  | 'optical_lens'
  | 'pcb_board'
  | 'battery_pack'
  | 'fastener_screws'
  | 'wire_harness'
  | 'frame_bracket';

export type ExplodedPartCategory =
  | 'casing'
  | 'internal'
  | 'fastener'
  | 'connector'
  | 'mechanical';

export interface ExplodedViewPart {
  id: string;
  number: number;
  name: string;
  shortDescription: string;
  category: ExplodedPartCategory;
  evidenceType: EvidenceType;
  materialLabel: string;
  materialFinish: MaterialFinish;
  colorHex: string;
  shape3d: Shape3DType;
  partDetail: ExplodedPartDetail;
  dimensions3d: [number, number, number];
  explodePosition3d: [number, number, number];
  rotation3d: [number, number, number];
  axisOrigin3d: [number, number, number];
  fastenerCount?: number;
}

export interface ExplodedViewBlueprint {
  objectName: string;
  objectCategory: string;
  arrangementStyle: ExplodedViewArrangement;
  arrangementRationale: string;
  isConceptualVisualization: boolean;
  honestyNote: string;
  parts: ExplodedViewPart[];
}

export type ExplodedBackgroundPreset =
  | 'studio_grey'
  | 'pure_white'
  | 'engineering_slate'
  | 'dark_cad'
  | 'custom';

export interface ExplodedBackgroundConfig {
  preset: ExplodedBackgroundPreset;
  customHex?: string;
}

export interface ProjectedExplodedPart {
  part: ExplodedViewPart;
  anchorXPercent: number;
  anchorYPercent: number;
  labelXPercent: number;
  labelYPercent: number;
}

export interface RenderedExplodedView {
  blueprint: ExplodedViewBlueprint;
  backgroundHex: string;
  isDarkBackground: boolean;
  /** Fast 1600x900 (16:9) studio preview data URL for instant loading on mobile & desktop */
  previewDataUrl: string;
  previewWidth: number;
  previewHeight: number;
  /** Native 3840x2160 (4K UHD) blob object URL (generated via native 3D/tiled rendering, never upscaled) */
  uhdBlobUrl: string | null;
  uhdWidth: number;
  uhdHeight: number;
  isNative4KReady: boolean;
  renderMethod: 'native_4k_single' | 'native_4k_tiled_2x2' | 'canvas_2d_4k';
  projectedParts: ProjectedExplodedPart[];
}

export type SequenceEvidenceTier =
  | 'verified_assembly'
  | 'reference_based'
  | 'conceptual_educational';

export type AnimationMotionType =
  | 'slide'
  | 'drop_in'
  | 'screw_rotate'
  | 'snap_fit'
  | 'axial_insert';

export interface AnimationSequenceStep {
  stepNumber: number;
  componentId: string;
  componentName: string;
  actionTitle: string;
  whatIsHappening?: string;
  purpose: string;
  connectionLocation?: string;
  connectionDetail: string;
  howConnectionWorks?: string;
  componentFunction?: string;
  whatHappensAfter?: string;
  engineeringConcepts?: string[];
  targetComponentId?: string;
  workingPrinciple: string;
  beginnerExplanation: string;
  intermediateExplanation: string;
  expertExplanation: string;
  evidenceTier: SequenceEvidenceTier;
  motionType: AnimationMotionType;
  entryOffset3d: [number, number, number];
  rotationTurns: number;
  safetyNote: string;
}

export interface ObjectAnimationSequence {
  objectName: string;
  objectCategory: string;
  evidenceTier: SequenceEvidenceTier;
  evidenceSummary: string;
  isConceptualAnimation: boolean;
  safetyLevel: SafetyLevel;
  safetyGuardrailNote: string;
  baseComponentId: string;
  assemblySteps: AnimationSequenceStep[];
  disassemblySteps: AnimationSequenceStep[];
}

export interface LearningProgressRecord {
  id: string;
  userId: string;
  objectName: string;
  objectCategory: string;
  mode: 'assembly' | 'disassembly';
  currentStepIndex: number;
  completedAssemblySteps: number[];
  completedDisassemblySteps: number[];
  completedAssembly: boolean;
  completedDisassembly: boolean;
  updatedAt?: unknown;
}



