import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

interface AuthBackdrop3DProps {
  /** 'welcome' centers the 3D robotic core slightly higher; 'auth' shifts it smoothly for readability */
  focus?: 'welcome' | 'auth';
}

export const AuthBackdrop3D: React.FC<AuthBackdrop3DProps> = ({ focus = 'welcome' }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const focusRef = useRef<'welcome' | 'auth'>(focus);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    focusRef.current = focus;
  }, [focus]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    const handleContextRestored = () => {
      setWebglFailed(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#050811', 0.068);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.35, 8.2);

    // Three-point futuristic studio lighting
    const ambientLight = new THREE.AmbientLight('#1e3a5f', 0.7);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight('#67e8f9', 2.4);
    keyLight.position.set(5, 6, 7);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#3b82f6', 2.2);
    rimLight.position.set(-6, -2, -5);
    scene.add(rimLight);

    const coreLight = new THREE.PointLight('#22d3ee', 4.5, 11);
    coreLight.position.set(0, 0, 0);
    scene.add(coreLight);

    // Root mechanical/robotic assembly group
    const assembly = new THREE.Group();
    scene.add(assembly);

    const darkAlloyMat = new THREE.MeshStandardMaterial({
      color: '#182438',
      metalness: 0.88,
      roughness: 0.24,
    });
    const brushedTitanMat = new THREE.MeshStandardMaterial({
      color: '#334e6f',
      metalness: 0.92,
      roughness: 0.2,
    });
    const cyanGlowMat = new THREE.MeshStandardMaterial({
      color: '#22d3ee',
      emissive: '#06b6d4',
      emissiveIntensity: 1.6,
      metalness: 0.3,
      roughness: 0.15,
    });
    const blueWireMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      wireframe: true,
      transparent: true,
      opacity: 0.28,
    });

    // Inner glowing core crystal + wireframe envelope
    const coreGeo = new THREE.IcosahedronGeometry(0.68, 0);
    const coreMesh = new THREE.Mesh(coreGeo, cyanGlowMat);
    assembly.add(coreMesh);

    const cageGeo = new THREE.IcosahedronGeometry(1.18, 1);
    const cageMesh = new THREE.Mesh(cageGeo, blueWireMat);
    assembly.add(cageMesh);

    // Precision machined gyroscope rings
    const ring1Group = new THREE.Group();
    const ring1Geo = new THREE.TorusGeometry(1.65, 0.065, 16, 84);
    const ring1 = new THREE.Mesh(ring1Geo, darkAlloyMat);
    ring1Group.add(ring1);

    const ring1AccentGeo = new THREE.TorusGeometry(1.65, 0.018, 12, 84);
    const ring1Accent = new THREE.Mesh(ring1AccentGeo, cyanGlowMat);
    ring1Accent.position.z = 0.062;
    ring1Group.add(ring1Accent);

    // Radial mechanical ribs / actuator nodes on ring 1
    const nodeGeo = new THREE.BoxGeometry(0.14, 0.26, 0.16);
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const rib = new THREE.Mesh(nodeGeo, brushedTitanMat);
      rib.position.set(Math.cos(angle) * 1.65, Math.sin(angle) * 1.65, 0);
      rib.rotation.z = angle + Math.PI / 2;
      ring1Group.add(rib);
    }
    assembly.add(ring1Group);

    // Second tilted gimbal ring
    const ring2Group = new THREE.Group();
    ring2Group.rotation.set(0.65, 0.3, 0);
    const ring2Geo = new THREE.TorusGeometry(2.18, 0.048, 14, 96);
    const ring2 = new THREE.Mesh(ring2Geo, brushedTitanMat);
    ring2Group.add(ring2);

    const boltGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.14, 8);
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const bolt = new THREE.Mesh(boltGeo, i % 2 === 0 ? cyanGlowMat : darkAlloyMat);
      bolt.position.set(Math.cos(angle) * 2.18, Math.sin(angle) * 2.18, 0);
      bolt.rotation.x = Math.PI / 2;
      ring2Group.add(bolt);
    }
    assembly.add(ring2Group);

    // Outer segmented stator arc
    const ring3Group = new THREE.Group();
    ring3Group.rotation.set(-0.45, -0.5, 0.2);
    const arcGeo = new THREE.TorusGeometry(2.72, 0.032, 12, 48, Math.PI * 1.35);
    const arc1 = new THREE.Mesh(arcGeo, darkAlloyMat);
    const arc2 = new THREE.Mesh(arcGeo, brushedTitanMat);
    arc2.rotation.z = Math.PI;
    arc2.scale.set(0.95, 0.95, 0.95);
    ring3Group.add(arc1, arc2);
    assembly.add(ring3Group);

    // Subtle floating engineering particles
    const particleCount = width < 640 ? 90 : 180;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const spread = width < 640 ? 11 : 17;
      positions[i * 3] = (Math.random() - 0.5) * spread;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 10.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 12 - 2;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: '#67e8f9',
      size: width < 640 ? 0.05 : 0.055,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    // Subtle pointer parallax
    const pointer = { x: 0, y: 0 };
    const handlePointerMove = (e: PointerEvent) => {
      if (prefersReduced) return;
      pointer.x = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      pointer.y = -(e.clientY / Math.max(window.innerHeight, 1)) * 2 + 1;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      if (!prefersReduced) {
        coreMesh.rotation.y = t * 0.55;
        coreMesh.rotation.x = t * 0.35;
        cageMesh.rotation.y = -t * 0.22;
        cageMesh.rotation.z = t * 0.14;

        ring1Group.rotation.z = t * 0.24;
        ring1Group.rotation.y = Math.sin(t * 0.4) * 0.25;

        ring2Group.rotation.x = 0.65 + t * 0.2;
        ring2Group.rotation.z = -t * 0.18;

        ring3Group.rotation.y = -0.5 + t * 0.11;
        ring3Group.rotation.x = -0.45 + Math.cos(t * 0.3) * 0.15;

        particles.rotation.y = t * 0.025;
        particles.rotation.x = Math.sin(t * 0.09) * 0.04;
      }

      // Smoothly position the 3D robotic core depending on active view
      const isAuthView = focusRef.current === 'auth';
      const isDesktop = window.innerWidth >= 1024;
      const targetX = isAuthView && isDesktop ? -2.7 : 0;
      const targetY = isAuthView ? (isDesktop ? 0.05 : 1.15) : 0.15;
      const targetZ = isAuthView ? (isDesktop ? -0.5 : -2.6) : -0.2;
      const targetScale = window.innerWidth < 640 ? 0.72 : isAuthView ? 0.92 : 1.05;

      assembly.position.x += (targetX - assembly.position.x) * 0.04;
      assembly.position.y +=
        (targetY + (prefersReduced ? 0 : Math.sin(t * 0.9) * 0.12) - assembly.position.y) * 0.04;
      assembly.position.z += (targetZ - assembly.position.z) * 0.04;
      assembly.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.05);

      // Subtle camera parallax drift
      const camTargetX = pointer.x * 0.42;
      const camTargetY = 0.35 + pointer.y * 0.28;
      camera.position.x += (camTargetX - camera.position.x) * 0.035;
      camera.position.y += (camTargetY - camera.position.y) * 0.035;
      camera.lookAt(assembly.position.x * 0.35, 0, 0);

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      // Dispose GPU resources cleanly
      coreGeo.dispose();
      cageGeo.dispose();
      ring1Geo.dispose();
      ring1AccentGeo.dispose();
      nodeGeo.dispose();
      ring2Geo.dispose();
      boltGeo.dispose();
      arcGeo.dispose();
      particleGeo.dispose();
      darkAlloyMat.dispose();
      brushedTitanMat.dispose();
      cyanGlowMat.dispose();
      blueWireMat.dispose();
      particleMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-0 overflow-hidden bg-[#050811] pointer-events-none select-none"
      aria-hidden="true"
    >
      {/* Ambient electric blue & cyan radial depth glows */}
      <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[900px] h-[520px] rounded-full bg-cyan-500/12 blur-[120px]" />
      <div className="absolute bottom-[-18%] left-[-10%] w-[680px] h-[520px] rounded-full bg-blue-600/14 blur-[130px]" />
      <div className="absolute top-[25%] right-[-12%] w-[560px] h-[480px] rounded-full bg-sky-500/10 blur-[120px]" />

      {/* Moving perspective technical grid */}
      <div className="absolute inset-x-[-30%] bottom-[-26%] h-[68%] overflow-hidden opacity-55 [mask-image:linear-gradient(to_top,rgba(0,0,0,0.95),transparent_92%)]">
        <div className="insidex-tech-grid w-full h-[180%]" />
      </div>

      {/* Interactive 3D mechanical/robotic core assembly */}
      {!webglFailed ? (
        <div ref={containerRef} className="absolute inset-0 w-full h-full" />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center opacity-45">
          <div className="w-[340px] h-[340px] sm:w-[460px] sm:h-[460px] rounded-full border border-cyan-400/30 shadow-[0_0_90px_rgba(6,182,212,0.22)] flex items-center justify-center">
            <div className="w-[72%] h-[72%] rounded-full border border-blue-400/35 rotate-45 flex items-center justify-center">
              <div className="w-[46%] h-[46%] rounded-full border border-cyan-300/50 bg-cyan-500/10" />
            </div>
          </div>
        </div>
      )}

      {/* Subtle holographic vertical scanning beam */}
      <div className="insidex-scanline absolute inset-x-0 top-0 h-28" />

      {/* Edge contrast vignette so text and glass cards remain crisp */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_25%,rgba(5,8,17,0.72)_100%)]" />
    </div>
  );
};
