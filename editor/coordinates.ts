import { OrthographicCamera, Plane, Raycaster, Vector2, Vector3 } from "three";

export const limit = 10;
export const major = 5;
export const origin = { x: 0, y: 0, z: 0 } as const;
export type GridPoint = { x: number; y: number; z: number };

const bound = (value: number) => Math.max(-limit, Math.min(limit, value));

export function step(point: GridPoint, dx: number, dy: number): GridPoint {
  return { x: bound(point.x + dx), y: bound(point.y + dy), z: point.z };
}

const radians = Math.PI / 180;
export const presets = {
  Default: { azimuth: Math.atan2(3, 4) / radians, elevation: 30 },
  Isometric: { azimuth: 45, elevation: Math.asin(1 / Math.sqrt(3)) / radians },
  Top: { azimuth: 0, elevation: 90 },
  Bottom: { azimuth: 0, elevation: -90 },
  Front: { azimuth: 0, elevation: 0 },
  Back: { azimuth: 180, elevation: 0 },
  Right: { azimuth: 90, elevation: 0 },
  Left: { azimuth: -90, elevation: 0 },
};
export type Preset = keyof typeof presets;
type Angles = { azimuth: number; elevation: number };

export function viewFor(name: Preset = "Default") {
  const angles = presets[name];
  return { ...angles, frame: angles, zoom: 1, panX: 0, panY: 0 };
}
export type View = ReturnType<typeof viewFor>;

// Record the fitted orientation separately so the scale stays steady during orbit.
function fitScale(width: number, height: number, frame: Angles, halfSpan: number) {
  const c = Math.abs(Math.cos(frame.azimuth * radians));
  const s = Math.abs(Math.sin(frame.azimuth * radians));
  const footprint = Math.max(limit * (c + s), (limit + 2) * Math.max(c, s));
  const vertical = footprint * Math.abs(Math.sin(frame.elevation * radians));
  const zScale = Math.abs(Math.cos(frame.elevation * radians));
  const extent = Math.max(vertical + halfSpan * zScale, Math.max(8, halfSpan + 2) * zScale);
  const margin = halfSpan ? 46 : 26;
  return Math.min((width / 2 - margin) / footprint, (height / 2 - 30) / extent);
}

// Pan and anchor coordinates are fractions of the viewport relative to its center.
export function zoomAt(view: View, factor: number, x = 0, y = 0) {
  const zoom = Math.max(0.25, Math.min(8, view.zoom * factor));
  const ratio = zoom / view.zoom;
  view.panX = x + (view.panX - x) * ratio;
  view.panY = y + (view.panY - y) * ratio;
  view.zoom = zoom;
}

export function gridProjection(width: number, height: number, view = viewFor(),
  activeZ = 0, low = activeZ, high = activeZ) {
  const plane = new Plane(new Vector3(0, 0, 1), -activeZ);
  const halfSpan = (high - low) / 2;
  const scale = fitScale(width, height, view.frame, halfSpan) * view.zoom;
  const w = width / scale;
  const h = height / scale;
  const camera = new OrthographicCamera(
    (-0.5 - view.panX) * w, (0.5 - view.panX) * w,
    (0.5 + view.panY) * h, (-0.5 + view.panY) * h, 0.1, 100 + 2 * halfSpan,
  );
  // Explicit rotation keeps the screen basis defined even at the two poles.
  camera.rotation.set((90 - view.elevation) * radians, 0, view.azimuth * radians, "ZXY");
  camera.position.set(0, 0, 40 + halfSpan).applyQuaternion(camera.quaternion);
  camera.position.z += low + halfSpan;
  camera.updateMatrixWorld();
  const edgeOn = Math.abs(view.elevation) < 0.001;

  function project(x: number, y: number, z = activeZ) {
    const ndc = new Vector3(x, y, z).project(camera);
    return { x: (ndc.x + 1) * width / 2, y: (1 - ndc.y) * height / 2 };
  }

  const raycaster = new Raycaster();
  function inspect(x: number, y: number): GridPoint | null {
    if (edgeOn) return null;
    raycaster.setFromCamera(new Vector2(2 * x / width - 1, 1 - 2 * y / height), camera);
    const hit = raycaster.ray.intersectPlane(plane, new Vector3());
    // Allow half a division around the outside for the last row of points.
    // Absorb floating-point error at ties. Half units round away from zero.
    const epsilon = 1e-10;
    if (!hit || Math.max(Math.abs(hit.x), Math.abs(hit.y)) > limit + 0.5 + epsilon) return null;
    const snap = (v: number) => Math.sign(v) * Math.round(Math.abs(v) + epsilon) || 0;
    return { x: bound(snap(hit.x)), y: bound(snap(hit.y)), z: activeZ };
  }
  return { project, inspect, scale, edgeOn, activeZ, low, high };
}
