import * as THREE from 'three';

export interface AnimatedLocomotive {
  group: THREE.Group;
  steamPuffs: THREE.Mesh[];
  wheels: THREE.Mesh[];
  baseY: number;
  phaseOffset: number;
}

/**
 * Handcrafted multi-part 3D miniature steam locomotive figurine.
 * Built with glossy clearcoated enamel boiler, brushed brass boiler bands,
 * flared smokestack, warm glowing headlamp & cab windows, cowcatcher,
 * spoked brass-rimmed wheels, and animated drifting steam puffs.
 */
export function buildLocomotive3D(
  colorHex: string,
  darkColorHex: string,
  phaseOffset: number,
): AnimatedLocomotive {
  const group = new THREE.Group();

  const enamelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness: 0.22,
    metalness: 0.12,
    envMapIntensity: 1.3,
  });

  const darkLacquerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(darkColorHex),
    roughness: 0.34,
    metalness: 0.20,
    envMapIntensity: 1.0,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xe3b145,
    roughness: 0.26,
    metalness: 0.82,
    envMapIntensity: 1.25,
  });

  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x222c38,
    roughness: 0.5,
    metalness: 0.45,
  });

  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xfff2b8,
    emissive: 0xffc952,
    emissiveIntensity: 1.15,
    roughness: 0.2,
  });

  // 1. Chassis Frame & Running Board
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.88), ironMat);
  chassis.position.set(0, 0.16, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  group.add(chassis);

  const runningBoard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.84), darkLacquerMat);
  runningBoard.position.set(0, 0.22, -0.02);
  runningBoard.castShadow = true;
  group.add(runningBoard);

  // 2. Front Cowcatcher (angled brass wedge) & Twin Buffers
  const cowcatcher = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.20, 4), brassMat);
  cowcatcher.rotation.set(Math.PI / 2, Math.PI / 4, 0);
  cowcatcher.position.set(0, 0.13, 0.50);
  cowcatcher.castShadow = true;
  group.add(cowcatcher);

  for (const bx of [-0.14, 0.14]) {
    const buffer = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.07, 10), brassMat);
    buffer.rotation.x = Math.PI / 2;
    buffer.position.set(bx, 0.19, 0.47);
    group.add(buffer);
  }

  // 3. Cylindrical Glossy Enamel Boiler + Brass Bands
  const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.52, 20), enamelMat);
  boiler.rotation.x = Math.PI / 2;
  boiler.position.set(0, 0.37, 0.12);
  boiler.castShadow = true;
  boiler.receiveShadow = true;
  group.add(boiler);

  // Front Smokebox Cap
  const smokeboxCap = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.165, 0.05, 18), darkLacquerMat);
  smokeboxCap.rotation.x = Math.PI / 2;
  smokeboxCap.position.set(0, 0.37, 0.395);
  group.add(smokeboxCap);

  // Three Brushed Brass Boiler Straps
  for (const bz of [-0.08, 0.12, 0.32]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.173, 0.173, 0.024, 20), brassMat);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0.37, bz);
    group.add(band);
  }

  // 4. Sculpted Steam Dome & Flared Smokestack with Brass Crown
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), brassMat);
  dome.scale.set(1, 1.15, 1);
  dome.position.set(0, 0.53, 0.05);
  dome.castShadow = true;
  group.add(dome);

  const stackShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.044, 0.21, 14), darkLacquerMat);
  stackShaft.position.set(0, 0.59, 0.28);
  stackShaft.castShadow = true;
  group.add(stackShaft);

  const stackRim = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.06, 0.05, 14), brassMat);
  stackRim.position.set(0, 0.695, 0.28);
  stackRim.castShadow = true;
  group.add(stackRim);

  // 5. Golden Headlamp Housing & Glowing Lens
  const lampHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.08, 14), brassMat);
  lampHousing.rotation.x = Math.PI / 2;
  lampHousing.position.set(0, 0.49, 0.40);
  group.add(lampHousing);

  const lampLens = new THREE.Mesh(new THREE.CircleGeometry(0.044, 12), glowMat);
  lampLens.position.set(0, 0.49, 0.443);
  group.add(lampLens);

  // 6. Driver Cab with Warm Lit Windows & Curved Overhang Roof
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.34), enamelMat);
  cab.position.set(0, 0.42, -0.27);
  cab.castShadow = true;
  cab.receiveShadow = true;
  group.add(cab);

  const winSideL = new THREE.Mesh(new THREE.BoxGeometry(0.435, 0.14, 0.16), glowMat);
  winSideL.position.set(0, 0.47, -0.27);
  group.add(winSideL);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.055, 0.40), brassMat);
  roof.position.set(0, 0.635, -0.27);
  roof.castShadow = true;
  group.add(roof);

  // 7. 6 Flanged Brass-Rimmed Wheels + Side Coupling Rods
  const wheels: THREE.Mesh[] = [];
  const wheelZ = [-0.28, -0.02, 0.25];
  const wheelRadii = [0.115, 0.115, 0.085];

  wheelZ.forEach((wz, idx) => {
    const r = wheelRadii[idx];
    for (const side of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.045, 16), brassMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 0.215, r + 0.02, wz);
      wheel.castShadow = true;
      group.add(wheel);
      wheels.push(wheel);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.56, r * 0.56, 0.052, 12), ironMat);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(side * 0.215, r + 0.02, wz);
      group.add(hub);
    }
  });

  // Side Coupling Rods
  for (const side of [-1, 1]) {
    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.028, 0.54), brassMat);
    rod.position.set(side * 0.245, 0.13, -0.02);
    group.add(rod);
  }

  // 8. Sculpted Frosted 3D Miniature Steam Plume
  const steamPuffs: THREE.Mesh[] = [];
  const puffSpecs: Array<{ y: number; z: number; x: number; scale: number; opacity: number }> = [
    { x: 0, y: 0.80, z: 0.27, scale: 0.72, opacity: 0.78 },
    { x: 0.02, y: 0.96, z: 0.19, scale: 1.05, opacity: 0.56 },
    { x: -0.02, y: 1.14, z: 0.10, scale: 1.32, opacity: 0.34 },
  ];
  const puffGeom = new THREE.IcosahedronGeometry(0.062, 1);
  for (const spec of puffSpecs) {
    const puff = new THREE.Mesh(
      puffGeom,
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.9,
        transparent: true,
        opacity: spec.opacity,
      }),
    );
    puff.position.set(spec.x, spec.y, spec.z);
    puff.scale.setScalar(spec.scale);
    group.add(puff);
    steamPuffs.push(puff);
  }

  return { group, steamPuffs, wheels, baseY: 0.07, phaseOffset };
}

/**
 * Carved 3D twin-arch sandstone railway bridge spanning the recessed turquoise river.
 * Uses real ExtrudeGeometry arch cutouts so shimmering river water flows visibly beneath!
 */
export function buildStoneArchBridge3D(
  spanLength: number,
  sandstoneTex: THREE.Texture,
): THREE.Group {
  const group = new THREE.Group();
  const halfSpan = spanLength * 0.44;
  const deckW = 0.78;
  const wallThick = 0.14;
  const baseDrop = -0.34;
  const deckY = 0.05;

  const stoneMat = new THREE.MeshStandardMaterial({
    map: sandstoneTex,
    color: 0xf4ead6,
    roughness: 0.82,
    metalness: 0.04,
  });

  const capMat = new THREE.MeshStandardMaterial({
    color: 0xfaf4e6,
    roughness: 0.72,
    metalness: 0.05,
  });

  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xffe49c,
    emissive: 0xf5a623,
    emissiveIntensity: 1.2,
    roughness: 0.25,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc98a20,
    roughness: 0.35,
    metalness: 0.78,
  });

  // Twin arched side masonry walls carved via Shape + smooth semi-circular arches
  const archR = halfSpan * 0.34;
  const shape = new THREE.Shape();
  shape.moveTo(-halfSpan, baseDrop);
  shape.lineTo(-halfSpan, deckY);
  shape.lineTo(halfSpan, deckY);
  shape.lineTo(halfSpan, baseDrop);
  // Right arch cutout
  shape.lineTo(halfSpan * 0.50 + archR, baseDrop);
  shape.absarc(halfSpan * 0.50, baseDrop + 0.02, archR, 0, Math.PI, false);
  // Center pier
  shape.lineTo(-halfSpan * 0.50 + archR, baseDrop);
  // Left arch cutout
  shape.absarc(-halfSpan * 0.50, baseDrop + 0.02, archR, 0, Math.PI, false);
  shape.lineTo(-halfSpan, baseDrop);

  const archGeom = new THREE.ExtrudeGeometry(shape, {
    depth: deckW,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  archGeom.translate(0, 0, -deckW / 2);

  const bridgeBody = new THREE.Mesh(archGeom, stoneMat);
  bridgeBody.castShadow = true;
  bridgeBody.receiveShadow = true;
  group.add(bridgeBody);

  // Parapet stone rails on North & South edges of deck
  for (const pz of [-deckW / 2 + 0.04, deckW / 2 - 0.04]) {
    const parapet = new THREE.Mesh(
      new THREE.BoxGeometry(halfSpan * 2 + 0.06, 0.12, wallThick * 0.7),
      capMat,
    );
    parapet.position.set(0, deckY + 0.07, pz);
    parapet.castShadow = true;
    parapet.receiveShadow = true;
    group.add(parapet);

    // 3 miniature warm brass bridge lanterns along each parapet
    for (const lx of [-halfSpan * 0.72, 0, halfSpan * 0.72]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.14, 8), brassMat);
      post.position.set(lx, deckY + 0.18, pz);
      group.add(post);

      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), lanternMat);
      globe.position.set(lx, deckY + 0.26, pz);
      group.add(globe);
    }
  }

  return group;
}

/**
 * Multi-tiered octagonal travertine marble & brushed gold fountain plaza centerpiece.
 */
export function buildFountainPlaza3D(
  cellSize: number,
  isSurrounded: boolean,
  builtRatio: number,
  waterTex: THREE.Texture,
): { group: THREE.Group; waterDrops: THREE.Mesh[]; haloRing: THREE.Mesh } {
  const group = new THREE.Group();
  const padSize = cellSize * 0.78;

  const marbleMat = new THREE.MeshStandardMaterial({
    color: 0xf7f2e7,
    roughness: 0.45,
    metalness: 0.06,
  });
  const trimStoneMat = new THREE.MeshStandardMaterial({
    color: 0xe3d8c2,
    roughness: 0.65,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: isSurrounded ? 0xf2bf3f : 0xcfa043,
    emissive: isSurrounded ? 0xc47e0e : 0x000000,
    emissiveIntensity: isSurrounded ? 0.42 : 0,
    roughness: 0.25,
    metalness: 0.78,
  });

  // Raised chamfered plaza courtyard floor
  const basePlate = new THREE.Mesh(new THREE.BoxGeometry(padSize, 0.06, padSize), trimStoneMat);
  basePlate.position.y = 0.03;
  basePlate.receiveShadow = true;
  group.add(basePlate);

  const innerFloor = new THREE.Mesh(
    new THREE.BoxGeometry(padSize * 0.88, 0.025, padSize * 0.88),
    new THREE.MeshStandardMaterial({
      color: isSurrounded ? 0xfef3c7 : 0xf4efe3,
      roughness: 0.6,
    }),
  );
  innerFloor.position.y = 0.065;
  innerFloor.receiveShadow = true;
  group.add(innerFloor);

  // Celebratory Golden Ring Halo (bright glowing when surrounded, soft amber when 3/4)
  const haloMat = new THREE.MeshStandardMaterial({
    color: isSurrounded ? 0xffcb3d : builtRatio >= 0.75 ? 0xe5a934 : 0xcbc2b0,
    emissive: isSurrounded ? 0xe89b14 : builtRatio >= 0.75 ? 0xa36808 : 0x000000,
    emissiveIntensity: isSurrounded ? 0.95 : builtRatio >= 0.75 ? 0.35 : 0,
    roughness: 0.3,
    metalness: 0.6,
  });
  const haloRing = new THREE.Mesh(new THREE.TorusGeometry(padSize * 0.42, 0.036, 10, 32), haloMat);
  haloRing.rotation.x = Math.PI / 2;
  haloRing.position.y = 0.085;
  group.add(haloRing);

  // Octagonal Outer Marble Basin Rim
  const basinOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.50, 0.14, 8), marbleMat);
  basinOuter.position.y = 0.14;
  basinOuter.castShadow = true;
  basinOuter.receiveShadow = true;
  group.add(basinOuter);

  const goldRim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.022, 8, 8), goldMat);
  goldRim.rotation.x = Math.PI / 2;
  goldRim.rotation.z = Math.PI / 8;
  goldRim.position.y = 0.21;
  group.add(goldRim);

  // Calm Luminous Resin Basin Water
  const basinWater = new THREE.Mesh(
    new THREE.CylinderGeometry(0.41, 0.41, 0.04, 8),
    new THREE.MeshStandardMaterial({
      map: waterTex,
      color: 0x56d4e8,
      roughness: 0.18,
      metalness: 0.08,
      envMapIntensity: 1.35,
    }),
  );
  basinWater.position.y = 0.195;
  group.add(basinWater);

  // Sculpted 2-Tier Center Marble Pedestal
  const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.18, 0.24, 8), marbleMat);
  tier1.position.y = 0.28;
  tier1.castShadow = true;
  group.add(tier1);

  const bowl1 = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.12, 0.09, 8), marbleMat);
  bowl1.position.y = 0.42;
  bowl1.castShadow = true;
  group.add(bowl1);

  const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.18, 8), goldMat);
  tier2.position.y = 0.54;
  tier2.castShadow = true;
  group.add(tier2);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), goldMat);
  finial.position.y = 0.66;
  group.add(finial);

  // Sculpted crystalline fountain spray crown
  const dropMat = new THREE.MeshStandardMaterial({
    color: 0xdffbff,
    emissive: 0x72e2f4,
    emissiveIntensity: 0.45,
    roughness: 0.15,
    transparent: true,
    opacity: 0.85,
  });
  const dropGeom = new THREE.SphereGeometry(0.028, 8, 6);
  const waterDrops: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i += 1) {
    const drop = new THREE.Mesh(dropGeom, dropMat);
    const ang = (i / 6) * Math.PI * 2;
    const t = i % 2 === 0 ? 0.42 : 0.72;
    const r = 0.06 + t * 0.24;
    const y = 0.64 + Math.sin(t * Math.PI) * 0.18 - t * 0.34;
    drop.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
    drop.scale.setScalar(0.85 + (i % 2) * 0.22);
    group.add(drop);
    waterDrops.push(drop);
  }

  return { group, waterDrops, haloRing };
}

/**
 * Bespoke 3D miniature landmark sculpture placed beside named stations
 * (중앙역, 등대 터미널, 천문대, 항구, 시장, 생태 공원).
 */
export function buildLandmark3D(name: string): THREE.Group {
  const g = new THREE.Group();
  const ivoryMat = new THREE.MeshStandardMaterial({ color: 0xf6f0e2, roughness: 0.65 });
  const sandstoneMat = new THREE.MeshStandardMaterial({ color: 0xe2d3b8, roughness: 0.72 });
  const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x3b4e63, roughness: 0.52, metalness: 0.15 });
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0xc25a41, roughness: 0.68 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xdfa939, roughness: 0.3, metalness: 0.8 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xfff3be,
    emissive: 0xffc642,
    emissiveIntensity: 1.35,
    roughness: 0.2,
  });
  const navyMat = new THREE.MeshStandardMaterial({ color: 0x1f3652, roughness: 0.55 });

  if (name.includes('등대')) {
    // Coastal Striped Lighthouse + Glowing Brass Lantern
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), new THREE.MeshStandardMaterial({ color: 0x8f8a7f, roughness: 0.9 }));
    rock.scale.set(1.2, 0.55, 1.1);
    rock.position.y = 0.08;
    rock.castShadow = true;
    g.add(rock);

    const tower1 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 0.22, 14), navyMat);
    tower1.position.y = 0.24;
    tower1.castShadow = true;
    g.add(tower1);
    const tower2 = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.20, 14), ivoryMat);
    tower2.position.y = 0.45;
    tower2.castShadow = true;
    g.add(tower2);
    const tower3 = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.15, 14), navyMat);
    tower3.position.y = 0.62;
    tower3.castShadow = true;
    g.add(tower3);

    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 12), glowMat);
    lantern.position.y = 0.76;
    g.add(lantern);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.12, 12), brassMat);
    cap.position.y = 0.88;
    cap.castShadow = true;
    g.add(cap);
    return g;
  }

  if (name.includes('천문대')) {
    // Domed Astronomical Observatory
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.30, 16), ivoryMat);
    drum.position.y = 0.15;
    drum.castShadow = true;
    g.add(drum);

    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), slateRoofMat);
    dome.position.y = 0.30;
    dome.castShadow = true;
    g.add(dome);

    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, 0.26), brassMat);
    slit.position.set(0, 0.40, 0.04);
    g.add(slit);
    return g;
  }

  if (name.includes('중앙')) {
    // Grand Central Station Hall + Brass Clock Tower
    const hall = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.26, 0.34), ivoryMat);
    hall.position.y = 0.13;
    hall.castShadow = true;
    g.add(hall);

    const archRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.48, 12, 1, false, 0, Math.PI), slateRoofMat);
    archRoof.rotation.z = Math.PI / 2;
    archRoof.rotation.x = Math.PI / 2;
    archRoof.position.y = 0.26;
    archRoof.castShadow = true;
    g.add(archRoof);

    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.14), sandstoneMat);
    tower.position.set(0.16, 0.36, -0.06);
    tower.castShadow = true;
    g.add(tower);

    const clockFace = new THREE.Mesh(new THREE.CircleGeometry(0.052, 12), glowMat);
    clockFace.position.set(0.16, 0.48, 0.015);
    g.add(clockFace);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.18, 4), brassMat);
    spire.rotation.y = Math.PI / 4;
    spire.position.set(0.16, 0.66, -0.06);
    spire.castShadow = true;
    g.add(spire);
    return g;
  }

  if (name.includes('항구')) {
    // Waterfront Harbor Warehouse & Cargo Crane
    const wh = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.24, 0.28), sandstoneMat);
    wh.position.y = 0.12;
    wh.castShadow = true;
    g.add(wh);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.15, 4), terracottaMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.2, 1, 0.9);
    roof.position.y = 0.31;
    roof.castShadow = true;
    g.add(roof);

    const craneMast = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.42, 0.04), brassMat);
    craneMast.position.set(-0.24, 0.21, 0.10);
    craneMast.castShadow = true;
    g.add(craneMast);

    const craneArm = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.035, 0.035), brassMat);
    craneArm.rotation.z = 0.35;
    craneArm.position.set(-0.14, 0.42, 0.10);
    g.add(craneArm);
    return g;
  }

  if (name.includes('시장')) {
    // Timber Terracotta Market Pavilion
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.32), ivoryMat);
    base.position.y = 0.09;
    base.castShadow = true;
    g.add(base);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.18, 4), terracottaMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.27;
    roof.castShadow = true;
    g.add(roof);

    const awning = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.10), brassMat);
    awning.rotation.x = 0.28;
    awning.position.set(0, 0.16, 0.19);
    g.add(awning);
    return g;
  }

  // Default / 생태 공원: Glass Botanical Conservatory Pavilion (fast glossy glass without extra transmission pass)
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xd4f4e8,
    roughness: 0.16,
    metalness: 0.18,
    envMapIntensity: 1.4,
    transparent: true,
    opacity: 0.74,
  });
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.08, 8), sandstoneMat);
  plinth.position.y = 0.04;
  g.add(plinth);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
  dome.position.y = 0.08;
  g.add(dome);
  const crown = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 8, 16), brassMat);
  crown.rotation.x = Math.PI / 2;
  crown.position.y = 0.09;
  g.add(crown);
  return g;
}

/** Miniature 3D architectural town building for city blocks */
export function buildMiniatureTownhouse3D(seed: number): THREE.Group {
  const g = new THREE.Group();
  const bodyColors = [0xf7f2e7, 0xeee5d5, 0xf2e9da, 0xe8dfd0];
  const roofColors = [0xc2654c, 0x4b6279, 0x8b6e52, 0x5c7c69];
  const w = 0.26 + (seed % 3) * 0.06;
  const d = 0.24 + ((seed >> 1) % 3) * 0.05;
  const h = 0.24 + (seed % 4) * 0.10;

  const wallMat = new THREE.MeshStandardMaterial({
    color: bodyColors[seed % bodyColors.length],
    roughness: 0.78,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: roofColors[seed % roofColors.length],
    roughness: 0.65,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  body.position.y = h / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.76, 0.15, 4), roofMat);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = h + 0.075;
  roof.castShadow = true;
  g.add(roof);

  return g;
}

/** Sculpted 3D miniature board-game tree */
export function buildTree3D(scale = 1, variant = 0): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.048, 0.18, 7),
    new THREE.MeshStandardMaterial({ color: 0x7a5436, roughness: 0.9 }),
  );
  trunk.position.y = 0.09;
  trunk.castShadow = true;
  g.add(trunk);

  const leafColors = [0x4c8a56, 0x629e63, 0x3b774d];
  const leafMat = new THREE.MeshStandardMaterial({
    color: leafColors[variant % leafColors.length],
    roughness: 0.82,
  });

  if (variant % 2 === 0) {
    // Layered stylized pine
    const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 7), leafMat);
    c1.position.y = 0.26;
    c1.castShadow = true;
    g.add(c1);
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.20, 7), leafMat);
    c2.position.y = 0.40;
    c2.castShadow = true;
    g.add(c2);
  } else {
    // Sculpted botanical deciduous crown
    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.15, 1), leafMat);
    crown.position.y = 0.28;
    crown.castShadow = true;
    g.add(crown);
  }

  g.scale.setScalar(scale);
  return g;
}

/** Wooden harbor pier + bobbing white-sailed miniature sailboat */
export function buildSailboat3D(): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.07, 0.36),
    new THREE.MeshStandardMaterial({ color: 0x8a4d2c, roughness: 0.65 }),
  );
  hull.position.y = 0.03;
  hull.castShadow = true;
  g.add(hull);

  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.015, 0.42, 6),
    new THREE.MeshStandardMaterial({ color: 0x5c361e, roughness: 0.7 }),
  );
  mast.position.set(0, 0.24, 0.02);
  g.add(mast);

  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(0, 0.34);
  sailShape.lineTo(0.22, 0.04);
  sailShape.closePath();

  const sail = new THREE.Mesh(
    new THREE.ShapeGeometry(sailShape),
    new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.5, side: THREE.DoubleSide }),
  );
  sail.rotation.y = Math.PI / 2;
  sail.position.set(0, 0.09, 0.02);
  sail.castShadow = true;
  g.add(sail);

  return g;
}
