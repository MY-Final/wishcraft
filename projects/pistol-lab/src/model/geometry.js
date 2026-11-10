/** Procedural geometry helpers for the PL-01 display object. */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function roundedRectShape(width, height, radius, centerX = 0, centerY = 0) {
  const w = width / 2;
  const h = height / 2;
  const r = Math.min(radius, w, h);
  const shape = new THREE.Shape();
  shape.moveTo(centerX - w + r, centerY - h);
  shape.lineTo(centerX + w - r, centerY - h);
  shape.quadraticCurveTo(centerX + w, centerY - h, centerX + w, centerY - h + r);
  shape.lineTo(centerX + w, centerY + h - r);
  shape.quadraticCurveTo(centerX + w, centerY + h, centerX + w - r, centerY + h);
  shape.lineTo(centerX - w + r, centerY + h);
  shape.quadraticCurveTo(centerX - w, centerY + h, centerX - w, centerY + h - r);
  shape.lineTo(centerX - w, centerY - h + r);
  shape.quadraticCurveTo(centerX - w, centerY - h, centerX - w + r, centerY - h);
  return shape;
}

export function polygonShape(points) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  return shape;
}

/**
 * Extrude a 2D profile along Z, centred on the XY plane. All profiles are authored
 * in model space; the result is then translated to straddle z=0.
 */
export function extrudeProfile(
  shape,
  depth,
  {
    bevelEnabled = true,
    bevelThickness = 0.012,
    bevelSize = 0.01,
    bevelSegments = 3,
    curveSegments = 24,
    steps = 1,
  } = {},
) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps,
    curveSegments,
    bevelEnabled,
    bevelThickness,
    bevelSize,
    bevelSegments,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.computeVertexNormals();
  return geometry;
}

export function roundedBox(width, height, depth, radius = 0.02, segments = 3) {
  return new RoundedBoxGeometry(width, height, depth, segments, radius);
}

export function chamferedBox(width, height, depth, chamfer = 0.008) {
  return roundedBox(width, height, depth, chamfer, 2);
}

export function cylinder(radiusTop, radiusBottom, height, radialSegments = 24, openEnded = false) {
  return new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegments, 1, openEnded);
}

export function cylinderX(radius, length, radialSegments = 24, position = [0, 0, 0]) {
  const geometry = new THREE.CylinderGeometry(radius, radius, length, radialSegments, 1, false);
  geometry.rotateZ(Math.PI / 2);
  geometry.translate(...position);
  return geometry;
}

export function cylinderZ(radius, length, radialSegments = 24, position = [0, 0, 0]) {
  const geometry = new THREE.CylinderGeometry(radius, radius, length, radialSegments, 1, false);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(...position);
  return geometry;
}

export function tubeFromPoints(
  points,
  radius,
  {
    tubularSegments = 96,
    radialSegments = 10,
    closed = false,
    tension = 0.5,
  } = {},
) {
  const curve = new THREE.CatmullRomCurve3(
    points.map((point) => (point.isVector3 ? point : new THREE.Vector3(...point))),
    closed,
    'catmullrom',
    tension,
  );
  return { geometry: new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, closed), curve };
}

export function hexPrism(radius, depth, segments = 6) {
  const geometry = new THREE.CylinderGeometry(radius, radius, depth, segments, 1, false);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

export function hexSocket(radius, depth) {
  const geometry = new THREE.CylinderGeometry(radius, radius * 0.96, depth, 6, 1, false);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

export function torus(radius, tubeRadius, radialSegments = 12, tubularSegments = 64, arc = Math.PI * 2) {
  return new THREE.TorusGeometry(radius, tubeRadius, radialSegments, tubularSegments, arc);
}

/**
 * A fluted cylinder profile extruded along X. Used for the display barrel shroud:
 * alternating shallow scallops catch the studio strip lights without textures.
 */
export function flutedBarrelGeometry(length, baseRadius, fluteDepth, flutes, position = [0, 0, 0]) {
  const shape = new THREE.Shape();
  const segments = flutes * 8;
  for (let index = 0; index <= segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2;
    const wave = Math.sin(angle * flutes) * 0.5 + 0.5;
    const radius = baseRadius - fluteDepth * Math.pow(wave, 2.4);
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    steps: 1,
    curveSegments: 2,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 1,
  });
  // Extrusion is along +Z; rotate so the flutes run down the barrel (X).
  geometry.rotateY(Math.PI / 2);
  geometry.translate(...position);
  geometry.computeVertexNormals();
  return geometry;
}

export function ringGeometry(inner, outer, segments = 64) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: segments,
  });
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

export function circlePoints(radius, segments = 96, y = 0) {
  const points = [];
  for (let index = 0; index <= segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2;
    points.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
  }
  return points;
}

export function lineSegmentsFromPairs(pairs, material) {
  const positions = [];
  for (const [a, b] of pairs) {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.LineSegments(geometry, material);
}

export function radialTickSegments(radius, count, length, y = 0) {
  const pairs = [];
  for (let index = 0; index < count; index += 1) {
    const angle = (index / count) * Math.PI * 2;
    const long = index % 6 === 0;
    const inner = radius - (long ? length * 1.9 : length);
    pairs.push([
      new THREE.Vector3(Math.cos(angle) * inner, y, Math.sin(angle) * inner),
      new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius),
    ]);
  }
  return pairs;
}

export function disposeObject(object) {
  if (!object) return;
  object.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        for (const value of Object.values(material)) {
          if (value && value.isTexture) value.dispose();
        }
        material.dispose?.();
      }
    }
  });
}
