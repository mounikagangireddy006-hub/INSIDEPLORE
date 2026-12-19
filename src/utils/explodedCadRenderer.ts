import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  ExplodedBackgroundConfig,
  ExplodedViewBlueprint,
  ExplodedViewPart,
  MaterialFinish,
  ProjectedExplodedPart,
  RenderedExplodedView,
} from '../types/insidex';

export const PREVIEW_WIDTH = 1600;
export const PREVIEW_HEIGHT = 900;
export const UHD_WIDTH = 3840;
export const UHD_HEIGHT = 2160;

const _tmpVec = new THREE.Vector3();
const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();

export function resolveBackgroundHex(config?: ExplodedBackgroundConfig): {
  hex: string;
  isDark: boolean;
} {
  let hex = '#F2F4F8';
  switch (config?.preset) {
    case 'pure_white':
      hex = '#FFFFFF';
      break;
    case 'engineering_slate':
      hex = '#E2E8F0';
      break;
    case 'dark_cad':
      hex = '#0F172A';
      break;
    case 'custom': {
      const candidate = config.customHex?.trim() || '';
      hex = /^#[0-9a-fA-F]{6}$/.test(candidate) ? candidate : '#F2F4F8';
      break;
    }
    case 'studio_grey':
    default:
      hex = '#F2F4F8';
      break;
  }

  const c = new THREE.Color(hex);
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return { hex, isDark: lum < 0.36 };
}

function detectWebGLCapabilities(): {
  isSoftwareGl: boolean;
  maxRenderbuffer: number;
  isMobileViewport: boolean;
} {
  const isMobileViewport =
    typeof window !== 'undefined' &&
    (window.innerWidth < 768 || window.matchMedia?.('(pointer: coarse)')?.matches);

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      return { isSoftwareGl: true, maxRenderbuffer: 0, isMobileViewport };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    const maxRenderbuffer = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 2048);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return {
      isSoftwareGl: /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu),
      maxRenderbuffer,
      isMobileViewport,
    };
  } catch {
    return { isSoftwareGl: true, maxRenderbuffer: 0, isMobileViewport };
  }
}

function createStudioBackdropTexture(bgHex: string, isDark: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const base = new THREE.Color(bgHex);
  const centerColor = isDark
    ? base.clone().offsetHSL(0, 0, 0.07).getStyle()
    : base.clone().lerp(new THREE.Color('#FFFFFF'), 0.6).getStyle();
  const edgeColor = isDark
    ? base.clone().offsetHSL(0, 0, -0.04).getStyle()
    : base.clone().lerp(new THREE.Color('#CBD5E1'), 0.22).getStyle();

  const grad = ctx.createRadialGradient(256, 230, 40, 256, 256, 360);
  grad.addColorStop(0, centerColor);
  grad.addColorStop(1, edgeColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBrushedMetalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y++) {
    const v = 112 + ((y * 37) % 34);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 512, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createMicroGrainTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(256, 256);
  // Deterministic fine stipple pattern (no random flicker across re-renders)
  for (let i = 0; i < imgData.data.length; i += 4) {
    const idx = i >> 2;
    const hash = ((idx * 1103515245 + 12345) >>> 16) & 0xff;
    const v = 116 + (hash % 28);
    imgData.data[i] = v;
    imgData.data[i + 1] = v;
    imgData.data[i + 2] = v;
    imgData.data[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

function createStudioPcbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0B4639';
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle copper ground-plane pours
  ctx.fillStyle = '#0E5847';
  ctx.fillRect(48, 48, 420, 420);
  ctx.fillRect(540, 520, 430, 440);

  // Fine copper signal traces
  ctx.strokeStyle = '#1E8E6E';
  ctx.lineWidth = 3;
  for (let i = 36; i < 1000; i += 32) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(1024, i);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 1024);
    ctx.stroke();
  }

  // Differential high-speed bus traces
  ctx.strokeStyle = '#3CC79C';
  ctx.lineWidth = 4;
  for (let i = 80; i < 940; i += 96) {
    ctx.beginPath();
    ctx.moveTo(i, 64);
    ctx.lineTo(i + 48, 112);
    ctx.lineTo(i + 48, 900);
    ctx.lineTo(i + 96, 948);
    ctx.stroke();
  }

  // Silkscreen outlines
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.45)';
  ctx.lineWidth = 2;
  for (let y = 96; y < 900; y += 192) {
    for (let x = 96; x < 900; x += 192) {
      ctx.strokeRect(x - 24, y - 16, 48, 32);
    }
  }

  // Gold ENIG solder pads & vias
  ctx.fillStyle = '#E5BE53';
  for (let y = 64; y < 980; y += 64) {
    for (let x = 64; x < 980; x += 64) {
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#072C24';
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#E5BE53';
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

interface TexturePack {
  pcb: THREE.CanvasTexture;
  brushedMetal: THREE.CanvasTexture;
  microGrain: THREE.CanvasTexture;
}

function createMaterialForPart(
  part: ExplodedViewPart,
  textures: TexturePack,
): THREE.MeshPhysicalMaterial {
  const baseColor = new THREE.Color(part.colorHex || '#64748B');
  const finish: MaterialFinish = part.materialFinish;

  switch (finish) {
    case 'metal':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        metalness: 0.9,
        roughness: 0.24,
        roughnessMap: textures.brushedMetal,
        bumpMap: textures.brushedMetal,
        bumpScale: 0.004,
        clearcoat: 0.16,
        clearcoatRoughness: 0.22,
      });
    case 'glass':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor.clone().lerp(new THREE.Color('#E0F2FE'), 0.42),
        metalness: 0.02,
        roughness: 0.05,
        transmission: 0.72,
        transparent: true,
        opacity: 0.88,
        ior: 1.54,
        thickness: 0.35,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
      });
    case 'pcb':
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#FFFFFF'),
        map: textures.pcb,
        metalness: 0.14,
        roughness: 0.36,
        clearcoat: 0.28,
        clearcoatRoughness: 0.25,
      });
    case 'rubber':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        metalness: 0.02,
        roughness: 0.88,
        bumpMap: textures.microGrain,
        bumpScale: 0.008,
      });
    case 'ceramic':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        metalness: 0.04,
        roughness: 0.18,
        clearcoat: 0.75,
        clearcoatRoughness: 0.1,
      });
    case 'plastic':
    default:
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        metalness: 0.06,
        roughness: 0.42,
        bumpMap: textures.microGrain,
        bumpScale: 0.003,
        clearcoat: 0.24,
        clearcoatRoughness: 0.32,
      });
  }
}

function createRoundedExtrudeBox(
  w: number,
  h: number,
  d: number,
  radiusRatio = 0.12,
): THREE.BufferGeometry {
  const safeW = Math.max(0.14, w);
  const safeH = Math.max(0.08, h);
  const safeD = Math.max(0.14, d);
  const r = Math.min(safeW, safeD) * radiusRatio;
  const hw = safeW / 2 - r;
  const hd = safeD / 2 - r;

  const shape = new THREE.Shape();
  shape.moveTo(-hw, -safeD / 2);
  shape.lineTo(hw, -safeD / 2);
  shape.quadraticCurveTo(safeW / 2, -safeD / 2, safeW / 2, -hd);
  shape.lineTo(safeW / 2, hd);
  shape.quadraticCurveTo(safeW / 2, safeD / 2, hw, safeD / 2);
  shape.lineTo(-hw, safeD / 2);
  shape.quadraticCurveTo(-safeW / 2, safeD / 2, -safeW / 2, hd);
  shape.lineTo(-safeW / 2, -hd);
  shape.quadraticCurveTo(-safeW / 2, -safeD / 2, -hw, -safeD / 2);

  const bevel = Math.min(safeH * 0.16, r * 0.75, 0.032);
  const extrudeDepth = Math.max(0.035, safeH - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 20,
  });
  geo.rotateX(Math.PI / 2);
  geo.center();
  return geo;
}

function createGearGeometry(radius: number, height: number, teeth = 20): THREE.BufferGeometry {
  const outerR = Math.max(0.18, radius);
  const innerR = outerR * 0.83;
  const holeR = outerR * 0.32;
  const shape = new THREE.Shape();

  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.2;
    const a2 = a0 + step * 0.52;
    const a3 = a0 + step * 0.72;
    const p0x = Math.cos(a0) * innerR;
    const p0y = Math.sin(a0) * innerR;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);
    shape.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, holeR, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  // Lightening cutouts around hub
  for (let k = 0; k < 5; k++) {
    const ang = (k / 5) * Math.PI * 2;
    const pocket = new THREE.Path();
    pocket.absarc(
      Math.cos(ang) * outerR * 0.57,
      Math.sin(ang) * outerR * 0.57,
      outerR * 0.1,
      0,
      Math.PI * 2,
      true,
    );
    shape.holes.push(pocket);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.06, height),
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 3,
    curveSegments: 18,
  });
  geo.rotateX(Math.PI / 2);
  geo.center();
  return geo;
}

function addCrispCadEdges(
  mesh: THREE.Mesh,
  colorHex: string,
  opacity = 0.16,
) {
  const c = new THREE.Color(colorHex || '#64748B');
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const edgeColor = lum < 0.24 ? 0x94a3b8 : 0x1e293b;
  const edges = new THREE.EdgesGeometry(mesh.geometry, 32);
  const lineMat = new THREE.LineBasicMaterial({
    color: edgeColor,
    transparent: true,
    opacity,
  });
  const line = new THREE.LineSegments(edges, lineMat);
  mesh.add(line);
}

function resolvePartOverlaps(parts: ExplodedViewPart[]): THREE.Vector3[] {
  const positions = parts.map(
    (p) =>
      new THREE.Vector3(
        p.explodePosition3d[0],
        p.explodePosition3d[1],
        p.explodePosition3d[2],
      ),
  );

  // Iterative collision clearance so every part has crisp visual breathing space
  for (let iter = 0; iter < 12; iter++) {
    for (let i = 0; i < parts.length; i++) {
      for (let j = i + 1; j < parts.length; j++) {
        const radA = Math.max(...parts[i].dimensions3d) * 0.56 + 0.18;
        const radB = Math.max(...parts[j].dimensions3d) * 0.56 + 0.18;
        const minGap = radA + radB;
        const delta = positions[j].clone().sub(positions[i]);
        const dist = delta.length();
        if (dist < minGap) {
          const dir =
            dist > 0.001
              ? delta.normalize()
              : new THREE.Vector3(0.4, 1, 0.25).normalize();
          const push = (minGap - dist) * 0.55;
          positions[i].addScaledVector(dir, -push);
          positions[j].addScaledVector(dir, push);
        }
      }
    }
  }
  return positions;
}

function buildCompositePartGroup(
  part: ExplodedViewPart,
  position: THREE.Vector3,
  textures: TexturePack,
): THREE.Group {
  const group = new THREE.Group();
  const [w, h, d] = part.dimensions3d;
  const primaryMat = createMaterialForPart(part, textures);
  const darkMetalMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#1E293B'),
    metalness: 0.84,
    roughness: 0.3,
    roughnessMap: textures.brushedMetal,
    clearcoat: 0.15,
  });
  const silverMetalMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#CBD5E1'),
    metalness: 0.94,
    roughness: 0.18,
    roughnessMap: textures.brushedMetal,
  });
  const copperMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#C87533'),
    metalness: 0.92,
    roughness: 0.22,
  });
  const goldMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#D4AF37'),
    metalness: 0.92,
    roughness: 0.2,
  });

  switch (part.partDetail) {
    case 'fastener_screws': {
      const count = Math.max(2, Math.min(8, part.fastenerCount || 4));
      const span = Math.max(0.55, Math.min(1.5, Math.max(w, d)));
      const headRadius = 0.058;
      const headHeight = 0.038;
      const shaftRadius = 0.025;
      const shaftHeight = 0.16;

      const headGeo = new THREE.CylinderGeometry(headRadius, headRadius * 0.92, headHeight, 28);
      const slotGeo = new THREE.BoxGeometry(headRadius * 1.25, 0.014, 0.016);
      const shaftGeo = new THREE.CylinderGeometry(shaftRadius, shaftRadius * 0.82, shaftHeight, 20);
      const washerGeo = new THREE.TorusGeometry(headRadius * 1.08, 0.011, 12, 28);
      washerGeo.rotateX(Math.PI / 2);
      const threadGeo = new THREE.TorusGeometry(shaftRadius * 1.04, 0.0045, 8, 20);
      threadGeo.rotateX(Math.PI / 2);

      for (let i = 0; i < count; i++) {
        const sub = new THREE.Group();
        const t = count === 1 ? 0 : i / (count - 1) - 0.5;
        const angle = (i / count) * Math.PI * 2;
        if (count <= 4) {
          sub.position.set(t * span, 0, (i % 2 === 0 ? 1 : -1) * 0.09);
        } else {
          sub.position.set(Math.cos(angle) * span * 0.44, 0, Math.sin(angle) * span * 0.44);
        }

        const head = new THREE.Mesh(headGeo, primaryMat);
        head.position.y = shaftHeight * 0.5 + headHeight * 0.5;
        head.castShadow = true;
        head.receiveShadow = true;
        addCrispCadEdges(head, part.colorHex, 0.2);

        const slot = new THREE.Mesh(slotGeo, darkMetalMat);
        slot.position.y = head.position.y + headHeight * 0.5;

        const washer = new THREE.Mesh(washerGeo, silverMetalMat);
        washer.position.y = shaftHeight * 0.48;

        const shaft = new THREE.Mesh(shaftGeo, silverMetalMat);
        shaft.castShadow = true;
        shaft.receiveShadow = true;

        sub.add(head, slot, washer, shaft);
        // Helical-style machined thread rings
        for (let r = -2; r <= 1; r++) {
          const ring = new THREE.Mesh(threadGeo, darkMetalMat);
          ring.position.y = r * 0.024 - 0.015;
          sub.add(ring);
        }
        group.add(sub);
      }
      break;
    }

    case 'gear_ring': {
      const r = Math.max(0.24, Math.max(w, d) * 0.48);
      const gearGeo = createGearGeometry(r, Math.max(0.08, h * 0.72), 20);
      const gearMesh = new THREE.Mesh(gearGeo, primaryMat);
      gearMesh.castShadow = true;
      gearMesh.receiveShadow = true;
      addCrispCadEdges(gearMesh, part.colorHex, 0.22);

      const hubGeo = new THREE.CylinderGeometry(r * 0.42, r * 0.42, Math.max(0.12, h), 36);
      const hubMesh = new THREE.Mesh(hubGeo, silverMetalMat);
      hubMesh.castShadow = true;
      addCrispCadEdges(hubMesh, '#CBD5E1', 0.2);

      const bushingGeo = new THREE.TorusGeometry(r * 0.24, 0.024, 14, 32);
      bushingGeo.rotateX(Math.PI / 2);
      const bushing = new THREE.Mesh(bushingGeo, copperMat);
      bushing.position.y = Math.max(0.12, h) * 0.46;

      group.add(gearMesh, hubMesh, bushing);
      break;
    }

    case 'finned_heatsink': {
      const baseH = Math.max(0.06, h * 0.24);
      const baseGeo = createRoundedExtrudeBox(w, baseH, d, 0.08);
      const baseMesh = new THREE.Mesh(baseGeo, copperMat);
      baseMesh.position.y = -h * 0.36;
      baseMesh.castShadow = true;
      baseMesh.receiveShadow = true;
      addCrispCadEdges(baseMesh, '#C87533', 0.2);
      group.add(baseMesh);

      // Dual copper heatpipes
      const pipeGeo = new THREE.CylinderGeometry(0.026, 0.026, w * 0.96, 18);
      pipeGeo.rotateZ(Math.PI / 2);
      for (const zOff of [-d * 0.22, d * 0.22]) {
        const pipe = new THREE.Mesh(pipeGeo, copperMat);
        pipe.position.set(0, -h * 0.2, zOff);
        pipe.castShadow = true;
        group.add(pipe);
      }

      const finCount = Math.max(6, Math.min(13, Math.round(w * 8)));
      const finThickness = Math.max(0.018, (w * 0.5) / finCount);
      const finGeo = new THREE.BoxGeometry(finThickness, Math.max(0.14, h * 0.74), d * 0.92);
      for (let i = 0; i < finCount; i++) {
        const x = -w * 0.43 + (i / Math.max(1, finCount - 1)) * (w * 0.86);
        const fin = new THREE.Mesh(finGeo, primaryMat);
        fin.position.set(x, h * 0.06, 0);
        fin.castShadow = true;
        fin.receiveShadow = true;
        addCrispCadEdges(fin, part.colorHex, 0.16);
        group.add(fin);
      }
      break;
    }

    case 'pcb_board': {
      const boardH = Math.max(0.045, Math.min(0.1, h));
      const boardGeo = createRoundedExtrudeBox(w, boardH, d, 0.07);
      const boardMesh = new THREE.Mesh(boardGeo, primaryMat);
      boardMesh.castShadow = true;
      boardMesh.receiveShadow = true;
      addCrispCadEdges(boardMesh, '#0B4639', 0.22);
      group.add(boardMesh);

      // Main SoC IC package + metallic IHS cap
      const chipGeo = new THREE.BoxGeometry(w * 0.28, boardH * 0.75, d * 0.28);
      const chip = new THREE.Mesh(chipGeo, darkMetalMat);
      chip.position.set(-w * 0.1, boardH * 0.85, 0);
      chip.castShadow = true;
      addCrispCadEdges(chip, '#1E293B', 0.25);

      const ihsGeo = new THREE.BoxGeometry(w * 0.22, boardH * 0.3, d * 0.22);
      const ihs = new THREE.Mesh(ihsGeo, silverMetalMat);
      ihs.position.set(-w * 0.1, boardH * 1.25, 0);
      group.add(chip, ihs);

      // Secondary IC + SMD capacitors + Gold I/O pin header
      const ic2Geo = new THREE.BoxGeometry(w * 0.16, boardH * 0.65, d * 0.18);
      const ic2 = new THREE.Mesh(ic2Geo, darkMetalMat);
      ic2.position.set(w * 0.22, boardH * 0.75, d * 0.15);
      group.add(ic2);

      const capGeo = new THREE.CylinderGeometry(0.025, 0.025, boardH * 0.9, 16);
      for (const xOff of [-w * 0.32, -w * 0.24]) {
        const cap = new THREE.Mesh(capGeo, silverMetalMat);
        cap.position.set(xOff, boardH * 0.9, -d * 0.24);
        group.add(cap);
      }

      const headerGeo = new THREE.BoxGeometry(w * 0.3, boardH * 0.85, d * 0.1);
      const header = new THREE.Mesh(headerGeo, goldMat);
      header.position.set(w * 0.16, boardH * 0.85, -d * 0.33);
      group.add(header);
      break;
    }

    case 'optical_lens': {
      const radius = Math.max(0.2, Math.max(w, d) * 0.48);
      const barrelH = Math.max(0.18, h * 0.85);
      const barrelGeo = new THREE.CylinderGeometry(radius, radius * 0.94, barrelH, 56, 1, true);
      const barrelMat = darkMetalMat.clone();
      barrelMat.side = THREE.DoubleSide;
      const barrel = new THREE.Mesh(barrelGeo, barrelMat);
      barrel.castShadow = true;
      addCrispCadEdges(barrel, '#1E293B', 0.18);

      const ringGeo = new THREE.TorusGeometry(radius * 1.015, 0.024, 16, 48);
      ringGeo.rotateX(Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, silverMetalMat);
      ring.position.y = barrelH * 0.22;

      const knurlRingGeo = new THREE.TorusGeometry(radius * 1.01, 0.018, 12, 48);
      knurlRingGeo.rotateX(Math.PI / 2);
      const knurlRing = new THREE.Mesh(knurlRingGeo, copperMat);
      knurlRing.position.y = -barrelH * 0.14;

      const glassMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#BAE6FD'),
        metalness: 0.02,
        roughness: 0.04,
        transmission: 0.8,
        transparent: true,
        opacity: 0.86,
        ior: 1.56,
        clearcoat: 1,
      });
      const glassGeo = new THREE.CylinderGeometry(radius * 0.87, radius * 0.87, barrelH * 0.22, 48);
      const glass = new THREE.Mesh(glassGeo, glassMat);
      glass.position.y = barrelH * 0.26;

      group.add(barrel, ring, knurlRing, glass);
      break;
    }

    case 'battery_pack': {
      const bodyGeo = createRoundedExtrudeBox(w, h, d, 0.1);
      const body = new THREE.Mesh(bodyGeo, primaryMat);
      body.castShadow = true;
      body.receiveShadow = true;
      addCrispCadEdges(body, part.colorHex, 0.18);

      // BMS protection board strip + nickel terminal tabs
      const bmsGeo = new THREE.BoxGeometry(w * 0.82, h * 0.36, d * 0.12);
      const bms = new THREE.Mesh(bmsGeo, darkMetalMat);
      bms.position.set(0, 0, -d * 0.48);

      const tabGeo = new THREE.BoxGeometry(w * 0.14, h * 0.24, d * 0.14);
      const tab1 = new THREE.Mesh(tabGeo, goldMat);
      tab1.position.set(w * 0.22, h * 0.22, -d * 0.54);
      const tab2 = new THREE.Mesh(tabGeo, silverMetalMat);
      tab2.position.set(-w * 0.22, h * 0.22, -d * 0.54);

      group.add(body, bms, tab1, tab2);
      break;
    }

    case 'wire_harness': {
      const span = Math.max(0.58, Math.max(w, d));
      for (const zOff of [-0.03, 0.03]) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-span * 0.48, -h * 0.08, zOff),
          new THREE.Vector3(-span * 0.18, h * 0.34, d * 0.16 + zOff),
          new THREE.Vector3(span * 0.18, -h * 0.24, -d * 0.16 + zOff),
          new THREE.Vector3(span * 0.48, h * 0.08, zOff),
        ]);
        const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.022, 16, false);
        const cable = new THREE.Mesh(tubeGeo, zOff < 0 ? primaryMat : darkMetalMat);
        cable.castShadow = true;
        group.add(cable);
      }

      const plugGeo = new THREE.BoxGeometry(0.13, 0.09, 0.12);
      const plugA = new THREE.Mesh(plugGeo, silverMetalMat);
      plugA.position.set(-span * 0.48, -h * 0.08, 0);
      addCrispCadEdges(plugA, '#CBD5E1', 0.24);

      const plugB = new THREE.Mesh(plugGeo, goldMat);
      plugB.position.set(span * 0.48, h * 0.08, 0);
      addCrispCadEdges(plugB, '#D4AF37', 0.24);

      group.add(plugA, plugB);
      break;
    }

    case 'cylindrical_shaft': {
      const r = Math.max(0.085, Math.min(w, d) * 0.32);
      const len = Math.max(0.55, Math.max(w, h));
      const shaftGeo = new THREE.CylinderGeometry(r, r, len, 40);
      const shaft = new THREE.Mesh(shaftGeo, primaryMat);
      shaft.rotation.z = Math.PI / 2;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      addCrispCadEdges(shaft, part.colorHex, 0.18);

      const collarGeo = new THREE.CylinderGeometry(r * 1.5, r * 1.5, len * 0.15, 36);
      const collar1 = new THREE.Mesh(collarGeo, darkMetalMat);
      collar1.rotation.z = Math.PI / 2;
      collar1.position.x = -len * 0.28;
      addCrispCadEdges(collar1, '#1E293B', 0.22);

      const collar2 = new THREE.Mesh(collarGeo, silverMetalMat);
      collar2.rotation.z = Math.PI / 2;
      collar2.position.x = len * 0.28;
      addCrispCadEdges(collar2, '#CBD5E1', 0.22);

      // Bearing ring accent
      const raceGeo = new THREE.TorusGeometry(r * 1.32, 0.016, 12, 32);
      raceGeo.rotateY(Math.PI / 2);
      const race = new THREE.Mesh(raceGeo, copperMat);
      race.position.x = -len * 0.28;

      group.add(shaft, collar1, collar2, race);
      break;
    }

    case 'frame_bracket': {
      const baseGeo = createRoundedExtrudeBox(w, Math.max(0.07, h * 0.24), d, 0.08);
      const base = new THREE.Mesh(baseGeo, primaryMat);
      base.position.y = -h * 0.28;
      base.castShadow = true;
      base.receiveShadow = true;
      addCrispCadEdges(base, part.colorHex, 0.2);

      const wallGeo = createRoundedExtrudeBox(w, h * 0.78, Math.max(0.07, d * 0.24), 0.06);
      const wall = new THREE.Mesh(wallGeo, primaryMat);
      wall.position.set(0, h * 0.08, -d * 0.36);
      wall.castShadow = true;
      addCrispCadEdges(wall, part.colorHex, 0.2);

      const bossGeo = new THREE.CylinderGeometry(0.058, 0.058, Math.max(0.09, h * 0.34), 24);
      const bossL = new THREE.Mesh(bossGeo, silverMetalMat);
      bossL.position.set(-w * 0.34, -h * 0.22, d * 0.24);
      const bossR = new THREE.Mesh(bossGeo, silverMetalMat);
      bossR.position.set(w * 0.34, -h * 0.22, d * 0.24);

      group.add(base, wall, bossL, bossR);
      break;
    }

    case 'beveled_housing':
    default: {
      if (part.shape3d === 'cylinder' || part.shape3d === 'torus') {
        const r = Math.max(0.18, Math.max(w, d) * 0.48);
        const meshGeo =
          part.shape3d === 'torus'
            ? new THREE.TorusGeometry(r * 0.85, Math.max(0.055, r * 0.2), 24, 56)
            : new THREE.CylinderGeometry(r, r * 0.96, Math.max(0.1, h), 48);
        const mesh = new THREE.Mesh(meshGeo, primaryMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        addCrispCadEdges(mesh, part.colorHex, 0.18);
        group.add(mesh);
      } else if (part.shape3d === 'sphere') {
        const meshGeo = new THREE.SphereGeometry(Math.max(0.18, Math.min(w, h, d) * 0.5), 40, 32);
        const mesh = new THREE.Mesh(meshGeo, primaryMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      } else {
        const housingGeo = createRoundedExtrudeBox(w, h, d, 0.11);
        const housing = new THREE.Mesh(housingGeo, primaryMat);
        housing.castShadow = true;
        housing.receiveShadow = true;
        addCrispCadEdges(housing, part.colorHex, 0.18);

        // Recessed perimeter seam bezel & corner brass mounting inserts
        const trimGeo = createRoundedExtrudeBox(
          w * 0.88,
          Math.max(0.025, h * 0.12),
          d * 0.88,
          0.09,
        );
        const trim = new THREE.Mesh(trimGeo, silverMetalMat);
        trim.position.y = h * 0.46;

        const insertGeo = new THREE.CylinderGeometry(0.032, 0.032, h * 0.14, 16);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const ins = new THREE.Mesh(insertGeo, copperMat);
            ins.position.set(sx * w * 0.38, h * 0.46, sz * d * 0.36);
            group.add(ins);
          }
        }
        group.add(housing, trim);
      }
      break;
    }
  }

  group.position.copy(position);
  group.rotation.set(
    part.rotation3d[0],
    part.rotation3d[1],
    part.rotation3d[2],
  );
  return group;
}

function disposeSceneResources(root: THREE.Object3D) {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
      if (obj.geometry && !seenGeos.has(obj.geometry)) {
        seenGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && !seenMats.has(m)) {
          seenMats.add(m);
          m.dispose();
        }
      }
    }
  });
}

function computeLabelAnchors(
  rawProjected: Array<{ part: ExplodedViewPart; anchorX: number; anchorY: number }>,
): ProjectedExplodedPart[] {
  const placed = rawProjected.map((item) => {
    const dx = item.anchorX - 50;
    const dy = item.anchorY - 50;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;

    const pushX = ux * 17 + (item.anchorX >= 50 ? 6.5 : -6.5);
    const pushY = uy * 13;

    return {
      part: item.part,
      anchorXPercent: Math.max(8, Math.min(92, item.anchorX)),
      anchorYPercent: Math.max(10, Math.min(90, item.anchorY)),
      labelXPercent: Math.max(10, Math.min(90, item.anchorX + pushX)),
      labelYPercent: Math.max(7, Math.min(93, item.anchorY + pushY)),
    };
  });

  const sorted = [...placed].sort((a, b) => a.labelYPercent - b.labelYPercent);
  const minDy = 7.5;
  const minDx = 19;

  for (let pass = 0; pass < 5; pass++) {
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        const dx = Math.abs(a.labelXPercent - b.labelXPercent);
        const dy = b.labelYPercent - a.labelYPercent;
        if (dx < minDx && Math.abs(dy) < minDy) {
          const shift = (minDy - Math.abs(dy)) * 0.55;
          a.labelYPercent = Math.max(6.5, a.labelYPercent - shift);
          b.labelYPercent = Math.min(93.5, b.labelYPercent + shift);
        }
      }
    }
  }

  return placed;
}

interface BuiltStudioScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  partAnchors: Array<{ part: ExplodedViewPart; group: THREE.Group }>;
  textures: TexturePack;
  backdropTexture: THREE.CanvasTexture;
}

function buildStudioScene(
  blueprint: ExplodedViewBlueprint,
  cameraAngleIndex: number,
  bgHex: string,
  isDarkBg: boolean,
  shadowMapSize: number,
): BuiltStudioScene {
  const scene = new THREE.Scene();
  const backdropTexture = createStudioBackdropTexture(bgHex, isDarkBg);
  scene.background = backdropTexture;

  // Studio 3-point + hemisphere ambient occlusion fill lighting
  const hemi = new THREE.HemisphereLight(
    0xffffff,
    isDarkBg ? 0x334155 : 0xcbd5e1,
    isDarkBg ? 0.92 : 0.82,
  );
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfffaf2, 2.15);
  keyLight.position.set(5.8, 8.8, 6.4);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 28;
  keyLight.shadow.camera.left = -6.8;
  keyLight.shadow.camera.right = 6.8;
  keyLight.shadow.camera.top = 6.8;
  keyLight.shadow.camera.bottom = -6.8;
  keyLight.shadow.bias = -0.0004;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xdbeafe, 1.0);
  fillLight.position.set(-6.8, 4.4, 4.6);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xe0f2fe, 0.82);
  rimLight.position.set(0.6, 4.2, -7.2);
  scene.add(rimLight);

  const textures: TexturePack = {
    pcb: createStudioPcbTexture(),
    brushedMetal: createBrushedMetalTexture(),
    microGrain: createMicroGrainTexture(),
  };

  const resolvedPositions = resolvePartOverlaps(blueprint.parts);
  const assemblyGroup = new THREE.Group();
  const partAnchors: Array<{ part: ExplodedViewPart; group: THREE.Group }> = [];

  for (let i = 0; i < blueprint.parts.length; i++) {
    const part = blueprint.parts[i];
    const resolvedPos = resolvedPositions[i];
    const partGroup = buildCompositePartGroup(part, resolvedPos, textures);
    assemblyGroup.add(partGroup);
    partAnchors.push({ part, group: partGroup });

    const origin = new THREE.Vector3(...part.axisOrigin3d);
    if (origin.distanceTo(resolvedPos) > 0.14) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints([origin, resolvedPos]);
      const lineMat = new THREE.LineDashedMaterial({
        color: isDarkBg ? 0x38bdf8 : 0x64748b,
        dashSize: 0.09,
        gapSize: 0.06,
        transparent: true,
        opacity: isDarkBg ? 0.55 : 0.62,
      });
      const guide = new THREE.Line(lineGeo, lineMat);
      guide.computeLineDistances();
      assemblyGroup.add(guide);
    }
  }

  scene.add(assemblyGroup);
  assemblyGroup.updateMatrixWorld(true);

  _box.setFromObject(assemblyGroup);
  _box.getCenter(_center);
  _box.getSize(_size);

  // Subtle studio shadow-catcher plane
  const shadowFloorGeo = new THREE.PlaneGeometry(28, 28);
  shadowFloorGeo.rotateX(-Math.PI / 2);
  const shadowFloorMat = new THREE.ShadowMaterial({
    color: 0x0f172a,
    opacity: isDarkBg ? 0.3 : 0.1,
  });
  const shadowFloor = new THREE.Mesh(shadowFloorGeo, shadowFloorMat);
  shadowFloor.position.set(_center.x, _box.min.y - 0.38, _center.z);
  shadowFloor.receiveShadow = true;
  scene.add(shadowFloor);

  const angleVariant = Math.abs(cameraAngleIndex) % 3;
  const azimuthDeg = angleVariant === 0 ? 35 : angleVariant === 1 ? -33 : 18;
  const elevationDeg = angleVariant === 0 ? 23 : angleVariant === 1 ? 27 : 33;
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);

  const maxDim = Math.max(_size.x, _size.y * 1.18, _size.z, 2.2);
  const fov = 33;
  const camera = new THREE.PerspectiveCamera(fov, UHD_WIDTH / UHD_HEIGHT, 0.1, 120);
  const dist = (maxDim * 0.88) / Math.tan(THREE.MathUtils.degToRad(fov / 2));

  camera.position.set(
    _center.x + dist * Math.cos(el) * Math.sin(az),
    _center.y + dist * Math.sin(el),
    _center.z + dist * Math.cos(el) * Math.cos(az),
  );
  camera.lookAt(_center);
  camera.updateMatrixWorld(true);

  return { scene, camera, partAnchors, textures, backdropTexture };
}

function disposeBuiltScene(built: BuiltStudioScene) {
  disposeSceneResources(built.scene);
  built.textures.pcb.dispose();
  built.textures.brushedMetal.dispose();
  built.textures.microGrain.dispose();
  built.backdropTexture.dispose();
}

function canvasToBlobUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(URL.createObjectURL(blob));
        } else {
          resolve(canvas.toDataURL('image/png'));
        }
      },
      'image/png',
    );
  });
}

function render2DFallbackStudio(
  blueprint: ExplodedViewBlueprint,
  width: number,
  height: number,
  bgHex: string,
  isDark: boolean,
): { canvas: HTMLCanvasElement; projectedParts: ProjectedExplodedPart[] } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, width, height);

  const scaleX = width / 1600;
  const scaleY = height / 900;
  const projectedRaw: Array<{ part: ExplodedViewPart; anchorX: number; anchorY: number }> = [];

  blueprint.parts.forEach((part, idx) => {
    const px = width * 0.5 + part.explodePosition3d[0] * 170 * scaleX;
    const py =
      height * 0.5 -
      part.explodePosition3d[1] * 115 * scaleY +
      part.explodePosition3d[2] * 42 * scaleY;
    const w = Math.max(55 * scaleX, part.dimensions3d[0] * 145 * scaleX);
    const h = Math.max(32 * scaleY, part.dimensions3d[1] * 95 * scaleY);

    ctx.save();
    ctx.shadowColor = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(15, 23, 42, 0.16)';
    ctx.shadowBlur = 18 * scaleX;
    ctx.shadowOffsetY = 10 * scaleY;
    ctx.fillStyle = part.colorHex || '#64748B';
    ctx.strokeStyle = isDark ? '#94A3B8' : '#334155';
    ctx.lineWidth = 2 * scaleX;
    ctx.beginPath();
    ctx.roundRect(px - w / 2, py - h / 2, w, h, 10 * scaleX);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    projectedRaw.push({
      part: { ...part, number: part.number || idx + 1 },
      anchorX: (px / width) * 100,
      anchorY: (py / height) * 100,
    });
  });

  return { canvas, projectedParts: computeLabelAnchors(projectedRaw) };
}

/**
 * Fast 1600×900 (16:9) Studio Preview render for instant load on mobile & desktop.
 */
export async function renderExplodedCadPreview(
  blueprint: ExplodedViewBlueprint,
  cameraAngleIndex = 0,
  bgConfig?: ExplodedBackgroundConfig,
): Promise<RenderedExplodedView> {
  const { hex: bgHex, isDark } = resolveBackgroundHex(bgConfig);
  const { isSoftwareGl } = detectWebGLCapabilities();

  let renderer: THREE.WebGLRenderer | null = null;
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let pmrem: THREE.PMREMGenerator | null = null;
  let built: BuiltStudioScene | null = null;

  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      preserveDrawingBuffer: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setSize(PREVIEW_WIDTH, PREVIEW_HEIGHT, false);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDark ? 1.15 : 1.06;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    envTarget = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();

    built = buildStudioScene(
      blueprint,
      cameraAngleIndex,
      bgHex,
      isDark,
      isSoftwareGl ? 1024 : 2048,
    );
    built.scene.environment = envTarget.texture;
    built.scene.environmentIntensity = isDark ? 0.85 : 0.72;

    renderer.render(built.scene, built.camera);
    const previewDataUrl = renderer.domElement.toDataURL('image/png');

    const projectedRaw = built.partAnchors.map(({ part, group }) => {
      group.getWorldPosition(_tmpVec);
      _tmpVec.project(built!.camera);
      return {
        part,
        anchorX: (_tmpVec.x * 0.5 + 0.5) * 100,
        anchorY: (-_tmpVec.y * 0.5 + 0.5) * 100,
      };
    });

    return {
      blueprint,
      backgroundHex: bgHex,
      isDarkBackground: isDark,
      previewDataUrl,
      previewWidth: PREVIEW_WIDTH,
      previewHeight: PREVIEW_HEIGHT,
      uhdBlobUrl: null,
      uhdWidth: UHD_WIDTH,
      uhdHeight: UHD_HEIGHT,
      isNative4KReady: false,
      renderMethod: 'native_4k_tiled_2x2',
      projectedParts: computeLabelAnchors(projectedRaw),
    };
  } catch {
    const fallback = render2DFallbackStudio(
      blueprint,
      PREVIEW_WIDTH,
      PREVIEW_HEIGHT,
      bgHex,
      isDark,
    );
    return {
      blueprint,
      backgroundHex: bgHex,
      isDarkBackground: isDark,
      previewDataUrl: fallback.canvas.toDataURL('image/png'),
      previewWidth: PREVIEW_WIDTH,
      previewHeight: PREVIEW_HEIGHT,
      uhdBlobUrl: null,
      uhdWidth: UHD_WIDTH,
      uhdHeight: UHD_HEIGHT,
      isNative4KReady: false,
      renderMethod: 'canvas_2d_4k',
      projectedParts: fallback.projectedParts,
    };
  } finally {
    if (built) disposeBuiltScene(built);
    envTarget?.dispose();
    pmrem?.dispose();
    renderer?.dispose();
  }
}

/**
 * True Native 3840×2160 (4K UHD) 3D Studio Rendering.
 * Uses single-pass 3840×2160 when GPU supports >=4096 renderbuffer on desktop,
 * or 2×2 native 1920×1080 camera-frustum tiling (`setViewOffset`) so mobile & all GPUs
 * still produce pixel-accurate native 4K geometry without low-res upscaling.
 */
export async function renderExplodedCadNative4K(
  previewResult: RenderedExplodedView,
  cameraAngleIndex = 0,
  bgConfig?: ExplodedBackgroundConfig,
): Promise<RenderedExplodedView> {
  const { hex: bgHex, isDark } = resolveBackgroundHex(bgConfig);
  const { isSoftwareGl, maxRenderbuffer, isMobileViewport } = detectWebGLCapabilities();

  let renderer: THREE.WebGLRenderer | null = null;
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let pmrem: THREE.PMREMGenerator | null = null;
  let built: BuiltStudioScene | null = null;

  const canSinglePass4K =
    !isSoftwareGl && !isMobileViewport && maxRenderbuffer >= 4096;

  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDark ? 1.15 : 1.06;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    envTarget = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();

    built = buildStudioScene(
      previewResult.blueprint,
      cameraAngleIndex,
      bgHex,
      isDark,
      isSoftwareGl ? 2048 : 4096,
    );
    built.scene.environment = envTarget.texture;
    built.scene.environmentIntensity = isDark ? 0.85 : 0.72;

    if (canSinglePass4K) {
      renderer.setSize(UHD_WIDTH, UHD_HEIGHT, false);
      renderer.render(built.scene, built.camera);
      const uhdBlobUrl = await canvasToBlobUrl(renderer.domElement);
      return {
        ...previewResult,
        backgroundHex: bgHex,
        isDarkBackground: isDark,
        uhdBlobUrl,
        uhdWidth: UHD_WIDTH,
        uhdHeight: UHD_HEIGHT,
        isNative4KReady: true,
        renderMethod: 'native_4k_single',
      };
    }

    // 2×2 Native 1920×1080 Frustum Tiling -> Exact 3840×2160 4K Buffer
    const tileW = UHD_WIDTH / 2;
    const tileH = UHD_HEIGHT / 2;
    renderer.setSize(tileW, tileH, false);

    const masterCanvas = document.createElement('canvas');
    masterCanvas.width = UHD_WIDTH;
    masterCanvas.height = UHD_HEIGHT;
    const mctx = masterCanvas.getContext('2d')!;
    mctx.imageSmoothingEnabled = false;

    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        built.camera.setViewOffset(
          UHD_WIDTH,
          UHD_HEIGHT,
          col * tileW,
          row * tileH,
          tileW,
          tileH,
        );
        built.camera.updateProjectionMatrix();
        renderer.render(built.scene, built.camera);
        mctx.drawImage(renderer.domElement, col * tileW, row * tileH, tileW, tileH);
      }
    }
    built.camera.clearViewOffset();
    const uhdBlobUrl = await canvasToBlobUrl(masterCanvas);

    return {
      ...previewResult,
      backgroundHex: bgHex,
      isDarkBackground: isDark,
      uhdBlobUrl,
      uhdWidth: UHD_WIDTH,
      uhdHeight: UHD_HEIGHT,
      isNative4KReady: true,
      renderMethod: 'native_4k_tiled_2x2',
    };
  } catch {
    // Native 4K 2D Canvas Vector Fallback (drawn directly at 3840x2160, never upscaled)
    const fallback = render2DFallbackStudio(
      previewResult.blueprint,
      UHD_WIDTH,
      UHD_HEIGHT,
      bgHex,
      isDark,
    );
    const uhdBlobUrl = await canvasToBlobUrl(fallback.canvas);
    return {
      ...previewResult,
      backgroundHex: bgHex,
      isDarkBackground: isDark,
      uhdBlobUrl,
      uhdWidth: UHD_WIDTH,
      uhdHeight: UHD_HEIGHT,
      isNative4KReady: true,
      renderMethod: 'canvas_2d_4k',
    };
  } finally {
    if (built) disposeBuiltScene(built);
    envTarget?.dispose();
    pmrem?.dispose();
    renderer?.dispose();
  }
}

export async function exportExplodedImageWithLabelsPng(
  rendered: RenderedExplodedView,
  includeLabels: boolean,
  cameraAngleIndex = 0,
  bgConfig?: ExplodedBackgroundConfig,
): Promise<{ url: string; shouldRevoke: boolean; width: number; height: number }> {
  let target = rendered;
  if (!target.uhdBlobUrl) {
    target = await renderExplodedCadNative4K(rendered, cameraAngleIndex, bgConfig);
  }
  const sourceUrl = target.uhdBlobUrl || target.previewDataUrl;
  const outW = target.uhdBlobUrl ? target.uhdWidth : target.previewWidth;
  const outH = target.uhdBlobUrl ? target.uhdHeight : target.previewHeight;

  if (!includeLabels) {
    return {
      url: sourceUrl,
      shouldRevoke: sourceUrl !== rendered.uhdBlobUrl && sourceUrl.startsWith('blob:'),
      width: outW,
      height: outH,
    };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, outW, outH);

      const s = outW / 1600; // Crisp vector scale factor (2.4x at 4K)

      for (const item of target.projectedParts) {
        const ax = (item.anchorXPercent / 100) * outW;
        const ay = (item.anchorYPercent / 100) * outH;
        const lx = (item.labelXPercent / 100) * outW;
        const ly = (item.labelYPercent / 100) * outH;

        ctx.strokeStyle = target.isDarkBackground ? '#38BDF8' : '#0284C7';
        ctx.lineWidth = 2.2 * s;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        const elbowX = lx + (ax < lx ? -24 * s : 24 * s);
        ctx.lineTo(elbowX, ly);
        ctx.lineTo(lx, ly);
        ctx.stroke();

        ctx.fillStyle = '#06B6D4';
        ctx.beginPath();
        ctx.arc(ax, ay, 5.5 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2 * s;
        ctx.stroke();

        const numStr = String(item.part.number).padStart(2, '0');
        const labelText = `${numStr}  ${item.part.name}`;
        ctx.font = `600 ${Math.round(15 * s)}px Inter, system-ui, -apple-system, sans-serif`;
        const metrics = ctx.measureText(labelText);
        const padX = 12 * s;
        const boxW = Math.min(310 * s, metrics.width + padX * 2);
        const boxH = 30 * s;
        const rx = Math.max(14 * s, Math.min(outW - boxW - 14 * s, lx - boxW / 2));
        const ry = Math.max(14 * s, Math.min(outH - boxH - 54 * s, ly - boxH / 2));

        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.beginPath();
        ctx.roundRect(rx, ry, boxW, boxH, 6 * s);
        ctx.fill();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 1.2 * s;
        ctx.stroke();

        ctx.fillStyle = '#F8FAFC';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, rx + padX, ry + boxH / 2 + 0.5 * s, boxW - padX * 2);
      }

      // Crisp 4K CAD Engineering Title Strip
      const barH = 44 * s;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fillRect(0, outH - barH, outW, barH);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = `600 ${Math.round(14 * s)}px Inter, system-ui, sans-serif`;
      ctx.textBaseline = 'middle';
      const footerTitle = `INSIDEX 4K UHD EXPLODED VIEW (${outW}×${outH}) · ${target.blueprint.objectName.toUpperCase()} · ${target.blueprint.arrangementStyle.replace('_', ' ').toUpperCase()}`;
      ctx.fillText(footerTitle, 24 * s, outH - barH / 2);

      if (target.blueprint.isConceptualVisualization) {
        ctx.fillStyle = '#FCD34D';
        ctx.font = `500 ${Math.round(13 * s)}px Inter, system-ui, sans-serif`;
        const note = 'Conceptual Engineering Breakdown';
        const nw = ctx.measureText(note).width;
        ctx.fillText(note, outW - nw - 24 * s, outH - barH / 2);
      }

      const blobUrl = await canvasToBlobUrl(canvas);
      resolve({ url: blobUrl, shouldRevoke: true, width: outW, height: outH });
    };
    img.onerror = () =>
      resolve({ url: sourceUrl, shouldRevoke: false, width: outW, height: outH });
    img.src = sourceUrl;
  });
}
