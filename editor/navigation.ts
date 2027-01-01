import { presets, viewFor, zoomAt, type Preset } from "./coordinates";
import type { installObjects } from "./object-editor";

type Position = { x: number; y: number };
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y);
const zoomStep = 1.25;

export function installNavigation(
  surface: HTMLElement, redraw: () => void, inspect: (event: PointerEvent) => void,
  objects: ReturnType<typeof installObjects>,
) {
  const selector = document.querySelector<HTMLSelectElement>("#camera-view")!;
  const button = (id: string) => document.querySelector<HTMLButtonElement>("#" + id)!;
  const panButton = button("pan");
  const percent = document.getElementById("zoom-level")!;
  // The planar camera is shared by all layers so a point stays aligned across Z.
  const spatial = viewFor();
  const plan = viewFor("Top");
  let view = spatial;
  const picker = document.querySelector<HTMLSelectElement>("#plan-layer")!;
  for (const name of Object.keys(presets)) selector.add(new Option(name, name));
  selector.value = "Default";

  let pending = 0;
  function update() {
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      percent.textContent = Math.round(view.zoom * 100) + "%";
      button("zoom-out").disabled = view.zoom <= 0.25;
      button("zoom-in").disabled = view.zoom >= 8;
      redraw();
    });
  }
  function choose(name: Preset) {
    if (view === plan) return;
    selector.value = name;
    Object.assign(view, viewFor(name));
    update();
  }
  function fit() {
    view.frame = { azimuth: view.azimuth, elevation: view.elevation };
    view.zoom = 1;
    view.panX = view.panY = 0;
    update();
  }
  function orbit(horizontal: number, vertical: number) {
    if (view === plan) return;
    view.azimuth = (view.azimuth + horizontal) % 360;
    view.elevation = Math.max(-90, Math.min(90, view.elevation + vertical));
    selector.value = "Custom";
    update();
  }
  function pan(x: number, y: number) {
    view.panX += x;
    view.panY += y;
    update();
  }
  function zoom(factor: number) {
    zoomAt(view, factor);
    update();
  }
  function panMode(on: boolean) {
    panButton.setAttribute("aria-pressed", String(on));
    surface.classList.toggle("pan-mode", on);
    update();
  }
  const reset = () => {
    if (view === plan) return fit();
    panMode(false);
    choose("Default");
  };
  selector.onchange = () => choose(selector.value as Preset);
  button("fit").onclick = fit;
  button("reset-camera").onclick = reset;
  button("zoom-in").onclick = () => zoom(zoomStep);
  button("zoom-out").onclick = () => zoom(1 / zoomStep);
  panButton.onclick = () => panMode(!surface.classList.contains("pan-mode"));

  surface.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey || !event.deltaY) return;
    event.preventDefault();
    const rect = surface.getBoundingClientRect();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
    const amount = Math.max(-1, Math.min(1, event.deltaY * unit / 500));
    zoomAt(view, Math.exp(-amount), (event.clientX - rect.left) / rect.width - 0.5,
      (event.clientY - rect.top) / rect.height - 0.5);
    update();
  }, { passive: false });

  const pointers = new Map<number, Position>();
  function switchView(planar: boolean) {
    const next = planar ? plan : spatial;
    if (next === view) return;
    for (const id of pointers.keys()) {
      if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
    }
    pointers.clear();
    objects.cancelDrag();
    surface.classList.remove("dragging");
    view = next;
    selector.hidden = panButton.hidden = planar;
    picker.hidden = !planar;
    button("stack-view").setAttribute("aria-pressed", String(!planar));
    button("plan-view").setAttribute("aria-pressed", String(planar));
    surface.setAttribute("aria-label", planar ? "2D layer grid" : "3D reference grid");
    surface.classList.toggle("planar", planar);
    update();
  }
  const modes = [
    { label: "3D stack", key: "3", checked: () => view === spatial, run: () => switchView(false) },
    { label: "2D layer", key: "2", checked: () => view === plan, run: () => switchView(true) },
  ];
  button("stack-view").onclick = modes[0].run;
  button("plan-view").onclick = modes[1].run;

  // The grid owns pinch and pan. Stop the browser treating the gesture as a
  // page fling, which can swallow the next tap on the camera controls.
  surface.addEventListener("touchstart", event => {
    if (event.touches.length > 1 && event.cancelable) event.preventDefault();
  }, { passive: false });
  let start: Position;
  let dragging = false;
  let panning = false;
  let editing = false;
  let cameraOnly = false;
  const position = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
  surface.onpointerdown = event => {
    if (event.button > 1 || pointers.size >= 2) return;
    event.preventDefault();
    surface.focus({ preventScroll: true });
    surface.setPointerCapture(event.pointerId);
    const point = position(event);
    if (!pointers.size) {
      start = point;
      cameraOnly = event.button === 1 || event.shiftKey;
      const hand = view === spatial && surface.classList.contains("pan-mode");
      panning = view === plan || cameraOnly || hand;
      editing = !cameraOnly && !hand && objects.begin(event);
      dragging = event.button === 1;
    } else {
      objects.cancelDrag();
      editing = false;
      dragging = true;
      panning = true;
    }
    pointers.set(event.pointerId, point);
  };
  surface.onpointermove = event => {
    const last = pointers.get(event.pointerId);
    if (!last) {
      if (!pointers.size && event.pointerType !== "touch" && !event.buttons) inspect(event);
      return;
    }
    const point = position(event);
    if (!dragging && distance(point, start) < 4) return;
    dragging = true;
    if (editing) {
      objects.drag(event, false);
      pointers.set(event.pointerId, point);
      return;
    }
    surface.classList.add("dragging");
    const rect = surface.getBoundingClientRect();
    const dx = (point.x - last.x) / rect.width;
    const dy = (point.y - last.y) / rect.height;
    if (pointers.size === 2) {
      const other = [...pointers.values()].find(value => value !== last)!;
      const x = ((last.x + other.x) / 2 - rect.left) / rect.width - 0.5;
      const y = ((last.y + other.y) / 2 - rect.top) / rect.height - 0.5;
      zoomAt(view, Math.max(4, distance(point, other)) / Math.max(4, distance(last, other)), x, y);
      pan(dx / 2, dy / 2);
    } else if (panning) pan(dx, dy);
    else orbit(-dx * 270, dy * 140);
    pointers.set(event.pointerId, point);
  };
  function finish(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    if (event.type !== "pointerup") objects.cancelDrag();
    else if (dragging && editing) objects.drag(event, true);
    else if (!dragging && !cameraOnly) objects.click(event);
    if (!pointers.size) surface.classList.remove("dragging");
  }
  surface.onpointerup = surface.onpointercancel = surface.onlostpointercapture = finish;

  surface.addEventListener("keydown", event => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    const dx = Number(key === "d") - Number(key === "a");
    const dy = Number(key === "w") - Number(key === "s");
    if (dx || dy) {
      if (view === plan || event.shiftKey) pan(dx * 0.06, -dy * 0.06);
      else orbit(dx * 10, dy * 10);
    } else if (key === "2" || key === "3") switchView(key === "2");
    else if (key === "+" || key === "=") zoom(zoomStep);
    else if (key === "-") zoom(1 / zoomStep);
    else if (key === "f" && !event.shiftKey) fit();
    else if (key === "0") reset();
    else return;
    event.preventDefault();
  });
  return {
    get view() { return view; },
    get planar() { return view === plan; },
    fit, modes,
    cameras() {
      return { planar: view === plan, preset: selector.value, spatial: { ...spatial }, plan: { ...plan } };
    },
    restore(cameras: { planar: boolean; preset: string; spatial: typeof spatial; plan: typeof plan }) {
      switchView(cameras.planar);
      Object.assign(spatial, cameras.spatial);
      Object.assign(plan, cameras.plan);
      selector.value = cameras.preset;
      panMode(false);
    },
    resetLayout() {
      switchView(false);
      Object.assign(plan, viewFor("Top"));
      reset();
    },
    commands: [
      { label: "Fit all", key: "F", run: fit },
      { label: "Reset camera", key: "0", run: reset },
      { label: "Standard views", disabled: () => view === plan, run: () => selector.focus() },
    ],
  };
}
