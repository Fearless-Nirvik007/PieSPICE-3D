import { presets, viewFor, zoomAt, type Preset } from "./coordinates";

type Position = { x: number; y: number };
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y);
const zoomStep = 1.25;

export function installNavigation(
  surface: HTMLElement, redraw: () => void, inspect: (event: PointerEvent) => void,
) {
  const selector = document.querySelector<HTMLSelectElement>("#camera-view")!;
  const button = (id: string) => document.querySelector<HTMLButtonElement>("#" + id)!;
  const panButton = button("pan");
  const percent = document.getElementById("zoom-level")!;
  const view = viewFor();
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
  // The grid owns pinch and pan. Stop the browser treating the gesture as a
  // page fling, which can swallow the next tap on the camera controls.
  surface.addEventListener("touchstart", event => {
    if (event.touches.length > 1 && event.cancelable) event.preventDefault();
  }, { passive: false });
  let start: Position;
  let dragging = false;
  let panning = false;
  const position = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
  surface.onpointerdown = event => {
    if (event.button > 1 || pointers.size >= 2) return;
    event.preventDefault();
    surface.focus({ preventScroll: true });
    surface.setPointerCapture(event.pointerId);
    const point = position(event);
    if (!pointers.size) {
      start = point;
      panning = event.button === 1 || event.shiftKey || surface.classList.contains("pan-mode");
      dragging = event.button === 1;
    } else {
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
    if (!dragging && event.type === "pointerup") inspect(event);
    if (!pointers.size) surface.classList.remove("dragging");
  }
  surface.onpointerup = surface.onpointercancel = surface.onlostpointercapture = finish;

  surface.addEventListener("keydown", event => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    const dx = Number(key === "d") - Number(key === "a");
    const dy = Number(key === "w") - Number(key === "s");
    if (dx || dy) {
      if (event.shiftKey) pan(dx * 0.06, -dy * 0.06);
      else orbit(dx * 10, dy * 10);
    } else if (key === "+" || key === "=") zoom(zoomStep);
    else if (key === "-") zoom(1 / zoomStep);
    else if (key === "f" && !event.shiftKey) fit();
    else if (key === "0") reset();
    else return;
    event.preventDefault();
  });
  return {
    view, reset, fit,
    commands: [
      { label: "Fit all", key: "F", run: fit },
      { label: "Reset camera", key: "0", run: reset },
      { label: "Standard views", run: () => selector.focus() },
    ],
  };
}
