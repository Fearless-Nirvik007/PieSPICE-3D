import { gridProjection, limit, major, origin, step, type GridPoint } from "./coordinates";
import { installNavigation } from "./navigation";
import { installObjects } from "./object-editor";
import type { Layer, LayerStack } from "./layers";

type Screen = { x: number; y: number };
type Projection = ReturnType<typeof gridProjection>;
const xy = (point: Screen) => point.x + "," + point.y;

function drawGrid(svg: SVGSVGElement, { project, scale, edgeOn, activeZ, low, high }: Projection,
  visible: Layer[], planar: boolean) {
  svg.replaceChildren();
  function add(tag: string, attrs: Record<string, string | number>, text = "") {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    node.textContent = text;
    svg.append(node);
    return node;
  }
  const corners = [[-limit, -limit], [limit, -limit], [limit, limit], [-limit, limit]];
  const labels: { layer: Layer; anchor: Screen }[] = [];
  const stacked = high !== low;
  // Draw the inspected plane last so its grid remains legible through the stack.
  for (const layer of [...visible.filter(row => row.z !== activeZ), ...visible.filter(row => row.z === activeZ)]) {
    const vertices = corners.map(([x, y]) => project(x, y, layer.z));
    const active = layer.z === activeZ;
    const face = add("polygon", {
      class: active ? "plane" : "context-plane",
      points: vertices.map(xy).join(" "), "data-layer": layer.id,
    });
    if (stacked && active) face.classList.add("highlight");
    if (stacked) {
      const anchor = vertices.reduce((a, b) => a.x <= b.x ? a : b);
      labels.push({ layer, anchor });
    }
  }
  for (let n = -limit + 1; !edgeOn && n < limit; n++) {
    if (n === 0) continue;
    const d = "M" + xy(project(n, -limit)) + "L" + xy(project(n, limit))
            + "M" + xy(project(-limit, n)) + "L" + xy(project(limit, n));
    add("path", { class: n % major ? "minor" : "major", d });
  }

  const center = project(0, 0);
  function axis(name: string, x: number, y: number, z: number, length: number) {
    const at = (n: number) => project(n * x, n * y, activeZ + n * z);
    const tip = at(length);
    const distance = Math.hypot(tip.x - center.x, tip.y - center.y);
    if (distance < 16) return;
    const ux = (tip.x - center.x) / distance;
    const uy = (tip.y - center.y) / distance;
    // Constant screen-space offsets keep arrowheads and text legible on resize.
    function offset(point: Screen, along: number, across: number) {
      return { x: point.x + ux * along - uy * across, y: point.y + uy * along + ux * across };
    }
    const start = z ? at(low - activeZ) : at(-limit);
    const color = "var(--" + name.toLowerCase() + ")";
    add("path", { class: "axis", d: "M" + xy(start) + "L" + xy(tip), stroke: color });
    add("polygon", {
      fill: color, points: [tip, offset(tip, -9, -4), offset(tip, -9, 4)].map(xy).join(" "),
    });
    add("text", { ...offset(tip, 14, 0), fill: color, class: "axis-name" }, name);
    for (let n = z ? major : -limit; n <= length; n += major) {
      if (!n || n % major !== 0 || (!z && Math.abs(n) === limit && scale < 16)) continue;
      const point = at(n);
      add("path", { d: "M" + xy(offset(point, 0, -4)) + "L" + xy(offset(point, 0, 4)), stroke: color });
      if (distance / length >= 10 && (!edgeOn || z)) {
        add("text", { ...offset(point, 0, y ? -14 : 14), class: "tick" }, String(z ? n + activeZ : n));
      }
    }
  }
  function planarAxes() {
    // Keep both scales readable when zooming past the edges of the plane.
    const corner = project(-limit, -limit);
    const right = project(limit, 0);
    const top = project(0, limit);
    const width = svg.clientWidth;
    const height = svg.clientHeight;
    const stride = scale >= 30 ? 1 : scale >= 6 ? major : limit;
    corner.x = Math.max(corner.x, 36);
    corner.y = Math.min(corner.y, height - 31);
    if (right.x < corner.x || top.y > corner.y) return corner;
    if (center.y <= corner.y) {
      add("path", { class: "axis", stroke: "var(--x)", d: `M${corner.x} ${center.y}H${right.x}` });
      add("text", { class: "axis-name", fill: "var(--x)", x: Math.min(width - 14, right.x + 17), y: center.y }, "X");
    }
    if (center.x >= corner.x) {
      add("path", { class: "axis", stroke: "var(--y)", d: `M${center.x} ${corner.y}V${top.y}` });
      add("text", { class: "axis-name", fill: "var(--y)", x: center.x, y: Math.max(14, top.y - 16) }, "Y");
    }
    for (let n = -limit; n <= limit; n++) {
      const { x, y } = project(n, n);
      const label = n % stride === 0 && scale * stride >= 18;
      const size = label ? 7 : 3;
      if (x >= corner.x && x <= width - 12) {
        add("path", { class: "ruler", d: `M${x} ${corner.y}v${size}` });
        if (label) add("text", { class: "tick", x, y: corner.y + 19 }, String(n));
      }
      if (y <= corner.y && y >= 9) {
        add("path", { class: "ruler", d: `M${corner.x} ${y}h-${size}` });
        if (label) add("text", { class: "tick", x: corner.x - 21, y }, String(n));
      }
    }
    return corner;
  }
  const guideOrigin = planar ? planarAxes() : center;
  if (!planar) {
    axis("X", 1, 0, 0, limit + 2);
    axis("Y", 0, 1, 0, limit + 2);
    axis("Z", 0, 0, 1, Math.max((low + high) / 2 + 8, high + 2) - activeZ);
  }
  add("circle", { cx: center.x, cy: center.y, r: 3.5, class: "zero" });
  if (!planar && scale >= 12 && !edgeOn) {
    add("text", { x: center.x, y: center.y + 21, class: "tick" }, activeZ ? "(0, 0)" : "0");
  }
  const occupied: number[] = [];
  for (const { layer, anchor } of labels.reverse()) {
    if (occupied.some(y => Math.abs(anchor.y - y) < 19)) continue;
    occupied.push(anchor.y);
    add("text", { x: anchor.x - 22, y: anchor.y, class: "layer-tag",
      fill: layer.z === activeZ ? "var(--accent)" : "#a3caff" }, "L" + layer.id);
  }
  const guides = add("path", { class: "guides" });
  const marker = add("circle", { class: "marker", r: 6 });
  return (point: GridPoint) => {
    const here = project(point.x, point.y, point.z);
    const a = planar ? { x: here.x, y: guideOrigin.y } : project(point.x, 0);
    const b = planar ? { x: guideOrigin.x, y: here.y } : project(0, point.y);
    guides.setAttribute("d", planar && point.x === 0 && point.y === 0 ? ""
      : "M" + xy(a) + "L" + xy(here) + "L" + xy(b));
    marker.setAttribute("cx", String(here.x));
    marker.setAttribute("cy", String(here.y));
  };
}

export function installGrid(stack: LayerStack) {
  const surface = document.getElementById("grid")!;
  const svg = document.querySelector<SVGSVGElement>("#projection")!;
  const values = document.querySelectorAll("#coordinates b");
  const toggle = document.getElementById("lines")!;
  let point: GridPoint = origin;
  let projection: Projection | undefined;
  let mark: ((point: GridPoint) => void) | undefined;

  const objects = installObjects(stack, surface, redraw, move, () => point);
  const navigation = installNavigation(surface, redraw, inspect, objects);
  const hint = document.getElementById("grid-help")!;
  const angles = document.getElementById("angles")!;
  const normalHint = hint.textContent;
  function redraw() {
    const { width, height } = surface.getBoundingClientRect();
    if (!width || !height) return;
    const visible = navigation.planar ? [stack.active] : stack.visible;
    projection = gridProjection(width, height, navigation.view, stack.active.z,
      visible[0].z, visible[visible.length - 1].z);
    const { azimuth, elevation } = navigation.view;
    angles.textContent = "Az " + ((azimuth + 360) % 360).toFixed(1) + "° · El " + elevation.toFixed(1) + "°";
    angles.hidden = navigation.planar;
    if (navigation.planar) hint.textContent = "Drag to pan · Scroll or pinch to zoom · Arrow keys to step";
    else if (projection.edgeOn) hint.textContent = "XY plane edge-on. Rotate or choose Top to inspect points.";
    else if (surface.classList.contains("pan-mode")) {
      hint.textContent = "Drag to pan · Turn off the hand to rotate · Scroll or pinch to zoom";
    } else hint.textContent = normalHint;
    mark = drawGrid(svg, projection, visible, navigation.planar);
    mark(point);
    objects.draw(svg, projection, visible);
  }
  new ResizeObserver(redraw).observe(surface);

  function move(next: GridPoint) {
    if (point.x === next.x && point.y === next.y && point.z === stack.active.z) return;
    point = { ...next, z: stack.active.z };
    mark?.(point);
    objects.cursorChanged();
    values[0].textContent = String(point.x);
    values[1].textContent = String(point.y);
    values[2].textContent = String(point.z);
  }
  function inspect(event: PointerEvent) {
    const next = projection && objects.pointAt(event);
    if (next) move(next);
  }
  surface.onkeydown = event => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (objects.key(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const stride = event.shiftKey ? major : 1;
    switch (event.key) {
      case "ArrowRight": move(step(point, stride, 0)); break;
      case "ArrowLeft": move(step(point, -stride, 0)); break;
      case "ArrowUp": move(step(point, 0, stride)); break;
      case "ArrowDown": move(step(point, 0, -stride)); break;
      case "Home": move(origin); break;
      default: return;
    }
    event.preventDefault();
  };

  function showLines(show: boolean) {
    toggle.setAttribute("aria-pressed", String(show));
    surface.classList.toggle("axes-only", !show);
  }
  const lines = {
    label: "Grid lines",
    checked: () => !surface.classList.contains("axes-only"),
    run: () => showLines(!lines.checked()),
  };
  const goHome = {
    label: "Return to origin",
    run() {
      move(origin);
      surface.focus({ preventScroll: true });
    },
  };
  toggle.onclick = lines.run;
  document.getElementById("origin")!.onclick = goHome.run;
  return {
    workspace: () => ({ ...navigation.cameras(), lines: lines.checked() }),
    restore(workspace: Parameters<typeof navigation.restore>[0] & { lines: boolean }) {
      navigation.restore(workspace);
      showLines(workspace.lines);
      move(origin);
      redraw();
    },
    lines, objects, fit: navigation.fit, origin: goHome, modes: navigation.modes, camera: navigation.commands,
    layersChanged(refit: boolean, restored = false) {
      if (refit && !navigation.planar) navigation.fit();
      move(point);
      objects.layersChanged(restored);
    },
    reset() { showLines(true); move(origin); navigation.resetLayout(); },
  };
}
