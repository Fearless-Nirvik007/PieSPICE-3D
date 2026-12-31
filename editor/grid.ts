import { gridProjection, limit, major, origin, step, type GridPoint } from "./coordinates";
import { installNavigation } from "./navigation";

type Screen = { x: number; y: number };
type Projection = ReturnType<typeof gridProjection>;
const xy = (point: Screen) => point.x + "," + point.y;

function drawGrid(svg: SVGSVGElement, { project, scale, edgeOn }: Projection) {
  svg.replaceChildren();
  function add(tag: string, attrs: Record<string, string | number>, text = "") {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    node.textContent = text;
    svg.append(node);
    return node;
  }
  const corners = [[-limit, -limit], [limit, -limit], [limit, limit], [-limit, limit]];
  add("polygon", {
    class: "plane", points: corners.map(([x, y]) => xy(project(x, y))).join(" "),
  });
  for (let n = -limit + 1; !edgeOn && n < limit; n++) {
    if (n === 0) continue;
    const d = "M" + xy(project(n, -limit)) + "L" + xy(project(n, limit))
            + "M" + xy(project(-limit, n)) + "L" + xy(project(limit, n));
    add("path", { class: n % major ? "minor" : "major", d });
  }

  const center = project(0, 0);
  function axis(name: string, x: number, y: number, z: number, length: number) {
    const at = (n: number) => project(n * x, n * y, n * z);
    const tip = at(length);
    const distance = Math.hypot(tip.x - center.x, tip.y - center.y);
    if (distance < 16) return;
    const ux = (tip.x - center.x) / distance;
    const uy = (tip.y - center.y) / distance;
    // Constant screen-space offsets keep arrowheads and text legible on resize.
    function offset(point: Screen, along: number, across: number) {
      return { x: point.x + ux * along - uy * across, y: point.y + uy * along + ux * across };
    }
    const start = z ? center : at(-limit);
    const color = "var(--" + name.toLowerCase() + ")";
    add("path", { class: "axis", d: "M" + xy(start) + "L" + xy(tip), stroke: color });
    add("polygon", {
      fill: color, points: [tip, offset(tip, -9, -4), offset(tip, -9, 4)].map(xy).join(" "),
    });
    add("text", { ...offset(tip, 14, 0), fill: color, class: "axis-name" }, name);
    for (let n = z ? 1 : -limit; n <= length; n++) {
      if (!n || n % major !== 0 || (!z && Math.abs(n) === limit && scale < 16)) continue;
      const point = at(n);
      add("path", { d: "M" + xy(offset(point, 0, -4)) + "L" + xy(offset(point, 0, 4)), stroke: color });
      if (distance / length >= 10 && (!edgeOn || z)) {
        add("text", { ...offset(point, 0, y ? -14 : 14), class: "tick" }, String(n));
      }
    }
  }
  axis("X", 1, 0, 0, limit + 2);
  axis("Y", 0, 1, 0, limit + 2);
  axis("Z", 0, 0, 1, 8);
  add("circle", { cx: center.x, cy: center.y, r: 3.5, class: "zero" });
  if (scale >= 12 && !edgeOn) add("text", { x: center.x, y: center.y + 21, class: "tick" }, "0");
  const guides = add("path", { class: "guides" });
  const marker = add("circle", { class: "marker", r: 6 });
  return (point: GridPoint) => {
    const here = project(point.x, point.y, point.z);
    const a = project(point.x, 0);
    const b = project(0, point.y);
    guides.setAttribute("d", "M" + xy(a) + "L" + xy(here) + "L" + xy(b));
    marker.setAttribute("cx", String(here.x));
    marker.setAttribute("cy", String(here.y));
  };
}

export function installGrid() {
  const surface = document.getElementById("grid")!;
  const svg = document.querySelector<SVGSVGElement>("#projection")!;
  const values = document.querySelectorAll("#coordinates b");
  const toggle = document.getElementById("lines")!;
  let point: GridPoint = origin;
  let projection: Projection | undefined;
  let mark: ((point: GridPoint) => void) | undefined;

  const navigation = installNavigation(surface, redraw, inspect);
  const hint = document.getElementById("grid-help")!;
  const angles = document.getElementById("angles")!;
  const normalHint = hint.textContent;
  function redraw() {
    const { width, height } = surface.getBoundingClientRect();
    if (!width || !height) return;
    projection = gridProjection(width, height, navigation.view);
    const { azimuth, elevation } = navigation.view;
    angles.textContent = "Az " + ((azimuth + 360) % 360).toFixed(1) + "° · El " + elevation.toFixed(1) + "°";
    hint.textContent = projection.edgeOn
      ? "XY plane edge-on. Rotate or choose Top to inspect points."
      : surface.classList.contains("pan-mode")
        ? "Drag to pan · Turn off the hand to rotate · Scroll or pinch to zoom"
        : normalHint;
    mark = drawGrid(svg, projection);
    mark(point);
  }
  new ResizeObserver(redraw).observe(surface);

  function move(next: GridPoint) {
    if (point.x === next.x && point.y === next.y) return;
    point = next;
    mark?.(point);
    values[0].textContent = String(point.x);
    values[1].textContent = String(point.y);
  }
  function inspect(event: PointerEvent) {
    const rect = surface.getBoundingClientRect();
    const next = projection?.inspect(event.clientX - rect.left, event.clientY - rect.top);
    if (next) move(next);
  }
  surface.onkeydown = event => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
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
    lines, origin: goHome, camera: navigation.commands,
    reset() { showLines(true); move(origin); navigation.reset(); },
  };
}
