import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Film,
  Info,
  ListOrdered,
  Loader2,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SkipBack,
  SkipForward,
  Tag,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  generateAnimationSequence,
  transcodeWebmToMp4,
} from '../services/analysisApi';
import {
  buildProgressId,
  getLearningProgressFromFirestore,
  saveLearningProgressToFirestore,
} from '../services/firestoreService';
import type {
  AnimationSequenceStep,
  DiscoveredComponent,
  ExplanationLevel,
  ObjectAnalysisResult,
  ObjectAnimationSequence,
  SequenceEvidenceTier,
} from '../types/insidex';

interface AnimationEngine3DProps {
  analysis: ObjectAnalysisResult;
  imageHash?: string;
  onStepVisualSync: (componentId: string, explodeFactor: number) => void;
}

interface ProjectedAnimLabel {
  id: string;
  name: string;
  xPercent: number;
  yPercent: number;
  isActive: boolean;
  isBase: boolean;
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _targetFocus = new THREE.Vector3();
const _defaultCamPos = new THREE.Vector3(4.8, 3.4, 5.2);

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function buildFallbackSequence(analysis: ObjectAnalysisResult): ObjectAnimationSequence {
  const comps = analysis.components;
  const base = comps.find((c) => !c.visualLayout.isExternal) || comps[0];
  const others = comps.filter((c) => c.id !== base.id);
  const targetList = others.length > 0 ? others : comps;

  const makeStep = (
    comp: DiscoveredComponent,
    idx: number,
    isAssembly: boolean,
  ): AnimationSequenceStep => {
    const targetName = base.id !== comp.id ? base.name : 'primary structure';
    return {
      stepNumber: idx + 1,
      componentId: comp.id,
      componentName: comp.name,
      actionTitle: isAssembly ? `Connecting ${comp.name}` : `Separating ${comp.name}`,
      whatIsHappening: isAssembly
        ? `${comp.name} glides along its alignment axis and seats conceptually onto ${targetName}.`
        : `${comp.name} separates conceptually from ${targetName} along its outward inspection path.`,
      purpose: comp.functionRole || comp.description,
      connectionLocation: `${comp.positionLocation || 'Main body interface'} → ${targetName}`,
      connectionDetail: comp.connections.length
        ? `Aligns and connects with ${comp.connections.join(', ')}.`
        : `Mounts cleanly onto ${base.name}.`,
      howConnectionWorks: comp.connections.length
        ? `Conceptual mechanical or functional mating interface joining ${comp.name} with ${comp.connections.join(', ')}.`
        : `Axial alignment and structural seating against ${base.name}.`,
      componentFunction: comp.functionRole || comp.description,
      whatHappensAfter: isAssembly
        ? `Once seated, ${comp.name} reinforces this layer of the ${analysis.objectName} so subsequent parts can attach.`
        : `Removing ${comp.name} exposes internal relationships around ${targetName} for inspection.`,
      engineeringConcepts: [
        `${comp.visualLayout.materialFinish} material properties`,
        'Axial alignment & mating fit',
        isAssembly ? 'Load-path continuity' : 'Modular separation geometry',
      ],
      targetComponentId: base.id !== comp.id ? base.id : undefined,
      workingPrinciple: comp.workingPrinciple || comp.functionRole,
      beginnerExplanation: `${comp.name} ${isAssembly ? 'attaches onto' : 'separates from'} the ${analysis.objectName} structure to help it work as a complete system.`,
      intermediateExplanation: comp.functionRole || comp.description,
      expertExplanation: comp.workingPrinciple || comp.description,
      evidenceTier:
        comp.evidenceType === 'visible_in_image'
          ? 'reference_based'
          : 'conceptual_educational',
      motionType: comp.visualLayout.shape3d === 'cylinder' ? 'screw_rotate' : 'axial_insert',
      entryOffset3d: [
        comp.visualLayout.explodeVector[0] * 1.35 || 0.9,
        Math.abs(comp.visualLayout.explodeVector[1]) * 1.1 + 0.65,
        comp.visualLayout.explodeVector[2] * 1.35 || 0.7,
      ],
      rotationTurns: comp.visualLayout.shape3d === 'cylinder' ? 1 : 0,
      safetyNote: analysis.safetyClassification.educationalDisclaimer,
    };
  };

  return {
    objectName: analysis.objectName,
    objectCategory: analysis.objectCategory,
    evidenceTier: 'conceptual_educational',
    evidenceSummary:
      'Conceptual educational animation derived from analyzed component hierarchy.',
    isConceptualAnimation: true,
    safetyLevel: analysis.safetyClassification.level,
    safetyGuardrailNote: analysis.safetyClassification.educationalDisclaimer,
    baseComponentId: base.id,
    assemblySteps: targetList.map((c, idx) => makeStep(c, idx, true)),
    disassemblySteps: [...comps].reverse().map((c, idx) => makeStep(c, idx, false)),
  };
}

function createGeometryForComponent(comp: DiscoveredComponent): THREE.BufferGeometry {
  const [w, h, d] = comp.visualLayout.dimensions3d;
  switch (comp.visualLayout.shape3d) {
    case 'cylinder':
      return new THREE.CylinderGeometry(
        Math.max(0.08, w * 0.5),
        Math.max(0.08, w * 0.5),
        Math.max(0.1, h),
        32,
      );
    case 'sphere':
      return new THREE.SphereGeometry(Math.max(0.1, Math.min(w, h, d) * 0.5), 28, 20);
    case 'capsule':
      return new THREE.CapsuleGeometry(
        Math.max(0.08, Math.min(w, d) * 0.42),
        Math.max(0.12, h * 0.6),
        12,
        24,
      );
    case 'torus':
      return new THREE.TorusGeometry(
        Math.max(0.14, w * 0.42),
        Math.max(0.04, Math.min(h, d) * 0.2),
        16,
        36,
      );
    case 'prism':
      return new THREE.CylinderGeometry(
        Math.max(0.1, w * 0.48),
        Math.max(0.1, w * 0.52),
        Math.max(0.1, h),
        6,
      );
    case 'box':
    default:
      return new THREE.BoxGeometry(
        Math.max(0.12, w),
        Math.max(0.08, h),
        Math.max(0.12, d),
      );
  }
}

function createMaterialForComponent(comp: DiscoveredComponent): THREE.MeshPhysicalMaterial {
  const baseColor = new THREE.Color(comp.visualLayout.colorHex || '#64748B');
  switch (comp.visualLayout.materialFinish) {
    case 'metal':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        metalness: 0.88,
        roughness: 0.24,
        clearcoat: 0.2,
      });
    case 'glass':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor.clone().lerp(new THREE.Color('#BAE6FD'), 0.35),
        metalness: 0.04,
        roughness: 0.08,
        transmission: 0.68,
        transparent: true,
        opacity: 0.82,
        ior: 1.5,
      });
    case 'pcb':
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#0F5E4D'),
        metalness: 0.16,
        roughness: 0.38,
        clearcoat: 0.25,
      });
    case 'rubber':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        metalness: 0.02,
        roughness: 0.88,
      });
    case 'ceramic':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        metalness: 0.05,
        roughness: 0.2,
        clearcoat: 0.65,
      });
    case 'plastic':
    default:
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        metalness: 0.08,
        roughness: 0.42,
        clearcoat: 0.22,
      });
  }
}

function evidenceBadgeInfo(tier: SequenceEvidenceTier): {
  label: string;
  classes: string;
} {
  switch (tier) {
    case 'verified_assembly':
      return {
        label: 'Verified Procedure',
        classes: 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60',
      };
    case 'reference_based':
      return {
        label: 'Reference-Based Sequence',
        classes: 'bg-cyan-950/60 text-cyan-300 border-cyan-700/60',
      };
    case 'conceptual_educational':
    default:
      return {
        label: 'Conceptual Educational Animation',
        classes: 'bg-amber-950/60 text-amber-300 border-amber-700/60',
      };
  }
}

/**
 * Generates crisp isolated PBR 3D thumbnail snapshots for each component
 * using the existing single WebGLRenderer (zero extra WebGL contexts).
 */
function captureComponentThumbnails(
  renderer: THREE.WebGLRenderer,
  envTexture: THREE.Texture,
  components: DiscoveredComponent[],
): Record<string, string> {
  const thumbs: Record<string, string> = {};
  const thumbW = 240;
  const thumbH = 160;
  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);

  const thumbScene = new THREE.Scene();
  thumbScene.background = new THREE.Color('#0B111E');
  thumbScene.environment = envTexture;
  thumbScene.environmentIntensity = 0.9;

  const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x0f172a, 0.95);
  const key = new THREE.DirectionalLight(0xfffaf2, 2.2);
  key.position.set(3.5, 4.5, 4.0);
  const rim = new THREE.DirectionalLight(0x22d3ee, 1.35);
  rim.position.set(-3.0, 2.0, -3.5);
  thumbScene.add(hemi, key, rim);

  const cam = new THREE.PerspectiveCamera(36, thumbW / thumbH, 0.1, 30);
  const box = new THREE.Box3();
  const sphere = new THREE.Sphere();

  renderer.setSize(thumbW, thumbH, false);

  try {
    for (const comp of components) {
      const geo = createGeometryForComponent(comp);
      const mat = createMaterialForComponent(comp);
      mat.emissive.setHex(0x06b6d4);
      mat.emissiveIntensity = 0.18;

      const mesh = new THREE.Mesh(geo, mat);
      const edges = new THREE.EdgesGeometry(geo, 28);
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.55,
      });
      mesh.add(new THREE.LineSegments(edges, edgeMat));
      mesh.rotation.set(0.28, -0.58, 0.08);
      thumbScene.add(mesh);

      box.setFromObject(mesh);
      box.getBoundingSphere(sphere);
      const radius = Math.max(0.22, sphere.radius);
      const dist = radius / Math.sin(THREE.MathUtils.degToRad(18)) * 1.18;
      cam.position.set(dist * 0.65, dist * 0.42, dist * 0.85);
      cam.lookAt(sphere.center);
      cam.updateMatrixWorld(true);

      renderer.render(thumbScene, cam);
      thumbs[comp.id] = renderer.domElement.toDataURL('image/png');

      thumbScene.remove(mesh);
      edges.dispose();
      edgeMat.dispose();
      geo.dispose();
      mat.dispose();
    }
  } finally {
    renderer.setSize(prevSize.x || 640, prevSize.y || 420);
  }

  return thumbs;
}

export const AnimationEngine3D: React.FC<AnimationEngine3DProps> = ({
  analysis,
  imageHash,
  onStepVisualSync,
}) => {
  const { user, signInWithGoogle } = useAuth();

  // AI-generated structured animation sequence
  const [sequence, setSequence] = useState<ObjectAnimationSequence>(() =>
    buildFallbackSequence(analysis),
  );
  const [isLoadingSequence, setIsLoadingSequence] = useState(false);
  const [sequenceError, setSequenceError] = useState<string | null>(null);

  // Isolated highlighted 3D component thumbnails (rendered from single WebGL context)
  const [componentThumbs, setComponentThumbs] = useState<Record<string, string>>({});

  // Player state
  const [mode, setMode] = useState<'assembly' | 'disassembly'>('assembly');
  const [timelineProgress, setTimelineProgress] = useState(0); // 0..1 continuous
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.5 | 1 | 1.5 | 2>(1);
  const [showLabels, setShowLabels] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showFsDrawer, setShowFsDrawer] = useState(true);
  const [explanationTab, setExplanationTab] = useState<ExplanationLevel | 'all'>('all');
  const [showStepNav, setShowStepNav] = useState(false); // Collapsible step navigation (ideal for mobile)
  const [projectedLabels, setProjectedLabels] = useState<ProjectedAnimLabel[]>([]);

  // MP4 Export state
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [recordingStage, setRecordingStage] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);

  // Learning Progress state
  const [completedAssemblySteps, setCompletedAssemblySteps] = useState<number[]>([]);
  const [completedDisassemblySteps, setCompletedDisassemblySteps] = useState<number[]>([]);
  const [savingProgress, setSavingProgress] = useState(false);
  const [progressSavedToast, setProgressSavedToast] = useState<string | null>(null);

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const timelineRef = useRef(0);
  const modeRef = useRef<'assembly' | 'disassembly'>('assembly');
  const isPlayingRef = useRef(false);
  const speedRef = useRef(1);
  const showLabelsRef = useRef(true);
  const userOrbitingRef = useRef(false);
  const sequenceRef = useRef<ObjectAnimationSequence>(sequence);
  const cancelRecordRef = useRef(false);
  const completedAsmRef = useRef<number[]>([]);
  const completedDisRef = useRef<number[]>([]);
  const focusRequestRef = useRef<string | null>(null);

  timelineRef.current = timelineProgress;
  modeRef.current = mode;
  isPlayingRef.current = isPlaying;
  speedRef.current = playbackSpeed;
  showLabelsRef.current = showLabels;
  sequenceRef.current = sequence;
  completedAsmRef.current = completedAssemblySteps;
  completedDisRef.current = completedDisassemblySteps;

  const steps = useMemo(
    () => (mode === 'assembly' ? sequence.assemblySteps : sequence.disassemblySteps),
    [mode, sequence],
  );
  const totalSteps = steps.length;
  const assemblyMotionFraction = mode === 'assembly' ? 0.86 : 1.0;

  // Derived active step index & showcase flag
  const { activeStepIndex, inFinalSpin } = useMemo(() => {
    if (totalSteps === 0) return { activeStepIndex: 0, inFinalSpin: false };
    if (mode === 'assembly' && timelineProgress >= assemblyMotionFraction) {
      return { activeStepIndex: totalSteps - 1, inFinalSpin: true };
    }
    const scaled = (timelineProgress / assemblyMotionFraction) * totalSteps;
    const idx = Math.min(totalSteps - 1, Math.max(0, Math.floor(scaled)));
    return { activeStepIndex: idx, inFinalSpin: false };
  }, [timelineProgress, totalSteps, mode, assemblyMotionFraction]);

  const currentStep = steps[activeStepIndex] || null;

  const currentComponent = useMemo(
    () =>
      currentStep
        ? analysis.components.find((c) => c.id === currentStep.componentId) || null
        : null,
    [analysis.components, currentStep],
  );

  const targetComponent = useMemo(
    () =>
      currentStep?.targetComponentId
        ? analysis.components.find((c) => c.id === currentStep.targetComponentId) || null
        : null,
    [analysis.components, currentStep],
  );

  // Load AI-generated object-specific animation sequence whenever analysis changes
  useEffect(() => {
    let active = true;
    const fallback = buildFallbackSequence(analysis);
    setSequence(fallback);
    setTimelineProgress(0);
    setIsPlaying(false);
    setSequenceError(null);
    setIsLoadingSequence(true);

    generateAnimationSequence(analysis)
      .then((seq) => {
        if (!active) return;
        setSequence(seq);
        setIsLoadingSequence(false);
      })
      .catch((err) => {
        if (!active) return;
        setIsLoadingSequence(false);
        setSequenceError(
          err instanceof Error
            ? `${err.message} Playing structured fallback sequence.`
            : 'Using local structured sequence.',
        );
      });

    return () => {
      active = false;
    };
  }, [analysis]);

  // Restore saved learning progress (localStorage + Firestore)
  const progressId = useMemo(
    () => buildProgressId(analysis.objectName, imageHash),
    [analysis.objectName, imageHash],
  );

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`insidex_progress_${progressId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          completedAssemblySteps?: number[];
          completedDisassemblySteps?: number[];
        };
        setCompletedAssemblySteps(parsed.completedAssemblySteps || []);
        setCompletedDisassemblySteps(parsed.completedDisassemblySteps || []);
      } else {
        setCompletedAssemblySteps([]);
        setCompletedDisassemblySteps([]);
      }
    } catch {
      setCompletedAssemblySteps([]);
      setCompletedDisassemblySteps([]);
    }

    if (user?.uid && user.emailVerified) {
      getLearningProgressFromFirestore(user.uid, progressId)
        .then((rec) => {
          if (!rec) return;
          setCompletedAssemblySteps(rec.completedAssemblySteps || []);
          setCompletedDisassemblySteps(rec.completedDisassemblySteps || []);
        })
        .catch(() => {
          // keep local progress silently if offline/new
        });
    }
  }, [progressId, user?.uid, user?.emailVerified]);

  // Mark active step as studied & persist to localStorage (clean dependency set)
  useEffect(() => {
    if (!currentStep) return;
    const stepNum = currentStep.stepNumber;
    if (mode === 'assembly') {
      if (completedAsmRef.current.includes(stepNum)) return;
      const next = [...completedAsmRef.current, stepNum];
      completedAsmRef.current = next;
      setCompletedAssemblySteps(next);
      try {
        localStorage.setItem(
          `insidex_progress_${progressId}`,
          JSON.stringify({
            completedAssemblySteps: next,
            completedDisassemblySteps: completedDisRef.current,
          }),
        );
      } catch {
        // ignore storage quota errors
      }
    } else {
      if (completedDisRef.current.includes(stepNum)) return;
      const next = [...completedDisRef.current, stepNum];
      completedDisRef.current = next;
      setCompletedDisassemblySteps(next);
      try {
        localStorage.setItem(
          `insidex_progress_${progressId}`,
          JSON.stringify({
            completedAssemblySteps: completedAsmRef.current,
            completedDisassemblySteps: next,
          }),
        );
      } catch {
        // ignore storage quota errors
      }
    }
  }, [currentStep, mode, progressId]);

  // Sync active step with main 2D / 3D explorers
  useEffect(() => {
    if (!currentStep) return;
    const explodeVal =
      mode === 'assembly'
        ? Math.max(0, 1 - timelineProgress / assemblyMotionFraction)
        : timelineProgress;
    onStepVisualSync(currentStep.componentId, Number(explodeVal.toFixed(2)));
  }, [activeStepIndex, mode, currentStep, timelineProgress, assemblyMotionFraction, onStepVisualSync]);

  // Native fullscreen listener
  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement) setIsFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Main Three.js Real-Time 3D Animation Scene
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      preserveDrawingBuffer: true, // Required for MP4 capture & thumbnail export
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 420);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090D16');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.85;
    roomEnv.dispose();

    // Capture crisp isolated PBR component thumbnails using this single WebGL context
    const thumbs = captureComponentThumbnails(renderer, envTarget.texture, analysis.components);
    setComponentThumbs(thumbs);

    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 640) / (container.clientHeight || 420),
      0.1,
      100,
    );
    camera.position.copy(_defaultCamPos);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.8;
    controls.maxDistance = 15;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.enableRotate = true;
    controlsRef.current = controls;

    controls.addEventListener('start', () => {
      userOrbitingRef.current = true;
      focusRequestRef.current = null;
    });
    controls.addEventListener('end', () => {
      window.setTimeout(() => {
        userOrbitingRef.current = false;
      }, 1800);
    });

    // Studio Lighting + Shadows
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x0f172a, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffaf2, 2.2);
    keyLight.position.set(5.5, 8.5, 5.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(isSoftwareGl ? 1024 : 2048, isSoftwareGl ? 1024 : 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -5.5;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xbae6fd, 0.9);
    fillLight.position.set(-6, 3.5, 4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(0, 4, -6.5);
    scene.add(rimLight);

    // Subtle workbench grid & shadow floor
    const grid = new THREE.GridHelper(12, 24, 0x1e293b, 0x111827);
    grid.position.y = -2.25;
    scene.add(grid);

    const floorGeo = new THREE.PlaneGeometry(16, 16);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.45 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -2.24;
    floor.receiveShadow = true;
    scene.add(floor);

    // Build root assembly group containing all component meshes
    const assemblyRoot = new THREE.Group();
    scene.add(assemblyRoot);

    const meshEntries = new Map<
      string,
      {
        comp: DiscoveredComponent;
        mesh: THREE.Mesh;
        material: THREE.MeshPhysicalMaterial;
        basePos: THREE.Vector3;
      }
    >();

    for (const comp of analysis.components) {
      const geo = createGeometryForComponent(comp);
      const mat = createMaterialForComponent(comp);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      const edges = new THREE.EdgesGeometry(geo, 30);
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.28,
      });
      mesh.add(new THREE.LineSegments(edges, edgeMat));

      const basePos = new THREE.Vector3(...comp.visualLayout.position3d);
      mesh.position.copy(basePos);
      assemblyRoot.add(mesh);
      meshEntries.set(comp.id, { comp, mesh, material: mat, basePos });
    }

    // Glowing Connection Ring + Connection Beam Indicators
    const jointRingGeo = new THREE.TorusGeometry(0.32, 0.032, 16, 40);
    jointRingGeo.rotateX(Math.PI / 2);
    const jointRingMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.9,
    });
    const jointRing = new THREE.Mesh(jointRingGeo, jointRingMat);
    jointRing.visible = false;
    assemblyRoot.add(jointRing);

    const beamGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 1, 0),
    ]);
    const beamMat = new THREE.LineDashedMaterial({
      color: 0x22d3ee,
      dashSize: 0.12,
      gapSize: 0.08,
      transparent: true,
      opacity: 0.92,
    });
    const connectionBeam = new THREE.Line(beamGeo, beamMat);
    connectionBeam.visible = false;
    assemblyRoot.add(connectionBeam);

    // ResizeObserver for crisp responsive viewport
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    let rafId = 0;
    let lastTime = performance.now();
    let labelTick = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;

      const seq = sequenceRef.current;
      const curMode = modeRef.current;
      const curSteps =
        curMode === 'assembly' ? seq.assemblySteps : seq.disassemblySteps;
      const nSteps = curSteps.length;
      const motionFrac = curMode === 'assembly' ? 0.86 : 1.0;

      // Advance playback smoothly
      let p = timelineRef.current;
      if (isPlayingRef.current && nSteps > 0) {
        const totalDurationSec = Math.max(5.5, nSteps * 2.5);
        p += (dt * speedRef.current) / totalDurationSec;
        if (p >= 1) {
          p = 1;
          isPlayingRef.current = false;
          setIsPlaying(false);
        }
        timelineRef.current = p;
        setTimelineProgress(p);
      }

      // Compute active step for glowing highlight & kinematics
      const stepWindow = nSteps > 0 ? motionFrac / nSteps : 1;
      const isFinalShowcase = curMode === 'assembly' && p >= motionFrac;
      const curIdx =
        nSteps > 0
          ? Math.min(nSteps - 1, Math.max(0, Math.floor(p / stepWindow)))
          : 0;
      const activeStep = curSteps[curIdx] || null;

      // Final rotating 3D model showcase in Assembly Mode
      if (isFinalShowcase) {
        const spinT = (p - motionFrac) / Math.max(0.01, 1 - motionFrac);
        assemblyRoot.rotation.y = spinT * Math.PI * 2;
      } else {
        assemblyRoot.rotation.y = THREE.MathUtils.lerp(assemblyRoot.rotation.y, 0, 0.12);
      }

      // Reset all materials to default emissive
      for (const entry of meshEntries.values()) {
        entry.material.emissive.setHex(0x000000);
        entry.material.emissiveIntensity = 0;
        entry.mesh.rotation.set(0, 0, 0);
      }

      if (curMode === 'assembly') {
        const baseEntry = meshEntries.get(seq.baseComponentId);
        if (baseEntry) {
          baseEntry.mesh.position.copy(baseEntry.basePos);
        }

        curSteps.forEach((step, idx) => {
          const entry = meshEntries.get(step.componentId);
          if (!entry) return;
          const start = idx * stepWindow;
          const end = (idx + 1) * stepWindow;
          const rawU = (p - start) / Math.max(0.0001, end - start);
          const u = smoothstep(rawU);

          const sep = 1 - u;
          const arcLift = Math.sin(u * Math.PI) * 0.28;

          entry.mesh.position.set(
            entry.basePos.x + step.entryOffset3d[0] * sep,
            entry.basePos.y + step.entryOffset3d[1] * sep + arcLift,
            entry.basePos.z + step.entryOffset3d[2] * sep,
          );

          if (step.motionType === 'screw_rotate' || step.rotationTurns > 0) {
            const turns = Math.max(0.5, step.rotationTurns || 1);
            entry.mesh.rotation.y = sep * Math.PI * 2 * turns;
          } else if (step.motionType === 'drop_in' || step.motionType === 'snap_fit') {
            entry.mesh.rotation.x = sep * 0.24;
          }

          if (!isFinalShowcase && idx === curIdx) {
            const pulse = 0.35 + 0.25 * Math.sin(now * 0.008);
            entry.material.emissive.setHex(0x06b6d4);
            entry.material.emissiveIntensity = pulse;
          }
        });
      } else {
        curSteps.forEach((step, idx) => {
          const entry = meshEntries.get(step.componentId);
          if (!entry) return;
          const start = idx * stepWindow;
          const end = (idx + 1) * stepWindow;
          const rawU = (p - start) / Math.max(0.0001, end - start);
          const u = smoothstep(rawU);

          entry.mesh.position.set(
            entry.basePos.x + step.entryOffset3d[0] * u,
            entry.basePos.y + step.entryOffset3d[1] * u,
            entry.basePos.z + step.entryOffset3d[2] * u,
          );

          if (step.motionType === 'screw_rotate' || step.rotationTurns > 0) {
            const turns = Math.max(0.5, step.rotationTurns || 1);
            entry.mesh.rotation.y = u * Math.PI * 2 * turns;
          }

          if (idx === curIdx && p < 0.995) {
            const pulse = 0.35 + 0.25 * Math.sin(now * 0.008);
            entry.material.emissive.setHex(0x22d3ee);
            entry.material.emissiveIntensity = pulse;
          }
        });
      }

      // Glowing Connection Indicator Ring + Beam
      if (activeStep && !isFinalShowcase && p < 0.995) {
        const movingEntry = meshEntries.get(activeStep.componentId);
        const targetEntry = activeStep.targetComponentId
          ? meshEntries.get(activeStep.targetComponentId)
          : meshEntries.get(seq.baseComponentId);

        if (movingEntry && targetEntry) {
          jointRing.visible = true;
          jointRing.position.copy(
            curMode === 'assembly' ? movingEntry.basePos : targetEntry.mesh.position,
          );
          const ringScale = 0.85 + 0.22 * Math.sin(now * 0.01);
          jointRing.scale.setScalar(ringScale);

          connectionBeam.visible = true;
          const posAttr = connectionBeam.geometry.getAttribute(
            'position',
          ) as THREE.BufferAttribute;
          _vecA.copy(movingEntry.mesh.position);
          _vecB.copy(curMode === 'assembly' ? movingEntry.basePos : targetEntry.mesh.position);
          posAttr.setXYZ(0, _vecA.x, _vecA.y, _vecA.z);
          posAttr.setXYZ(1, _vecB.x, _vecB.y, _vecB.z);
          posAttr.needsUpdate = true;
          connectionBeam.computeLineDistances();

          // Smooth camera target follow during playback or explicit step jump
          if ((isPlayingRef.current || focusRequestRef.current === activeStep.componentId) && !userOrbitingRef.current) {
            _targetFocus.lerpVectors(_vecA, _vecB, 0.5).multiplyScalar(0.38);
            controls.target.lerp(_targetFocus, 0.08);
            if (focusRequestRef.current === activeStep.componentId && controls.target.distanceTo(_targetFocus) < 0.05) {
              focusRequestRef.current = null;
            }
          }
        }
      } else {
        jointRing.visible = false;
        connectionBeam.visible = false;
        if (isPlayingRef.current && !userOrbitingRef.current) {
          _targetFocus.set(0, 0, 0);
          controls.target.lerp(_targetFocus, 0.06);
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Update projected HTML labels at ~20Hz when enabled
      labelTick++;
      if (showLabelsRef.current && labelTick % 3 === 0) {
        assemblyRoot.updateMatrixWorld(true);
        const labels: ProjectedAnimLabel[] = [];
        for (const [id, entry] of meshEntries.entries()) {
          entry.mesh.getWorldPosition(_proj);
          _proj.project(camera);
          if (_proj.z > 1) continue;
          const xPct = (_proj.x * 0.5 + 0.5) * 100;
          const yPct = (-_proj.y * 0.5 + 0.5) * 100;
          if (xPct < 4 || xPct > 96 || yPct < 6 || yPct > 94) continue;
          labels.push({
            id,
            name: entry.comp.name,
            xPercent: xPct,
            yPercent: yPct,
            isActive: !isFinalShowcase && activeStep?.componentId === id,
            isBase: id === seq.baseComponentId,
          });
        }
        setProjectedLabels(labels);
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      for (const entry of meshEntries.values()) {
        entry.mesh.traverse((child) => {
          if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
            child.geometry.dispose();
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            mats.forEach((m) => m.dispose());
          }
        });
      }
      jointRingGeo.dispose();
      jointRingMat.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
      rendererRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, [analysis]);

  const jumpToStep = useCallback(
    (index: number) => {
      if (totalSteps === 0) return;
      setIsPlaying(false);
      const clamped = Math.max(0, Math.min(totalSteps - 1, index));
      const stepWindow = assemblyMotionFraction / totalSteps;
      const targetP = clamped * stepWindow + stepWindow * 0.68;
      timelineRef.current = targetP;
      setTimelineProgress(targetP);
      const targetStep = steps[clamped];
      if (targetStep) {
        userOrbitingRef.current = false;
        focusRequestRef.current = targetStep.componentId;
      }
    },
    [totalSteps, assemblyMotionFraction, steps],
  );

  const handleLabelClick = useCallback(
    (componentId: string) => {
      const idx = steps.findIndex((s) => s.componentId === componentId);
      if (idx >= 0) {
        jumpToStep(idx);
      }
    },
    [steps, jumpToStep],
  );

  const handleResetCamera = () => {
    if (!cameraRef.current || !controlsRef.current) return;
    userOrbitingRef.current = false;
    focusRequestRef.current = null;
    cameraRef.current.position.copy(_defaultCamPos);
    controlsRef.current.target.set(0, 0, 0);
    controlsRef.current.update();
  };

  const handleModeSwitch = (nextMode: 'assembly' | 'disassembly') => {
    setIsPlaying(false);
    setMode(nextMode);
    timelineRef.current = 0;
    setTimelineProgress(0);
    focusRequestRef.current = null;
  };

  const handleReplay = () => {
    timelineRef.current = 0;
    setTimelineProgress(0);
    userOrbitingRef.current = false;
    setIsPlaying(true);
  };

  const handleToggleFullscreen = async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        await stageWrapRef.current?.requestFullscreen?.();
      } catch {
        // safe CSS fixed overlay fallback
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

  // Real Video Capture & MP4 Export
  const handleExportMp4 = async () => {
    const webglCanvas = rendererRef.current?.domElement;
    if (!webglCanvas || isRecordingVideo || typeof MediaRecorder === 'undefined') {
      setExportError(
        'Video recording is not supported in this browser environment.',
      );
      return;
    }

    setExportError(null);
    setIsRecordingVideo(true);
    cancelRecordRef.current = false;
    setIsPlaying(false);
    setRecordingStage('Recording 3D animation…');

    const recordCanvas = document.createElement('canvas');
    recordCanvas.width = 1280;
    recordCanvas.height = 720;
    const rctx = recordCanvas.getContext('2d')!;

    const nativeMp4Supported =
      MediaRecorder.isTypeSupported('video/mp4;codecs=avc1') ||
      MediaRecorder.isTypeSupported('video/mp4');
    const mimeType = nativeMp4Supported
      ? MediaRecorder.isTypeSupported('video/mp4;codecs=avc1')
        ? 'video/mp4;codecs=avc1'
        : 'video/mp4'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';

    const stream = recordCanvas.captureStream(30);
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 3_500_000,
    });
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    const stoppedPromise = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });

    timelineRef.current = 0;
    setTimelineProgress(0);
    recorder.start(200);

    const totalFrames = 180; // 6s @ 30fps
    for (let f = 0; f <= totalFrames; f++) {
      if (cancelRecordRef.current) break;
      const p = f / totalFrames;
      timelineRef.current = p;
      setTimelineProgress(p);

      rctx.fillStyle = '#090D16';
      rctx.fillRect(0, 0, 1280, 720);
      rctx.drawImage(webglCanvas, 0, 0, 1280, 720);

      const curSteps =
        modeRef.current === 'assembly'
          ? sequenceRef.current.assemblySteps
          : sequenceRef.current.disassemblySteps;
      const mFrac = modeRef.current === 'assembly' ? 0.86 : 1.0;
      const idx = Math.min(
        curSteps.length - 1,
        Math.max(0, Math.floor((p / mFrac) * curSteps.length)),
      );
      const step = curSteps[idx];
      const finalSpin = modeRef.current === 'assembly' && p >= mFrac;

      rctx.fillStyle = 'rgba(9, 13, 22, 0.84)';
      rctx.fillRect(0, 0, 1280, 56);
      rctx.fillStyle = '#22D3EE';
      rctx.font = 'bold 16px Inter, system-ui, sans-serif';
      rctx.fillText(
        `INSIDEX · ${sequenceRef.current.objectName.toUpperCase()} (${modeRef.current.toUpperCase()})`,
        24,
        34,
      );

      const stepBanner = finalSpin
        ? 'COMPLETE ASSEMBLED MODEL'
        : step
          ? `STEP ${String(step.stepNumber).padStart(2, '0')} / ${String(curSteps.length).padStart(2, '0')} — ${step.actionTitle}`
          : '';
      rctx.fillStyle = '#F8FAFC';
      rctx.font = '600 16px Inter, system-ui, sans-serif';
      const bw = rctx.measureText(stepBanner).width;
      rctx.fillText(stepBanner, 1280 - bw - 24, 34);

      rctx.fillStyle = 'rgba(9, 13, 22, 0.84)';
      rctx.fillRect(0, 656, 1280, 64);
      if (step && !finalSpin) {
        rctx.fillStyle = '#E2E8F0';
        rctx.font = '500 15px Inter, system-ui, sans-serif';
        rctx.fillText(`${step.componentName}: ${step.purpose.slice(0, 95)}`, 24, 692);
      }
      rctx.fillStyle = '#1E293B';
      rctx.fillRect(0, 652, 1280, 4);
      rctx.fillStyle = '#22D3EE';
      rctx.fillRect(0, 652, 1280 * p, 4);

      setRecordingStage(`Recording 3D animation (${Math.round(p * 100)}%)…`);
      await new Promise((r) => window.setTimeout(r, 33));
    }

    recorder.stop();
    const rawBlob = await stoppedPromise;
    stream.getTracks().forEach((t) => t.stop());

    if (cancelRecordRef.current) {
      setIsRecordingVideo(false);
      setRecordingStage('');
      return;
    }

    try {
      let finalBlob = rawBlob;
      let ext = 'mp4';

      if (!nativeMp4Supported) {
        setRecordingStage('Encoding H.264 MP4…');
        try {
          finalBlob = await transcodeWebmToMp4(rawBlob);
          ext = 'mp4';
        } catch {
          finalBlob = rawBlob;
          ext = 'webm';
        }
      }

      const url = URL.createObjectURL(finalBlob);
      const a = document.createElement('a');
      const slug = analysis.objectName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      a.href = url;
      a.download = `${slug || 'object'}-${mode}-animation.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } finally {
      setIsRecordingVideo(false);
      setRecordingStage('');
    }
  };

  const handleSaveLearningProgress = async () => {
    if (savingProgress) return;
    if (!user) {
      await signInWithGoogle();
      return;
    }
    if (!user.emailVerified) {
      setExportError(
        'Verify your email address first (see the banner at the top of the page) to sync learning progress to the cloud.',
      );
      return;
    }
    setSavingProgress(true);
    setProgressSavedToast(null);
    try {
      await saveLearningProgressToFirestore({
        userId: user.uid,
        progressId,
        objectName: analysis.objectName,
        objectCategory: analysis.objectCategory,
        mode,
        currentStepIndex: activeStepIndex,
        completedAssemblySteps,
        completedDisassemblySteps,
        completedAssembly:
          completedAssemblySteps.length >= sequence.assemblySteps.length,
        completedDisassembly:
          completedDisassemblySteps.length >= sequence.disassemblySteps.length,
      });
      setProgressSavedToast('Progress saved to your Firebase profile.');
      window.setTimeout(() => setProgressSavedToast(null), 4000);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Unable to save learning progress.',
      );
    } finally {
      setSavingProgress(false);
    }
  };

  const evidenceBadge = evidenceBadgeInfo(
    currentStep?.evidenceTier || sequence.evidenceTier,
  );
  const safety = analysis.safetyClassification;

  // Derived 10-point copy safely populated even for legacy cached steps
  const stepDetails = useMemo(() => {
    if (!currentStep) return null;
    const targetName = targetComponent?.name || 'primary structure';
    const isAsm = mode === 'assembly';
    return {
      whatIsHappening:
        currentStep.whatIsHappening ||
        (isAsm
          ? `${currentStep.componentName} moves along its assembly path into position and mates conceptually with ${targetName}.`
          : `${currentStep.componentName} detaches conceptually from ${targetName} and moves outward for clear structural inspection.`),
      whyNeeded: currentStep.purpose,
      whereConnects:
        currentStep.connectionLocation ||
        `${currentComponent?.positionLocation || 'Main body interface'} → ${targetName}`,
      howConnectionWorks:
        currentStep.howConnectionWorks || currentStep.connectionDetail,
      componentFunction:
        currentStep.componentFunction ||
        currentComponent?.functionRole ||
        currentStep.workingPrinciple,
      whatHappensAfter:
        currentStep.whatHappensAfter ||
        (isAsm
          ? `Once connected, ${currentStep.componentName} stabilizes this sub-assembly so the next layer can join.`
          : `Separating ${currentStep.componentName} exposes the underlying structure around ${targetName}.`),
      concepts:
        currentStep.engineeringConcepts && currentStep.engineeringConcepts.length > 0
          ? currentStep.engineeringConcepts
          : [
              currentComponent?.visualLayout.materialFinish
                ? `${currentComponent.visualLayout.materialFinish} material properties`
                : 'Material selection',
              'Axial alignment & fit',
              isAsm ? 'Structural load transfer' : 'Modular separation geometry',
            ],
    };
  }, [currentStep, currentComponent, targetComponent, mode]);

  const completedList =
    mode === 'assembly' ? completedAssemblySteps : completedDisassemblySteps;

  const renderExplanationPanel = (compact = false) => {
    if (!currentStep || !stepDetails) {
      return (
        <div className="p-6 text-center text-xs text-slate-400">
          Select an assembly or disassembly step to inspect its engineering explanation.
        </div>
      );
    }

    const thumbUrl = componentThumbs[currentStep.componentId];

    return (
      <div className={`flex flex-col h-full ${compact ? '' : 'bg-[#080B12] border border-slate-800 rounded-xl overflow-hidden'}`}>
        {/* Panel Top Header + Collapsible Step Navigation */}
        <div className="px-4 py-3 bg-[#0A0F1B] border-b border-slate-800 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded bg-cyan-400 text-slate-950 font-mono text-[11px] font-bold shrink-0">
                STEP {String(currentStep.stepNumber).padStart(2, '0')} / {String(totalSteps).padStart(2, '0')}
              </span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded border shrink-0 ${evidenceBadge.classes}`}
              >
                {evidenceBadge.label}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowStepNav((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-slate-200 cursor-pointer"
            >
              <ListOrdered className="w-3.5 h-3.5 text-cyan-400" />
              <span>{showStepNav ? 'Hide Steps' : `All ${totalSteps} Steps`}</span>
              {showStepNav ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* Collapsible Step Jumper */}
          {showStepNav && (
            <div className="max-h-48 overflow-y-auto pr-1 grid grid-cols-1 gap-1.5 pt-1 border-t border-slate-800/80">
              {steps.map((step, idx) => {
                const isActive = idx === activeStepIndex;
                const isDone = completedList.includes(step.stepNumber);
                return (
                  <button
                    key={`${mode}-nav-${step.stepNumber}-${step.componentId}`}
                    type="button"
                    onClick={() => {
                      jumpToStep(idx);
                      if (window.innerWidth < 1024) setShowStepNav(false);
                    }}
                    className={`w-full text-left rounded-lg border px-2.5 py-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-cyan-950/50 border-cyan-500/80 text-white'
                        : 'bg-[#0F1420] border-slate-800 hover:border-slate-700 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">
                        <span className="font-mono text-cyan-400 mr-1.5">
                          {String(step.stepNumber).padStart(2, '0')}.
                        </span>
                        {step.componentName}
                      </span>
                      {isDone && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {step.actionTitle}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Scrollable 10-Point Detailed Engineering Explanation */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* (1) Step Number & Title + (2) Component Name + (3) Highlighted 3D Component Preview */}
          <div className="flex items-center gap-3.5 bg-[#0F1420] border border-slate-800 rounded-xl p-3">
            <div className="w-[104px] h-[72px] sm:w-[116px] sm:h-[78px] rounded-lg border border-cyan-500/50 bg-[#0B111E] overflow-hidden shrink-0 flex items-center justify-center relative">
              {thumbUrl ? (
                <img
                  src={thumbUrl}
                  alt={`3D highlight of ${currentStep.componentName}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div
                  className="w-10 h-10 rounded-md border border-cyan-400/70"
                  style={{
                    backgroundColor: currentComponent?.visualLayout.colorHex || '#38BDF8',
                  }}
                />
              )}
              <span className="absolute bottom-1 left-1 text-[9px] font-mono px-1 rounded bg-slate-950/85 text-cyan-300 border border-cyan-700/50">
                3D PART
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-400">
                {inFinalSpin ? 'Final Showcase' : mode === 'assembly' ? 'Connecting Now' : 'Separating Now'}
              </div>
              <h3 className="text-sm sm:text-base font-bold text-slate-100 leading-snug mt-0.5">
                {currentStep.actionTitle}
              </h3>
              <div className="text-xs text-slate-300 mt-1 flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-white">{currentStep.componentName}</span>
                {currentComponent && (
                  <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                    {currentComponent.visualLayout.materialFinish}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* (4) What is happening & (5) Why needed */}
          <div className="space-y-2.5 text-xs">
            <div className="rounded-lg border border-slate-800/90 bg-[#0F1420]/90 p-3 border-l-2 border-l-cyan-400">
              <div className="text-[10px] font-mono uppercase text-cyan-400 mb-1">
                4. What Is Happening in This Step
              </div>
              <p className="text-slate-100 leading-relaxed">{stepDetails.whatIsHappening}</p>
            </div>

            <div className="rounded-lg border border-slate-800/90 bg-[#0F1420]/90 p-3">
              <div className="text-[10px] font-mono uppercase text-cyan-400 mb-1">
                5. Why This Component Is Needed
              </div>
              <p className="text-slate-200 leading-relaxed">{stepDetails.whyNeeded}</p>
            </div>
          </div>

          {/* (6) Where it connects & (7) How connection works */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-lg border border-slate-800/90 bg-[#0F1420]/90 p-3">
              <div className="text-[10px] font-mono uppercase text-cyan-400 mb-1">
                6. Where It Connects
              </div>
              <p className="text-slate-200 leading-relaxed">{stepDetails.whereConnects}</p>
            </div>

            <div className="rounded-lg border border-slate-800/90 bg-[#0F1420]/90 p-3">
              <div className="text-[10px] font-mono uppercase text-cyan-400 mb-1">
                7. How the Connection Works
              </div>
              <p className="text-slate-200 leading-relaxed">{stepDetails.howConnectionWorks}</p>
            </div>
          </div>

          {/* (8) Function & (9) What happens after */}
          <div className="space-y-2.5 text-xs">
            <div className="rounded-lg border border-slate-800/90 bg-[#0F1420]/90 p-3">
              <div className="text-[10px] font-mono uppercase text-cyan-400 mb-1">
                8. Component Function & Working Principle
              </div>
              <p className="text-slate-200 leading-relaxed">{stepDetails.componentFunction}</p>
              {currentStep.workingPrinciple &&
                currentStep.workingPrinciple !== stepDetails.componentFunction && (
                  <p className="text-slate-300 leading-relaxed mt-1.5 pt-1.5 border-t border-slate-800/70">
                    {currentStep.workingPrinciple}
                  </p>
                )}
            </div>

            <div className="rounded-lg border border-slate-800/90 bg-[#0F1420]/90 p-3">
              <div className="text-[10px] font-mono uppercase text-cyan-400 mb-1">
                9. What Happens After This {mode === 'assembly' ? 'Connection' : 'Separation'}
              </div>
              <p className="text-slate-200 leading-relaxed">{stepDetails.whatHappensAfter}</p>
            </div>
          </div>

          {/* (10) Important Engineering Concepts */}
          <div className="rounded-lg border border-slate-800/90 bg-[#0F1420]/90 p-3 text-xs">
            <div className="text-[10px] font-mono uppercase text-cyan-400 mb-1.5">
              10. Important Engineering Concepts
            </div>
            <ul className="space-y-1">
              {stepDetails.concepts.map((concept, idx) => (
                <li key={idx} className="flex items-start gap-2 text-slate-200">
                  <span className="text-cyan-400 font-bold mt-0.5">•</span>
                  <span>{concept}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Three Explanation Levels: Beginner / Intermediate / Expert */}
          <div className="rounded-xl border border-slate-800 bg-[#0A0F1B] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300">
                Explanation Depth
              </span>
              <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-md p-0.5 text-[11px]">
                {(['all', 'beginner', 'intermediate', 'expert'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setExplanationTab(lvl)}
                    className={`px-2 py-1 rounded capitalize cursor-pointer ${
                      explanationTab === lvl
                        ? 'bg-cyan-400 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {lvl === 'all' ? 'All' : lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              {(explanationTab === 'all' || explanationTab === 'beginner') && (
                <div className="rounded-lg border border-emerald-800/45 bg-emerald-950/20 p-2.5">
                  <div className="text-[10px] font-mono text-emerald-400 uppercase mb-0.5">
                    Beginner · Simple Explanation & Analogy
                  </div>
                  <p className="text-slate-200 leading-relaxed">
                    {currentStep.beginnerExplanation}
                  </p>
                </div>
              )}

              {(explanationTab === 'all' || explanationTab === 'intermediate') && (
                <div className="rounded-lg border border-cyan-800/45 bg-cyan-950/20 p-2.5">
                  <div className="text-[10px] font-mono text-cyan-400 uppercase mb-0.5">
                    Intermediate · Technical Relationships
                  </div>
                  <p className="text-slate-200 leading-relaxed">
                    {currentStep.intermediateExplanation}
                  </p>
                </div>
              )}

              {(explanationTab === 'all' || explanationTab === 'expert') && (
                <div className="rounded-lg border border-amber-800/45 bg-amber-950/20 p-2.5">
                  <div className="text-[10px] font-mono text-amber-400 uppercase mb-0.5">
                    Expert · Engineering Principles & Design
                  </div>
                  <p className="text-slate-200 leading-relaxed">
                    {currentStep.expertExplanation}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Safety & Scope Note */}
          <div className="text-[11px] text-slate-400 bg-[#0F1420]/70 border border-slate-800/70 rounded-lg px-3 py-2">
            <strong className="text-amber-300">Safety & Accuracy Note: </strong>
            {currentStep.safetyNote}
          </div>
        </div>

        {/* Sticky Bottom Synchronized Step Controls inside Right Panel */}
        <div className="px-4 py-2.5 bg-[#0A0F1B] border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={activeStepIndex === 0}
            onClick={() => jumpToStep(activeStepIndex - 1)}
            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-40 cursor-pointer min-h-[36px]"
          >
            <SkipBack className="w-3.5 h-3.5" />
            Previous Step
          </button>
          <span className="text-[11px] font-mono text-slate-400">
            {activeStepIndex + 1} / {totalSteps}
          </span>
          <button
            type="button"
            disabled={activeStepIndex >= totalSteps - 1}
            onClick={() => jumpToStep(activeStepIndex + 1)}
            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 disabled:opacity-40 cursor-pointer min-h-[36px]"
          >
            Next Step
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <section
      id="assembly-section"
      aria-label="Interactive 3D Assembly and Disassembly Learning Studio"
      className="bg-[#0F1420] border border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4"
    >
      {/* Header & Mode Switch */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-800/80">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-400 font-medium">
            <span>03. SIDE-BY-SIDE 3D ASSEMBLY & DISASSEMBLY STUDIO</span>
            {isLoadingSequence && (
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-300">
                <Loader2 className="w-3 h-3 animate-spin" />
                Generating {analysis.objectName} explanations…
              </span>
            )}
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-100 mt-1">
            {mode === 'assembly'
              ? `Interactive Assembly Guide — ${analysis.objectName}`
              : `Interactive Disassembly Guide — ${analysis.objectName}`}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">{sequence.evidenceSummary}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-[#080B12] border border-slate-800 rounded-lg p-1">
            <button
              type="button"
              onClick={() => handleModeSwitch('assembly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer min-h-[34px] ${
                mode === 'assembly'
                  ? 'bg-cyan-400 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Assembly Mode
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('disassembly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer min-h-[34px] ${
                mode === 'disassembly'
                  ? 'bg-cyan-400 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Disassembly Mode
            </button>
          </div>

          <button
            type="button"
            disabled={savingProgress}
            onClick={() => void handleSaveLearningProgress()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-800/60 transition-colors cursor-pointer whitespace-nowrap min-h-[36px]"
          >
            {progressSavedToast ? (
              <BookmarkCheck className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <BookmarkPlus className="w-3.5 h-3.5" />
            )}
            {savingProgress
              ? 'Saving…'
              : user
                ? 'Save Progress'
                : 'Sign In to Save'}
          </button>
        </div>
      </div>

      {/* Safety & Progress Banners */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        <div
          className={`rounded-lg border px-3.5 py-2 text-xs flex items-start gap-2 ${
            safety.level === 'hazardous'
              ? 'border-rose-700/60 bg-rose-950/35 text-rose-200'
              : safety.level === 'caution'
                ? 'border-amber-700/50 bg-amber-950/30 text-amber-200'
                : 'border-slate-800 bg-[#080B12]/70 text-slate-300'
          }`}
        >
          {safety.level === 'safe' ? (
            <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          )}
          <div>
            <span className="font-semibold">
              Safety Guardrail ({safety.level.toUpperCase()}):{' '}
            </span>
            <span>{sequence.safetyGuardrailNote}</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#080B12]/70 px-3.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2 text-slate-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Progress: Assembly{' '}
              <strong className="text-slate-100">
                {completedAssemblySteps.length}/{sequence.assemblySteps.length}
              </strong>{' '}
              · Disassembly{' '}
              <strong className="text-slate-100">
                {completedDisassemblySteps.length}/{sequence.disassemblySteps.length}
              </strong>
            </span>
          </div>
          {progressSavedToast && (
            <span className="text-emerald-400 font-medium">{progressSavedToast}</span>
          )}
        </div>
      </div>

      {(sequenceError || exportError) && (
        <div className="rounded-lg border border-amber-700/50 bg-amber-950/30 px-3.5 py-2 text-xs text-amber-200">
          {exportError || sequenceError}
        </div>
      )}

      {/* SIDE-BY-SIDE TWO-COLUMN LAYOUT (Desktop) / STACKED VIDEO → EXPLANATION (Mobile) */}
      <div
        ref={stageWrapRef}
        className={
          isFullscreen
            ? 'fixed inset-0 z-50 w-screen h-screen bg-[#080B12] flex flex-col lg:flex-row'
            : 'grid grid-cols-1 lg:grid-cols-12 gap-4 items-start'
        }
      >
        {/* LEFT COLUMN — INTERACTIVE 3D ASSEMBLY / DISASSEMBLY VIDEO PLAYER */}
        <div
          className={
            isFullscreen
              ? 'flex-1 min-w-0 flex flex-col h-full bg-[#090D16]'
              : 'lg:col-span-7 lg:sticky lg:top-[70px] rounded-xl border border-slate-800 bg-[#090D16] overflow-hidden'
          }
        >
          {/* Player Top Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#080B12] border-b border-slate-800">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded bg-cyan-400 text-slate-950 font-mono text-[11px] font-bold shrink-0">
                {inFinalSpin
                  ? 'COMPLETE'
                  : `STEP ${String(activeStepIndex + 1).padStart(2, '0')} / ${String(totalSteps).padStart(2, '0')}`}
              </span>
              <span className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
                {inFinalSpin
                  ? `Complete ${analysis.objectName} — Rotating 3D Showcase`
                  : currentStep?.actionTitle || 'Ready'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleResetCamera}
                title="Reset 360° camera view"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-300 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span className="hidden sm:inline">Reset View</span>
              </button>
              {isFullscreen && (
                <button
                  type="button"
                  onClick={() => setShowFsDrawer((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-cyan-300 cursor-pointer"
                >
                  {showFsDrawer ? (
                    <PanelRightClose className="w-3.5 h-3.5" />
                  ) : (
                    <PanelRightOpen className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {showFsDrawer ? 'Hide Guide' : 'Show Guide'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* 3D WebGL Canvas Stage */}
          <div
            className={`relative w-full ${
              isFullscreen ? 'flex-1 min-h-[260px]' : 'h-[340px] sm:h-[430px] lg:h-[470px]'
            }`}
          >
            <div ref={mountRef} className="w-full h-full" />

            {/* Subtle interaction cue */}
            <div className="absolute top-2.5 left-2.5 pointer-events-none inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950/75 border border-slate-800 text-[10px] text-slate-400">
              <Compass className="w-3 h-3 text-cyan-400" />
              Drag to orbit 360° · Scroll/pinch to zoom · Right-drag to pan
            </div>

            {/* Interactive Clickable Projected 3D Component Labels */}
            {showLabels && (
              <div className="absolute inset-0 pointer-events-none overflow-hidden">
                {projectedLabels.map((lbl) => (
                  <button
                    key={lbl.id}
                    type="button"
                    onClick={() => handleLabelClick(lbl.id)}
                    style={{
                      left: `${lbl.xPercent}%`,
                      top: `${lbl.yPercent}%`,
                      transform: 'translate(-50%, -125%)',
                    }}
                    className={`pointer-events-auto absolute px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-medium border whitespace-nowrap transition-colors cursor-pointer ${
                      lbl.isActive
                        ? 'bg-cyan-400 text-slate-950 border-white font-bold shadow-[0_0_12px_rgba(34,211,238,0.75)] z-10'
                        : lbl.isBase
                          ? 'bg-slate-900/90 text-emerald-300 border-emerald-500/60 hover:border-emerald-400'
                          : 'bg-slate-950/85 text-slate-200 border-slate-700/80 hover:border-cyan-400'
                    }`}
                  >
                    {lbl.isActive && (
                      <span className="mr-1 uppercase text-[9px]">
                        {mode === 'assembly' ? 'CONNECTING ·' : 'SEPARATING ·'}
                      </span>
                    )}
                    {lbl.isBase && !lbl.isActive && (
                      <span className="mr-1 uppercase text-[9px] text-emerald-400">BASE ·</span>
                    )}
                    {lbl.name}
                  </button>
                ))}
              </div>
            )}

            {/* Recording Progress Overlay */}
            {isRecordingVideo && (
              <div className="absolute bottom-3 left-3 right-3 sm:left-auto sm:w-80 bg-slate-950/95 border border-cyan-500/60 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-slate-100 shadow-xl">
                <div className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  <span>{recordingStage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    cancelRecordRef.current = true;
                  }}
                  className="text-rose-300 hover:text-rose-200 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          {/* Video Player Controls + Numbered Step Timeline */}
          <div className="bg-[#080B12] border-t border-slate-800 p-3 space-y-2.5">
            {/* Continuous Scrubber */}
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono text-slate-400 w-9 text-right shrink-0">
                {Math.round(timelineProgress * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={1000}
                value={Math.round(timelineProgress * 1000)}
                aria-label="Animation timeline scrubber"
                onChange={(e) => {
                  setIsPlaying(false);
                  const next = Number(e.target.value) / 1000;
                  timelineRef.current = next;
                  setTimelineProgress(next);
                }}
                className="flex-1 accent-cyan-400 cursor-pointer h-1.5"
              />
              <span className="text-[11px] font-mono text-slate-400 shrink-0">
                {mode === 'assembly' ? 'Assembled' : 'Exploded'}
              </span>
            </div>

            {/* Numbered Step Timeline Track */}
            <div
              role="group"
              aria-label="Numbered animation steps timeline"
              className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
            >
              {steps.map((step, idx) => {
                const isActive = idx === activeStepIndex;
                const isDone = completedList.includes(step.stepNumber);
                return (
                  <button
                    key={`${mode}-tl-${step.stepNumber}`}
                    type="button"
                    title={`Step ${step.stepNumber}: ${step.componentName}`}
                    onClick={() => jumpToStep(idx)}
                    className={`min-w-[34px] h-7 px-1.5 rounded-md font-mono text-[11px] font-bold border transition-colors shrink-0 cursor-pointer flex items-center justify-center ${
                      isActive
                        ? 'bg-cyan-400 text-slate-950 border-white shadow-[0_0_8px_rgba(34,211,238,0.5)]'
                        : isDone
                          ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60 hover:border-emerald-400'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-600'
                    }`}
                  >
                    {String(step.stepNumber).padStart(2, '0')}
                  </button>
                );
              })}
            </div>

            {/* Transport Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={activeStepIndex === 0}
                  onClick={() => jumpToStep(activeStepIndex - 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded-md cursor-pointer min-h-[36px]"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Prev</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (timelineProgress >= 0.999) {
                      handleReplay();
                    } else {
                      setIsPlaying((p) => !p);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md cursor-pointer min-h-[36px]"
                >
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  {isPlaying ? 'Pause' : timelineProgress >= 0.999 ? 'Replay' : 'Play'}
                </button>

                <button
                  type="button"
                  disabled={activeStepIndex >= totalSteps - 1}
                  onClick={() => jumpToStep(activeStepIndex + 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded-md cursor-pointer min-h-[36px]"
                >
                  <span className="hidden sm:inline">Next</span>
                  <SkipForward className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleReplay}
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md cursor-pointer min-h-[36px]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Replay</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {/* Playback Speed */}
                <div className="inline-flex items-center bg-slate-900 border border-slate-800 rounded-md p-0.5">
                  {([0.5, 1, 1.5, 2] as const).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setPlaybackSpeed(spd)}
                      className={`px-2 py-1 text-[11px] font-mono rounded cursor-pointer min-h-[30px] ${
                        playbackSpeed === spd
                          ? 'bg-cyan-400 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowLabels((s) => !s)}
                  className={`inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-md border cursor-pointer min-h-[36px] ${
                    showLabels
                      ? 'bg-cyan-950/60 text-cyan-300 border-cyan-600/60'
                      : 'bg-slate-900 text-slate-300 border-slate-700'
                  }`}
                >
                  <Tag className="w-3.5 h-3.5" />
                  <span>{showLabels ? 'Labels' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  disabled={isRecordingVideo}
                  onClick={() => void handleExportMp4()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-md bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-800/60 cursor-pointer disabled:opacity-50 min-h-[36px]"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {isRecordingVideo ? 'Exporting…' : 'Export MP4'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleFullscreen()}
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer min-h-[36px]"
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN — SYNCHRONIZED 10-POINT STEP-BY-STEP EXPLANATION */}
        {isFullscreen ? (
          showFsDrawer && (
            <aside className="w-full lg:w-[440px] h-[42vh] lg:h-full border-t lg:border-t-0 lg:border-l border-slate-800 bg-[#080B12] flex flex-col shrink-0">
              {renderExplanationPanel(true)}
            </aside>
          )
        ) : (
          <aside className="lg:col-span-5 lg:h-[670px] flex flex-col min-w-0">
            {renderExplanationPanel(false)}
          </aside>
        )}
      </div>
    </section>
  );
};
