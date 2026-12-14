"use client";

import { useEffect, useRef } from "react";
import { useReducedMotion, type MotionValue } from "framer-motion";
import * as THREE from "three";

import styles from "./exploded-pitch-3d.module.css";
import { createPitchTextures } from "./pitch-3d-textures";

type ExplodedPitch3DProps = {
  progress: MotionValue<number>;
};

const SLAB_W = 5.4;
const SLAB_D = 3.7;
const CORNER_R = 0.48;

function createRoundedRectShape(width: number, depth: number, radius: number) {
  const hw = width / 2;
  const hd = depth / 2;
  const r = Math.min(radius, hw, hd);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  return shape;
}

function createRoundedSlabGeometry(
  width: number,
  depth: number,
  height: number,
  radius: number,
  bevel: number,
) {
  const shape = createRoundedRectShape(width, depth, radius);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 20,
  });

  geometry.rotateX(-Math.PI / 2);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box) {
    const centerY = (box.min.y + box.max.y) / 2;
    geometry.translate(0, -centerY, 0);
  }
  geometry.computeBoundingBox();

  const finalBox = geometry.boundingBox;
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  if (finalBox && pos && uv) {
    const spanX = Math.max(0.0001, finalBox.max.x - finalBox.min.x);
    const spanY = Math.max(0.0001, finalBox.max.y - finalBox.min.y);
    const spanZ = Math.max(0.0001, finalBox.max.z - finalBox.min.z);

    for (const group of geometry.groups) {
      const end = group.start + group.count;
      for (let i = group.start; i < end; i += 1) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);

        if (group.materialIndex === 0) {
          uv.setXY(
            i,
            (vx - finalBox.min.x) / spanX,
            1 - (vz - finalBox.min.z) / spanZ,
          );
        } else {
          uv.setXY(
            i,
            (vx + vz) * 0.25,
            (vy - finalBox.min.y) / spanY,
          );
        }
      }
    }
    uv.needsUpdate = true;
  }

  return geometry;
}

function createOvalRingGeometry(
  outerW: number,
  outerD: number,
  innerW: number,
  innerD: number,
  height: number,
) {
  const outer = createRoundedRectShape(outerW, outerD, 0.56);
  const inner = createRoundedRectShape(innerW, innerD, 0.44);
  outer.holes.push(inner);

  const geometry = new THREE.ExtrudeGeometry(outer, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 24,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.computeBoundingBox();
  if (geometry.boundingBox) {
    const cy = (geometry.boundingBox.min.y + geometry.boundingBox.max.y) / 2;
    geometry.translate(0, -cy, 0);
  }
  return geometry;
}

function evaluateDeliveryArc(t: number, out: THREE.Vector3) {
  const bounceT = 0.56;
  const bounceX = 0.44;
  const bounceY = 0.17;
  const bounceZ = 0.01;

  if (t <= bounceT) {
    const u = t / bounceT;
    const x = THREE.MathUtils.lerp(-1.34, bounceX, u);
    const z = THREE.MathUtils.lerp(0.08, bounceZ, u);
    // Gravity drop from bowler's release height down to clay bounce
    const y = THREE.MathUtils.lerp(0.78, bounceY, u * u * 0.85 + u * 0.15);
    out.set(x, y, z);
    return out;
  }

  const u = (t - bounceT) / (1 - bounceT);
  const x = THREE.MathUtils.lerp(bounceX, 1.38, u);
  const z = THREE.MathUtils.lerp(bounceZ, -0.11, u * u * 0.6 + u * 0.4);
  // Crisp post-bounce lift with slight deceleration at apex
  const y = bounceY + 0.35 * Math.sin(u * Math.PI * 0.56);
  out.set(x, y, z);
  return out;
}

export function ExplodedPitch3D({ progress }: ExplodedPitch3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fallbackRef = useRef<HTMLParagraphElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      canvas.hidden = true;
      if (fallbackRef.current) fallbackRef.current.hidden = false;
      return;
    }

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const textures = track(
      createPitchTextures(renderer.capabilities.getMaxAnisotropy()),
    );

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(36, 1.25, 0.1, 45);
    const lookTarget = new THREE.Vector3(0, 0.25, 0);

    // Studio & Stadium Lighting
    const hemiLight = new THREE.HemisphereLight(0xdff5ea, 0x05251c, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e0, 2.5);
    keyLight.position.set(4.5, 8.2, 4.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -4.2;
    keyLight.shadow.camera.right = 4.2;
    keyLight.shadow.camera.top = 4.2;
    keyLight.shadow.camera.bottom = -4.2;
    keyLight.shadow.bias = -0.0006;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8de0bc, 0.75);
    rimLight.position.set(-5.2, 3.6, -4.5);
    scene.add(rimLight);

    const crimsonAccent = new THREE.PointLight(0xf42a41, 1.35, 10, 1.6);
    crimsonAccent.position.set(1.2, 1.2, 2.2);
    scene.add(crimsonAccent);

    const root = new THREE.Group();
    scene.add(root);

    // =========================================================================
    // LAYER 1: Crushed Basalt Sub-Base & 3D Herringbone Drainage Pipes
    // =========================================================================
    const foundationGroup = new THREE.Group();
    root.add(foundationGroup);

    const basaltSlabGeo = track(
      createRoundedSlabGeometry(SLAB_W, SLAB_D, 0.24, CORNER_R, 0.03),
    );
    const basaltMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.basaltMap,
        bumpMap: textures.basaltBump,
        bumpScale: 0.035,
        roughness: 0.9,
        metalness: 0.08,
      }),
    );
    const basaltSlab = new THREE.Mesh(basaltSlabGeo, [basaltMat, basaltMat]);
    basaltSlab.receiveShadow = true;
    basaltSlab.castShadow = true;
    foundationGroup.add(basaltSlab);

    const pipeMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x4b5c55,
        roughness: 0.42,
        metalness: 0.58,
      }),
    );
    const spinePipeGeo = track(new THREE.CylinderGeometry(0.05, 0.05, 4.4, 16));
    spinePipeGeo.rotateZ(Math.PI / 2);
    const spinePipe = new THREE.Mesh(spinePipeGeo, pipeMat);
    spinePipe.position.y = 0.14;
    spinePipe.castShadow = true;
    foundationGroup.add(spinePipe);

    const branchGeo = track(new THREE.CylinderGeometry(0.028, 0.028, 1.25, 12));
    branchGeo.rotateZ(Math.PI / 2);
    for (const bx of [-1.25, 0, 1.25]) {
      for (const dir of [-1, 1]) {
        const branch = new THREE.Mesh(branchGeo, pipeMat);
        branch.position.set(bx + 0.35, 0.135, dir * 0.48);
        branch.rotation.y = dir * 0.72;
        branch.castShadow = true;
        foundationGroup.add(branch);
      }
    }

    // =========================================================================
    // LAYER 2: Thick Mowed Stadium Turf Cutaway, 3D Boundary Rope & Clay Pitch
    // =========================================================================
    const turfGroup = new THREE.Group();
    root.add(turfGroup);

    const turfSlabGeo = track(
      createRoundedSlabGeometry(SLAB_W, SLAB_D, 0.32, CORNER_R, 0.025),
    );
    const turfTopMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.turfMap,
        bumpMap: textures.turfBump,
        bumpScale: 0.025,
        roughness: 0.86,
        metalness: 0.02,
      }),
    );
    const soilSideMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.soilSideMap,
        roughness: 0.94,
        metalness: 0.02,
      }),
    );
    const turfSlab = new THREE.Mesh(turfSlabGeo, [turfTopMat, soilSideMat]);
    turfSlab.receiveShadow = true;
    turfSlab.castShadow = true;
    turfGroup.add(turfSlab);

    // Raised 3D Rolled Clay 22-Yard Pitch Strip
    const clayGeo = track(new THREE.BoxGeometry(2.96, 0.04, 0.78));
    const clayTopMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.clayMap,
        bumpMap: textures.clayBump,
        bumpScale: 0.018,
        roughness: 0.92,
        metalness: 0.02,
      }),
    );
    const clayEdgeMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x8f7149,
        roughness: 0.95,
      }),
    );
    const clayPitch = new THREE.Mesh(clayGeo, [
      clayEdgeMat,
      clayEdgeMat,
      clayTopMat,
      clayEdgeMat,
      clayEdgeMat,
      clayEdgeMat,
    ]);
    clayPitch.position.y = 0.185;
    clayPitch.receiveShadow = true;
    clayPitch.castShadow = true;
    turfGroup.add(clayPitch);

    // 3D Cylindrical White Boundary Rope sitting cleanly around the outfield
    const ropePts: THREE.Vector3[] = [];
    const ropeSegments = 64;
    for (let i = 0; i <= ropeSegments; i += 1) {
      const a = (i / ropeSegments) * Math.PI * 2;
      ropePts.push(new THREE.Vector3(Math.cos(a) * 2.38, 0.195, Math.sin(a) * 1.54));
    }
    const ropeCurve = new THREE.CatmullRomCurve3(ropePts, true);
    const ropeGeo = track(new THREE.TubeGeometry(ropeCurve, 72, 0.026, 8, true));
    const ropeMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf8f5ec,
        roughness: 0.55,
      }),
    );
    const boundaryRope = new THREE.Mesh(ropeGeo, ropeMat);
    boundaryRope.castShadow = true;
    boundaryRope.receiveShadow = true;
    turfGroup.add(boundaryRope);

    // =========================================================================
    // LAYER 3: 3D Ash-Wood Stumps, Bails & Subtle Blueprint Frame
    // =========================================================================
    const stumpsGroup = new THREE.Group();
    root.add(stumpsGroup);

    const ashMat = track(
      new THREE.MeshStandardMaterial({
        map: textures.ashWoodMap,
        roughness: 0.45,
        metalness: 0.04,
      }),
    );
    const bailCrimsonMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf42a41,
        roughness: 0.35,
      }),
    );

    const stumpGeo = track(new THREE.CylinderGeometry(0.022, 0.024, 0.44, 14));
    const bailGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 0.095, 10));
    bailGeo.rotateX(Math.PI / 2);

    for (const endX of [-1.22, 1.22]) {
      for (const sz of [-0.095, 0, 0.095]) {
        const stump = new THREE.Mesh(stumpGeo, ashMat);
        stump.position.set(endX, 0.22, sz);
        stump.castShadow = true;
        stump.receiveShadow = true;
        stumpsGroup.add(stump);
      }

      for (const bz of [-0.047, 0.047]) {
        const bail = new THREE.Mesh(bailGeo, bailCrimsonMat);
        bail.position.set(endX, 0.448, bz);
        bail.castShadow = true;
        stumpsGroup.add(bail);
      }
    }

    // Translucent pitch outline rim that fades in smoothly when layers separate
    const blueprintGeo = track(new THREE.EdgesGeometry(track(new THREE.BoxGeometry(3.04, 0.02, 0.86))));
    const blueprintMat = track(
      new THREE.LineBasicMaterial({
        color: 0xf8f5ec,
        transparent: true,
        opacity: 0,
      }),
    );
    const blueprintOutline = new THREE.LineSegments(blueprintGeo, blueprintMat);
    stumpsGroup.add(blueprintOutline);

    // =========================================================================
    // LAYER 4: True 3D Spinning Leather Cricket Ball + Parabolic Bounce Arc
    // =========================================================================
    const ballFlightGroup = new THREE.Group();
    root.add(ballFlightGroup);

    const arcSamples: THREE.Vector3[] = [];
    for (let i = 0; i <= 64; i += 1) {
      arcSamples.push(evaluateDeliveryArc(i / 64, new THREE.Vector3()));
    }
    const arcCurve = new THREE.CatmullRomCurve3(arcSamples);
    const arcTubeGeo = track(new THREE.TubeGeometry(arcCurve, 72, 0.016, 8, false));
    const arcTubeMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf42a41,
        emissive: 0xc91f35,
        emissiveIntensity: 0.75,
        transparent: true,
        opacity: 0.78,
        roughness: 0.3,
      }),
    );
    const arcTube = new THREE.Mesh(arcTubeGeo, arcTubeMat);
    ballFlightGroup.add(arcTube);

    // Good-length pitch map zone ring at bounce coordinate
    const bounceRingGeo = track(new THREE.RingGeometry(0.06, 0.14, 32));
    bounceRingGeo.rotateX(-Math.PI / 2);
    const bounceRingMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xf42a41,
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
      }),
    );
    const bounceRing = new THREE.Mesh(bounceRingGeo, bounceRingMat);
    bounceRing.position.set(0.44, 0.015, 0.01);
    ballFlightGroup.add(bounceRing);

    // Dynamic contact shadow right beneath the ball
    const ballShadowGeo = track(new THREE.CircleGeometry(0.16, 24));
    ballShadowGeo.rotateX(-Math.PI / 2);
    const ballShadowMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x02120e,
        transparent: true,
        opacity: 0.42,
      }),
    );
    const ballGroundShadow = new THREE.Mesh(ballShadowGeo, ballShadowMat);
    ballGroundShadow.position.y = 0.014;
    ballFlightGroup.add(ballGroundShadow);

    // True 3D Glossy Crimson Leather Cricket Ball
    const ballGeo = track(new THREE.SphereGeometry(0.17, 36, 36));
    const ballMat = track(
      new THREE.MeshPhysicalMaterial({
        map: textures.ballMap,
        bumpMap: textures.ballBump,
        bumpScale: 0.018,
        roughness: 0.24,
        metalness: 0.04,
        clearcoat: 0.72,
        clearcoatRoughness: 0.18,
      }),
    );
    const cricketBall = new THREE.Mesh(ballGeo, ballMat);
    cricketBall.castShadow = true;
    cricketBall.receiveShadow = true;
    ballFlightGroup.add(cricketBall);

    // =========================================================================
    // LAYER 5: 3D Stadium Perimeter Ring & 4 Floodlight Towers
    // =========================================================================
    const canopyGroup = new THREE.Group();
    root.add(canopyGroup);

    const canopyRingGeo = track(
      createOvalRingGeometry(SLAB_W + 0.12, SLAB_D + 0.12, SLAB_W - 0.34, SLAB_D - 0.34, 0.08),
    );
    const canopyRingMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x083b2e,
        roughness: 0.42,
        metalness: 0.35,
      }),
    );
    const canopyRing = new THREE.Mesh(canopyRingGeo, canopyRingMat);
    canopyRing.castShadow = true;
    canopyGroup.add(canopyRing);

    const mastGeo = track(new THREE.CylinderGeometry(0.032, 0.05, 0.92, 10));
    const mastMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xc5d0ca,
        roughness: 0.38,
        metalness: 0.65,
      }),
    );
    const headGeo = track(new THREE.BoxGeometry(0.32, 0.14, 0.08));
    const headPanelMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xfff8e6,
        emissive: 0xfff2cf,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      }),
    );
    const beamConeGeo = track(new THREE.ConeGeometry(0.95, 2.2, 24, 1, true));
    beamConeGeo.translate(0, -1.1, 0);
    const beamConeMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xfff6dc,
        transparent: true,
        opacity: 0.06,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );

    const towerPositions: Array<[number, number]> = [
      [-2.35, -1.48],
      [2.35, -1.48],
      [-2.35, 1.48],
      [2.35, 1.48],
    ];

    for (const [tx, tz] of towerPositions) {
      const tower = new THREE.Group();
      tower.position.set(tx, 0.04, tz);
      canopyGroup.add(tower);
      tower.updateMatrixWorld(true);

      const mast = new THREE.Mesh(mastGeo, mastMat);
      mast.position.y = 0.46;
      mast.castShadow = true;
      tower.add(mast);

      const head = new THREE.Mesh(headGeo, [
        mastMat,
        mastMat,
        mastMat,
        mastMat,
        headPanelMat,
        mastMat,
      ]);
      head.position.y = 0.94;
      tower.add(head);
      head.updateMatrixWorld(true);
      head.lookAt(0, 0.05, 0);

      const cone = new THREE.Mesh(beamConeGeo, beamConeMat);
      cone.position.y = 0.92;
      cone.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, -1, 0),
        new THREE.Vector3(-tx, -0.96, -tz).normalize(),
      );
      tower.add(cone);
    }

    // Subtle Vertical Corner Guide Lines (fade in only as layers explode)
    const guideMat = track(
      new THREE.LineBasicMaterial({
        color: 0xf8f5ec,
        transparent: true,
        opacity: 0,
      }),
    );
    for (const [gx, gz] of towerPositions) {
      const lineGeo = track(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(gx, -1.42, gz),
          new THREE.Vector3(gx, 2.02, gz),
        ]),
      );
      root.add(new THREE.Line(lineGeo, guideMat));
    }

    // =========================================================================
    // Viewport Sizing, Pointer Interaction & Scroll Animation Loop
    // =========================================================================
    let viewportAspect = 1.25;
    const resize = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width <= 0 || height <= 0) return;
      viewportAspect = width / height;
      camera.aspect = viewportAspect;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    let targetYaw = 0;
    let targetPitch = 0;
    let currentYaw = 0;
    let currentPitch = 0;

    const handlePointerMove = (event: PointerEvent) => {
      if (reduceMotion || event.pointerType !== "mouse") return;
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;
      targetYaw = nx * 0.28;
      targetPitch = -ny * 0.14;
    };

    const handlePointerLeave = () => {
      targetYaw = 0;
      targetPitch = 0;
    };

    container.addEventListener("pointermove", handlePointerMove);
    container.addEventListener("pointerleave", handlePointerLeave);

    let currentExplode = reduceMotion ? 0.85 : 0;
    let deliveryPhase = 0.28;
    let lastTime = performance.now();
    let rafId = 0;
    const ballPos = new THREE.Vector3();

    const updateSceneFrame = (dt: number) => {
      const scrollVal = Math.min(Math.max(progress.get(), 0), 1);
      const targetExplode = reduceMotion
        ? 0.85
        : THREE.MathUtils.clamp((scrollVal - 0.05) / 0.85, 0, 1);

      currentExplode = THREE.MathUtils.lerp(
        currentExplode,
        targetExplode,
        Math.min(1, dt * 8),
      );
      currentYaw = THREE.MathUtils.lerp(currentYaw, targetYaw, Math.min(1, dt * 7));
      currentPitch = THREE.MathUtils.lerp(
        currentPitch,
        targetPitch,
        Math.min(1, dt * 7),
      );

      // Explode layers smoothly along Y from realistic assembled diorama to 5 separated strata
      foundationGroup.position.y = THREE.MathUtils.lerp(-0.29, -1.42, currentExplode);
      turfGroup.position.y = THREE.MathUtils.lerp(0, -0.50, currentExplode);
      stumpsGroup.position.y = THREE.MathUtils.lerp(0.205, 0.36, currentExplode);
      ballFlightGroup.position.y = THREE.MathUtils.lerp(0.205, 1.18, currentExplode);
      canopyGroup.position.y = THREE.MathUtils.lerp(0.18, 1.98, currentExplode);

      const guideAlpha = THREE.MathUtils.smoothstep(currentExplode, 0.14, 0.45);
      guideMat.opacity = guideAlpha * 0.32;
      blueprintMat.opacity = guideAlpha * 0.55;

      // Animate spinning 3D crimson leather cricket ball along parabolic arc
      if (!reduceMotion) {
        deliveryPhase = (deliveryPhase + dt / 2.85) % 1;
      }
      evaluateDeliveryArc(deliveryPhase, ballPos);
      cricketBall.position.copy(ballPos);
      if (!reduceMotion) {
        cricketBall.rotation.z -= dt * 13.5;
        cricketBall.rotation.x += dt * 3.8;
        cricketBall.rotation.y += dt * 1.4;
      }

      // Ground contact shadow beneath the ball
      ballGroundShadow.position.x = ballPos.x;
      ballGroundShadow.position.z = ballPos.z;
      const heightRatio = THREE.MathUtils.clamp((ballPos.y - 0.17) / 0.65, 0, 1);
      const shadowScale = THREE.MathUtils.lerp(1.08, 0.55, heightRatio);
      ballGroundShadow.scale.setScalar(shadowScale);
      ballShadowMat.opacity = THREE.MathUtils.lerp(0.55, 0.18, heightRatio);

      // Expanding bounce ripple timed to good-length pitch impact
      const rippleWindow =
        deliveryPhase >= 0.54 ? Math.min(1, (deliveryPhase - 0.54) / 0.34) : 0;
      const rippleScale = 0.6 + rippleWindow * 1.9;
      bounceRing.scale.setScalar(rippleScale);
      bounceRingMat.opacity =
        deliveryPhase >= 0.54 ? (1 - rippleWindow) * 0.85 : 0.18;

      // Smooth 3D camera orbit & distance (auto-fits narrow mobile screens!)
      const narrowPullback =
        viewportAspect < 1.2 ? (1.2 - viewportAspect) * 5.6 : 0;
      const radius =
        THREE.MathUtils.lerp(8.95, 10.4, currentExplode) + narrowPullback;
      const azimuth =
        THREE.MathUtils.lerp(-0.62, -0.44, currentExplode) + currentYaw;
      const elevation =
        THREE.MathUtils.lerp(0.64, 0.48, currentExplode) + currentPitch;

      const horizontal = radius * Math.cos(elevation);
      camera.position.set(
        Math.sin(azimuth) * horizontal,
        radius * Math.sin(elevation) + THREE.MathUtils.lerp(0.18, 0.28, currentExplode),
        Math.cos(azimuth) * horizontal,
      );
      lookTarget.y = THREE.MathUtils.lerp(0.18, 0.25, currentExplode);
      camera.lookAt(lookTarget);

      renderer.render(scene, camera);
    };

    updateSceneFrame(0.016);

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      updateSceneFrame(dt);
      rafId = window.requestAnimationFrame(tick);
    };

    if (!reduceMotion) {
      rafId = window.requestAnimationFrame(tick);
    }

    const unsubscribe = progress.on("change", () => {
      if (reduceMotion) {
        updateSceneFrame(0.016);
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      unsubscribe();
      resizeObserver.disconnect();
      container.removeEventListener("pointermove", handlePointerMove);
      container.removeEventListener("pointerleave", handlePointerLeave);
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
    };
  }, [progress, reduceMotion]);

  return (
    <div
      ref={containerRef}
      className={styles.stage}
      role="img"
      aria-label="Interactive 3D cricket stadium diorama with thick soil cutaway, mowed turf, raised clay wicket, upright wooden stumps, floodlight towers, and a spinning red leather cricket ball that separates into five architectural layers on scroll."
    >
      <div aria-hidden="true" className={styles.halo} />
      <canvas ref={canvasRef} className={styles.canvas} />
      <p
        ref={fallbackRef}
        hidden
        className="grid h-full place-items-center rounded-2xl border border-white/15 bg-black/20 p-6 text-center text-sm text-white/75"
      >
        3D stadium preview requires WebGL acceleration in your browser.
      </p>
    </div>
  );
}
