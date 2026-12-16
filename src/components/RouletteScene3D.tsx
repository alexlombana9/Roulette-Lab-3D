import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AMERICAN_WHEEL, getPocketColor, type SpinKinematics } from '../types/roulette';
import { soundEngine } from '../utils/sound';

export type CameraPreset = 'table' | 'wheel' | 'top' | 'follow';

export interface ActiveSpinAnimation {
  spinId: number;
  pocketIndex: number;
  pocketLabel: string;
  color: 'red' | 'black' | 'green';
  kinematics: SpinKinematics;
  won: boolean;
}

interface RouletteScene3DProps {
  activeSpin: ActiveSpinAnimation | null;
  cameraPreset: CameraPreset;
  biasMap: Record<string, number>;
  wheelTilt: number;
  tiltPocket: number;
  onSpinAnimationComplete: (spinId: number) => void;
}

const POCKET_COUNT = 38;
const POCKET_ARC = (Math.PI * 2) / POCKET_COUNT;

// Pre-allocated math helpers outside animation loop (zero per-frame GC)
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _dummyMatrix = new THREE.Matrix4();
const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3(1, 1, 1);
const _upAxis = new THREE.Vector3(0, 1, 0);

const CAMERA_PRESETS: Record<Exclude<CameraPreset, 'follow'>, { pos: [number, number, number]; look: [number, number, number] }> = {
  table: { pos: [0, 5.1, 6.2], look: [0, 0.25, 0.3] },
  wheel: { pos: [0, 3.45, 3.85], look: [0, 0.38, 0.05] },
  top: { pos: [0, 7.65, 0.35], look: [0, 0.2, 0] },
};

function createMahoganyTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#3a1b12');
  grad.addColorStop(0.5, '#522518');
  grad.addColorStop(1, '#2d130c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 160; i++) {
    const y = (i / 160) * 512;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(18, 6, 3, 0.28)' : 'rgba(120, 56, 32, 0.16)';
    ctx.lineWidth = 1 + (i % 4);
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) {
      const wave = Math.sin(x * 0.015 + i * 0.3) * 5;
      ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createFeltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const rad = ctx.createRadialGradient(256, 256, 30, 256, 256, 360);
  rad.addColorStop(0, '#114a32');
  rad.addColorStop(0.7, '#0c3826');
  rad.addColorStop(1, '#08261a');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle woven baize micro-grain
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let i = 0; i < 4500; i++) {
    const x = (i * 97) % 512;
    const y = (i * 53 + Math.floor(i / 64) * 7) % 512;
    ctx.fillRect(x, y, 1, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 35, 128, 128, 126);
  g.addColorStop(0, 'rgba(0,0,0,0.72)');
  g.addColorStop(0.68, 'rgba(0,0,0,0.38)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function createNumberRingTexture(
  maxAnisotropy: number,
  biasMap: Record<string, number>,
  compactGpu = false,
): THREE.CanvasTexture {
  const size = compactGpu ? 1024 : 2048;
  const cx = size / 2;
  const cy = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#151920';
  ctx.fillRect(0, 0, size, size);

  const outerR = size * 0.495;
  const midR = size * 0.365;
  const innerR = size * 0.27;

  // Draw all 38 pockets at exact angles: pocket i centered at theta = i * POCKET_ARC
  for (let i = 0; i < POCKET_COUNT; i++) {
    const pocket = AMERICAN_WHEEL[i];
    const color = getPocketColor(pocket);
    const theta = i * POCKET_ARC;
    const startA = theta - POCKET_ARC / 2;
    const endA = theta + POCKET_ARC / 2;

    // Outer number band
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(startA) * innerR, cy + Math.sin(startA) * innerR);
    ctx.arc(cx, cy, outerR, startA, endA);
    ctx.arc(cx, cy, innerR, endA, startA, true);
    ctx.closePath();

    if (color === 'red') ctx.fillStyle = '#a81c1c';
    else if (color === 'black') ctx.fillStyle = '#12161c';
    else ctx.fillStyle = '#076e47';
    ctx.fill();

    // Inner pocket bed (slightly darker for depth)
    ctx.beginPath();
    ctx.arc(cx, cy, midR, startA, endA);
    ctx.arc(cx, cy, innerR, endA, startA, true);
    ctx.closePath();
    if (color === 'red') ctx.fillStyle = '#801313';
    else if (color === 'black') ctx.fillStyle = '#090c10';
    else ctx.fillStyle = '#054f33';
    ctx.fill();

    // Highlight mechanically biased pockets with subtle amber edge tint
    const biasMult = biasMap[pocket];
    if (biasMult && Math.abs(biasMult - 1.0) > 0.05) {
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, startA, endA);
      ctx.arc(cx, cy, midR, endA, startA, true);
      ctx.closePath();
      ctx.fillStyle = biasMult > 1 ? 'rgba(245, 158, 11, 0.32)' : 'rgba(56, 189, 248, 0.25)';
      ctx.fill();
    }

    // Gold divider radial line
    ctx.strokeStyle = '#d4af59';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(startA) * innerR, cy + Math.sin(startA) * innerR);
    ctx.lineTo(cx + Math.cos(startA) * outerR, cy + Math.sin(startA) * outerR);
    ctx.stroke();

    // Crisp pocket number label in the outer ring
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(theta + Math.PI / 2);
    ctx.fillStyle = '#f8f2e4';
    ctx.font = `700 ${Math.round(size * 0.0264)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pocket, 0, -(midR + outerR) * 0.5);
    ctx.restore();
  }

  // Concentric metallic trim rings
  [outerR - 2, midR, innerR + 2].forEach((r, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = idx === 1 ? '#e2c173' : '#c9a24d';
    ctx.lineWidth = idx === 1 ? 6 : 8;
    ctx.stroke();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export const RouletteScene3D: React.FC<RouletteScene3DProps> = ({
  activeSpin,
  cameraPreset,
  biasMap,
  wheelTilt,
  tiltPocket,
  onSpinAnimationComplete,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Refs synced from React props so the WebGL lifecycle never remounts on state changes
  const activeSpinRef = useRef<ActiveSpinAnimation | null>(activeSpin);
  const cameraPresetRef = useRef<CameraPreset>(cameraPreset);
  const onCompleteRef = useRef(onSpinAnimationComplete);
  const biasMapRef = useRef(biasMap);
  const wheelTiltRef = useRef({ wheelTilt, tiltPocket });

  const numberRingMeshRef = useRef<THREE.Mesh | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraTransitionActiveRef = useRef(false);
  const lastStartedSpinIdRef = useRef<number | null>(null);
  const spinAnimStateRef = useRef<{
    running: boolean;
    spinId: number;
    elapsed: number;
    dropTime: number;
    settleTime: number;
    totalDuration: number;
    rotorStart: number;
    rotorOmega: number;
    rotorFriction: number;
    ballStart: number;
    ballDropAngle: number;
    targetPocketIndex: number;
    bounceHops: number;
    lastTickStep: number;
    won: boolean;
  }>({
    running: false,
    spinId: -1,
    elapsed: 0,
    dropTime: 2.4,
    settleTime: 1.5,
    totalDuration: 3.9,
    rotorStart: 0,
    rotorOmega: 2.4,
    rotorFriction: 0.08,
    ballStart: 0,
    ballDropAngle: 0,
    targetPocketIndex: 0,
    bounceHops: 0,
    lastTickStep: -1,
    won: false,
  });

  useEffect(() => {
    onCompleteRef.current = onSpinAnimationComplete;
  }, [onSpinAnimationComplete]);

  useEffect(() => {
    cameraPresetRef.current = cameraPreset;
    cameraTransitionActiveRef.current = true;
  }, [cameraPreset]);

  useEffect(() => {
    wheelTiltRef.current = { wheelTilt, tiltPocket };
  }, [wheelTilt, tiltPocket]);

  // Update procedural number ring texture when bias map changes
  useEffect(() => {
    biasMapRef.current = biasMap;
    const mesh = numberRingMeshRef.current;
    const renderer = rendererRef.current;
    if (mesh && renderer) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const oldMap = mat.map;
      const isCompact = typeof window !== 'undefined' && window.innerWidth < 768;
      mat.map = createNumberRingTexture(renderer.capabilities.getMaxAnisotropy(), biasMap, isCompact);
      mat.needsUpdate = true;
      if (oldMap) oldMap.dispose();
    }
  }, [biasMap]);

  // Trigger spin kinematic trajectory when a new spin arrives from Python
  useEffect(() => {
    activeSpinRef.current = activeSpin;
    if (activeSpin && activeSpin.spinId !== lastStartedSpinIdRef.current) {
      lastStartedSpinIdRef.current = activeSpin.spinId;
      const k = activeSpin.kinematics;
      const dropTime = Math.max(1.7, Math.min(3.6, k.drop_time || 2.3));
      const settleTime = Math.max(1.2, Math.min(2.1, k.settle_time || 1.5));
      const totalDuration = dropTime + settleTime;
      const ballTravel = Math.max(18.0, (k.ball_omega || 13.0) * dropTime - 0.5 * (k.track_friction || 1.6) * dropTime * dropTime);

      spinAnimStateRef.current = {
        running: true,
        spinId: activeSpin.spinId,
        elapsed: 0,
        dropTime,
        settleTime,
        totalDuration,
        rotorStart: k.rotor_start_angle || 0,
        rotorOmega: Math.max(1.4, Math.min(4.2, k.rotor_omega || 2.4)),
        rotorFriction: k.rotor_friction || 0.08,
        ballStart: k.ball_start_angle || 0,
        ballDropAngle: (k.ball_start_angle || 0) - ballTravel,
        targetPocketIndex: activeSpin.pocketIndex,
        bounceHops: k.bounce_hops || 0,
        lastTickStep: -1,
        won: activeSpin.won,
      };
    }
  }, [activeSpin]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Detect software WebGL cleanly without modifying scene content or logic
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param) || '');
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const isCompactViewport = window.innerWidth < 768;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: isCompactViewport ? 'default' : 'high-performance',
      });
    } catch {
      setWebglError('WebGL no está disponible en este navegador.');
      return;
    }

    rendererRef.current = renderer;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, isCompactViewport ? 1.5 : 2),
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const initW = container.clientWidth || 800;
    const initH = Math.max(1, container.clientHeight || 500);
    renderer.setSize(initW, initH);
    renderer.domElement.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), isCompactViewport ? 4 : 8);

    // Scene & Studio Environment
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090d11');
    scene.fog = new THREE.FogExp2('#090d11', 0.042);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    const computeResponsiveFov = (w: number, h: number) => {
      const aspect = w / Math.max(1, h);
      if (aspect < 0.72) return 52;
      if (aspect < 1.0) return 46;
      if (aspect < 1.25) return 42;
      return 38;
    };

    // Camera & OrbitControls (touch-optimized)
    const camera = new THREE.PerspectiveCamera(
      computeResponsiveFov(initW, initH),
      initW / initH,
      0.1,
      80,
    );
    camera.position.set(...CAMERA_PRESETS.table.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.table.look);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.rotateSpeed = isCompactViewport ? 0.75 : 1.0;
    controls.zoomSpeed = isCompactViewport ? 0.85 : 1.0;
    controls.minDistance = 3.4;
    controls.maxDistance = 11.5;
    controls.minPolarAngle = 0.08;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.addEventListener('start', () => {
      cameraTransitionActiveRef.current = false;
    });
    controls.update();

    // Three-point warm/cool casino studio lighting rig
    const hemiLight = new THREE.HemisphereLight('#c5d8f0', '#18241d', 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff1d6', 2.4);
    keyLight.position.set(4.5, 8.5, 4.5);
    keyLight.castShadow = !isSoftwareGl;
    const shadowSize = isCompactViewport ? 512 : 1024;
    keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -5;
    keyLight.shadow.camera.right = 5;
    keyLight.shadow.camera.top = 5;
    keyLight.shadow.camera.bottom = -5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#93b5e1', 0.95);
    rimLight.position.set(-5.5, 4.2, -5.0);
    scene.add(rimLight);

    const warmFill = new THREE.PointLight('#f3c77c', 1.4, 14, 1.8);
    warmFill.position.set(-2.5, 3.2, 3.0);
    scene.add(warmFill);

    // Procedural Textures & PBR Materials
    const mahoganyTex = createMahoganyTexture(maxAniso);
    const feltTex = createFeltTexture(maxAniso);
    const shadowTex = createContactShadowTexture();
    const numberRingTex = createNumberRingTexture(maxAniso, biasMapRef.current, isCompactViewport);

    const mahoganyMat = new THREE.MeshPhysicalMaterial({
      map: mahoganyTex,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.92,
      clearcoatRoughness: 0.12,
    });

    const darkWoodMat = new THREE.MeshPhysicalMaterial({
      color: '#23110b',
      roughness: 0.34,
      metalness: 0.05,
      clearcoat: 0.65,
      clearcoatRoughness: 0.2,
    });

    const brassMat = new THREE.MeshPhysicalMaterial({
      color: '#d4b05c',
      metalness: 0.94,
      roughness: 0.17,
      anisotropy: 0.75,
      clearcoat: 0.25,
    });

    const chromeMat = new THREE.MeshPhysicalMaterial({
      color: '#dce2ea',
      metalness: 0.96,
      roughness: 0.12,
    });

    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.92,
      metalness: 0.0,
    });

    const ivoryMat = new THREE.MeshPhysicalMaterial({
      color: '#f8f5ec',
      roughness: 0.08,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });

    // 1. Casino Table Surface & Contact Shadow Grounding
    const tableGroup = new THREE.Group();
    const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.8, 0.35, 64), feltMat);
    tableTop.position.y = -0.175;
    tableTop.receiveShadow = true;
    tableGroup.add(tableTop);

    const tableGoldTrim = new THREE.Mesh(new THREE.TorusGeometry(3.48, 0.032, 16, 96), brassMat);
    tableGoldTrim.rotation.x = Math.PI / 2;
    tableGoldTrim.position.y = 0.025;
    tableGroup.add(tableGoldTrim);

    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(7.6, 7.6),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.6,
      }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.015;
    tableGroup.add(contactShadow);
    scene.add(tableGroup);

    // 2. Composite American Roulette Wheel Assembly (pivoted at bottom-center y=0)
    const wheelRoot = new THREE.Group();
    scene.add(wheelRoot);

    // 2a. Sculpted Mahogany Outer Bowl & Ball Track (LatheGeometry)
    const bowlProfile = [
      new THREE.Vector2(1.42, 0.02),
      new THREE.Vector2(3.25, 0.02),
      new THREE.Vector2(3.32, 0.25),
      new THREE.Vector2(3.28, 0.78),
      new THREE.Vector2(3.06, 0.96),  // Outer lip top
      new THREE.Vector2(2.86, 0.94),  // Rim overhang
      new THREE.Vector2(2.74, 0.78),  // Upper ball track groove
      new THREE.Vector2(2.60, 0.74),  // Track inner edge
      new THREE.Vector2(2.14, 0.42),  // Sloped deflector apron
      new THREE.Vector2(2.04, 0.26),  // Apron drop into rotor well
      new THREE.Vector2(1.42, 0.22),
    ];
    const bowlGeo = new THREE.LatheGeometry(bowlProfile, 72);
    const bowlMesh = new THREE.Mesh(bowlGeo, mahoganyMat);
    bowlMesh.castShadow = true;
    bowlMesh.receiveShadow = true;
    wheelRoot.add(bowlMesh);

    // Outer brass bumper ring on mahogany rim
    const outerRimTrim = new THREE.Mesh(new THREE.TorusGeometry(3.05, 0.026, 16, 96), brassMat);
    outerRimTrim.rotation.x = Math.PI / 2;
    outerRimTrim.position.y = 0.96;
    wheelRoot.add(outerRimTrim);

    // Inner track lip ring
    const trackLipRing = new THREE.Mesh(new THREE.TorusGeometry(2.62, 0.018, 12, 96), brassMat);
    trackLipRing.rotation.x = Math.PI / 2;
    trackLipRing.position.y = 0.755;
    wheelRoot.add(trackLipRing);

    // 2b. 8 Metallic Diamond Deflectors (4 radial + 4 tangential alternating)
    const diamondGeo = new THREE.OctahedronGeometry(0.11, 0);
    const diamondInstanced = new THREE.InstancedMesh(diamondGeo, chromeMat, 8);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = 2.38;
      _dummyPos.set(Math.cos(a) * r, 0.59, Math.sin(a) * r);
      _dummyQuat.setFromAxisAngle(_upAxis, -a);
      if (i % 2 === 0) {
        _dummyScale.set(0.55, 0.42, 1.45); // Tangential canoe diamond
      } else {
        _dummyScale.set(1.25, 0.42, 0.62); // Radial diamond
      }
      _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
      diamondInstanced.setMatrixAt(i, _dummyMatrix);
    }
    diamondInstanced.instanceMatrix.needsUpdate = true;
    diamondInstanced.computeBoundingSphere();
    wheelRoot.add(diamondInstanced);

    // 3. Rotating Precision Rotor Assembly (38 pockets + frets + cone + brass turret)
    const rotorGroup = new THREE.Group();
    wheelRoot.add(rotorGroup);

    // Rotor base platter
    const rotorBase = new THREE.Mesh(new THREE.CylinderGeometry(2.02, 2.02, 0.16, 72), darkWoodMat);
    rotorBase.position.y = 0.24;
    rotorBase.receiveShadow = true;
    rotorGroup.add(rotorBase);

    // High-resolution 38-number pocket & ring disc
    const numberRingGeo = new THREE.CircleGeometry(2.01, 76);
    const numberRingMat = new THREE.MeshStandardMaterial({
      map: numberRingTex,
      roughness: 0.36,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const numberRingMesh = new THREE.Mesh(numberRingGeo, numberRingMat);
    numberRingMesh.rotation.x = -Math.PI / 2;
    numberRingMesh.position.y = 0.33;
    numberRingMesh.receiveShadow = true;
    numberRingMeshRef.current = numberRingMesh;
    rotorGroup.add(numberRingMesh);

    // 38 Machined Brass Pocket Frets (InstancedMesh) placed between pockets
    const fretGeo = new THREE.BoxGeometry(0.42, 0.085, 0.024);
    const fretInstanced = new THREE.InstancedMesh(fretGeo, brassMat, POCKET_COUNT);
    const fretRadius = 1.32;
    for (let i = 0; i < POCKET_COUNT; i++) {
      const fretAngle = (i - 0.5) * POCKET_ARC;
      _dummyPos.set(Math.cos(fretAngle) * fretRadius, 0.365, Math.sin(fretAngle) * fretRadius);
      _dummyQuat.setFromAxisAngle(_upAxis, -fretAngle);
      _dummyScale.set(1, 1, 1);
      _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
      fretInstanced.setMatrixAt(i, _dummyMatrix);
    }
    fretInstanced.instanceMatrix.needsUpdate = true;
    fretInstanced.computeBoundingSphere();
    rotorGroup.add(fretInstanced);

    // Brass pocket inner & outer separator rings
    const pocketOuterRing = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.022, 12, 96), brassMat);
    pocketOuterRing.rotation.x = Math.PI / 2;
    pocketOuterRing.position.y = 0.355;
    rotorGroup.add(pocketOuterRing);

    const pocketInnerRing = new THREE.Mesh(new THREE.TorusGeometry(1.11, 0.024, 12, 96), brassMat);
    pocketInnerRing.rotation.x = Math.PI / 2;
    pocketInnerRing.position.y = 0.365;
    rotorGroup.add(pocketInnerRing);

    // Sculpted Inner Mahogany Cone (LatheGeometry)
    const coneProfile = [
      new THREE.Vector2(1.12, 0.34),
      new THREE.Vector2(0.86, 0.48),
      new THREE.Vector2(0.55, 0.62),
      new THREE.Vector2(0.32, 0.72),
      new THREE.Vector2(0.24, 0.76),
    ];
    const coneMesh = new THREE.Mesh(new THREE.LatheGeometry(coneProfile, 64), mahoganyMat);
    coneMesh.castShadow = true;
    coneMesh.receiveShadow = true;
    rotorGroup.add(coneMesh);

    // Central Turned Brass Turret & 4 Finial Cross-Arms
    const turretProfile = [
      new THREE.Vector2(0.32, 0.72),
      new THREE.Vector2(0.28, 0.78),
      new THREE.Vector2(0.18, 0.90),
      new THREE.Vector2(0.22, 1.06),
      new THREE.Vector2(0.13, 1.24),
      new THREE.Vector2(0.18, 1.38),
      new THREE.Vector2(0.08, 1.50),
      new THREE.Vector2(0.001, 1.54),
    ];
    const turretMesh = new THREE.Mesh(new THREE.LatheGeometry(turretProfile, 48), brassMat);
    turretMesh.castShadow = true;
    rotorGroup.add(turretMesh);

    for (let i = 0; i < 4; i++) {
      const armAngle = (i * Math.PI) / 2;
      const armGroup = new THREE.Group();
      armGroup.rotation.y = armAngle;

      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.036, 0.62, 16), brassMat);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(0.34, 1.12, 0);
      rod.castShadow = true;
      armGroup.add(rod);

      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.068, 20, 20), brassMat);
      knob.position.set(0.66, 1.12, 0);
      knob.castShadow = true;
      armGroup.add(knob);

      rotorGroup.add(armGroup);
    }

    // Winning pocket subtle golden highlight marker inside rotor
    const winHighlight = new THREE.Mesh(
      new THREE.RingGeometry(1.13, 1.50, 12, 1, -POCKET_ARC * 0.44, POCKET_ARC * 0.88),
      new THREE.MeshBasicMaterial({
        color: '#f5cf6b',
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    winHighlight.rotation.x = -Math.PI / 2;
    winHighlight.position.y = 0.345;
    winHighlight.visible = false;
    rotorGroup.add(winHighlight);

    // 4. Ivory Roulette Ball (radius 0.072)
    const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.072, 24, 24), ivoryMat);
    ballMesh.castShadow = !isSoftwareGl;
    const settledPocketRadius = 1.32;
    const settledBallY = 0.405;
    // Start resting cleanly inside pocket 0
    ballMesh.position.set(settledPocketRadius, settledBallY, 0);
    scene.add(ballMesh);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ResizeObserver for crisp viewport fitting & portrait/landscape FOV adaptation
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = Math.max(1, container.clientHeight || 500);
      camera.fov = computeResponsiveFov(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(
        isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, w < 768 ? 1.5 : 2),
      );
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // WebGL context loss safety
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('El contexto WebGL se pausó temporalmente.');
    };
    const onContextRestored = () => {
      setWebglError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // Animation loop state
    let rotorAngle = 0;
    let settledPocketIdx = 0;
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext | null;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    // Pause GPU rendering when browser tab is backgrounded (battery & mobile thermal optimization)
    const onVisibilityChange = () => {
      if (!document.hidden && !disposed) {
        lastTime = performance.now();
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    function tick() {
      if (disposed || document.hidden) return;
      const now = performance.now();
      const dt = Math.min(0.06, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Apply subtle visual tilt if wheel_tilt > 0 in Admin Physics
      const { wheelTilt: tiltVal, tiltPocket: tiltIdx } = wheelTiltRef.current;
      const tiltRad = tiltVal * 0.085;
      const tiltDir = tiltIdx * POCKET_ARC;
      wheelRoot.rotation.x = THREE.MathUtils.damp(wheelRoot.rotation.x, Math.sin(tiltDir) * tiltRad, 4, dt);
      wheelRoot.rotation.z = THREE.MathUtils.damp(wheelRoot.rotation.z, -Math.cos(tiltDir) * tiltRad, 4, dt);

      const anim = spinAnimStateRef.current;
      if (anim.running) {
        anim.elapsed += dt;
        const t = Math.min(anim.elapsed, anim.totalDuration);

        // Rotor rotates smoothly counter-clockwise (+)
        rotorAngle = anim.rotorStart + anim.rotorOmega * t - 0.5 * anim.rotorFriction * t * t;
        rotorGroup.rotation.y = rotorAngle;

        const targetLocalAngle = anim.targetPocketIndex * POCKET_ARC;
        const targetWorldAngle = targetLocalAngle - rotorAngle;

        if (t < anim.dropTime) {
          // Phase 1: High-speed orbit on upper track
          const p = t / anim.dropTime;
          const easeOut = 1 - Math.pow(1 - p, 2.05);
          const ballAngle = anim.ballStart + (anim.ballDropAngle - anim.ballStart) * easeOut;
          const r = 2.66 - 0.06 * p;
          const y = 0.805 - 0.03 * p;
          ballMesh.position.set(Math.cos(ballAngle) * r, y, Math.sin(ballAngle) * r);
          winHighlight.visible = false;

          // Subtle ball rolling tick audio on rim
          const tickStep = Math.floor(Math.abs(ballAngle) / 1.4);
          if (tickStep !== anim.lastTickStep && p > 0.15) {
            anim.lastTickStep = tickStep;
            soundEngine.playBallTick(0.28 * (1 - p * 0.4));
          }
        } else {
          // Phase 2: Drop across deflector apron -> bounce -> settle into exact target pocket
          const u = Math.min(1, (t - anim.dropTime) / anim.settleTime);
          const smoothU = 1 - Math.pow(1 - u, 3);

          // Align shortest angular continuation from ballDropAngle to targetWorldAngle
          let deltaA = targetWorldAngle - anim.ballDropAngle;
          while (deltaA > 0) deltaA -= Math.PI * 2;
          // Add 1 full sweeping spiral turn during drop
          const finalAngle = anim.ballDropAngle + (deltaA - Math.PI * 2) * smoothU;

          // Radius spirals from rim (2.60) into pocket bed (1.32) with damped fret bounce
          const bounceEnv = Math.sin(u * Math.PI * 4.5) * Math.pow(1 - u, 2.2);
          const r = THREE.MathUtils.lerp(2.60, settledPocketRadius, smoothU) + bounceEnv * 0.09;
          const yBase = THREE.MathUtils.lerp(0.77, settledBallY, Math.pow(u, 0.72));
          const yBounce = Math.abs(Math.sin(u * Math.PI * 4.5)) * Math.pow(1 - u, 2.0) * 0.14;

          ballMesh.position.set(Math.cos(finalAngle) * r, yBase + yBounce, Math.sin(finalAngle) * r);

          const bounceStep = Math.floor(u * 6);
          if (bounceStep !== anim.lastTickStep && u < 0.88) {
            anim.lastTickStep = bounceStep;
            soundEngine.playBallTick(0.65 * (1 - u * 0.6));
          }
        }

        if (anim.elapsed >= anim.totalDuration) {
          anim.running = false;
          settledPocketIdx = anim.targetPocketIndex;
          winHighlight.rotation.z = -(settledPocketIdx * POCKET_ARC);
          winHighlight.visible = true;
          soundEngine.playSettle(anim.won);
          onCompleteRef.current(anim.spinId);
        }
      } else {
        // Idle authentic casino coasting rotation; ball rests locked in winning pocket
        rotorAngle += dt * 0.34;
        rotorGroup.rotation.y = rotorAngle;
        const pocketWorldAngle = settledPocketIdx * POCKET_ARC - rotorAngle;
        ballMesh.position.set(
          Math.cos(pocketWorldAngle) * settledPocketRadius,
          settledBallY,
          Math.sin(pocketWorldAngle) * settledPocketRadius,
        );
      }

      // Smooth damped camera preset transitions
      const preset = cameraPresetRef.current;
      if (preset === 'follow') {
        const followAngle = Math.atan2(ballMesh.position.z, ballMesh.position.x);
        _targetPos.set(Math.cos(followAngle) * 4.4, 3.1, Math.sin(followAngle) * 4.4);
        _targetLook.set(ballMesh.position.x * 0.35, 0.35, ballMesh.position.z * 0.35);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, 3.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, 3.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, 3.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, 4.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, 4.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, 4.5, dt);
      } else if (cameraTransitionActiveRef.current) {
        const cfg = CAMERA_PRESETS[preset];
        _targetPos.set(...cfg.pos);
        _targetLook.set(...cfg.look);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, 5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, 5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, 5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, 5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, 5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, 5, dt);
        if (
          camera.position.distanceTo(_targetPos) < 0.03 &&
          controls.target.distanceTo(_targetLook) < 0.02
        ) {
          cameraTransitionActiveRef.current = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      envTexture.dispose();
      mahoganyTex.dispose();
      feltTex.dispose();
      shadowTex.dispose();
      const curMat = numberRingMeshRef.current?.material as THREE.MeshStandardMaterial | undefined;
      curMat?.map?.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
      renderer.dispose();
      rendererRef.current = null;
      numberRingMeshRef.current = null;
    };
  }, []);

  return (
    <div className="relative w-full h-full bg-[#090d11] overflow-hidden select-none">
      <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0B0F13] p-6 text-center">
          <div className="max-w-md border border-white/10 bg-[#141A21] p-6 rounded-xl">
            <p className="text-sm font-semibold text-[#C9A24D]">Vista 3D no disponible</p>
            <p className="mt-2 text-xs text-slate-300">{webglError}</p>
          </div>
        </div>
      )}
    </div>
  );
};
