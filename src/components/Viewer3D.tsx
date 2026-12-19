import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Layers,
  Link2,
  RotateCcw,
  Tag,
  X,
} from 'lucide-react';
import type {
  DiscoveredComponent,
  ExplanationLevel,
  ObjectAnalysisResult,
} from '../types/insidex';

export type ViewLayerMode = 'full' | 'cutaway' | 'internal';
export type LabelVisibilityMode = 'all' | 'none' | 'selected' | 'internal' | 'external';

interface Viewer3DProps {
  analysis: ObjectAnalysisResult;
  selectedComponentId: string | null;
  onSelectComponent: (componentId: string) => void;
  explodeFactor: number;
  onExplodeChange: (value: number) => void;
  hiddenComponentIds: Set<string>;
  viewLayerMode: ViewLayerMode;
  onViewLayerModeChange: (mode: ViewLayerMode) => void;
  activeStepComponentId?: string | null;
}

// Reusable module-scoped math temporaries (zero GC in render loop)
const _targetPos = new THREE.Vector3();
const _baseVec = new THREE.Vector3();
const _explodeVec = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _centerWorld = new THREE.Vector3();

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

function createProceduralPcbTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0D4A3E';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#1E8E72';
  ctx.lineWidth = 2;
  for (let i = 16; i < 256; i += 24) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
  }
  ctx.fillStyle = '#D4AF37';
  for (let y = 24; y < 256; y += 48) {
    for (let x = 24; x < 256; x += 48) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildGeometryForComponent(comp: DiscoveredComponent): THREE.BufferGeometry {
  const [w, h, d] = comp.visualLayout.dimensions3d;
  const shape = comp.visualLayout.shape3d;

  switch (shape) {
    case 'cylinder':
      return new THREE.CylinderGeometry(
        Math.max(0.08, w * 0.5),
        Math.max(0.08, w * 0.5),
        Math.max(0.08, h),
        28,
      );
    case 'sphere':
      return new THREE.SphereGeometry(Math.max(0.1, Math.min(w, h, d) * 0.55), 24, 20);
    case 'capsule':
      return new THREE.CapsuleGeometry(
        Math.max(0.07, Math.min(w, d) * 0.42),
        Math.max(0.1, h * 0.65),
        6,
        16,
      );
    case 'torus':
      return new THREE.TorusGeometry(
        Math.max(0.18, w * 0.45),
        Math.max(0.04, Math.min(h, d) * 0.16),
        14,
        36,
      );
    case 'prism':
      return new THREE.CylinderGeometry(
        Math.max(0.08, w * 0.5),
        Math.max(0.08, w * 0.5),
        Math.max(0.08, h),
        6,
      );
    case 'box':
    default: {
      const bw = Math.max(0.12, w);
      const bh = Math.max(0.08, h);
      const bd = Math.max(0.12, d);
      const r = Math.min(bw, bd) * 0.12;
      const hw = bw / 2 - r;
      const hd = bd / 2 - r;
      const s = new THREE.Shape();
      s.moveTo(-hw, -hd - r);
      s.lineTo(hw, -hd - r);
      s.quadraticCurveTo(hw + r, -hd - r, hw + r, -hd);
      s.lineTo(hw + r, hd);
      s.quadraticCurveTo(hw + r, hd + r, hw, hd + r);
      s.lineTo(-hw, hd + r);
      s.quadraticCurveTo(-hw - r, hd + r, -hw - r, hd);
      s.lineTo(-hw - r, -hd);
      s.quadraticCurveTo(-hw - r, -hd - r, -hw, -hd - r);

      const extrude = new THREE.ExtrudeGeometry(s, {
        depth: bh,
        bevelEnabled: true,
        bevelThickness: Math.min(0.03, bh * 0.15),
        bevelSize: Math.min(0.03, r * 0.6),
        bevelSegments: 2,
        curveSegments: 8,
      });
      extrude.center();
      extrude.rotateX(Math.PI / 2);
      return extrude;
    }
  }
}

function buildMaterialForComponent(
  comp: DiscoveredComponent,
  pcbTexture: THREE.Texture,
  isSoftwareGl: boolean,
): THREE.MeshPhysicalMaterial {
  const color = new THREE.Color(comp.visualLayout.colorHex || '#64748B');
  const finish = comp.visualLayout.materialFinish;

  switch (finish) {
    case 'metal':
      return new THREE.MeshPhysicalMaterial({
        color,
        metalness: 0.88,
        roughness: 0.24,
        clearcoat: 0.2,
      });
    case 'glass':
      return new THREE.MeshPhysicalMaterial({
        color,
        metalness: 0.05,
        roughness: 0.08,
        transmission: isSoftwareGl ? 0 : 0.72,
        transparent: true,
        opacity: isSoftwareGl ? 0.45 : 0.88,
        ior: 1.52,
        thickness: 0.4,
        clearcoat: 1.0,
      });
    case 'rubber':
      return new THREE.MeshPhysicalMaterial({
        color,
        metalness: 0.02,
        roughness: 0.86,
      });
    case 'pcb':
      return new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: pcbTexture,
        metalness: 0.25,
        roughness: 0.42,
      });
    case 'ceramic':
      return new THREE.MeshPhysicalMaterial({
        color,
        metalness: 0.05,
        roughness: 0.2,
        clearcoat: 0.7,
      });
    case 'plastic':
    default:
      return new THREE.MeshPhysicalMaterial({
        color,
        metalness: 0.08,
        roughness: 0.48,
        clearcoat: 0.15,
      });
  }
}

export const Viewer3D: React.FC<Viewer3DProps> = ({
  analysis,
  selectedComponentId,
  onSelectComponent,
  explodeFactor,
  onExplodeChange,
  hiddenComponentIds,
  viewLayerMode,
  onViewLayerModeChange,
  activeStepComponentId,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [contextLost, setContextLost] = useState(false);
  const [hudCollapsed, setHudCollapsed] = useState(false);

  // Responsive viewport tracking (mobile uses Selected-only by default to prevent label crowding)
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  const [labelMode, setLabelMode] = useState<LabelVisibilityMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 'selected' : 'all',
  );
  const [showDetailSheet, setShowDetailSheet] = useState<boolean>(true);
  const [detailLevel, setDetailLevel] = useState<ExplanationLevel>('beginner');
  const prevSelectedPropRef = useRef<string | null>(selectedComponentId);

  useEffect(() => {
    if (selectedComponentId && selectedComponentId !== prevSelectedPropRef.current) {
      setShowDetailSheet(true);
    }
    prevSelectedPropRef.current = selectedComponentId;
  }, [selectedComponentId]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Direct DOM refs for 60fps zero-re-render 3D label & SVG leader line projection
  const labelContainerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const leaderGlowRefs = useRef<Record<string, SVGPolylineElement | null>>({});
  const leaderLineRefs = useRef<Record<string, SVGPolylineElement | null>>({});
  const leaderDotRefs = useRef<Record<string, SVGCircleElement | null>>({});

  // Refs for latest React props inside WebGL scene without tearing down renderer
  const explodeTargetRef = useRef(explodeFactor);
  const selectedIdRef = useRef(selectedComponentId);
  const activeStepIdRef = useRef(activeStepComponentId);
  const hiddenIdsRef = useRef(hiddenComponentIds);
  const viewModeRef = useRef(viewLayerMode);
  const labelModeRef = useRef(labelMode);
  const hudCollapsedRef = useRef(hudCollapsed);
  const isMobileRef = useRef(isMobileViewport);
  const onSelectRef = useRef(onSelectComponent);

  explodeTargetRef.current = explodeFactor;
  selectedIdRef.current = selectedComponentId;
  activeStepIdRef.current = activeStepComponentId;
  hiddenIdsRef.current = hiddenComponentIds;
  viewModeRef.current = viewLayerMode;
  labelModeRef.current = labelMode;
  hudCollapsedRef.current = hudCollapsed;
  isMobileRef.current = isMobileViewport;
  onSelectRef.current = onSelectComponent;

  const sceneApiRef = useRef<{
    requestRender: () => void;
    resetCamera: () => void;
    syncVisualStates: () => void;
  } | null>(null);

  // Build & manage Three.js scene when analysis object changes
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 520;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextLost(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#080B12');
    scene.fog = new THREE.FogExp2('#080B12', 0.045);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    const defaultCameraPos = new THREE.Vector3(4.2, 3.0, 4.6);
    camera.position.copy(defaultCameraPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.8;
    controls.maxDistance = 14;
    controls.enablePan = true;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    // 3-point lighting rig
    const hemiLight = new THREE.HemisphereLight('#B8D4FF', '#1E293B', 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF5E6', 1.8);
    keyLight.position.set(5, 8, 5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -4;
      keyLight.shadow.camera.right = 4;
      keyLight.shadow.camera.top = 4;
      keyLight.shadow.camera.bottom = -4;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38BDF8', 0.85);
    rimLight.position.set(-5, 3, -5);
    scene.add(rimLight);

    // Subtle ground grid + contact shadow plane
    const grid = new THREE.GridHelper(10, 20, 0x1e293b, 0x0f172a);
    grid.position.y = -1.6;
    scene.add(grid);

    const shadowTex = createContactShadowTexture();
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.7,
    });
    const shadowPlaneGeo = new THREE.PlaneGeometry(5.5, 5.5);
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.58;
    scene.add(shadowPlane);

    // Build procedural component assembly group
    const pcbTex = createProceduralPcbTexture(renderer.capabilities.getMaxAnisotropy());
    const assemblyGroup = new THREE.Group();
    scene.add(assemblyGroup);

    interface MeshEntry {
      comp: DiscoveredComponent;
      mesh: THREE.Mesh;
      edgeLines: THREE.LineSegments;
      material: THREE.MeshPhysicalMaterial;
      edgeMat: THREE.LineBasicMaterial;
      basePos: THREE.Vector3;
      explodeVec: THREE.Vector3;
      origOpacity: number;
      origTransparent: boolean;
    }

    const entries: MeshEntry[] = [];
    const clickableMeshes: THREE.Mesh[] = [];

    for (const comp of analysis.components) {
      const geo = buildGeometryForComponent(comp);
      const mat = buildMaterialForComponent(comp, pcbTex, isSoftwareGl);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !isSoftwareGl;
      mesh.receiveShadow = !isSoftwareGl;

      const [px, py, pz] = comp.visualLayout.position3d;
      const [ex, ey, ez] = comp.visualLayout.explodeVector;
      mesh.position.set(px, py, pz);
      mesh.userData.componentId = comp.id;
      mesh.layers.enable(1);

      const edgesGeo = new THREE.EdgesGeometry(geo, 22);
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x06b6d4,
        transparent: true,
        opacity: 0.25,
      });
      const edgeLines = new THREE.LineSegments(edgesGeo, edgeMat);
      mesh.add(edgeLines);

      assemblyGroup.add(mesh);
      clickableMeshes.push(mesh);

      entries.push({
        comp,
        mesh,
        edgeLines,
        material: mat,
        edgeMat,
        basePos: new THREE.Vector3(px, py, pz),
        explodeVec: new THREE.Vector3(ex, ey, ez),
        origOpacity: mat.opacity,
        origTransparent: mat.transparent,
      });
    }

    // Center & auto-fit assembly inside view
    const bbox = new THREE.Box3().setFromObject(assemblyGroup);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    bbox.getCenter(center);
    bbox.getSize(size);
    assemblyGroup.position.sub(center);

    const maxExtent = Math.max(size.x, size.y, size.z, 1.4);
    defaultCameraPos.set(maxExtent * 1.65, maxExtent * 1.15, maxExtent * 1.85);
    camera.position.copy(defaultCameraPos);
    controls.target.set(0, 0, 0);
    controls.update();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Reusable projection state array (avoids per-frame array allocations where possible)
    interface ProjectedLabelItem {
      id: string;
      ax: number;
      ay: number;
      lx: number;
      ly: number;
      halfW: number;
      isSelected: boolean;
    }

    const updateLabelOverlay = () => {
      const vw = container.clientWidth || 800;
      const vh = container.clientHeight || 520;
      const mode = labelModeRef.current;
      const selId = selectedIdRef.current;
      const stepId = activeStepIdRef.current;
      const mobile = isMobileRef.current;

      // Project origin of assembly for outward radial placement
      _centerWorld.set(0, 0, 0).project(camera);
      const centerX = (_centerWorld.x * 0.5 + 0.5) * vw;
      const centerY = (-_centerWorld.y * 0.5 + 0.5) * vh;

      const visibleItems: ProjectedLabelItem[] = [];
      const activeIds = new Set<string>();

      const totalCount = entries.length;
      for (let idx = 0; idx < totalCount; idx++) {
        const entry = entries[idx];
        const compId = entry.comp.id;

        if (!entry.mesh.visible || mode === 'none') continue;
        if (mode === 'selected' && compId !== selId) continue;
        if (mode === 'internal' && entry.comp.visualLayout.isExternal) continue;
        if (mode === 'external' && !entry.comp.visualLayout.isExternal) continue;

        entry.mesh.getWorldPosition(_projVec);
        _projVec.project(camera);

        // Hide if behind camera or clipped outside view frustum
        if (_projVec.z > 1 || _projVec.z < -1) continue;

        const ax = (_projVec.x * 0.5 + 0.5) * vw;
        const ay = (-_projVec.y * 0.5 + 0.5) * vh;
        if (ax < -30 || ax > vw + 30 || ay < -30 || ay > vh + 30) continue;

        // Place badge radially outward around the 3D object
        let dx = ax - centerX;
        let dy = ay - centerY;
        const dist = Math.hypot(dx, dy);
        if (dist < 10) {
          const fallbackAngle = (idx / Math.max(1, totalCount)) * Math.PI * 2 - Math.PI / 2;
          dx = Math.cos(fallbackAngle);
          dy = Math.sin(fallbackAngle);
        } else {
          dx /= dist;
          dy /= dist;
        }

        const labelTextLen = Math.min(28, entry.comp.name.length);
        const halfW = mobile
          ? Math.min(82, Math.max(46, labelTextLen * 3.4 + 18))
          : Math.min(108, Math.max(52, labelTextLen * 3.8 + 20));

        const radialDist = mobile
          ? Math.min(vw, vh) * 0.14 + 28
          : Math.min(vw, vh) * 0.2 + 44;

        const topSafe = 66;
        const bottomSafe = hudCollapsedRef.current ? vh - 52 : vh - 104;

        const lx = Math.max(
          halfW + 12,
          Math.min(vw - halfW - 12, ax + dx * radialDist),
        );
        const ly = Math.max(
          topSafe,
          Math.min(bottomSafe, ay + dy * radialDist * 0.78),
        );

        activeIds.add(compId);
        visibleItems.push({
          id: compId,
          ax,
          ay,
          lx,
          ly,
          halfW,
          isSelected: compId === selId,
        });
      }

      // Deterministic collision relaxation pass to prevent label overlap
      if (visibleItems.length > 1) {
        visibleItems.sort((a, b) => a.ly - b.ly);
        const topSafe = 66;
        const bottomSafe = hudCollapsedRef.current ? vh - 52 : vh - 104;
        const minGapY = 30;

        for (let pass = 0; pass < 7; pass++) {
          for (let i = 0; i < visibleItems.length; i++) {
            for (let j = i + 1; j < visibleItems.length; j++) {
              const a = visibleItems[i];
              const b = visibleItems[j];
              const reqX = a.halfW + b.halfW + 10;
              const overlapX = reqX - Math.abs(a.lx - b.lx);
              const overlapY = minGapY - Math.abs(a.ly - b.ly);

              if (overlapX > 0 && overlapY > 0) {
                if (overlapY <= overlapX * 0.85) {
                  const push = overlapY * 0.55;
                  if (a.ly <= b.ly) {
                    a.ly = Math.max(topSafe, a.ly - push);
                    b.ly = Math.min(bottomSafe, b.ly + push);
                  } else {
                    a.ly = Math.min(bottomSafe, a.ly + push);
                    b.ly = Math.max(topSafe, b.ly - push);
                  }
                } else {
                  const pushX = overlapX * 0.52;
                  if (a.lx <= b.lx) {
                    a.lx = Math.max(a.halfW + 12, a.lx - pushX);
                    b.lx = Math.min(vw - b.halfW - 12, b.lx + pushX);
                  } else {
                    a.lx = Math.min(vw - a.halfW - 12, a.lx + pushX);
                    b.lx = Math.max(b.halfW + 12, b.lx - pushX);
                  }
                }
              }
            }
          }
        }
      }

      // Apply DOM positions + SVG technical leader lines
      const byId = new Map<string, ProjectedLabelItem>();
      for (const item of visibleItems) {
        byId.set(item.id, item);
      }

      for (const entry of entries) {
        const compId = entry.comp.id;
        const labelEl = labelContainerRefs.current[compId];
        const glowEl = leaderGlowRefs.current[compId];
        const lineEl = leaderLineRefs.current[compId];
        const dotEl = leaderDotRefs.current[compId];
        const item = byId.get(compId);

        if (!item) {
          if (labelEl) {
            labelEl.style.opacity = '0';
            labelEl.style.pointerEvents = 'none';
          }
          if (glowEl) glowEl.setAttribute('opacity', '0');
          if (lineEl) lineEl.setAttribute('opacity', '0');
          if (dotEl) dotEl.setAttribute('opacity', '0');
          continue;
        }

        const isHighlighted = item.isSelected || compId === stepId;
        if (labelEl) {
          labelEl.style.transform = `translate3d(${item.lx.toFixed(1)}px, ${item.ly.toFixed(1)}px, 0) translate(-50%, -50%)`;
          labelEl.style.opacity = '1';
          labelEl.style.pointerEvents = 'auto';
          labelEl.style.zIndex = item.isSelected ? '25' : compId === stepId ? '22' : '15';
        }

        // Connect leader line cleanly from 3D mesh anchor to left or right edge of label badge
        const onRightSide = item.lx >= item.ax;
        const edgeX = onRightSide
          ? Math.max(item.ax + 6, item.lx - item.halfW)
          : Math.min(item.ax - 6, item.lx + item.halfW);
        const elbowX = onRightSide ? edgeX - 10 : edgeX + 10;
        const pts = `${item.ax.toFixed(1)},${item.ay.toFixed(1)} ${elbowX.toFixed(1)},${item.ly.toFixed(1)} ${edgeX.toFixed(1)},${item.ly.toFixed(1)}`;

        const strokeHex =
          compId === stepId && !item.isSelected ? '#F59E0B' : item.isSelected ? '#67E8F9' : '#22D3EE';

        if (glowEl) {
          glowEl.setAttribute('points', pts);
          glowEl.setAttribute('stroke', strokeHex);
          glowEl.setAttribute('opacity', isHighlighted ? '0.55' : '0.26');
        }
        if (lineEl) {
          lineEl.setAttribute('points', pts);
          lineEl.setAttribute('stroke', strokeHex);
          lineEl.setAttribute('stroke-width', isHighlighted ? '1.75' : '1.15');
          lineEl.setAttribute('opacity', isHighlighted ? '0.98' : '0.78');
        }
        if (dotEl) {
          dotEl.setAttribute('cx', item.ax.toFixed(1));
          dotEl.setAttribute('cy', item.ay.toFixed(1));
          dotEl.setAttribute('fill', strokeHex);
          dotEl.setAttribute('r', isHighlighted ? '4' : '3');
          dotEl.setAttribute('opacity', '1');
        }
      }
    };

    // Transition state for smooth damped explode & camera reset
    let currentExplode = explodeTargetRef.current;
    let resettingCamera = false;
    let lastTickTime = performance.now();
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const syncVisualStates = () => {
      const selId = selectedIdRef.current;
      const stepId = activeStepIdRef.current;
      const hidden = hiddenIdsRef.current;
      const mode = viewModeRef.current;

      for (const entry of entries) {
        const isHiddenByUser = hidden.has(entry.comp.id);
        const isExternal = entry.comp.visualLayout.isExternal;
        const hiddenByLayer = mode === 'internal' && isExternal;
        entry.mesh.visible = !isHiddenByUser && !hiddenByLayer;

        const isSelected = entry.comp.id === selId;
        const isStepActive = entry.comp.id === stepId;

        if (mode === 'cutaway' && isExternal && !isSelected) {
          entry.material.transparent = true;
          entry.material.opacity = 0.2;
          entry.material.depthWrite = false;
        } else {
          entry.material.transparent = entry.origTransparent;
          entry.material.opacity = entry.origOpacity;
          entry.material.depthWrite = !entry.origTransparent || entry.origOpacity >= 0.99;
        }

        if (isSelected) {
          entry.material.emissive.setHex(0x0891b2);
          entry.material.emissiveIntensity = 0.95;
          entry.edgeMat.color.setHex(0x67e8f9);
          entry.edgeMat.opacity = 1;
        } else if (isStepActive) {
          entry.material.emissive.setHex(0x78350f);
          entry.material.emissiveIntensity = 0.65;
          entry.edgeMat.color.setHex(0xf59e0b);
          entry.edgeMat.opacity = 0.85;
        } else {
          entry.material.emissive.setHex(0x000000);
          entry.material.emissiveIntensity = 0;
          entry.edgeMat.color.setHex(0x38bdf8);
          entry.edgeMat.opacity = 0.22;
        }
      }
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const delta = Math.min(0.05, Math.max(0.001, (now - lastTickTime) / 1000));
        lastTickTime = now;

        const targetExp = explodeTargetRef.current;
        if (Math.abs(currentExplode - targetExp) > 0.002) {
          currentExplode = THREE.MathUtils.damp(currentExplode, targetExp, 8, delta);
          renderDirty = true;
        } else {
          currentExplode = targetExp;
        }

        for (const entry of entries) {
          _baseVec.copy(entry.basePos);
          _explodeVec.copy(entry.explodeVec).multiplyScalar(currentExplode * 1.45);
          _targetPos.copy(_baseVec).add(_explodeVec);
          entry.mesh.position.copy(_targetPos);
        }

        if (resettingCamera) {
          camera.position.lerp(defaultCameraPos, 1 - Math.exp(-8 * delta));
          controls.target.lerp(_baseVec.set(0, 0, 0), 1 - Math.exp(-8 * delta));
          if (camera.position.distanceTo(defaultCameraPos) < 0.03) {
            camera.position.copy(defaultCameraPos);
            controls.target.set(0, 0, 0);
            resettingCamera = false;
          } else {
            renderDirty = true;
          }
        }

        const didControlsMove = controls.update();
        if (didControlsMove && controls.enableDamping) {
          renderDirty = true;
        }

        renderer.render(scene, camera);
        updateLabelOverlay();

        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const resetCamera = () => {
      resettingCamera = true;
      requestRender();
    };

    sceneApiRef.current = {
      requestRender,
      resetCamera,
      syncVisualStates,
    };

    syncVisualStates();
    requestRender();

    const onControlsStart = () => {
      resettingCamera = false;
    };
    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };
    let lastHoverCheck = 0;

    const updatePointerNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = Date.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      updatePointerNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(
        clickableMeshes.filter((m) => m.visible),
        false,
      );
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      if (dist > 6) return;
      updatePointerNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(
        clickableMeshes.filter((m) => m.visible),
        false,
      );
      if (hits.length > 0) {
        const compId = hits[0].object.userData.componentId as string | undefined;
        if (compId) {
          setShowDetailSheet(true);
          onSelectRef.current(compId);
        }
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 520;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      for (const entry of entries) {
        entry.mesh.geometry.dispose();
        entry.material.dispose();
        entry.edgeLines.geometry.dispose();
        entry.edgeMat.dispose();
      }
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      shadowTex.dispose();
      pcbTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      sceneApiRef.current = null;
    };
  }, [analysis]);

  // Sync reactive props & label mode without recreating the WebGLRenderer
  useEffect(() => {
    const api = sceneApiRef.current;
    if (!api) return;
    api.syncVisualStates();
    api.requestRender();
  }, [
    selectedComponentId,
    activeStepComponentId,
    hiddenComponentIds,
    viewLayerMode,
    explodeFactor,
    labelMode,
    hudCollapsed,
    isMobileViewport,
  ]);

  const selectedComponent = useMemo(() => {
    if (!selectedComponentId) return null;
    return analysis.components.find((c) => c.id === selectedComponentId) || null;
  }, [analysis.components, selectedComponentId]);

  const handleResetLabels = () => {
    const defaultMode: LabelVisibilityMode = isMobileViewport ? 'selected' : 'all';
    setLabelMode(defaultMode);
    sceneApiRef.current?.requestRender();
  };

  return (
    <div className="w-full bg-[#080B12] rounded-xl border border-slate-800 overflow-hidden">
      {/* Top Bar: Object Spec + Label Visibility Controls (keeps 3D canvas unobstructed) */}
      <div className="bg-[#0F1420] border-b border-slate-800/90 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-xs font-medium text-cyan-400 truncate">
            Conceptual 3D Model · {analysis.objectName}
          </div>
          <div className="text-[11px] text-slate-400">
            Drag to orbit · Scroll/pinch to zoom · Click a part or cyan label to inspect
          </div>
        </div>

        {/* 3D Label Visibility Controls */}
        <div
          role="group"
          aria-label="3D Component Label Controls"
          className="flex flex-wrap items-center gap-1 bg-[#080B12] border border-slate-800 rounded-lg p-1"
        >
          <span className="inline-flex items-center gap-1 px-2 text-[11px] font-medium text-slate-400">
            <Tag className="w-3 h-3 text-cyan-400" />
            Labels:
          </span>
          {(
            [
              { id: 'all', label: 'Show All' },
              { id: 'none', label: 'Hide All' },
              { id: 'selected', label: 'Selected' },
              { id: 'internal', label: 'Internal' },
              { id: 'external', label: 'External' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setLabelMode(opt.id)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                labelMode === opt.id
                  ? 'bg-cyan-400 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              {opt.id === 'none' && <EyeOff className="w-3 h-3" />}
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            onClick={handleResetLabels}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-cyan-300 hover:text-cyan-200 hover:bg-slate-800/70 rounded transition-colors whitespace-nowrap cursor-pointer border-l border-slate-800 ml-0.5 pl-2"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Labels
          </button>
        </div>
      </div>

      {/* 3D Canvas + Projected Leader Lines & Interactive Cyan Labels */}
      <div className="relative w-full h-[440px] sm:h-[520px] bg-[#080B12] overflow-hidden">
        {/* Isolated WebGL mount container */}
        <div ref={mountRef} className="w-full h-full" />

        {/* Glowing Cyan Technical Leader Lines Overlay (SVG) */}
        <svg
          aria-hidden="true"
          className="absolute inset-0 w-full h-full pointer-events-none z-10"
        >
          {analysis.components.map((comp) => (
            <g key={`leader-${comp.id}`}>
              <polyline
                ref={(el) => {
                  leaderGlowRefs.current[comp.id] = el;
                }}
                fill="none"
                stroke="#22D3EE"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0"
              />
              <polyline
                ref={(el) => {
                  leaderLineRefs.current[comp.id] = el;
                }}
                fill="none"
                stroke="#22D3EE"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0"
              />
              <circle
                ref={(el) => {
                  leaderDotRefs.current[comp.id] = el;
                }}
                r="3"
                fill="#22D3EE"
                opacity="0"
              />
            </g>
          ))}
        </svg>

        {/* Interactive Projected HTML Labels Overlay (zero backdrop-blur over WebGL) */}
        <div className="absolute inset-0 pointer-events-none z-[15] overflow-hidden">
          {analysis.components.map((comp, idx) => {
            const isSelected = comp.id === selectedComponentId;
            const isStepActive = comp.id === activeStepComponentId;
            return (
              <div
                key={`label-wrap-${comp.id}`}
                ref={(el) => {
                  labelContainerRefs.current[comp.id] = el;
                }}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  opacity: 0,
                  pointerEvents: 'none',
                  transition: 'opacity 180ms ease-out',
                  willChange: 'transform, opacity',
                }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowDetailSheet(true);
                    onSelectComponent(comp.id);
                  }}
                  style={{
                    backgroundColor: isSelected
                      ? 'rgba(8, 51, 68, 0.94)'
                      : 'rgba(10, 15, 28, 0.9)',
                    boxShadow: isSelected
                      ? '0 0 18px rgba(34, 211, 238, 0.5), inset 0 0 8px rgba(34, 211, 238, 0.2)'
                      : isStepActive
                        ? '0 0 14px rgba(245, 158, 11, 0.42)'
                        : '0 0 10px rgba(34, 211, 238, 0.2)',
                  }}
                  className={`group flex items-center gap-1.5 rounded-md border px-2 py-1 text-left transition-all duration-150 cursor-pointer max-w-[185px] sm:max-w-[215px] ${
                    isSelected
                      ? 'border-cyan-300 text-cyan-100 scale-[1.03]'
                      : isStepActive
                        ? 'border-amber-400 text-amber-100'
                        : 'border-cyan-500/45 text-cyan-200 hover:border-cyan-300 hover:text-white'
                  }`}
                >
                  <span className="text-[10px] font-mono tabular-nums text-cyan-400 shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="text-[11px] sm:text-xs font-medium leading-tight truncate">
                    {comp.name}
                  </span>
                </button>
              </div>
            );
          })}
        </div>

        {/* WebGL Context Lost Fallback */}
        {contextLost && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#080B12]/95 p-6 text-center">
            <AlertTriangle className="w-8 h-8 text-amber-400 mb-2" />
            <p className="text-sm font-semibold text-slate-100">
              3D WebGL context unavailable
            </p>
            <p className="text-xs text-slate-400 mt-1 max-w-sm">
              Switch to the 2D Schematic view to continue inspecting all discovered components.
            </p>
          </div>
        )}

        {/* Unified Collapsible Bottom Control Dock (solid surface, zero backdrop-blur) */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(740px,94%)] flex flex-col items-center">
          <button
            type="button"
            onClick={() => setHudCollapsed((c) => !c)}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-slate-300 bg-[#0F1420] hover:bg-slate-800 border border-b-0 border-slate-800 rounded-t-lg transition-colors cursor-pointer"
          >
            {hudCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                Show 3D Controls
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                Hide Controls
              </>
            )}
          </button>

          {!hudCollapsed && (
            <div className="w-full bg-[#0F1420] border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
              {/* Explode Slider */}
              <div className="flex items-center gap-2.5 flex-1 min-w-[180px]">
                <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
                <label htmlFor="explode-3d" className="text-xs font-medium text-slate-300 whitespace-nowrap">
                  Explode
                </label>
                <input
                  id="explode-3d"
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={explodeFactor}
                  onChange={(e) => onExplodeChange(Number(e.target.value))}
                  className="flex-1 accent-cyan-400 cursor-pointer"
                />
                <span className="text-xs font-mono tabular-nums text-cyan-400 w-9 text-right">
                  {Math.round(explodeFactor * 100)}%
                </span>
              </div>

              {/* Layer Mode Segmented Control */}
              <div className="flex items-center gap-1 bg-[#080B12] border border-slate-800 rounded-lg p-0.5">
                {(['full', 'cutaway', 'internal'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onViewLayerModeChange(mode)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      viewLayerMode === mode
                        ? 'bg-cyan-400 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    {mode === 'full' ? 'Full' : mode === 'cutaway' ? 'Cutaway' : 'Internal'}
                  </button>
                ))}
              </div>

              {/* Reset Camera */}
              <button
                type="button"
                onClick={() => sceneApiRef.current?.resetCamera()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset View
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Selected Component Bottom Information Panel (responsive desktop & mobile tap details without occluding 3D model) */}
      {selectedComponent && showDetailSheet && (
        <div
          aria-label="Selected 3D Component Information"
          className="bg-[#0F1420] border-t border-slate-800 p-3.5 sm:p-4 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-cyan-400">
                <span>Selected Component</span>
                <span aria-hidden="true">·</span>
                <span>{selectedComponent.visualLayout.isExternal ? 'External' : 'Internal'}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedComponent.positionLocation}</span>
              </div>
              <h3 className="text-base font-semibold text-slate-100 mt-0.5">
                {selectedComponent.name}
              </h3>
            </div>

            <div className="flex items-center gap-2">
              {/* Beginner / Intermediate / Expert Level Switcher */}
              <div className="flex items-center gap-0.5 bg-[#080B12] border border-slate-800 rounded-lg p-0.5">
                {(['beginner', 'intermediate', 'expert'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setDetailLevel(lvl)}
                    className={`px-2 py-1 text-[11px] font-medium rounded capitalize transition-colors cursor-pointer ${
                      detailLevel === lvl
                        ? 'bg-cyan-400 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowDetailSheet(false)}
                aria-label="Close component quick info"
                className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="bg-[#080B12]/70 border border-slate-800/80 rounded-lg p-2.5">
              <div className="text-slate-400 font-medium mb-1">Purpose & Role</div>
              <p className="text-slate-200 leading-relaxed">
                {selectedComponent.functionRole || selectedComponent.description}
              </p>
            </div>

            <div className="bg-[#080B12]/70 border border-slate-800/80 rounded-lg p-2.5">
              <div className="text-slate-400 font-medium mb-1">How It Works</div>
              <p className="text-slate-200 leading-relaxed">
                {selectedComponent.workingPrinciple || selectedComponent.description}
              </p>
            </div>

            <div className="bg-[#080B12]/70 border border-slate-800/80 rounded-lg p-2.5 space-y-2">
              <div>
                <div className="text-slate-400 font-medium mb-0.5">Materials</div>
                <p className="text-slate-200">
                  {selectedComponent.materials.length > 0
                    ? selectedComponent.materials.join(', ')
                    : 'Material requires physical inspection'}
                </p>
              </div>
              {selectedComponent.connections.length > 0 && (
                <div>
                  <div className="flex items-center gap-1 text-slate-400 font-medium mb-1">
                    <Link2 className="w-3 h-3 text-cyan-400" />
                    Connections
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {selectedComponent.connections.map((conn, i) => {
                      const target = analysis.components.find(
                        (c) =>
                          c.id !== selectedComponent.id &&
                          (c.id.toLowerCase() === conn.toLowerCase() ||
                            c.name.toLowerCase().includes(conn.toLowerCase()) ||
                            conn.toLowerCase().includes(c.name.toLowerCase())),
                      );
                      return target ? (
                        <button
                          key={`${conn}-${i}`}
                          type="button"
                          onClick={() => onSelectComponent(target.id)}
                          className="text-[11px] font-medium text-cyan-300 bg-cyan-950/40 hover:bg-cyan-900/50 border border-cyan-800/50 rounded px-2 py-0.5 transition-colors cursor-pointer"
                        >
                          {target.name}
                        </button>
                      ) : (
                        <span
                          key={`${conn}-${i}`}
                          className="text-[11px] text-slate-300 border border-slate-800 rounded px-2 py-0.5"
                        >
                          {conn}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="bg-[#080B12]/70 border border-slate-800/80 rounded-lg p-2.5 text-xs">
            <div className="text-cyan-400 font-medium capitalize mb-1">
              {detailLevel} System Context · {analysis.objectName}
            </div>
            <p className="text-slate-300 leading-relaxed">
              {analysis.explanations[detailLevel]}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
