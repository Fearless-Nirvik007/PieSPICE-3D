import type { GridPoint, gridProjection } from "./coordinates";
import type { Layer, LayerStack } from "./layers";
import { WorkspaceObjects, position, type WorkspaceItem } from "./objects";
import { createComponent, componentLabel, definitions, type Component, type ComponentType } from "./components";
import { installComponentForm } from "./component-form";
import { drawComponent } from "./component-view";

type Tool = "select" | "place" | "move" | "component";

export function installObjects(stack: LayerStack, surface: HTMLElement, redraw: () => void,
  moveCursor: (point: GridPoint) => void, cursor: () => GridPoint) {
  const items = new WorkspaceObjects(stack);
  const openForm = installComponentForm(items);
  const button = (id: string) => document.querySelector<HTMLButtonElement>("#" + id)!;
  const list = document.querySelector<HTMLSelectElement>("#object-list")!;
  const dialog = document.querySelector<HTMLDialogElement>("#object-dialog")!;
  const details = document.getElementById("object-details")!;
  const hint = document.getElementById("grid-help")!;
  let tool: Tool = "select";
  let view: ReturnType<typeof gridProjection>;
  let candidate: WorkspaceItem | undefined;
  let offset = { x: 0, y: 0 };
  let pending: Component | undefined;
  let ghost: SVGGElement | undefined;
  let preview: GridPoint | undefined;
  let error = "";

  function cursorChanged() {
    ghost?.remove();
    ghost = undefined;
    if (!pending || !view) return;
    const problem = items.problem(cursor(), pending);
    ghost = drawComponent(document.querySelector<SVGSVGElement>("#projection")!, view, pending, cursor(),
      problem ? "invalid" : "pending");
    if (view.edgeOn) return;
    hint.classList.toggle("error", !!problem);
    hint.textContent = problem || "Place " + pending.name + " · Click or Enter · R to rotate · Esc to cancel";
  }

  function draw(svg: SVGSVGElement, projection: typeof view, visible: Layer[]) {
    view = projection;
    items.draw(svg, view, visible, preview);
    const name = items.selected?.name;
    hint.classList.toggle("error", !!error);
    if (pending) {
      cursorChanged();
      if (error) {
        hint.classList.add("error");
        hint.textContent = error;
      }
      return;
    }
    if (error) hint.textContent = error;
    else if (view.edgeOn) return;
    else if (preview) hint.textContent = "Release to move " + name + " · Esc to cancel";
    else if (tool === "place") hint.textContent = "Pick a point for a direction marker · Enter to place · Esc to cancel";
    else if (tool === "move") hint.textContent = "Choose a destination for " + name + " · Enter to move · Esc to cancel";
    else if (name) hint.textContent = name + " selected · Drag or M to move · R to rotate · " +
      (items.selected?.type !== "marker" ? "E to edit" : "Esc to clear");
  }

  function refresh() {
    const selected = items.selected;
    const active = items.active;
    list.replaceChildren(new Option(active.length ? "Select an object" : "No objects on layer", ""));
    for (const item of active) {
      const label = item.type === "marker" ? "Direction marker" : componentLabel(item);
      list.add(new Option(item.name + " · " + label, item.name));
    }
    list.value = selected?.name ?? "";
    list.disabled = !active.length;
    const editButton = button("edit-component");
    editButton.hidden = !selected || selected.type === "marker";
    if (selected && selected.type !== "marker") {
      editButton.querySelector("span")!.textContent = "Edit " + definitions[selected.type].name.toLowerCase();
    }
    document.getElementById("object-note")!.textContent =
      selected?.type === "source" ? "V(+) − V(−) sets the DC voltage. Both pins are unconnected." :
      selected?.type === "ground" ? "Pin 0 · Reference potential 0 V. Unconnected." :
      selected?.type === "resistor" ? "Pins 1 and 2 are unconnected." : "Direction markers are non-electrical.";
    details.textContent = selected ? "X " + selected.x + "   Y " + selected.y + "   Z " +
      selected.layer.z + "   ·   " + selected.angle + "°" : "";
    button("move-object").disabled = button("delete-object").disabled = !selected;
    button("rotate-object").disabled = !selected && !pending;
    button("select-object").setAttribute("aria-pressed", String(tool === "select"));
    button("place-marker").setAttribute("aria-pressed", String(tool === "place"));
    button("move-object").setAttribute("aria-pressed", String(tool === "move"));
    surface.classList.toggle("editing", tool !== "select");
  }

  function setTool(next: Tool, focus = true) {
    if (next !== "component") pending = undefined;
    candidate = preview = undefined;
    error = "";
    tool = next;
    refresh();
    redraw();
    if (focus) surface.focus({ preventScroll: true });
  }

  function select(item?: WorkspaceItem) {
    items.selected = item;
    if (item) moveCursor(position(item));
    setTool("select");
  }
  list.onchange = () => select(items.active.find(item => item.name === list.value));

  function commit(point: GridPoint | null, moving?: WorkspaceItem) {
    error = items.put(point, moving, pending);
    if (error) redraw();
    else select(items.selected);
  }

  function rotate(reverse = false) {
    const item = pending ?? items.selected;
    if (!item) return;
    const angle = (item.angle + (reverse ? 270 : 90)) % 360;
    if (pending) {
      pending.angle = angle;
      setTool("component");
      return;
    }
    error = items.problem(position(item), item, angle);
    if (error) return redraw();
    item.angle = angle;
    select(item);
  }

  function placeComponent(type: ComponentType) {
    openForm(type, values => {
      items.selected = undefined;
      pending = createComponent(values, stack.active, cursor());
      setTool("component");
      surface.scrollIntoView({ block: "nearest" });
    });
  }
  const editComponent = {
    label: "Edit component", key: "E", disabled: () => !items.selected || items.selected.type === "marker",
    run() {
      const item = items.selected;
      if (!item || item.type === "marker") return;
      openForm(item.type, values => {
        Object.assign(item, values);
        select(item);
      }, item);
    },
  };
  button("edit-component").onclick = editComponent.run;

  function requestDelete() {
    const item = items.selected;
    if (!item) return;
    setTool("select");
    const label = item.type === "marker" ? "marker" : definitions[item.type].name.toLowerCase();
    document.getElementById("object-title")!.textContent = "Delete " + label + "?";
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
    { label: "Rotate 90°", key: "R", disabled: () => !pending && disabled(), run: () => rotate() },
    { label: "Delete", key: "Del", disabled, run: requestDelete },
    editComponent,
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
    } else if (k === "r" && pending) rotate(event.shiftKey);
    else if (!items.selected) return false;
    else if (k === "e") editComponent.run();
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
    const start = pointAt(event);
    offset = candidate && candidate.type !== "marker" && start ?
      { x: candidate.x - start.x, y: candidate.y - start.y } : { x: 0, y: 0 };
    return !!candidate;
  }
  function drag(event: PointerEvent, final: boolean) {
    if (!candidate) return;
    const at = pointAt(event);
    const point = at && { x: at.x + offset.x, y: at.y + offset.y, z: at.z };
    items.selected = candidate;
    if (point && !items.problem(point, candidate)) moveCursor(point);
    if (final) {
      const item = candidate;
      candidate = preview = undefined;
      refresh();
      commit(point, item);
    } else {
      if (!preview) refresh();
      preview = point ?? undefined;
      error = point ? items.problem(point, candidate) : "Outside the grid · Release to cancel";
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
    draw, edit, place, placeComponent, key, begin, drag, cancelDrag, click, cursorChanged,
    contents() {
      const active = items.active;
      const counts = ["marker", "resistor", "source", "ground"].map(type => {
        const n = active.filter(item => item.type === type).length;
        const label = type === "ground" ? "ground reference" : type === "source" ? "voltage source" : type;
        return n ? n + " " + label + (n === 1 ? "" : "s") : "";
      });
      return counts.filter(Boolean).join(" and ");
    },
    layersChanged() {
      items.syncLayers();
      setTool("select", false);
    },
  };
}
