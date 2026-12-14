import * as THREE from "three";

export type PitchTextureBundle = {
  turfMap: THREE.CanvasTexture;
  turfBump: THREE.CanvasTexture;
  clayMap: THREE.CanvasTexture;
  clayBump: THREE.CanvasTexture;
  soilSideMap: THREE.CanvasTexture;
  basaltMap: THREE.CanvasTexture;
  basaltBump: THREE.CanvasTexture;
  ballMap: THREE.CanvasTexture;
  ballBump: THREE.CanvasTexture;
  ashWoodMap: THREE.CanvasTexture;
  dispose: () => void;
};

function makeNoise(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas context unavailable.");
  }
  return { canvas, ctx };
}

function toTexture(
  canvas: HTMLCanvasElement,
  color: boolean,
  anisotropy: number,
  wrap = false,
) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = anisotropy;
  if (wrap) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  texture.needsUpdate = true;
  return texture;
}

export function createPitchTextures(maxAnisotropy: number): PitchTextureBundle {
  const anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  const rand = makeNoise(202604);

  // 1. Mowed Bangladesh Stadium Turf (Albedo + Bump)
  const turfW = 1024;
  const turfH = 768;
  const turfAlbedo = makeCanvas(turfW, turfH);
  const turfHeight = makeCanvas(turfW, turfH);

  const stripeCount = 16;
  const stripeW = turfW / stripeCount;
  for (let i = 0; i < stripeCount; i += 1) {
    turfAlbedo.ctx.fillStyle = i % 2 === 0 ? "#0e6f4f" : "#0b5c41";
    turfAlbedo.ctx.fillRect(i * stripeW, 0, stripeW + 1, turfH);
  }

  // Subtle cross-cut mow bands & stadium spotlight center falloff
  const crossBands = 10;
  const bandH = turfH / crossBands;
  for (let j = 0; j < crossBands; j += 1) {
    if (j % 2 === 0) {
      turfAlbedo.ctx.fillStyle = "rgba(255, 255, 255, 0.03)";
      turfAlbedo.ctx.fillRect(0, j * bandH, turfW, bandH);
    }
  }

  const vignette = turfAlbedo.ctx.createRadialGradient(
    turfW * 0.5,
    turfH * 0.5,
    turfH * 0.14,
    turfW * 0.5,
    turfH * 0.5,
    turfW * 0.62,
  );
  vignette.addColorStop(0, "rgba(255, 248, 224, 0.09)");
  vignette.addColorStop(0.65, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, "rgba(2, 22, 16, 0.34)");
  turfAlbedo.ctx.fillStyle = vignette;
  turfAlbedo.ctx.fillRect(0, 0, turfW, turfH);

  // Grass blade micro-grain
  turfHeight.ctx.fillStyle = "#808080";
  turfHeight.ctx.fillRect(0, 0, turfW, turfH);
  for (let i = 0; i < 18000; i += 1) {
    const x = rand() * turfW;
    const y = rand() * turfH;
    const bright = rand() > 0.5;
    turfAlbedo.ctx.fillStyle = bright
      ? "rgba(180, 238, 204, 0.08)"
      : "rgba(3, 28, 20, 0.11)";
    turfAlbedo.ctx.fillRect(x, y, 2, 3);

    turfHeight.ctx.fillStyle = bright ? "#a6a6a6" : "#5e5e5e";
    turfHeight.ctx.fillRect(x, y, 2, 3);
  }

  // 30-yard inner fielding circle (two arcs joined by straights)
  turfAlbedo.ctx.save();
  turfAlbedo.ctx.strokeStyle = "rgba(248, 245, 236, 0.72)";
  turfAlbedo.ctx.lineWidth = 4;
  turfAlbedo.ctx.setLineDash([14, 10]);
  const cy = turfH * 0.5;
  const r = turfH * 0.28;
  const leftCx = turfW * 0.37;
  const rightCx = turfW * 0.63;
  turfAlbedo.ctx.beginPath();
  turfAlbedo.ctx.arc(leftCx, cy, r, Math.PI * 0.5, Math.PI * 1.5);
  turfAlbedo.ctx.lineTo(rightCx, cy - r);
  turfAlbedo.ctx.arc(rightCx, cy, r, -Math.PI * 0.5, Math.PI * 0.5);
  turfAlbedo.ctx.closePath();
  turfAlbedo.ctx.stroke();
  turfAlbedo.ctx.restore();

  const turfMap = toTexture(turfAlbedo.canvas, true, anisotropy);
  const turfBump = toTexture(turfHeight.canvas, false, anisotropy);

  // 2. 22-Yard Rolled Clay Pitch Strip + Chalk Creases
  const clayW = 768;
  const clayH = 256;
  const clayAlbedo = makeCanvas(clayW, clayH);
  const clayHeight = makeCanvas(clayW, clayH);

  const clayGrad = clayAlbedo.ctx.createLinearGradient(0, 0, 0, clayH);
  clayGrad.addColorStop(0, "#bfa070");
  clayGrad.addColorStop(0.5, "#d2b88c");
  clayGrad.addColorStop(1, "#b79564");
  clayAlbedo.ctx.fillStyle = clayGrad;
  clayAlbedo.ctx.fillRect(0, 0, clayW, clayH);

  clayHeight.ctx.fillStyle = "#808080";
  clayHeight.ctx.fillRect(0, 0, clayW, clayH);

  // Dry clay texture & roller marks
  for (let i = 0; i < 6500; i += 1) {
    const x = rand() * clayW;
    const y = rand() * clayH;
    const dark = rand() > 0.48;
    clayAlbedo.ctx.fillStyle = dark
      ? "rgba(92, 65, 34, 0.14)"
      : "rgba(255, 245, 224, 0.14)";
    clayAlbedo.ctx.fillRect(x, y, 3, 2);

    clayHeight.ctx.fillStyle = dark ? "#686868" : "#9c9c9c";
    clayHeight.ctx.fillRect(x, y, 2, 2);
  }

  // Worn bowler landing & batter crease footmarks
  for (const fx of [clayW * 0.16, clayW * 0.84]) {
    const patch = clayAlbedo.ctx.createRadialGradient(
      fx,
      clayH * 0.5,
      4,
      fx,
      clayH * 0.5,
      62,
    );
    patch.addColorStop(0, "rgba(104, 74, 41, 0.42)");
    patch.addColorStop(1, "rgba(104, 74, 41, 0)");
    clayAlbedo.ctx.fillStyle = patch;
    clayAlbedo.ctx.fillRect(fx - 64, clayH * 0.15, 128, clayH * 0.7);
  }

  // Painted chalk-white creases
  clayAlbedo.ctx.strokeStyle = "rgba(250, 248, 242, 0.94)";
  clayAlbedo.ctx.lineWidth = 4;
  const drawEndCrease = (bowlX: number, popX: number, dir: 1 | -1) => {
    const ctx = clayAlbedo.ctx;
    ctx.beginPath();
    // Bowling crease
    ctx.moveTo(bowlX, 24);
    ctx.lineTo(bowlX, clayH - 24);
    // Popping crease
    ctx.moveTo(popX, 12);
    ctx.lineTo(popX, clayH - 12);
    // Return creases
    ctx.moveTo(popX, 46);
    ctx.lineTo(bowlX - dir * 32, 46);
    ctx.moveTo(popX, clayH - 46);
    ctx.lineTo(bowlX - dir * 32, clayH - 46);
    ctx.stroke();
  };
  drawEndCrease(76, 128, 1);
  drawEndCrease(clayW - 76, clayW - 128, -1);

  const clayMap = toTexture(clayAlbedo.canvas, true, anisotropy);
  const clayBump = toTexture(clayHeight.canvas, false, anisotropy);

  // 3. Soil Cutaway Side Texture (Turf lip -> Root zone -> Loam -> Sub-soil)
  const sideW = 512;
  const sideH = 128;
  const soilSide = makeCanvas(sideW, sideH);
  const sideGrad = soilSide.ctx.createLinearGradient(0, 0, 0, sideH);
  sideGrad.addColorStop(0, "#0e6a4b");
  sideGrad.addColorStop(0.18, "#0a4c35");
  sideGrad.addColorStop(0.22, "#4b3620");
  sideGrad.addColorStop(0.58, "#6a4c2d");
  sideGrad.addColorStop(1, "#3e2b19");
  soilSide.ctx.fillStyle = sideGrad;
  soilSide.ctx.fillRect(0, 0, sideW, sideH);

  for (let i = 0; i < 2400; i += 1) {
    const x = rand() * sideW;
    const y = 26 + rand() * (sideH - 28);
    soilSide.ctx.fillStyle =
      rand() > 0.5 ? "rgba(220, 190, 150, 0.14)" : "rgba(25, 16, 9, 0.25)";
    soilSide.ctx.fillRect(x, y, 3, 2);
  }
  const soilSideMap = toTexture(soilSide.canvas, true, anisotropy, true);

  // 4. Crushed Basalt Sub-Base (Albedo + Bump)
  const basSize = 512;
  const basaltAlbedo = makeCanvas(basSize, basSize);
  const basaltHeight = makeCanvas(basSize, basSize);
  basaltAlbedo.ctx.fillStyle = "#1d2723";
  basaltAlbedo.ctx.fillRect(0, 0, basSize, basSize);
  basaltHeight.ctx.fillStyle = "#7a7a7a";
  basaltHeight.ctx.fillRect(0, 0, basSize, basSize);

  for (let i = 0; i < 9500; i += 1) {
    const x = rand() * basSize;
    const y = rand() * basSize;
    const r = 1 + rand() * 3.2;
    const shade = rand();
    basaltAlbedo.ctx.fillStyle =
      shade > 0.68
        ? "rgba(74, 92, 84, 0.5)"
        : shade > 0.34
          ? "rgba(44, 58, 52, 0.55)"
          : "rgba(14, 20, 18, 0.65)";
    basaltAlbedo.ctx.fillRect(x, y, r, r);

    basaltHeight.ctx.fillStyle = shade > 0.5 ? "#adadad" : "#4b4b4b";
    basaltHeight.ctx.fillRect(x, y, r, r);
  }
  const basaltMap = toTexture(basaltAlbedo.canvas, true, anisotropy, true);
  const basaltBump = toTexture(basaltHeight.canvas, false, anisotropy, true);

  // 5. Glossy Crimson Leather Cricket Ball with Raised Stitched Equator Seam
  const ballW = 512;
  const ballH = 256;
  const ballAlbedo = makeCanvas(ballW, ballH);
  const ballHeight = makeCanvas(ballW, ballH);

  const leatherGrad = ballAlbedo.ctx.createLinearGradient(0, 0, 0, ballH);
  leatherGrad.addColorStop(0, "#8f0c1d");
  leatherGrad.addColorStop(0.45, "#c6172d");
  leatherGrad.addColorStop(0.55, "#c6172d");
  leatherGrad.addColorStop(1, "#8f0c1d");
  ballAlbedo.ctx.fillStyle = leatherGrad;
  ballAlbedo.ctx.fillRect(0, 0, ballW, ballH);

  ballHeight.ctx.fillStyle = "#787878";
  ballHeight.ctx.fillRect(0, 0, ballW, ballH);

  for (let i = 0; i < 4200; i += 1) {
    const x = rand() * ballW;
    const y = rand() * ballH;
    ballAlbedo.ctx.fillStyle =
      rand() > 0.5 ? "rgba(255, 160, 170, 0.06)" : "rgba(45, 2, 8, 0.12)";
    ballAlbedo.ctx.fillRect(x, y, 2, 2);
    ballHeight.ctx.fillStyle = rand() > 0.5 ? "#858585" : "#6c6c6c";
    ballHeight.ctx.fillRect(x, y, 2, 2);
  }

  // Equator seam ridge & twin white stitch rows
  const eqY = ballH * 0.5;
  ballAlbedo.ctx.fillStyle = "rgba(62, 6, 13, 0.8)";
  ballAlbedo.ctx.fillRect(0, eqY - 12, ballW, 24);
  ballHeight.ctx.fillStyle = "#525252";
  ballHeight.ctx.fillRect(0, eqY - 12, ballW, 24);

  // Central seam ridge
  ballAlbedo.ctx.fillStyle = "#e62c44";
  ballAlbedo.ctx.fillRect(0, eqY - 2.5, ballW, 5);
  ballHeight.ctx.fillStyle = "#cfcfcf";
  ballHeight.ctx.fillRect(0, eqY - 2.5, ballW, 5);

  // Double-row white stitches
  ballAlbedo.ctx.fillStyle = "#fbf8f0";
  ballHeight.ctx.fillStyle = "#ffffff";
  for (let x = 4; x < ballW; x += 12) {
    ballAlbedo.ctx.fillRect(x, eqY - 9, 7, 3.5);
    ballAlbedo.ctx.fillRect(x + 4, eqY + 5.5, 7, 3.5);
    ballHeight.ctx.fillRect(x, eqY - 9, 7, 3.5);
    ballHeight.ctx.fillRect(x + 4, eqY + 5.5, 7, 3.5);
  }

  const ballMap = toTexture(ballAlbedo.canvas, true, anisotropy, true);
  const ballBump = toTexture(ballHeight.canvas, false, anisotropy, true);

  // 6. English Ash Wood Grain for 3D Stumps
  const ash = makeCanvas(128, 256);
  ash.ctx.fillStyle = "#ebd3a7";
  ash.ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 420; i += 1) {
    const x = rand() * 128;
    ash.ctx.fillStyle =
      rand() > 0.5 ? "rgba(168, 132, 82, 0.24)" : "rgba(255, 247, 228, 0.22)";
    ash.ctx.fillRect(x, 0, 1.5, 256);
  }
  const ashWoodMap = toTexture(ash.canvas, true, anisotropy);

  return {
    turfMap,
    turfBump,
    clayMap,
    clayBump,
    soilSideMap,
    basaltMap,
    basaltBump,
    ballMap,
    ballBump,
    ashWoodMap,
    dispose: () => {
      turfMap.dispose();
      turfBump.dispose();
      clayMap.dispose();
      clayBump.dispose();
      soilSideMap.dispose();
      basaltMap.dispose();
      basaltBump.dispose();
      ballMap.dispose();
      ballBump.dispose();
      ashWoodMap.dispose();
    },
  };
}
