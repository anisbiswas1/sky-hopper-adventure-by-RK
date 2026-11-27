/**
 * Procedural Rigged 3D Character GLB Generator
 * Generates 16 distinct, articulated, rigged & animated .glb models
 * in public/assets/characters/<id>/character.glb + 512x512 SVG fallback posters.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

// Polyfill FileReader for GLTFExporter binary export in Node.js
if (typeof globalThis.FileReader === "undefined") {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = buf;
        if (this.onloadend) this.onloadend({ target: this });
        if (this.onload) this.onload({ target: this });
      }).catch((err) => {
        if (this.onerror) this.onerror(err);
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        const b64 = Buffer.from(buf).toString("base64");
        this.result = `data:${blob.type || "application/octet-stream"};base64,${b64}`;
        if (this.onloadend) this.onloadend({ target: this });
        if (this.onload) this.onload({ target: this });
      }).catch((err) => {
        if (this.onerror) this.onerror(err);
      });
    }
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_ROOT = path.resolve(__dirname, "../public/assets/characters");

function mat(color, roughness = 0.55, metalness = 0.05, emissive = null, emissiveIntensity = 0) {
  const opts = { color, roughness, metalness };
  if (emissive !== null) {
    opts.emissive = emissive;
    opts.emissiveIntensity = emissiveIntensity;
  }
  return new THREE.MeshStandardMaterial(opts);
}

function addEyes(headBone, {
  x = 0.14, y = 0.04, z = 0.27, radius = 0.065,
  eyeColor = 0x111827, irisColor = null, glow = false, thirdEye = false,
} = {}) {
  const scleraMat = glow
    ? mat(eyeColor, 0.2, 0.1, eyeColor, 1.4)
    : mat(0xffffff, 0.2, 0.0);
  const pupilMat = mat(irisColor ?? eyeColor, 0.15, 0.1);
  const highlightMat = mat(0xffffff, 0.1, 0, 0xffffff, 0.6);

  const positions = thirdEye ? [[-x, y, z], [x, y, z], [0, y + 0.14, z * 0.96]] : [[-x, y, z], [x, y, z]];
  for (const [ex, ey, ez] of positions) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 10), scleraMat);
    eye.position.set(ex, ey, ez);
    headBone.add(eye);
    if (!glow) {
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.58, 10, 8), pupilMat);
      pupil.position.set(ex, ey, ez + radius * 0.52);
      headBone.add(pupil);

      const shine = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.24, 8, 6), highlightMat);
      shine.position.set(ex + radius * 0.22, ey + radius * 0.24, ez + radius * 0.88);
      headBone.add(shine);
    }
  }
}

function createRigSkeleton() {
  const root = new THREE.Group();
  root.name = "CharacterRoot";

  const hip = new THREE.Bone();
  hip.name = "Hip";
  hip.position.set(0, 0.65, 0);
  root.add(hip);

  const torso = new THREE.Bone();
  torso.name = "Torso";
  torso.position.set(0, 0.05, 0);
  hip.add(torso);

  const head = new THREE.Bone();
  head.name = "Head";
  head.position.set(0, 0.52, 0);
  torso.add(head);

  const armL = new THREE.Bone();
  armL.name = "ArmL";
  armL.position.set(-0.32, 0.34, 0);
  torso.add(armL);

  const armR = new THREE.Bone();
  armR.name = "ArmR";
  armR.position.set(0.32, 0.34, 0);
  torso.add(armR);

  const legL = new THREE.Bone();
  legL.name = "LegL";
  legL.position.set(-0.15, -0.05, 0);
  hip.add(legL);

  const legR = new THREE.Bone();
  legR.name = "LegR";
  legR.position.set(0.15, -0.05, 0);
  hip.add(legR);

  const tail = new THREE.Bone();
  tail.name = "Tail";
  tail.position.set(0, 0.05, -0.26);
  hip.add(tail);

  const wingL = new THREE.Bone();
  wingL.name = "WingL";
  wingL.position.set(-0.26, 0.28, -0.1);
  torso.add(wingL);

  const wingR = new THREE.Bone();
  wingR.name = "WingR";
  wingR.position.set(0.26, 0.28, -0.1);
  torso.add(wingR);

  return { root, hip, torso, head, armL, armR, legL, legR, tail, wingL, wingR };
}

function addStandardLimbs(bones, {
  armColor, legColor, footColor, handColor,
  armRadius = 0.075, armLen = 0.34, legRadius = 0.09, legLen = 0.42,
  roughness = 0.55, metalness = 0.05,
}) {
  const armMat = mat(armColor, roughness, metalness);
  const handMat = mat(handColor ?? armColor, roughness, metalness);
  const legMat = mat(legColor, roughness, metalness);
  const footMat = mat(footColor ?? legColor, roughness, metalness);

  for (const side of ["L", "R"]) {
    const armBone = side === "L" ? bones.armL : bones.armR;
    const armMesh = new THREE.Mesh(new THREE.CapsuleGeometry(armRadius, armLen * 0.65, 6, 10), armMat);
    armMesh.position.y = -armLen * 0.45;
    armBone.add(armMesh);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(armRadius * 1.15, 10, 8), handMat);
    hand.position.y = -armLen * 0.85;
    armBone.add(hand);

    const legBone = side === "L" ? bones.legL : bones.legR;
    const legMesh = new THREE.Mesh(new THREE.CapsuleGeometry(legRadius, legLen * 0.6, 6, 10), legMat);
    legMesh.position.y = -legLen * 0.45;
    legBone.add(legMesh);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(legRadius * 2.1, legRadius * 1.1, legRadius * 3.0), footMat);
    foot.position.set(0, -legLen * 0.92, legRadius * 0.55);
    legBone.add(foot);
  }
}

/* ============================================================================
   16 UNIQUE CHARACTER BUILDERS
   ============================================================================ */
const BUILDERS = {
  chick(b) {
    const yellow = mat(0xffd93b, 0.65);
    const orange = mat(0xff8c24, 0.5);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.36, 18, 14), yellow);
    body.scale.set(1.0, 1.05, 0.95);
    body.position.y = 0.22;
    b.torso.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 14), yellow);
    head.position.y = 0.05;
    b.head.position.y = 0.48;
    b.head.add(head);

    // Crest tuft
    for (let i = 0; i < 3; i++) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 8), yellow);
      tuft.position.set((i - 1) * 0.05, 0.34, 0);
      tuft.rotation.z = (1 - i) * 0.25;
      b.head.add(tuft);
    }

    // Beak
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.18, 10), orange);
    beak.rotation.x = Math.PI * 0.5;
    beak.position.set(0, 0.0, 0.32);
    b.head.add(beak);

    addEyes(b.head, { x: 0.12, y: 0.09, z: 0.23, radius: 0.055 });

    // Little wings
    b.armL.position.set(-0.34, 0.26, 0);
    b.armR.position.set(0.34, 0.26, 0);
    for (const arm of [b.armL, b.armR]) {
      const w = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), yellow);
      w.scale.set(0.55, 1.2, 0.85);
      w.position.y = -0.06;
      arm.add(w);
    }

    // Little orange legs & webbed feet
    b.hip.position.y = 0.42;
    for (const leg of [b.legL, b.legR]) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 8), orange);
      stick.position.y = -0.14;
      leg.add(stick);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.22), orange);
      foot.position.set(0, -0.26, 0.06);
      leg.add(foot);
    }
  },

  penguin(b) {
    const dark = mat(0x23293a, 0.5);
    const white = mat(0xf8fafc, 0.6);
    const orange = mat(0xff8c24, 0.45);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.34, 10, 16), dark);
    body.position.y = 0.25;
    b.torso.add(body);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 12), white);
    belly.scale.set(0.92, 1.2, 0.65);
    belly.position.set(0, 0.22, 0.16);
    b.torso.add(belly);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 14), dark);
    head.position.y = 0.06;
    b.head.position.y = 0.56;
    b.head.add(head);

    const facePatch = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), white);
    facePatch.scale.set(0.95, 0.85, 0.6);
    facePatch.position.set(0, 0.03, 0.13);
    b.head.add(facePatch);

    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.16, 10), orange);
    beak.rotation.x = Math.PI * 0.5;
    beak.position.set(0, -0.01, 0.31);
    b.head.add(beak);

    addEyes(b.head, { x: 0.11, y: 0.09, z: 0.23, radius: 0.05 });

    // Flippers
    b.armL.position.set(-0.32, 0.34, 0);
    b.armR.position.set(0.32, 0.34, 0);
    for (const [arm, sign] of [[b.armL, -1], [b.armR, 1]]) {
      const flipper = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.16), dark);
      flipper.position.set(sign * 0.02, -0.14, 0);
      flipper.rotation.z = sign * 0.2;
      arm.add(flipper);
    }

    b.hip.position.y = 0.38;
    for (const leg of [b.legL, b.legR]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.26), orange);
      foot.position.set(0, -0.22, 0.06);
      leg.add(foot);
    }
  },

  frog(b) {
    const green = mat(0x4ade80, 0.45);
    const lime = mat(0xbef264, 0.55);

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 14), green);
    body.scale.set(1.08, 0.9, 0.95);
    body.position.y = 0.2;
    b.torso.add(body);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 12), lime);
    belly.scale.set(0.95, 0.85, 0.6);
    belly.position.set(0, 0.16, 0.16);
    b.torso.add(belly);

    b.head.position.y = 0.44;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 14), green);
    head.scale.set(1.15, 0.78, 0.95);
    b.head.add(head);

    // Bulbous top-mounted frog eyes
    addEyes(b.head, { x: 0.15, y: 0.2, z: 0.12, radius: 0.095 });

    addStandardLimbs(b, {
      armColor: 0x4ade80, legColor: 0x22c55e, footColor: 0x16a34a,
      armRadius: 0.065, armLen: 0.3, legRadius: 0.095, legLen: 0.38,
    });
    b.hip.position.y = 0.48;
  },

  cat(b) {
    const orange = mat(0xf6a26b, 0.65);
    const cream = mat(0xfff1e6, 0.7);
    const pink = mat(0xf472b6, 0.5);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.36, 8, 14), orange);
    body.position.y = 0.26;
    b.torso.add(body);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), cream);
    chest.position.set(0, 0.28, 0.14);
    b.torso.add(chest);

    b.head.position.y = 0.58;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 14), orange);
    b.head.add(head);

    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), cream);
    muzzle.scale.set(1.2, 0.8, 0.8);
    muzzle.position.set(0, -0.05, 0.22);
    b.head.add(muzzle);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.05, 3), pink);
    nose.rotation.x = Math.PI * 0.5;
    nose.position.set(0, -0.02, 0.31);
    b.head.add(nose);

    // Pointed cat ears
    for (const sign of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 4), orange);
      ear.position.set(sign * 0.17, 0.26, 0);
      ear.rotation.z = -sign * 0.25;
      b.head.add(ear);
    }

    addEyes(b.head, { x: 0.11, y: 0.06, z: 0.23, radius: 0.055, irisColor: 0x16a34a });

    // Long tail
    const tailMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.45, 6, 8), orange);
    tailMesh.rotation.x = -Math.PI * 0.32;
    tailMesh.position.set(0, 0.15, -0.2);
    b.tail.add(tailMesh);

    addStandardLimbs(b, {
      armColor: 0xf6a26b, legColor: 0xf6a26b, footColor: 0xfff1e6,
      armRadius: 0.065, armLen: 0.32, legRadius: 0.075, legLen: 0.38,
    });
    b.hip.position.y = 0.48;
  },

  robot(b) {
    const steel = mat(0x94a3b8, 0.28, 0.85);
    const darkMetal = mat(0x334155, 0.35, 0.8);
    const cyanGlow = mat(0x38bdf8, 0.15, 0.2, 0x38bdf8, 1.5);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.54, 0.36), steel);
    torso.position.y = 0.27;
    b.torso.add(torso);

    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16), cyanGlow);
    core.rotation.x = Math.PI * 0.5;
    core.position.set(0, 0.3, 0.18);
    b.torso.add(core);

    b.head.position.y = 0.64;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.38, 0.38), steel);
    head.position.y = 0.12;
    b.head.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.06), darkMetal);
    visor.position.set(0, 0.14, 0.19);
    b.head.add(visor);

    addEyes(b.head, { x: 0.09, y: 0.14, z: 0.22, radius: 0.04, eyeColor: 0x38bdf8, glow: true });

    // Antenna
    const antStem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.2, 8), darkMetal);
    antStem.position.set(0, 0.4, 0);
    b.head.add(antStem);
    const antOrb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), cyanGlow);
    antOrb.position.set(0, 0.52, 0);
    b.head.add(antOrb);

    addStandardLimbs(b, {
      armColor: 0x64748b, legColor: 0x475569, footColor: 0x1e293b, handColor: 0x38bdf8,
      armRadius: 0.075, armLen: 0.36, legRadius: 0.09, legLen: 0.42,
      roughness: 0.28, metalness: 0.8,
    });
    b.hip.position.y = 0.52;
  },

  unicorn(b) {
    const pearl = mat(0xfaf5ff, 0.45);
    const gold = mat(0xfbbf24, 0.25, 0.75, 0xfbbf24, 0.25);
    const maneCols = [0xf472b6, 0xc084fc, 0x60a5fa, 0x34d399];

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.36, 8, 14), pearl);
    body.position.y = 0.27;
    b.torso.add(body);

    b.head.position.y = 0.6;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 14), pearl);
    b.head.add(head);

    const snout = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.12, 6, 10), pearl);
    snout.rotation.x = Math.PI * 0.5;
    snout.position.set(0, -0.04, 0.2);
    b.head.add(snout);

    // Golden spiral horn
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.34, 10), gold);
    horn.position.set(0, 0.34, 0.08);
    horn.rotation.x = 0.25;
    b.head.add(horn);

    // Rainbow mane
    maneCols.forEach((col, i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), mat(col, 0.5));
      m.position.set(0, 0.24 - i * 0.11, -0.18 - i * 0.02);
      b.head.add(m);
    });

    addEyes(b.head, { x: 0.12, y: 0.07, z: 0.21, radius: 0.052, irisColor: 0xa855f7 });

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 8), mat(0xf472b6, 0.5));
    tail.rotation.x = -Math.PI * 0.65;
    tail.position.set(0, 0.05, -0.18);
    b.tail.add(tail);

    addStandardLimbs(b, {
      armColor: 0xfaf5ff, legColor: 0xfaf5ff, footColor: 0xfbbf24,
      armRadius: 0.068, armLen: 0.33, legRadius: 0.08, legLen: 0.4,
    });
    b.hip.position.y = 0.5;
  },

  dragon(b) {
    const emerald = mat(0x22c55e, 0.45, 0.1);
    const belly = mat(0xfde047, 0.6);
    const hornMat = mat(0xf59e0b, 0.4, 0.2);
    const wingMembrane = mat(0xef4444, 0.5, 0.05);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.29, 0.36, 8, 14), emerald);
    body.position.y = 0.26;
    b.torso.add(body);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), belly);
    chest.scale.set(0.9, 1.2, 0.6);
    chest.position.set(0, 0.24, 0.16);
    b.torso.add(chest);

    b.head.position.y = 0.6;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.42), emerald);
    b.head.add(head);

    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.22), emerald);
    snout.position.set(0, -0.05, 0.26);
    b.head.add(snout);

    for (const sign of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.26, 8), hornMat);
      horn.position.set(sign * 0.13, 0.26, -0.05);
      horn.rotation.x = -0.35;
      horn.rotation.z = -sign * 0.2;
      b.head.add(horn);
    }

    addEyes(b.head, { x: 0.12, y: 0.07, z: 0.21, radius: 0.05, irisColor: 0xf59e0b });

    // Articulated wings
    for (const [wing, sign] of [[b.wingL, -1], [b.wingR, 1]]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.3, 0.04), wingMembrane);
      panel.position.set(sign * 0.24, 0.06, -0.04);
      panel.rotation.y = -sign * 0.35;
      wing.add(panel);
    }

    // Spiked tail
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.56, 8), emerald);
    tail.rotation.x = -Math.PI * 0.42;
    tail.position.set(0, 0.06, -0.24);
    b.tail.add(tail);

    addStandardLimbs(b, {
      armColor: 0x22c55e, legColor: 0x16a34a, footColor: 0xf59e0b,
      armRadius: 0.07, armLen: 0.32, legRadius: 0.085, legLen: 0.4,
    });
    b.hip.position.y = 0.5;
  },

  alien(b) {
    const violet = mat(0x7c3aed, 0.35, 0.2);
    const suit = mat(0x1e1b4b, 0.4, 0.5);
    const neon = mat(0x4ade80, 0.2, 0.1, 0x4ade80, 1.2);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.23, 0.38, 8, 14), suit);
    body.position.y = 0.26;
    b.torso.add(body);

    b.head.position.y = 0.62;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), violet);
    head.scale.set(1.05, 1.22, 0.98);
    head.position.y = 0.08;
    b.head.add(head);

    addEyes(b.head, { x: 0.12, y: 0.08, z: 0.27, radius: 0.055, eyeColor: 0x4ade80, glow: true, thirdEye: true });

    for (const sign of [-1, 1]) {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.24, 8), violet);
      stem.position.set(sign * 0.12, 0.42, 0);
      stem.rotation.z = -sign * 0.25;
      b.head.add(stem);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), neon);
      orb.position.set(sign * 0.18, 0.54, 0);
      b.head.add(orb);
    }

    addStandardLimbs(b, {
      armColor: 0x7c3aed, legColor: 0x1e1b4b, footColor: 0x4ade80,
      armRadius: 0.055, armLen: 0.36, legRadius: 0.07, legLen: 0.42,
    });
    b.hip.position.y = 0.52;
  },

  "human-adventurer"(b) {
    const jacket = mat(0xea580c, 0.6);
    const skin = mat(0xfdba74, 0.6);
    const pants = mat(0x334155, 0.7);
    const hair = mat(0x451a03, 0.7);
    const goggleRim = mat(0xfacc15, 0.3, 0.7);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.5, 0.28), jacket);
    torso.position.y = 0.26;
    b.torso.add(torso);

    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.16), mat(0x78350f, 0.7));
    pack.position.set(0, 0.28, -0.2);
    b.torso.add(pack);

    b.head.position.y = 0.62;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 14), skin);
    b.head.add(head);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    cap.position.y = 0.03;
    b.head.add(cap);

    const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.1), goggleRim);
    goggles.position.set(0, 0.14, 0.2);
    b.head.add(goggles);

    addEyes(b.head, { x: 0.09, y: 0.02, z: 0.22, radius: 0.045 });

    addStandardLimbs(b, {
      armColor: 0xea580c, legColor: 0x334155, footColor: 0x78350f, handColor: 0x451a03,
      armRadius: 0.07, armLen: 0.35, legRadius: 0.085, legLen: 0.42,
    });
    b.hip.position.y = 0.52;
  },

  astronaut(b) {
    const suit = mat(0xf1f5f9, 0.4, 0.15);
    const trim = mat(0x3b82f6, 0.4, 0.3);
    const goldVisor = mat(0xfbbf24, 0.12, 0.9, 0xf59e0b, 0.2);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.3, 8, 14), suit);
    torso.position.y = 0.26;
    b.torso.add(torso);

    const chestPanel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.08), trim);
    chestPanel.position.set(0, 0.3, 0.26);
    b.torso.add(chestPanel);

    const jetpack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.42, 0.22), suit);
    jetpack.position.set(0, 0.28, -0.26);
    b.torso.add(jetpack);

    b.head.position.y = 0.64;
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.31, 18, 16), suit);
    helmet.position.y = 0.06;
    b.head.add(helmet);

    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), goldVisor);
    visor.scale.set(1.0, 0.85, 0.7);
    visor.position.set(0, 0.06, 0.13);
    b.head.add(visor);

    addStandardLimbs(b, {
      armColor: 0xf1f5f9, legColor: 0xf1f5f9, footColor: 0x64748b, handColor: 0x3b82f6,
      armRadius: 0.085, armLen: 0.34, legRadius: 0.095, legLen: 0.42,
    });
    b.hip.position.y = 0.52;
  },

  panda(b) {
    const white = mat(0xf8fafc, 0.7);
    const black = mat(0x18181b, 0.65);

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 14), white);
    body.scale.set(1.05, 1.0, 0.95);
    body.position.y = 0.25;
    b.torso.add(body);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.18, 14), black);
    band.position.y = 0.38;
    b.torso.add(band);

    b.head.position.y = 0.58;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 14), white);
    b.head.add(head);

    for (const sign of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), black);
      ear.position.set(sign * 0.22, 0.24, 0);
      b.head.add(ear);

      const patch = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), black);
      patch.scale.set(1.1, 1.3, 0.5);
      patch.position.set(sign * 0.11, 0.05, 0.25);
      b.head.add(patch);
    }

    addEyes(b.head, { x: 0.11, y: 0.06, z: 0.27, radius: 0.045 });

    addStandardLimbs(b, {
      armColor: 0x18181b, legColor: 0x18181b, footColor: 0x18181b,
      armRadius: 0.08, armLen: 0.32, legRadius: 0.09, legLen: 0.36,
    });
    b.hip.position.y = 0.46;
  },

  fox(b) {
    const orange = mat(0xf97316, 0.6);
    const cream = mat(0xfff7ed, 0.7);
    const dark = mat(0x1c1917, 0.6);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.36, 8, 14), orange);
    body.position.y = 0.25;
    b.torso.add(body);

    const ruff = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), cream);
    ruff.position.set(0, 0.32, 0.13);
    b.torso.add(ruff);

    b.head.position.y = 0.58;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 14), orange);
    b.head.add(head);

    const snout = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 10), cream);
    snout.rotation.x = Math.PI * 0.5;
    snout.position.set(0, -0.04, 0.26);
    b.head.add(snout);

    for (const sign of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 4), orange);
      ear.position.set(sign * 0.16, 0.26, 0);
      ear.rotation.z = -sign * 0.22;
      b.head.add(ear);
    }

    addEyes(b.head, { x: 0.1, y: 0.06, z: 0.22, radius: 0.048, irisColor: 0xd97706 });

    // Bushy tail with white tip
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.38, 8, 10), orange);
    tail.rotation.x = -Math.PI * 0.35;
    tail.position.set(0, 0.12, -0.22);
    b.tail.add(tail);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), cream);
    tip.position.set(0, 0.28, -0.4);
    b.tail.add(tip);

    addStandardLimbs(b, {
      armColor: 0xf97316, legColor: 0xf97316, footColor: 0x1c1917, handColor: 0x1c1917,
      armRadius: 0.065, armLen: 0.33, legRadius: 0.075, legLen: 0.38,
    });
    b.hip.position.y = 0.48;
  },

  tiger(b) {
    const amber = mat(0xea580c, 0.55);
    const stripe = mat(0x18181b, 0.7);
    const cream = mat(0xffedd5, 0.65);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.36, 8, 14), amber);
    body.position.y = 0.27;
    b.torso.add(body);

    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.025, 6, 16), stripe);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = 0.16 + i * 0.12;
      b.torso.add(ring);
    }

    b.head.position.y = 0.6;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 14), amber);
    b.head.add(head);

    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), cream);
    muzzle.position.set(0, -0.06, 0.21);
    b.head.add(muzzle);

    for (const sign of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), amber);
      ear.position.set(sign * 0.2, 0.22, 0);
      b.head.add(ear);
    }

    addEyes(b.head, { x: 0.11, y: 0.06, z: 0.24, radius: 0.05, irisColor: 0xfacc15 });

    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.45, 6, 8), amber);
    tail.rotation.x = -Math.PI * 0.35;
    tail.position.set(0, 0.14, -0.22);
    b.tail.add(tail);

    addStandardLimbs(b, {
      armColor: 0xea580c, legColor: 0xea580c, footColor: 0xffedd5,
      armRadius: 0.075, armLen: 0.34, legRadius: 0.085, legLen: 0.4,
    });
    b.hip.position.y = 0.5;
  },

  rabbit(b) {
    const white = mat(0xfdf2f8, 0.65);
    const pink = mat(0xf472b6, 0.5);

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 14), white);
    body.scale.set(0.95, 1.15, 0.9);
    body.position.y = 0.25;
    b.torso.add(body);

    b.head.position.y = 0.58;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 14), white);
    b.head.add(head);

    // Tall bunny ears
    for (const sign of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.36, 6, 10), white);
      ear.position.set(sign * 0.11, 0.42, 0);
      ear.rotation.z = -sign * 0.14;
      b.head.add(ear);

      const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.28, 6, 8), pink);
      inner.position.set(sign * 0.11, 0.42, 0.035);
      inner.rotation.z = -sign * 0.14;
      b.head.add(inner);
    }

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), pink);
    nose.position.set(0, -0.02, 0.25);
    b.head.add(nose);

    addEyes(b.head, { x: 0.1, y: 0.06, z: 0.21, radius: 0.05, irisColor: 0xec4899 });

    // Cotton puff tail
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), white);
    puff.position.set(0, 0.06, -0.06);
    b.tail.add(puff);

    addStandardLimbs(b, {
      armColor: 0xfdf2f8, legColor: 0xfdf2f8, footColor: 0xfbcfe8,
      armRadius: 0.06, armLen: 0.3, legRadius: 0.08, legLen: 0.38,
    });
    b.hip.position.y = 0.48;
  },

  wolf(b) {
    const silver = mat(0x94a3b8, 0.6);
    const charcoal = mat(0x334155, 0.65);
    const light = mat(0xe2e8f0, 0.65);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.38, 8, 14), silver);
    body.position.y = 0.26;
    b.torso.add(body);

    const mantle = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), charcoal);
    mantle.position.set(0, 0.36, -0.04);
    b.torso.add(mantle);

    b.head.position.y = 0.6;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 14), silver);
    b.head.add(head);

    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.26), light);
    snout.position.set(0, -0.04, 0.22);
    b.head.add(snout);

    for (const sign of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.24, 4), charcoal);
      ear.position.set(sign * 0.15, 0.26, 0);
      ear.rotation.z = -sign * 0.2;
      b.head.add(ear);
    }

    addEyes(b.head, { x: 0.1, y: 0.06, z: 0.21, radius: 0.048, irisColor: 0x38bdf8 });

    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.4, 6, 10), charcoal);
    tail.rotation.x = -Math.PI * 0.35;
    tail.position.set(0, 0.14, -0.22);
    b.tail.add(tail);

    addStandardLimbs(b, {
      armColor: 0x94a3b8, legColor: 0x64748b, footColor: 0xe2e8f0,
      armRadius: 0.07, armLen: 0.34, legRadius: 0.08, legLen: 0.4,
    });
    b.hip.position.y = 0.5;
  },

  dinosaur(b) {
    const dinoGreen = mat(0x16a34a, 0.55);
    const belly = mat(0xbef264, 0.6);
    const plateMat = mat(0xf59e0b, 0.45);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.36, 8, 14), dinoGreen);
    body.position.y = 0.26;
    b.torso.add(body);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), belly);
    chest.scale.set(0.9, 1.2, 0.65);
    chest.position.set(0, 0.24, 0.16);
    b.torso.add(chest);

    // Back plates
    for (let i = 0; i < 3; i++) {
      const plate = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.15, 4), plateMat);
      plate.rotation.x = -Math.PI * 0.45;
      plate.position.set(0, 0.42 - i * 0.14, -0.26);
      b.torso.add(plate);
    }

    b.head.position.y = 0.6;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.3, 0.44), dinoGreen);
    head.position.set(0, 0.05, 0.08);
    b.head.add(head);

    addEyes(b.head, { x: 0.13, y: 0.1, z: 0.28, radius: 0.05, irisColor: 0xfacc15 });

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.6, 10), dinoGreen);
    tail.rotation.x = -Math.PI * 0.45;
    tail.position.set(0, 0.05, -0.28);
    b.tail.add(tail);

    addStandardLimbs(b, {
      armColor: 0x16a34a, legColor: 0x15803d, footColor: 0xf59e0b,
      armRadius: 0.055, armLen: 0.24, legRadius: 0.095, legLen: 0.4,
    });
    b.hip.position.y = 0.5;
  },
};

/* ============================================================================
   12 SEMANTIC ANIMATION CLIPS
   ============================================================================ */
function qTrack(nodeName, times, eulerAnglesList) {
  const values = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const [rx, ry, rz] of eulerAnglesList) {
    e.set(rx, ry, rz, "XYZ");
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, values);
}

function pTrack(nodeName, times, posList) {
  const values = [];
  for (const [x, y, z] of posList) values.push(x, y, z);
  return new THREE.VectorKeyframeTrack(`${nodeName}.position`, times, values);
}

function buildAnimationClips(bones) {
  const hipY = bones.hip.position.y;
  const clips = [];

  // 1. Idle
  clips.push(new THREE.AnimationClip("Idle", 1.6, [
    pTrack("Hip", [0, 0.8, 1.6], [[0, hipY, 0], [0, hipY + 0.04, 0], [0, hipY, 0]]),
    qTrack("Torso", [0, 0.8, 1.6], [[0, 0, 0], [0.04, 0, 0], [0, 0, 0]]),
    qTrack("Head", [0, 0.8, 1.6], [[0, 0, 0], [-0.04, 0.08, 0], [0, 0, 0]]),
    qTrack("ArmL", [0, 0.8, 1.6], [[0, 0, 0.1], [0.08, 0, 0.14], [0, 0, 0.1]]),
    qTrack("ArmR", [0, 0.8, 1.6], [[0, 0, -0.1], [-0.08, 0, -0.14], [0, 0, -0.1]]),
    qTrack("Tail", [0, 0.8, 1.6], [[0, -0.2, 0], [0, 0.2, 0], [0, -0.2, 0]]),
    qTrack("WingL", [0, 0.8, 1.6], [[0, 0, 0.1], [0, 0, 0.25], [0, 0, 0.1]]),
    qTrack("WingR", [0, 0.8, 1.6], [[0, 0, -0.1], [0, 0, -0.25], [0, 0, -0.1]]),
  ]));

  // 2. Run
  clips.push(new THREE.AnimationClip("Run", 0.48, [
    pTrack("Hip", [0, 0.12, 0.24, 0.36, 0.48], [
      [0, hipY, 0], [0, hipY + 0.08, 0], [0, hipY, 0], [0, hipY + 0.08, 0], [0, hipY, 0],
    ]),
    qTrack("Torso", [0, 0.24, 0.48], [[0.14, 0, 0], [0.18, 0, 0], [0.14, 0, 0]]),
    qTrack("LegL", [0, 0.12, 0.24, 0.36, 0.48], [
      [0.75, 0, 0], [0, 0, 0], [-0.75, 0, 0], [0, 0, 0], [0.75, 0, 0],
    ]),
    qTrack("LegR", [0, 0.12, 0.24, 0.36, 0.48], [
      [-0.75, 0, 0], [0, 0, 0], [0.75, 0, 0], [0, 0, 0], [-0.75, 0, 0],
    ]),
    qTrack("ArmL", [0, 0.12, 0.24, 0.36, 0.48], [
      [-0.65, 0, 0.12], [0, 0, 0.12], [0.65, 0, 0.12], [0, 0, 0.12], [-0.65, 0, 0.12],
    ]),
    qTrack("ArmR", [0, 0.12, 0.24, 0.36, 0.48], [
      [0.65, 0, -0.12], [0, 0, -0.12], [-0.65, 0, -0.12], [0, 0, -0.12], [0.65, 0, -0.12],
    ]),
    qTrack("WingL", [0, 0.24, 0.48], [[0, 0, 0.3], [0, 0, -0.15], [0, 0, 0.3]]),
    qTrack("WingR", [0, 0.24, 0.48], [[0, 0, -0.3], [0, 0, 0.15], [0, 0, -0.3]]),
    qTrack("Tail", [0, 0.24, 0.48], [[0, -0.35, 0], [0, 0.35, 0], [0, -0.35, 0]]),
  ]));

  // 3. JumpStart
  clips.push(new THREE.AnimationClip("JumpStart", 0.18, [
    pTrack("Hip", [0, 0.08, 0.18], [[0, hipY, 0], [0, hipY - 0.12, 0], [0, hipY + 0.08, 0]]),
    qTrack("Torso", [0, 0.08, 0.18], [[0.1, 0, 0], [0.25, 0, 0], [-0.12, 0, 0]]),
    qTrack("ArmL", [0, 0.18], [[0, 0, 0.2], [-0.8, 0, 0.4]]),
    qTrack("ArmR", [0, 0.18], [[0, 0, -0.2], [-0.8, 0, -0.4]]),
  ]));

  // 4. JumpUp
  clips.push(new THREE.AnimationClip("JumpUp", 0.4, [
    qTrack("Torso", [0, 0.4], [[-0.14, 0, 0], [-0.14, 0, 0]]),
    qTrack("LegL", [0, 0.4], [[-0.45, 0, 0], [-0.45, 0, 0]]),
    qTrack("LegR", [0, 0.4], [[0.35, 0, 0], [0.35, 0, 0]]),
    qTrack("ArmL", [0, 0.4], [[-0.9, 0, 0.45], [-0.9, 0, 0.45]]),
    qTrack("ArmR", [0, 0.4], [[-0.9, 0, -0.45], [-0.9, 0, -0.45]]),
    qTrack("WingL", [0, 0.2, 0.4], [[0, 0, 0.5], [0, 0, -0.3], [0, 0, 0.5]]),
    qTrack("WingR", [0, 0.2, 0.4], [[0, 0, -0.5], [0, 0, 0.3], [0, 0, -0.5]]),
  ]));

  // 5. Fall
  clips.push(new THREE.AnimationClip("Fall", 0.4, [
    qTrack("Torso", [0, 0.4], [[0.16, 0, 0], [0.16, 0, 0]]),
    qTrack("LegL", [0, 0.4], [[0.25, 0, 0], [0.25, 0, 0]]),
    qTrack("LegR", [0, 0.4], [[-0.2, 0, 0], [-0.2, 0, 0]]),
    qTrack("ArmL", [0, 0.2, 0.4], [[0, 0, 0.9], [0, 0, 1.1], [0, 0, 0.9]]),
    qTrack("ArmR", [0, 0.2, 0.4], [[0, 0, -0.9], [0, 0, -1.1], [0, 0, -0.9]]),
  ]));

  // 6. Land
  clips.push(new THREE.AnimationClip("Land", 0.2, [
    pTrack("Hip", [0, 0.08, 0.2], [[0, hipY - 0.12, 0], [0, hipY - 0.14, 0], [0, hipY, 0]]),
    qTrack("Torso", [0, 0.1, 0.2], [[0.26, 0, 0], [0.2, 0, 0], [0, 0, 0]]),
  ]));

  // 7. DoubleJump (full forward flip!)
  clips.push(new THREE.AnimationClip("DoubleJump", 0.42, [
    qTrack("Hip", [0, 0.14, 0.28, 0.42], [
      [0, 0, 0], [Math.PI * 0.66, 0, 0], [Math.PI * 1.33, 0, 0], [Math.PI * 2, 0, 0],
    ]),
    qTrack("ArmL", [0, 0.42], [[-0.7, 0, 0.4], [-0.7, 0, 0.4]]),
    qTrack("ArmR", [0, 0.42], [[-0.7, 0, -0.4], [-0.7, 0, -0.4]]),
  ]));

  // 8. Hit
  clips.push(new THREE.AnimationClip("Hit", 0.35, [
    qTrack("Torso", [0, 0.15, 0.35], [[-0.35, 0, 0.2], [-0.25, 0, -0.2], [0, 0, 0]]),
    qTrack("Head", [0, 0.35], [[-0.25, 0, 0], [0, 0, 0]]),
  ]));

  // 9. Victory
  clips.push(new THREE.AnimationClip("Victory", 0.8, [
    pTrack("Hip", [0, 0.4, 0.8], [[0, hipY, 0], [0, hipY + 0.18, 0], [0, hipY, 0]]),
    qTrack("ArmL", [0, 0.4, 0.8], [[-2.4, 0, 0.3], [-2.6, 0, 0.5], [-2.4, 0, 0.3]]),
    qTrack("ArmR", [0, 0.4, 0.8], [[-2.4, 0, -0.3], [-2.6, 0, -0.5], [-2.4, 0, -0.3]]),
  ]));

  // 10. RocketAscend
  clips.push(new THREE.AnimationClip("RocketAscend", 0.36, [
    qTrack("Hip", [0, 0.36], [[-0.35, 0, 0], [-0.35, 0, 0]]),
    qTrack("ArmL", [0, 0.18, 0.36], [[-0.5, 0, 0.3], [-0.6, 0, 0.4], [-0.5, 0, 0.3]]),
    qTrack("ArmR", [0, 0.18, 0.36], [[-0.5, 0, -0.3], [-0.6, 0, -0.4], [-0.5, 0, -0.3]]),
    qTrack("LegL", [0, 0.18, 0.36], [[0.3, 0, 0], [0.45, 0, 0], [0.3, 0, 0]]),
    qTrack("LegR", [0, 0.18, 0.36], [[0.45, 0, 0], [0.3, 0, 0], [0.45, 0, 0]]),
  ]));

  // 11. RocketHover
  clips.push(new THREE.AnimationClip("RocketHover", 0.8, [
    pTrack("Hip", [0, 0.4, 0.8], [[0, hipY, 0], [0, hipY + 0.08, 0], [0, hipY, 0]]),
    qTrack("Hip", [0, 0.8], [[0.12, 0, 0], [0.12, 0, 0]]),
    qTrack("WingL", [0, 0.4, 0.8], [[0, 0, 0.4], [0, 0, -0.2], [0, 0, 0.4]]),
    qTrack("WingR", [0, 0.4, 0.8], [[0, 0, -0.4], [0, 0, 0.2], [0, 0, -0.4]]),
  ]));

  // 12. RocketDescend
  clips.push(new THREE.AnimationClip("RocketDescend", 0.36, [
    qTrack("Hip", [0, 0.36], [[0.45, 0, 0], [0.45, 0, 0]]),
    qTrack("ArmL", [0, 0.36], [[0.2, 0, 0.7], [0.2, 0, 0.7]]),
    qTrack("ArmR", [0, 0.36], [[0.2, 0, -0.7], [0.2, 0, -0.7]]),
  ]));

  return clips;
}

function createThumbnailSvg(id, accent) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="50%" cy="40%" r="65%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#0f172a" stop-opacity="0.95"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" rx="48" fill="url(#bg)"/>
  <circle cx="256" cy="240" r="130" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-width="6"/>
  <text x="256" y="260" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="38" fill="#ffffff">${id.toUpperCase()}</text>
</svg>`;
}

const ACCENTS = {
  chick: "#ffd93b",
  penguin: "#4fc3f7",
  frog: "#5ecb5e",
  cat: "#f6a26b",
  robot: "#38bdf8",
  unicorn: "#e79bff",
  dragon: "#43d17a",
  alien: "#a855f7",
  "human-adventurer": "#ff7849",
  astronaut: "#60a5fa",
  panda: "#e2e8f0",
  fox: "#fb923c",
  tiger: "#f97316",
  rabbit: "#f472b6",
  wolf: "#94a3b8",
  dinosaur: "#22c55e",
};

async function exportCharacter(id, buildFn) {
  const bones = createRigSkeleton();
  buildFn(bones);
  const clips = buildAnimationClips(bones);

  const exporter = new GLTFExporter();
  const glbBuffer = await new Promise((resolve, reject) => {
    exporter.parse(
      bones.root,
      (res) => resolve(res),
      (err) => reject(err),
      { binary: true, animations: clips }
    );
  });

  const dir = path.join(OUT_ROOT, id);
  fs.mkdirSync(dir, { recursive: true });
  const glbPath = path.join(dir, "character.glb");
  fs.writeFileSync(glbPath, Buffer.from(glbBuffer));

  const svg = createThumbnailSvg(id, ACCENTS[id] || "#4f8cff");
  fs.writeFileSync(path.join(dir, "thumbnail.svg"), svg);
  fs.writeFileSync(path.join(dir, "preview.svg"), svg);

  return { id, bytes: glbBuffer.byteLength, clips: clips.length };
}

async function main() {
  fs.mkdirSync(OUT_ROOT, { recursive: true });
  const results = [];
  for (const [id, fn] of Object.entries(BUILDERS)) {
    const info = await exportCharacter(id, fn);
    results.push(info);
    console.log(`Generated ${info.id}: ${(info.bytes / 1024).toFixed(1)} KB (${info.clips} clips)`);
  }
  console.log(`Total characters generated: ${results.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

