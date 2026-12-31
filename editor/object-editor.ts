import type { GridPoint, gridProjection } from "./coordinates";
import type { Layer, LayerStack } from "./layers";
import { Markers, position, type Marker } from "./markers";

type Tool = "select" | "place" | "move";

export function installObjects(stack: LayerStack, surface: HTMLElement, redraw: () => void,
  moveCursor: (point: GridPoint) => void, cursor: () => GridPoint) {
  const items = new Markers(stack);
  const button = (id: string) => document.querySelector<HTMLButtonElement>("#" + id)!;
  const list = document.querySelector<HTMLSelectElement>("#object-list")!;
  const dialog = document.querySelector<HTMLDialogElement>("#object-dialog")!;
  const details = document.getElementById("object-details")!;
  const hint = document.getElementById("grid-help")!;
  let tool: Tool = "select";
  let view: ReturnType<typeof gridProjection>;
  let candidate: Marker | undefined;
  let preview: GridPoint | undefined;
  let error = "";

  function draw(svg: SVGSVGElement, projection: typeof view, visible: Layer[]) {
    view = projection;
    items.draw(svg, view, visible, preview);
    const name = items.selected?.name;
    hint.classList.toggle("error", !!error);
    if (error) hint.textContent = error;
    else if (view.edgeOn) return;
    else if (preview) hint.textContent = "Release to move " + name + " · Esc to cancel";
    else if (tool === "place") hint.textContent = "Pick a point for a direction marker · Enter to place · Esc to cancel";
    else if (tool === "move") hint.textContent = "Choose a destination for " + name + " · Enter to move · Esc to cancel";
    else if (name) hint.textContent = name + " selected · Drag or M to move · R to rotate · Esc to clear";
  }

  function refresh() {
    const selected = items.selected;
    const active = items.active;
    list.replaceChildren(new Option(active.length ? "Select a marker" : "No markers on layer", ""));
    for (const item of active) list.add(new Option(item.name + " · Direction marker", item.name));
    list.value = selected?.name ?? "";
    list.disabled = !active.length;
    details.textContent = selected ? "X " + selected.x + "   Y " + selected.y + "   Z " +
      selected.layer.z + "   ·   " + selected.angle + "°" : "";
    for (const id of ["move-object", "rotate-object", "delete-object"]) button(id).disabled = !selected;
    button("select-object").setAttribute("aria-pressed", String(tool === "select"));
    button("place-marker").setAttribute("aria-pressed", String(tool === "place"));
    button("move-object").setAttribute("aria-pressed", String(tool === "move"));
    surface.classList.toggle("editing", tool !== "select");
  }

  function setTool(next: Tool, focus = true) {
    candidate = preview = undefined;
    error = "";
    tool = next;
    refresh();
    redraw();
    if (focus) surface.focus({ preventScroll: true });
  }

  function select(item?: Marker) {
    items.selected = item;
    if (item) moveCursor(position(item));
    setTool("select");
  }
  list.onchange = () => select(items.active.find(item => item.name === list.value));

  function commit(point: GridPoint | null, moving?: Marker) {
    error = items.put(point, moving);
    if (error) redraw();
    else select(items.selected);
  }

  function rotate(reverse = false) {
    const item = items.selected;
    if (!item) return;
    item.angle = (item.angle + (reverse ? 270 : 90)) % 360;
    select(item);
  }

  function requestDelete() {
    const item = items.selected;
    if (!item) return;
    setTool("select");
    document.getElementById("object-warning")!.textContent =
      "Delete " + item.name + " from “" + item.layer.name + "”? This cannot be undone.";
    dialog.showModal();
  }
  button("confirm-object").onclick = () => {
    items.remove();
    setTool("select", false);
  };

  const disabled = () => !items.selected;
  const place = { label: "Direction marker", run() {
    items.selected = undefined;
    setTool("place");
  } };
  const move = { label: "Move", key: "M", disabled, run() {
    if (!items.selected) return;
    moveCursor(position(items.selected));
    setTool("move");
  } };
  const edit = [
    { label: "Select", run: () => setTool("select") },
    move,
    { label: "Rotate 90°", key: "R", disabled, run: () => rotate() },
    { label: "Delete", key: "Del", disabled, run: requestDelete },
  ];
  button("place-marker").onclick = place.run;
  ["select-object", "move-object", "rotate-object", "delete-object"].forEach((id, i) => {
    button(id).onclick = edit[i].run;
  });

  function key(event: KeyboardEvent) {
    const k = event.key.toLowerCase();
    if (k === "escape" && (candidate || tool !== "select" || items.selected || error)) {
      if (!candidate && tool === "select" && !error) items.selected = undefined;
      setTool("select");
    } else if (candidate) return true;
    else if (k === "enter") {
      if (event.repeat) return true;
      if (tool === "select") select(items.at(cursor()));
      else commit(cursor(), items.selected);
    } else if (!items.selected) return false;
    else if (k === "m") move.run();
    else if (k === "r") rotate(event.shiftKey);
    else if (k === "delete") requestDelete();
    else return false;
    return true;
  }

  function hit(event: PointerEvent) {
    const rect = surface.getBoundingClientRect();
    return items.hit(view, event.clientX - rect.left, event.clientY - rect.top);
  }
  function pointAt(event: PointerEvent) {
    const rect = surface.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
    return view.inspect(x, y);
  }
  // Hold the original position until release, including during cancelled gestures.
  function begin(event: PointerEvent) {
    candidate = tool === "select" ? hit(event) : undefined;
    return !!candidate;
  }
  function drag(event: PointerEvent, final: boolean) {
    if (!candidate) return;
    const point = pointAt(event);
    items.selected = candidate;
    if (point) moveCursor(point);
    if (final) {
      const item = candidate;
      candidate = preview = undefined;
      refresh();
      commit(point, item);
    } else {
      if (!preview) refresh();
      preview = point ?? undefined;
      error = point ? "" : "Outside the grid · Release to cancel";
      redraw();
    }
  }
  function cancelDrag() {
    if (candidate) setTool("select", false);
  }
  function click(event: PointerEvent) {
    candidate = undefined;
    if (view.edgeOn) return;
    const point = pointAt(event);
    if (point) moveCursor(point);
    if (tool === "select") select(hit(event));
    else commit(point, items.selected);
  }

  refresh();
  return {
    draw, edit, place, key, begin, drag, cancelDrag, click,
    count: () => items.active.length,
    layersChanged() {
      items.syncLayers();
      setTool("select", false);
    },
  };
}
