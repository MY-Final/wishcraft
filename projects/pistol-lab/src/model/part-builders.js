/**
 * Procedural geometry for the nineteen PL-01 display components.
 *
 * Nothing is loaded from disk: every chamfer, flute, serration and diamond point
 * is authored as BufferGeometry so the object remains a real, selectable 3D
 * assembly at every explosion state.
 */

import * as THREE from 'three';
import {
  chamferedBox,
  cylinderX,
  cylinderZ,
  extrudeProfile,
  flutedBarrelGeometry,
  hexPrism,
  polygonShape,
  roundedBox,
  roundedRectShape,
  tubeFromPoints,
} from './geometry.js';
import { applyFinish, cloneRoleMaterial } from './materials.js';

class PartKit {
  constructor(library, finish) {
    this.library = library;
    this.finish = finish;
    this.group = new THREE.Group();
    this.materials = new Map();
  }

  material(role) {
    if (!this.materials.has(role)) {
      const material = cloneRoleMaterial(this.library, role);
      applyFinish(material, role, this.finish);
      this.materials.set(role, material);
    }
    return this.materials.get(role);
  }

  add(geometry, role, options = {}) {
    const mesh = new THREE.Mesh(geometry, this.material(role));
    mesh.name = options.name ?? `${role}_mesh`;
    mesh.castShadow = options.castShadow ?? role !== 'glass';
    mesh.receiveShadow = options.receiveShadow ?? true;
    mesh.position.set(...(options.position ?? [0, 0, 0]));
    if (options.rotation) mesh.rotation.set(...options.rotation);
    if (options.scale) mesh.scale.set(...options.scale);
    mesh.renderOrder = options.renderOrder ?? (role === 'glass' ? 2 : 0);
    mesh.userData.materialRole = role;
    this.group.add(mesh);
    return mesh;
  }

  addInstanced(geometry, role, matrices, options = {}) {
    const mesh = new THREE.InstancedMesh(geometry, this.material(role), matrices.length);
    mesh.name = options.name ?? `${role}_instanced`;
    mesh.castShadow = options.castShadow ?? role !== 'glass';
    mesh.receiveShadow = options.receiveShadow ?? true;
    mesh.renderOrder = options.renderOrder ?? 0;
    for (let index = 0; index < matrices.length; index += 1) {
      mesh.setMatrixAt(index, matrices[index]);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mesh.userData.materialRole = role;
    this.group.add(mesh);
    return mesh;
  }
}

const matrixFor = (position, rotation = [0, 0, 0], scale = [1, 1, 1]) => {
  const object = new THREE.Object3D();
  object.position.set(...position);
  object.rotation.set(...rotation);
  object.scale.set(...scale);
  object.updateMatrix();
  return object.matrix.clone();
};

function buildSlide(kit) {
  const profile = new THREE.Shape();
  profile.moveTo(-1.2, 0.34);
  profile.lineTo(1.17, 0.34);
  profile.quadraticCurveTo(1.27, 0.34, 1.27, 0.43);
  profile.lineTo(1.2, 0.61);
  profile.quadraticCurveTo(1.14, 0.72, 1.02, 0.72);
  profile.lineTo(-0.78, 0.72);
  profile.quadraticCurveTo(-1.08, 0.72, -1.15, 0.64);
  profile.lineTo(-1.2, 0.52);
  profile.quadraticCurveTo(-1.23, 0.45, -1.2, 0.34);

  kit.add(
    extrudeProfile(profile, 0.3, {
      bevelThickness: 0.014,
      bevelSize: 0.012,
      bevelSegments: 3,
      curveSegments: 28,
    }),
    'slide',
    { name: 'slide_shell' },
  );

  // Recessed underside gives the shell an actual channel instead of a solid block.
  kit.add(roundedBox(2.15, 0.026, 0.19, 0.008, 2), 'black', {
    name: 'underside_channel',
    position: [0.0, 0.345, 0],
  });
  kit.add(roundedBox(2.04, 0.024, 0.022, 0.006, 2), 'steel', {
    name: 'underside_rail_l',
    position: [0.0, 0.332, -0.105],
  });
  kit.add(roundedBox(2.04, 0.024, 0.022, 0.006, 2), 'steel', {
    name: 'underside_rail_r',
    position: [0.0, 0.332, 0.105],
  });

  // Longitudinal datum groove on the top deck.
  kit.add(roundedBox(1.52, 0.014, 0.038, 0.006, 2), 'black', {
    name: 'top_datum_groove',
    position: [0.05, 0.726, 0],
  });

  // Fine side datum lines.
  for (const side of [-1, 1]) {
    kit.add(roundedBox(0.92, 0.009, 0.012, 0.003, 2), 'black', {
      name: `slide_datum_line_${side}`,
      position: [0.08, 0.46, side * 0.153],
    });
  }

  // Real raised cocking serrations, instanced on both flanks.
  const serrationGeometry = roundedBox(0.018, 0.23, 0.016, 0.005, 1);
  const matrices = [];
  for (const side of [-1, 1]) {
    for (let index = 0; index < 11; index += 1) {
      const x = -1.11 + index * 0.031;
      matrices.push(matrixFor([x, 0.515, side * 0.156], [0, 0, 0.1]));
    }
    for (let index = 0; index < 6; index += 1) {
      const x = 0.84 + index * 0.042;
      matrices.push(matrixFor([x, 0.53, side * 0.156], [0, 0, 0.12]));
    }
  }
  kit.addInstanced(serrationGeometry, 'steel', matrices, { name: 'cocking_serrations' });

  // Machined nose cap plate.
  kit.add(roundedBox(0.055, 0.2, 0.23, 0.012, 2), 'black', {
    name: 'nose_insert',
    position: [1.245, 0.47, 0],
    rotation: [0, 0, -0.08],
  });

  return kit.group;
}

function buildOpticPlate(kit) {
  kit.add(roundedBox(0.74, 0.034, 0.245, 0.012, 3), 'steel', {
    name: 'optic_plate',
    position: [0.02, 0.742, 0],
  });
  kit.add(roundedBox(0.58, 0.012, 0.12, 0.008, 2), 'black', {
    name: 'optic_channel',
    position: [0.02, 0.762, 0],
  });
  for (const side of [-1, 1]) {
    kit.add(roundedBox(0.62, 0.008, 0.008, 0.003, 2), 'accent', {
      name: `optic_edge_${side}`,
      position: [0.02, 0.761, side * 0.105],
    });
  }
  kit.add(cylinderZ(0.012, 0.008, 20, [-0.24, 0.766, 0.06]), 'sight', {
    name: 'optic_index_dot',
  });
  return kit.group;
}

function buildBarrelShroud(kit) {
  kit.add(flutedBarrelGeometry(1.3, 0.084, 0.012, 8, [0.34, 0.52, 0]), 'slide', {
    name: 'fluted_barrel',
  });

  // Decorative shroud sleeve at the front of the display object.
  const sleeve = new THREE.CylinderGeometry(0.11, 0.11, 0.4, 24, 1, false);
  sleeve.rotateZ(Math.PI / 2);
  kit.add(sleeve, 'steel', { name: 'shroud_sleeve', position: [1.25, 0.52, 0] });

  for (const x of [1.09, 1.2, 1.31, 1.42]) {
    const ring = new THREE.TorusGeometry(0.111, 0.0045, 6, 40);
    ring.rotateY(Math.PI / 2);
    kit.add(ring, 'accent', { name: `shroud_ring_${x}`, position: [x, 0.52, 0] });
  }

  // Radial display ports: dark slots milled around the sleeve.
  for (let index = 0; index < 6; index += 1) {
    const angle = (index / 6) * Math.PI * 2;
    kit.add(roundedBox(0.075, 0.02, 0.026, 0.006, 2), 'black', {
      name: `shroud_port_${index}`,
      position: [1.25, 0.52 + Math.sin(angle) * 0.111, Math.cos(angle) * 0.111],
      rotation: [angle, 0, 0],
    });
  }

  kit.add(roundedBox(0.5, 0.06, 0.13, 0.018, 3), 'steel', {
    name: 'underlug',
    position: [1.1, 0.415, 0],
  });

  const collar = new THREE.CylinderGeometry(0.118, 0.104, 0.075, 24, 1, false);
  collar.rotateZ(Math.PI / 2);
  kit.add(collar, 'steel', { name: 'muzzle_collar', position: [1.5, 0.52, 0] });

  for (const x of [1.465, 1.505, 1.545]) {
    const ring = new THREE.TorusGeometry(0.104, 0.006, 8, 36);
    ring.rotateY(Math.PI / 2);
    kit.add(ring, 'accent', { name: `muzzle_ring_${x}`, position: [x, 0.52, 0] });
  }

  const crown = new THREE.CylinderGeometry(0.088, 0.082, 0.045, 20, 1, false);
  crown.rotateZ(Math.PI / 2);
  kit.add(crown, 'slide', { name: 'muzzle_crown', position: [1.57, 0.52, 0] });
  const bore = new THREE.CylinderGeometry(0.056, 0.056, 0.008, 24, 1, false);
  bore.rotateZ(Math.PI / 2);
  kit.add(bore, 'black', { name: 'closed_muzzle_disc', position: [1.596, 0.52, 0] });

  for (let index = 0; index < 6; index += 1) {
    const angle = (index / 6) * Math.PI * 2;
    kit.add(roundedBox(0.03, 0.012, 0.016, 0.003, 1), 'black', {
      name: `muzzle_notch_${index}`,
      position: [1.59, 0.52 + Math.sin(angle) * 0.074, Math.cos(angle) * 0.074],
      rotation: [angle, 0, 0],
    });
  }

  return kit.group;
}

function buildFrontSight(kit) {
  const profile = polygonShape([
    [1.0, 0.72],
    [1.11, 0.72],
    [1.11, 0.79],
    [1.082, 0.855],
    [1.038, 0.855],
    [1.008, 0.79],
  ]);
  kit.add(extrudeProfile(profile, 0.055, {
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 4,
  }), 'steel', { name: 'front_sight_body' });
  kit.add(roundedBox(0.14, 0.016, 0.085, 0.004, 2), 'black', {
    name: 'front_sight_base',
    position: [1.055, 0.726, 0],
  });
  kit.add(cylinderX(0.011, 0.012, 16, [0.996, 0.82, 0]), 'sight', {
    name: 'front_sight_inlay',
  });
  return kit.group;
}

function buildRearSight(kit) {
  kit.add(roundedBox(0.2, 0.028, 0.245, 0.007, 2), 'steel', {
    name: 'rear_sight_base',
    position: [-0.92, 0.735, 0],
  });
  for (const side of [-1, 1]) {
    const post = roundedBox(0.09, 0.085, 0.075, 0.01, 2);
    kit.add(post, 'steel', {
      name: `rear_sight_post_${side}`,
      position: [-0.93, 0.79, side * 0.067],
      rotation: [0, 0, -0.05],
    });
    kit.add(cylinderX(0.011, 0.012, 16, [-0.986, 0.795, side * 0.055]), 'sight', {
      name: `rear_sight_dot_${side}`,
    });
  }
  kit.add(roundedBox(0.1, 0.018, 0.055, 0.003, 2), 'black', {
    name: 'rear_sight_notch',
    position: [-0.96, 0.78, 0],
  });
  return kit.group;
}

function buildEjectionPort(kit) {
  kit.add(roundedBox(0.53, 0.115, 0.016, 0.012, 3), 'black', {
    name: 'port_recess',
    position: [0.54, 0.63, 0.151],
  });
  kit.add(roundedBox(0.42, 0.068, 0.01, 0.009, 2), 'inner', {
    name: 'port_inner',
    position: [0.55, 0.63, 0.158],
  });
  // Chamfered rim bars.
  kit.add(roundedBox(0.55, 0.008, 0.022, 0.003, 2), 'steel', {
    name: 'port_rim_top',
    position: [0.54, 0.692, 0.154],
  });
  kit.add(roundedBox(0.55, 0.008, 0.022, 0.003, 2), 'steel', {
    name: 'port_rim_bottom',
    position: [0.54, 0.568, 0.154],
  });
  kit.add(roundedBox(0.13, 0.028, 0.02, 0.006, 2), 'accent', {
    name: 'extractor_form',
    position: [0.39, 0.635, 0.164],
    rotation: [0, 0, 0.06],
  });
  kit.add(cylinderZ(0.012, 0.008, 12, [0.73, 0.63, 0.166]), 'steel', {
    name: 'port_pin',
  });
  return kit.group;
}

function buildGripShell(kit) {
  const profile = new THREE.Shape();
  profile.moveTo(1.18, 0.3);
  profile.lineTo(1.18, 0.16);
  profile.quadraticCurveTo(1.17, 0.1, 1.08, 0.09);
  profile.lineTo(0.62, 0.08);
  profile.quadraticCurveTo(0.48, 0.07, 0.42, 0.0);
  profile.quadraticCurveTo(0.36, -0.1, 0.3, -0.18);
  profile.quadraticCurveTo(0.18, -0.28, 0.02, -0.3);
  profile.quadraticCurveTo(-0.12, -0.34, -0.18, -0.5);
  profile.lineTo(-0.3, -0.72);
  profile.quadraticCurveTo(-0.38, -0.84, -0.58, -0.9);
  profile.quadraticCurveTo(-0.82, -0.96, -1.02, -0.89);
  profile.quadraticCurveTo(-1.16, -0.84, -1.18, -0.7);
  profile.lineTo(-1.2, -0.52);
  profile.quadraticCurveTo(-1.2, -0.3, -1.08, -0.1);
  profile.lineTo(-0.95, 0.1);
  profile.quadraticCurveTo(-0.88, 0.22, -0.82, 0.32);
  profile.quadraticCurveTo(-0.75, 0.4, -0.6, 0.4);
  profile.lineTo(-0.2, 0.36);
  profile.quadraticCurveTo(0.3, 0.34, 0.8, 0.33);
  profile.lineTo(1.18, 0.3);

  kit.add(extrudeProfile(profile, 0.24, {
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 3,
    curveSegments: 28,
  }), 'frame', { name: 'grip_shell' });

  // Rubber beavertail insert.
  kit.add(roundedBox(0.32, 0.075, 0.19, 0.026, 3), 'grip', {
    name: 'beavertail_insert',
    position: [-0.78, 0.31, 0],
    rotation: [0, 0, 0.24],
  });

  // Recessed grip beds under the separate panels.
  for (const side of [-1, 1]) {
    kit.add(roundedBox(0.4, 0.58, 0.012, 0.03, 3), 'black', {
      name: `grip_bed_${side}`,
      position: [-0.65, -0.34, side * 0.121],
      rotation: [0, 0, -0.12],
    });
  }

  // Three front-strap grooves, authored as raised lips.
  for (let index = 0; index < 3; index += 1) {
    kit.add(roundedBox(0.09, 0.012, 0.19, 0.004, 2), 'black', {
      name: `front_strap_groove_${index}`,
      position: [-0.19 - index * 0.062, -0.54 - index * 0.095, 0],
      rotation: [0, 0, -0.3],
    });
  }

  // Dust-cover edge lines and brass identification plate.
  for (const side of [-1, 1]) {
    kit.add(roundedBox(0.5, 0.008, 0.012, 0.003, 2), 'black', {
      name: `dust_cover_line_${side}`,
      position: [0.84, 0.13, side * 0.119],
    });
    kit.add(roundedBox(0.28, 0.07, 0.008, 0.01, 2), 'accent', {
      name: `identity_plate_${side}`,
      position: [-0.38, 0.15, side * 0.122],
    });
    for (let index = 0; index < 3; index += 1) {
      kit.add(roundedBox(0.2, 0.005, 0.006, 0.002, 2), 'black', {
        name: `identity_engraving_${side}_${index}`,
        position: [-0.38, 0.168 - index * 0.018, side * 0.127],
      });
    }
    kit.add(cylinderZ(0.047, 0.025, 24, [0.5, -0.055, side * 0.11]), 'steel', {
      name: `guard_boss_${side}`,
    });
  }

  // Textured front strap: a small field of raised diamonds.
  const matrices = [];
  for (let row = 0; row < 9; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      const x = -0.16 - row * 0.021 - col * 0.018;
      const y = -0.55 - row * 0.038;
      if (y < -0.82) continue;
      matrices.push(matrixFor([x, y, (col - 2) * 0.035], [0, 0, -0.25], [0.8, 0.8, 0.8]));
    }
  }
  kit.addInstanced(roundedBox(0.012, 0.018, 0.014, 0.004, 1), 'grip', matrices, {
    name: 'front_strap_texture',
  });

  return kit.group;
}

function buildGripPanel(kit, side) {
  const profile = new THREE.Shape();
  profile.moveTo(-0.42, 0.18);
  profile.quadraticCurveTo(-0.62, 0.24, -0.82, 0.14);
  profile.quadraticCurveTo(-0.96, 0.02, -1.0, -0.25);
  profile.quadraticCurveTo(-1.02, -0.55, -0.92, -0.72);
  profile.quadraticCurveTo(-0.8, -0.86, -0.6, -0.85);
  profile.quadraticCurveTo(-0.42, -0.82, -0.32, -0.65);
  profile.quadraticCurveTo(-0.25, -0.48, -0.3, -0.25);
  profile.quadraticCurveTo(-0.33, -0.02, -0.42, 0.18);

  kit.add(extrudeProfile(profile, 0.032, {
    bevelThickness: 0.008,
    bevelSize: 0.007,
    bevelSegments: 3,
    curveSegments: 24,
  }), 'panel', {
    name: `grip_panel_${side > 0 ? 'r' : 'l'}`,
    position: [0, 0, side * 0.135],
  });

  // Brass medallion.
  kit.add(hexPrism(0.038, 0.014, 6), 'accent', {
    name: `panel_medallion_${side}`,
    position: [-0.58, -0.08, side * 0.166],
  });
  const ring = new THREE.TorusGeometry(0.043, 0.0045, 6, 28);
  kit.add(ring, 'steel', {
    name: `panel_medallion_ring_${side}`,
    position: [-0.58, -0.08, side * 0.171],
  });

  // Real diamond checkering. Each point is a tiny four-sided pyramid.
  const geometry = new THREE.ConeGeometry(0.0135, 0.012, 4, 1, false);
  const matrices = [];
  const angle = -0.12;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let row = -10; row <= 10; row += 1) {
    for (let col = -5; col <= 5; col += 1) {
      const dx = col * 0.034;
      const dy = row * 0.034;
      const ellipse = (dx / 0.215) ** 2 + (dy / 0.39) ** 2;
      if (ellipse > 0.8) continue;
      const px = -0.64 + cos * dx - sin * dy;
      const py = -0.34 + sin * dx + cos * dy;
      if (Math.hypot(px + 0.58, py + 0.08) < 0.075) continue;
      if (Math.hypot(px + 0.5, py + 0.14) < 0.035) continue;
      if (Math.hypot(px + 0.84, py + 0.58) < 0.035) continue;
      const pulse = 0.9 + 0.1 * Math.sin((row + 11) * 1.7 + col * 2.1);
      matrices.push(
        matrixFor(
          [px, py, side * 0.16],
          [side > 0 ? Math.PI / 2 : -Math.PI / 2, 0, angle],
          [pulse, pulse, pulse],
        ),
      );
    }
  }
  kit.addInstanced(geometry, 'panel', matrices, { name: `checkering_${side}` });

  return kit.group;
}

function buildGripBase(kit) {
  kit.add(roundedBox(0.58, 0.12, 0.32, 0.035, 4), 'steel', {
    name: 'base_body',
    position: [-0.84, -0.99, 0],
    rotation: [0, 0, -0.07],
  });
  kit.add(roundedBox(0.48, 0.022, 0.28, 0.012, 3), 'accent', {
    name: 'base_brass_underplate',
    position: [-0.84, -1.058, 0],
    rotation: [0, 0, -0.07],
  });
  kit.add(roundedBox(0.24, 0.012, 0.14, 0.006, 2), 'black', {
    name: 'base_center_recess',
    position: [-0.84, -1.072, 0],
    rotation: [0, 0, -0.07],
  });
  for (let index = 0; index < 4; index += 1) {
    kit.add(roundedBox(0.3, 0.008, 0.008, 0.003, 2), 'black', {
      name: `base_groove_${index}`,
      position: [-0.84, -0.93 - index * 0.018, 0.145],
      rotation: [0, 0, -0.07],
    });
  }
  kit.add(roundedBox(0.07, 0.03, 0.035, 0.008, 2), 'accent', {
    name: 'base_index_tab',
    position: [-0.6, -0.96, 0.17],
  });
  return kit.group;
}

function buildTriggerGuard(kit) {
  const points = [
    [0.52, -0.07, 0],
    [0.57, -0.22, 0],
    [0.51, -0.36, 0],
    [0.32, -0.46, 0],
    [0.08, -0.45, 0],
    [-0.04, -0.33, 0],
    [-0.08, -0.18, 0],
  ];
  const { geometry } = tubeFromPoints(points, 0.034, {
    tubularSegments: 80,
    radialSegments: 10,
    closed: false,
    tension: 0.38,
  });
  kit.add(geometry, 'frame', { name: 'guard_loop' });

  // Top strap ties the loop into the lower shell.
  kit.add(roundedBox(0.56, 0.024, 0.105, 0.008, 2), 'frame', {
    name: 'guard_top_strap',
    position: [0.22, -0.065, 0],
    rotation: [0, 0, -0.02],
  });

  for (const [x, y] of [
    [0.52, -0.07],
    [-0.08, -0.18],
  ]) {
    const cap = new THREE.SphereGeometry(0.037, 16, 10);
    kit.add(cap, 'frame', { name: `guard_end_${x}`, position: [x, y, 0] });
  }

  kit.add(cylinderZ(0.027, 0.09, 20, [0.52, -0.07, 0]), 'accent', {
    name: 'guard_pivot',
  });
  kit.add(roundedBox(0.08, 0.022, 0.06, 0.006, 2), 'steel', {
    name: 'guard_front_boss',
    position: [0.53, -0.07, 0.07],
  });
  return kit.group;
}

function buildTrigger(kit) {
  const profile = new THREE.Shape();
  profile.moveTo(0.27, -0.18);
  profile.quadraticCurveTo(0.34, -0.29, 0.29, -0.41);
  profile.quadraticCurveTo(0.25, -0.45, 0.2, -0.41);
  profile.quadraticCurveTo(0.18, -0.29, 0.21, -0.18);
  profile.quadraticCurveTo(0.24, -0.15, 0.27, -0.18);
  kit.add(extrudeProfile(profile, 0.072, {
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 20,
  }), 'steel', { name: 'trigger_blade' });

  for (const side of [-1, 1]) {
    kit.add(roundedBox(0.024, 0.105, 0.006, 0.005, 2), 'accent', {
      name: `trigger_insert_${side}`,
      position: [0.255, -0.31, side * 0.038],
      rotation: [0, 0, -0.08],
    });
  }

  kit.add(cylinderZ(0.03, 0.085, 24, [0.245, -0.17, 0]), 'steel', {
    name: 'trigger_pivot',
  });
  kit.add(cylinderZ(0.016, 0.012, 6, [0.245, -0.17, 0.048]), 'accent', {
    name: 'trigger_pivot_cap',
  });
  return kit.group;
}

function buildAccessoryRail(kit) {
  kit.add(roundedBox(0.55, 0.045, 0.17, 0.012, 3), 'black', {
    name: 'rail_base',
    position: [0.82, 0.025, 0],
  });
  kit.add(roundedBox(0.44, 0.018, 0.15, 0.007, 2), 'steel', {
    name: 'rail_center',
    position: [0.82, 0.046, 0],
  });
  for (let index = 0; index < 4; index += 1) {
    kit.add(roundedBox(0.032, 0.06, 0.18, 0.005, 2), 'black', {
      name: `rail_slot_${index}`,
      position: [0.66 + index * 0.11, 0.018, 0],
    });
  }
  kit.add(roundedBox(0.05, 0.022, 0.07, 0.005, 2), 'accent', {
    name: 'rail_index_plate',
    position: [0.56, 0.03, 0],
  });
  return kit.group;
}

function buildSlideStop(kit) {
  kit.add(roundedBox(0.3, 0.055, 0.028, 0.018, 3), 'steel', {
    name: 'control_lever',
    position: [0.07, 0.29, -0.17],
    rotation: [0, 0, -0.02],
  });
  kit.add(cylinderZ(0.042, 0.03, 24, [-0.09, 0.29, -0.17]), 'accent', {
    name: 'lever_pivot',
  });
  kit.add(cylinderZ(0.022, 0.012, 6, [-0.09, 0.29, -0.187]), 'black', {
    name: 'lever_hex',
  });
  for (let index = 0; index < 4; index += 1) {
    kit.add(roundedBox(0.008, 0.04, 0.01, 0.002, 1), 'black', {
      name: `lever_serration_${index}`,
      position: [0.12 + index * 0.022, 0.29, -0.186],
    });
  }
  return kit.group;
}

function buildTakedownPin(kit) {
  kit.add(cylinderZ(0.05, 0.028, 32, [-0.27, 0.25, -0.17]), 'accent', {
    name: 'index_pin',
  });
  kit.add(cylinderZ(0.035, 0.006, 32, [-0.27, 0.25, -0.186]), 'steel', {
    name: 'pin_face',
  });
  kit.add(cylinderZ(0.017, 0.008, 6, [-0.27, 0.25, -0.19]), 'black', {
    name: 'pin_hex_socket',
  });
  kit.add(roundedBox(0.09, 0.008, 0.006, 0.003, 2), 'black', {
    name: 'pin_index_line',
    position: [-0.27, 0.32, -0.188],
  });
  return kit.group;
}

function buildFasteners(kit) {
  const sidePositions = [
    [-0.5, -0.14, -0.169],
    [-0.84, -0.58, -0.169],
    [-0.5, -0.14, 0.169],
    [-0.84, -0.58, 0.169],
  ];
  const topPositions = [
    [0.24, 0.773, 0.07],
    [-0.22, 0.773, -0.06],
  ];

  const sideHead = new THREE.CylinderGeometry(0.016, 0.016, 0.014, 6, 1, false);
  sideHead.rotateX(Math.PI / 2);
  const sideWasher = new THREE.TorusGeometry(0.019, 0.0035, 6, 18);
  const sideSocket = new THREE.CylinderGeometry(0.008, 0.008, 0.016, 6, 1, false);
  sideSocket.rotateX(Math.PI / 2);

  kit.addInstanced(
    sideHead,
    'steel',
    sidePositions.map(([x, y, z]) => matrixFor([x, y, z], [0, 0, 0])),
    { name: 'side_fastener_heads' },
  );
  kit.addInstanced(
    sideWasher,
    'accent',
    sidePositions.map(([x, y, z]) => matrixFor([x, y, z - Math.sign(z) * 0.007], [0, 0, 0])),
    { name: 'side_fastener_washers' },
  );
  kit.addInstanced(
    sideSocket,
    'black',
    sidePositions.map(([x, y, z]) => matrixFor([x, y, z + Math.sign(z) * 0.007], [0, 0, 0])),
    { name: 'side_fastener_sockets' },
  );

  const topHead = new THREE.CylinderGeometry(0.016, 0.016, 0.014, 6, 1, false);
  const topWasher = new THREE.TorusGeometry(0.019, 0.0035, 6, 18);
  topWasher.rotateX(Math.PI / 2);
  const topSocket = new THREE.CylinderGeometry(0.008, 0.008, 0.016, 6, 1, false);
  kit.addInstanced(
    topHead,
    'steel',
    topPositions.map(([x, y, z]) => matrixFor([x, y, z], [0, 0, 0])),
    { name: 'top_fastener_heads' },
  );
  kit.addInstanced(
    topWasher,
    'accent',
    topPositions.map(([x, y, z]) => matrixFor([x, y - 0.007, z], [0, 0, 0])),
    { name: 'top_fastener_washers' },
  );
  kit.addInstanced(
    topSocket,
    'black',
    topPositions.map(([x, y, z]) => matrixFor([x, y + 0.007, z], [0, 0, 0])),
    { name: 'top_fastener_sockets' },
  );

  return kit.group;
}

function buildFrameChassis(kit) {
  kit.add(roundedBox(1.22, 0.08, 0.17, 0.022, 3), 'steel', {
    name: 'upper_rail',
    position: [-0.24, 0.22, 0],
    rotation: [0, 0, -0.045],
  });
  kit.add(roundedBox(0.25, 0.82, 0.09, 0.03, 3), 'steel', {
    name: 'grip_spine',
    position: [-0.7, -0.31, 0],
    rotation: [0, 0, -0.15],
  });
  kit.add(roundedBox(0.3, 0.18, 0.14, 0.025, 3), 'black', {
    name: 'trigger_housing',
    position: [0.06, -0.1, 0],
    rotation: [0, 0, 0.03],
  });
  kit.add(roundedBox(0.38, 0.55, 0.12, 0.028, 3), 'black', {
    name: 'rear_plate',
    position: [-0.96, -0.21, 0],
    rotation: [0, 0, -0.15],
  });

  for (const side of [-1, 1]) {
    kit.add(cylinderX(0.014, 0.72, 12, [-0.25, 0.12, side * 0.058]), 'steel', {
      name: `guide_rod_${side}`,
    });
    kit.add(cylinderX(0.026, 0.045, 16, [0.08, 0.12, side * 0.058]), 'accent', {
      name: `guide_collar_${side}`,
    });
    kit.add(roundedBox(0.72, 0.028, 0.03, 0.008, 2), 'steel', {
      name: `chassis_rail_${side}`,
      position: [-0.36, -0.34, side * 0.07],
      rotation: [0, 0, -0.15],
    });
  }

  // A decorative coil, not a spring train.
  const coilPoints = [];
  for (let index = 0; index <= 60; index += 1) {
    const t = index / 60;
    const angle = t * Math.PI * 2 * 7;
    coilPoints.push(new THREE.Vector3(-0.52 + t * 0.5, 0.12 + Math.cos(angle) * 0.036, Math.sin(angle) * 0.036));
  }
  const coilCurve = new THREE.CatmullRomCurve3(coilPoints, false, 'catmullrom', 0.2);
  const coil = new THREE.TubeGeometry(coilCurve, 180, 0.0055, 5, false);
  kit.add(coil, 'copper', { name: 'display_coil' });

  kit.add(cylinderZ(0.02, 0.01, 16, [-0.32, 0.24, 0.09]), 'sight', {
    name: 'chassis_indicator',
  });
  kit.add(roundedBox(0.16, 0.06, 0.015, 0.008, 2), 'accent', {
    name: 'chassis_badge',
    position: [-0.88, -0.12, 0.07],
    rotation: [0, 0, -0.15],
  });
  return kit.group;
}

function buildHarmonicCore(kit) {
  const glass = new THREE.CylinderGeometry(0.105, 0.105, 0.52, 28, 1, true);
  kit.add(glass, 'glass', { name: 'core_sleeve', position: [-0.66, -0.35, 0] });
  const coreAxle = new THREE.CylinderGeometry(0.024, 0.024, 0.46, 16);
  kit.add(coreAxle, 'copper', { name: 'core_axle', position: [-0.66, -0.35, 0] });
  for (let index = 0; index < 7; index += 1) {
    const y = -0.58 + index * 0.075;
    const disc = new THREE.CylinderGeometry(0.075 - index * 0.002, 0.075 - index * 0.002, 0.016, 24);
    kit.add(disc, index % 2 === 0 ? 'copper' : 'ceramic', {
      name: `core_disc_${index}`,
      position: [-0.66, y, 0],
    });
  }
  for (const y of [-0.58, -0.35, -0.12]) {
    const ring = new THREE.TorusGeometry(0.092, 0.006, 8, 36);
    ring.rotateX(Math.PI / 2);
    kit.add(ring, 'accent', { name: `core_ring_${y}`, position: [-0.66, y, 0] });
  }
  for (const y of [-0.63, -0.07]) {
    kit.add(hexPrism(0.065, 0.035, 6), 'steel', {
      name: `core_cap_${y}`,
      position: [-0.66, y, 0],
    });
  }
  kit.add(cylinderZ(0.015, 0.01, 16, [-0.66, -0.35, 0.11]), 'sight', {
    name: 'core_indicator',
  });
  return kit.group;
}

function buildSensorStack(kit) {
  const glass = new THREE.CylinderGeometry(0.062, 0.062, 0.62, 24, 1, true);
  glass.rotateZ(Math.PI / 2);
  kit.add(glass, 'glass', { name: 'sensor_sleeve', position: [0.12, 0.54, 0] });
  kit.add(cylinderX(0.022, 0.58, 16, [0.12, 0.54, 0]), 'copper', {
    name: 'sensor_axle',
  });
  for (let index = 0; index < 5; index += 1) {
    const x = -0.12 + index * 0.12;
    const disc = new THREE.CylinderGeometry(0.048, 0.048, 0.012, 20);
    disc.rotateZ(Math.PI / 2);
    kit.add(disc, index % 2 === 0 ? 'accent' : 'black', {
      name: `sensor_disc_${index}`,
      position: [x, 0.54, 0],
    });
  }
  for (const x of [-0.16, 0.0, 0.16, 0.32]) {
    const ring = new THREE.TorusGeometry(0.055, 0.0045, 6, 28);
    ring.rotateY(Math.PI / 2);
    kit.add(ring, 'accent', { name: `sensor_ring_${x}`, position: [x, 0.54, 0] });
  }
  for (const side of [-1, 1]) {
    kit.add(roundedBox(0.34, 0.014, 0.05, 0.006, 2), 'steel', {
      name: `sensor_fin_${side}`,
      position: [0.12, 0.54 + side * 0.055, 0],
    });
  }
  kit.add(cylinderZ(0.012, 0.008, 12, [0.12, 0.54, 0.068]), 'sight', {
    name: 'sensor_indicator',
  });
  return kit.group;
}

const BUILDERS = {
  slide: buildSlide,
  opticPlate: buildOpticPlate,
  barrelShroud: buildBarrelShroud,
  frontSight: buildFrontSight,
  rearSight: buildRearSight,
  ejectionPort: buildEjectionPort,
  gripShell: buildGripShell,
  gripPanelL: (kit) => buildGripPanel(kit, -1),
  gripPanelR: (kit) => buildGripPanel(kit, 1),
  gripBase: buildGripBase,
  triggerGuard: buildTriggerGuard,
  trigger: buildTrigger,
  accessoryRail: buildAccessoryRail,
  slideStop: buildSlideStop,
  takedownPin: buildTakedownPin,
  fasteners: buildFasteners,
  frameChassis: buildFrameChassis,
  harmonicCore: buildHarmonicCore,
  sensorStack: buildSensorStack,
};

export function buildPartGeometry(partId, library, finish) {
  const builder = BUILDERS[partId];
  if (!builder) throw new Error(`No geometry builder for part "${partId}"`);
  const kit = new PartKit(library, finish);
  const group = builder(kit);
  group.name = `part_${partId}`;
  group.userData.partId = partId;
  group.userData.materials = kit.materials;
  group.traverse((child) => {
    if (child.isMesh) {
      child.userData.partId = partId;
      if (child.userData.materialRole) {
        child.material.userData.role = child.userData.materialRole;
      }
    }
  });
  return { group, materials: kit.materials };
}




