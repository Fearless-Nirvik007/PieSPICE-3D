import { OrthographicCamera, Plane, Raycaster, Vector2, Vector3 } from "three";

export const limit = 10;
export const major = 5;
export const origin = { x: 0, y: 0, z: 0 } as const;
export type GridPoint = { x: number; y: number; z: 0 };

const plane = new Plane(new Vector3(0, 0, 1), 0);
const bound = (value: number) => Math.max(-limit, Math.min(limit, value));

export function step(point: GridPoint, dx: number, dy: number): GridPoint {
  return { x: bound(point.x + dx), y: bound(point.y + dy), z: 0 };
}

// Right-handed world coordinates. The fixed camera looks down 30 degrees.
// Projection and hit testing use the same camera, in CSS pixels.
export function gridProjection(width: number, height: number) {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  camera.up.set(0, 0, 1);
  camera.position.set(12, -16, 20 / Math.sqrt(3));
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  // Fit all four corners, leaving space for the scale and axis labels.
  const corner = new Vector3(limit, limit, 0).project(camera);
  const front = new Vector3(limit, -limit, 0).project(camera);
  const scale = Math.max(1, Math.min(
    (width / 2 - 26) / Math.abs(corner.x),
    (height / 2 - 30) / Math.abs(front.y),
  ));
  camera.left = -width / (2 * scale);
  camera.right = -camera.left;
  camera.top = height / (2 * scale);
  camera.bottom = -camera.top;
  camera.updateProjectionMatrix();

  function project(x: number, y: number, z = 0) {
    const ndc = new Vector3(x, y, z).project(camera);
    return { x: (ndc.x + 1) * width / 2, y: (1 - ndc.y) * height / 2 };
  }

  const raycaster = new Raycaster();
  function inspect(x: number, y: number): GridPoint | null {
    raycaster.setFromCamera(new Vector2(2 * x / width - 1, 1 - 2 * y / height), camera);
    const hit = raycaster.ray.intersectPlane(plane, new Vector3());
    // Allow half a division around the outside for the last row of points.
    // Absorb floating-point error at ties. Half units round away from zero.
    const epsilon = 1e-10;
    if (!hit || Math.max(Math.abs(hit.x), Math.abs(hit.y)) > limit + 0.5 + epsilon) return null;
    const snap = (v: number) => Math.sign(v) * Math.round(Math.abs(v) + epsilon) || 0;
    return { x: bound(snap(hit.x)), y: bound(snap(hit.y)), z: 0 };
  }
  return { project, inspect, scale };
}
