import type { GridPoint, gridProjection } from "./coordinates";
import type { Layer, LayerStack } from "./layers";
import { WorkspaceObjects, position, type WorkspaceItem } from "./objects";
import { createComponent, componentLabel, definitions, partName, type Component, type ComponentType } from "./components";
import { installModelPanel } from "./model-panel";
import type { ModelCard } from "./spice-models";
import { installHeatmap } from "./heatmap";
import { installComponentForm } from "./component-form";
import { drawComponent } from "./component-view";
import { terminal, wireLabel, type Wire } from "./wires";
import { drawWire, hitWire } from "./wire-view";
import type { ViaContact } from "./vias";
import { drawVia, pickColumn } from "./via-view";
import { installViaForm } from "./via-form";
import { wireEditor } from "./wire-editor";
import { drawJunction } from "./junctions";
import { chooseJunctionWires } from "./junction-form";
import { EditHistory } from "./history";
import { extractNodes } from "./connectivity";
import { installNetlist } from "./netlist-panel";
import { installChecks } from "./check-panel";
import { installNetPanel } from "./net-panel";
import { installProbes } from "./probes";

type Tool = "probe" | "junction" | "wire" | "select" | "place" | "move" | "component";

export function installObjects(stack: LayerStack, surface: HTMLElement, redraw: () => void,
  moveCursor: (point: GridPoint) => void, cursor: () => GridPoint) {
  const items = new WorkspaceObjects(stack);
  const history = new EditHistory(stack, items);
  const nets = installNetPanel(items, redraw);
  const checks = installChecks();
  const netlist = installNetlist();
  const models = installModelPanel(items, placeComponent);
  const openForm = installComponentForm(items, models);
  const button = (id: string) => document.querySelector<HTMLButtonElement>("#" + id)!;
  const list = document.querySelector<HTMLSelectElement>("#object-list")!;
  const dialog = document.querySelector<HTMLDialogElement>("#object-dialog")!;
  const details = document.getElementById("object-details")!;
  const hint = document.getElementById("grid-help")!;
  let tool: Tool = "select";
  let view: ReturnType<typeof gridProjection>;
  let candidate: WorkspaceItem | undefined;
  let offset = { x: 0, y: 0 };
  let pending: Component | ViaContact | undefined;
  let shown: Layer[] = [];
  const openVia = installViaForm(stack);
  const viaButtons = [button("place-via"), button("explorer-via")];
  let ghost: SVGGElement | undefined;
  let preview: GridPoint | undefined;
  let error = "";
  const wireButtons = [button("place-wire"), button("explorer-wire")];
  const projection = document.querySelector<SVGSVGElement>("#projection")!;
  const wiring = wireEditor(items, history, () => setTool("wire"), wire => select(undefined, wire));

  const heatmap = installHeatmap(redraw);
  const probes = installProbes(items, redraw, (active, focus) => {
    if (active) items.selected = undefined;
    setTool(active ? "probe" : "select", focus);
    if (active) surface.scrollIntoView({ block: "nearest" });
  });

  function cursorChanged() {
    ghost?.remove();
    ghost = undefined;
    if (tool === "wire" && view) return wiring.preview(projection, view, cursor());
    if (tool === "junction" && view && !view.edgeOn) {
      const problem = items.junctionProblem(cursor());
      const count = items.crossing(cursor()).length;
      ghost = drawJunction(projection, view, cursor(), "", problem ? "invalid" : "pending");
      hint.classList.toggle("error", !!problem);
      hint.textContent = problem || (count ? "Review wires at this point" : "Place junction") +
        " · Click or Enter · Esc cancels";
      return;
    }
    if (!pending || !view) return;
    const problem = items.problem(cursor(), pending);
    ghost = pending.type === "via" ?
      drawVia(projection, view, pending.via, shown, stack.active, problem ? "invalid" : "pending", cursor()) :
      drawComponent(projection, view, pending, cursor(), problem ? "invalid" : "pending");
    if (view.edgeOn) return;
    hint.classList.toggle("error", !!problem);
    hint.textContent = problem || "Place " + pending.name + " · Click or Enter · " +
      (pending.type === "via" ? "Esc to cancel" : "R to rotate · Esc to cancel");
  }

  function draw(svg: SVGSVGElement, projection: typeof view, visible: Layer[]) {
    view = projection;
    shown = visible;
    const wires = items.visibleWires(visible);
    const connected = new Set<string>();
    for (const wire of wires) {
      connected.add(terminal(wire.start).id);
      connected.add(terminal(wire.end).id);
      if (wire !== items.selectedWire) {
        drawWire(svg, view, wire, wire.start.part.layer === stack.active ? "" : "context", items.selected, preview);
      }
    }
    if (items.selectedWire) drawWire(svg, view, items.selectedWire, "selected");
    items.draw(svg, view, visible, preview);
    for (const pin of svg.querySelectorAll<SVGCircleElement>(".component circle, .via .landing")) {
      if (connected.has(pin.dataset.id!)) pin.classList.add("wired");
    }
    hint.classList.toggle("error", !!error);
    nets.paint(svg);
    heatmap.paint(svg);
    if (tool === "probe") {
      if (!view.edgeOn) hint.textContent = "L" + stack.active.id +
        " · Pin or wire for voltage · Device for current · Esc to exit";
      return probes.paint(svg);
    }
    if (tool === "wire" || tool === "junction") return cursorChanged();
    const name = items.selected?.name;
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
    else if (items.selectedWire) hint.textContent = items.selectedWire.name + " · " + wireLabel(items.selectedWire) + " · Delete to remove";
    else if (preview) hint.textContent = "Release to move " + name + " · Esc to cancel";
    else if (tool === "place") hint.textContent = "Pick a point for a direction marker · Enter to place · Esc to cancel";
    else if (tool === "move") hint.textContent = "Choose a destination for " + name + " · Enter to move · Esc to cancel";
    else if (items.selected?.type === "via") hint.textContent = name + " · M moves all contacts · E edits layers · Delete removes via";
    else if (items.selected?.type === "junction") hint.textContent = name + " · L to wire · M to move · T to trace net";
    else if (name) hint.textContent = name + " selected · Drag or M to move · R to rotate · " +
      (items.selected?.type !== "marker" ? "E to edit" : "Esc to clear");
  }

  function refresh() {
    const snapshot = items.snapshot();
    const context = { snapshot, nodes: extractNodes(snapshot), labels: items.endpointLabels() };
    nets.refresh(context, items.selectedWire);
    checks.refresh(context);
    netlist.refresh(context);
    const selected = items.selected;
    const active = items.active;
    list.replaceChildren(new Option(active.length ? "Select an object" : "No objects on layer", ""));
    for (const item of active) {
      const label = item.type === "marker" ? "Direction marker" :
        item.type === "via" ? item.via.label : item.type === "junction" ? "Junction" : componentLabel(item);
      list.add(new Option(item.name + " · " + label, item.name));
    }
    const wires = items.activeWires;
    for (const wire of wires) list.add(new Option(wire.name + " · " + wireLabel(wire), wire.name));
    list.value = selected?.name ?? items.selectedWire?.name ?? "";
    list.disabled = !active.length;
    const editButton = button("edit-component");
    editButton.hidden = !selected || selected.type === "marker" || selected.type === "junction";
    if (selected && selected.type !== "marker" && selected.type !== "junction") {
      editButton.querySelector("span")!.textContent = selected.type === "via" ?
        "Edit via" : "Edit " + partName(definitions[selected.type].name);
    }
    details.textContent = selected ? "X " + selected.x + "   Y " + selected.y + "   Z " +
      selected.layer.z + "   ·   " + selected.angle + "°" : "";
    const note = document.getElementById("object-note")!;
    if (items.selectedWire) {
      details.textContent = items.selectedWire.name + " · " + wireLabel(items.selectedWire);
      note.textContent = "Same-layer wire · Trace its net below.";
    } else if (selected?.type === "via") {
      const via = selected.via;
      details.textContent = via.name + " · X " + via.x + "   Y " + via.y;
      note.textContent = via.contacts.map(c => {
        const wires = items.attached(c).map(w => w.name);
        return "L" + c.layer.id + " · " + c.layer.name + " · " + (wires.join(", ") || "Unwired");
      }).join("\n");
    } else if (selected?.type === "junction") {
      details.textContent = selected.name + " · X " + selected.x + "   Y " + selected.y + "   Z " + selected.layer.z;
      note.textContent = items.attached(selected).map(w => w.name + " · " + wireLabel(w)).join("\n") || "Unwired junction";
    } else if (selected) {
      const attached = items.attached(selected);
      note.textContent = attached.length ? attached.map(w => w.name + " · " + wireLabel(w)).join("\n") :
        "model" in selected ? "Pins · " + selected.terminals.map(pin => pin.name).join("  ") :
        selected.type === "source" ? "V(+) − V(−) sets the DC voltage. Both pins are unconnected." :
        selected.type === "vcvs" || selected.type === "vccs" ? "Output + and − · Sense C+ and C−" :
        selected.type === "current" ? "Positive current flows from + to −." :
        selected.type === "ground" ? "Shared reference node 0 · No local wires." :
        selected.type === "cccs" || selected.type === "ccvs" ? "Output + and − are unconnected." :
        selected.type !== "marker" ? "Pins 1 and 2 are unconnected." : "Direction markers are non-electrical.";
      if ("model" in selected) {
        note.textContent = definitions[selected.type].parameters.map((rule, i) =>
          rule.name.toUpperCase() + " = " + selected.model[i] + (rule.unit === "1" ? "" : " " + rule.unit)
        ).join(" · ") + "\n" + note.textContent;
      }
      if (selected.type === "cccs" || selected.type === "ccvs") {
        const sense = items.voltageSources.find(v => v.id === selected.controlId);
        note.textContent = (sense ? "Control · I(" + sense.name + ")" : "Missing control · Edit to reconnect") +
          "\n" + note.textContent;
      }
    } else note.textContent = tool === "wire" ? "Pick two endpoints. Use empty points for bends." :
      tool === "junction" ? "Pick a wire or an empty grid point." : "Select an object to inspect it.";
    for (const control of viaButtons) {
      control.disabled = via.disabled();
      control.title = control.disabled ? "Add a second layer to place a via" : "Connect layers with a via (B)";
      control.setAttribute("aria-pressed", String(pending?.type === "via"));
    }
    const unavailable = wire.disabled();
    for (const control of wireButtons) {
      control.disabled = unavailable;
      control.title = control.disabled ? "Place at least two pins on this layer" : "Wire two pins (L)";
      control.setAttribute("aria-pressed", String(tool === "wire"));
    }
    document.getElementById("wire-count")!.textContent = unavailable ? "Place two pins to wire this layer." :
      wires.length + (wires.length === 1 ? " wire" : " wires") + " on active layer";
    button("place-junction").setAttribute("aria-pressed", String(tool === "junction"));
    surface.classList.toggle("wiring", tool === "wire");
    button("move-object").disabled = !selected;
    button("delete-object").disabled = !selected && !items.selectedWire;
    button("rotate-object").disabled = !wiring.started && cannotRotate();
    button("rotate-object").title = wiring.started ? "Flip next wire bend (R)" : "Rotate 90° (R)";
    button("select-object").setAttribute("aria-pressed", String(tool === "select"));
    button("place-marker").setAttribute("aria-pressed", String(tool === "place"));
    button("move-object").setAttribute("aria-pressed", String(tool === "move"));
    surface.classList.toggle("editing", tool !== "select");
  }

  function setTool(next: Tool, focus = true) {
    if (next !== "wire") wiring.reset();
    if (next !== "select") items.selectedWire = undefined;
    if (next !== "component") pending = undefined;
    candidate = preview = undefined;
    error = "";
    if (next === "probe" || tool === "probe") probes.activate(next === "probe", stack.active.id);
    tool = next;
    refresh();
    redraw();
    if (focus) surface.focus({ preventScroll: true });
  }

  function select(item?: WorkspaceItem, wire?: Wire) {
    items.selectedWire = wire;
    items.selected = item;
    if (item) moveCursor(position(item));
    setTool("select");
  }
  list.onchange = () => select(items.active.find(item => item.name === list.value),
    items.activeWires.find(w => w.name === list.value));

  function commit(point: GridPoint | null, moving?: WorkspaceItem) {
    if (tool === "junction") {
      if (!point || view.edgeOn) return;
      if (items.junctionProblem(point)) return redraw();
      const wires = items.crossing(point);
      const insert = (chosen: Wire[]) => {
        error = history.edit("insert junction", () => items.insertJunction(point, chosen));
        if (error) redraw();
        else select(items.selected);
      };
      if (wires.length) chooseJunctionWires(point, wires, insert);
      else insert([]);
      return;
    }
    const label = moving ? "move " + moving.name : "place " + (pending?.name ?? "marker");
    error = history.edit(label, () => items.put(point, moving, pending));
    if (error) redraw();
    else select(items.selected);
  }

  function cannotRotate() {
    const target = pending ?? items.selected;
    return !target || target.type === "via" || target.type === "junction";
  }

  function rotate(reverse = false) {
    if (tool === "wire") return wiring.flip();
    const item = pending ?? items.selected;
    if (!item || item.type === "via" || item.type === "junction") return;
    const angle = (item.angle + (reverse ? 270 : 90)) % 360;
    if (pending) {
      item.angle = angle;
      setTool("component");
      return;
    }
    error = items.problem(position(item), item, angle);
    if (error) return redraw();
    history.edit("rotate " + item.name, () => { item.angle = angle; });
    select(item);
  }

  function placeComponent(type: ComponentType, preset?: ModelCard) {
    openForm(type, values => {
      items.selected = undefined;
      pending = createComponent(values, stack.active, cursor());
      setTool("component");
      surface.scrollIntoView({ block: "nearest" });
    }, undefined, preset);
  }
  const editComponent = {
    label: "Edit component", key: "E", disabled: () => !items.selected || items.selected.type === "marker" || items.selected.type === "junction",
    run() {
      const item = items.selected;
      if (!item || item.type === "marker" || item.type === "junction") return;
      if (item.type === "via") {
        openVia(layers => {
          const problem = history.edit("edit " + item.name, () => items.editVia(item, layers));
          if (!problem) select(item);
          return problem;
        }, item);
        return;
      }
      openForm(item.type, values => {
        history.edit("edit " + item.name, () => Object.assign(item, values));
        select(item);
      }, item);
    },
  };
  button("edit-component").onclick = editComponent.run;

  function requestDelete() {
    const item = items.selected;
    if (!item && !items.selectedWire) return;
    setTool("select");
    const label = !item ? "wire" : item.type === "marker" || item.type === "via" || item.type === "junction" ?
      item.type : partName(definitions[item.type].name);
    const attached = item?.type === "via" ? items.viaWires(item.via).length : item ? items.attached(item).length : 0;
    const target = item ? item.name : items.selectedWire!.name + " (" + wireLabel(items.selectedWire!) + ")";
    const extra = attached ? " and " + attached + " attached wire" + (attached === 1 ? "" : "s") : "";
    document.getElementById("object-title")!.textContent = "Delete " + label + "?";
    document.getElementById("object-warning")!.textContent =
      "Delete " + target + extra + (item?.type === "via" ? " across " + item.via.label :
        " from “" + stack.active.name + "”") + "?";
    if (item?.type === "source") {
      const affected = items.controlsOf(new Set([item.id]));
      if (affected.length) document.getElementById("object-warning")!.textContent +=
        " This clears the control on " + affected.map(p => p.name).join(", ") + ".";
    }
    dialog.showModal();
  }
  button("confirm-object").onclick = () => {
    const target = items.selectedWire ?? items.selected;
    if (!target) return;
    history.edit("delete " + target.name, () => {
      if (items.selectedWire) items.removeWire(items.selectedWire);
      else items.remove();
    });
    setTool("select", false);
  };

  const junction = { label: "Junction", run() {
    items.selected = undefined;
    setTool(tool === "junction" ? "select" : "junction");
    surface.scrollIntoView({ block: "nearest" });
  } };
  button("place-junction").onclick = junction.run;

  const via = { label: "Via", disabled: () => stack.layers.length < 2, run() {
    if (via.disabled()) return;
    openVia(layers => {
      items.selected = undefined;
      pending = items.viaDraft(layers, cursor());
      setTool("component");
      surface.scrollIntoView({ block: "nearest" });
      return "";
    });
  } };
  for (const control of viaButtons) control.onclick = via.run;

  const wire = { label: "Wire", disabled: () => items.pins.length < 2, run() {
    if (wire.disabled()) return;
    items.selected = undefined;
    setTool(tool === "wire" ? "select" : "wire");
    surface.scrollIntoView({ block: "nearest" });
  } };
  for (const control of wireButtons) control.onclick = wire.run;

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
    { label: "Rotate 90°", key: "R", disabled: cannotRotate, run: () => rotate() },
    { label: "Delete", key: "Del", disabled: () => disabled() && !items.selectedWire, run: requestDelete },
    editComponent,
  ];
  button("place-marker").onclick = place.run;
  ["select-object", "move-object", "rotate-object", "delete-object"].forEach((id, i) => {
    button(id).onclick = edit[i].run;
  });

  function key(event: KeyboardEvent) {
    const k = event.key.toLowerCase();
    if (k === "escape" && (candidate || tool !== "select" || items.selected || items.selectedWire || error)) {
      if (!candidate && tool === "select" && !error) items.selected = undefined;
      items.selectedWire = undefined;
      setTool("select");
    } else if (candidate) return true;
    else if (k === "p" && !event.repeat) probes.command.run();
    else if (tool === "probe" && k === "enter") {
      const { x, y } = cursor();
      if (!event.repeat) probes.pick(view, view.project(x, y));
    } else if (k === "j" && !event.repeat) junction.run();
    else if (k === "b" && !event.repeat) via.run();
    else if (k === "l" && !event.repeat) wire.run();
    else if (tool === "wire") {
      if (k === "enter") {
        if (!event.repeat && !view.edgeOn) wiring.pick(cursor());
      } else if (k === "r") wiring.flip();
      else if (k === "backspace") wiring.back();
      else return false;
    } else if (k === "delete" && items.selectedWire) requestDelete();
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
    if (tool === "wire") return wiring.snap(view, x, y, event.pointerType === "touch") ?? view.inspect(x, y);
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
    items.selectedWire = undefined;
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
    if (tool === "wire") wiring.pick(point && cursor());
    else if (tool === "select" || tool === "probe") {
      const rect = surface.getBoundingClientRect();
      const pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      if (tool === "probe") return probes.pick(view, pointer, event.pointerType === "touch");
      const item = hit(event) ?? pickColumn(view, items.active.filter(i => i.type === "via"), shown, pointer);
      select(item, item ? undefined : hitWire(view, items.activeWires, pointer));
    } else commit(point, items.selected);
  }

  refresh();
  return {
    draw, edit, place, wire, via, junction, nets, placeComponent, key, begin, drag, cancelDrag, click, cursorChanged, pointAt,
    checks, netlist, models, history, items, probes, heatmap,
    locate(id: string) {
      const item = items.active.find(p => p.type !== "marker" && p.terminals.some(pin => pin.id === id));
      if (!item) return;
      select(item);
      nets.trace(id);
      surface.scrollIntoView({ block: "nearest" });
    },
    contents() {
      const active = items.active;
      const counts = ["marker", "resistor", "capacitor", "inductor", "source", "current", "vcvs", "vccs", "cccs", "ccvs", "diode", "npn", "pnp", "nmos", "pmos", "ground", "junction"].map(type => {
        const n = active.filter(item => item.type === type).length;
        const label = type === "ground" ? "ground reference" : type === "source" ? "voltage source" :
          type === "current" ? "current source" : ["vcvs", "ccvs", "vccs", "cccs", "npn", "pnp", "nmos", "pmos"].includes(type) ? type.toUpperCase() : type;
        return n ? n + " " + label + (n === 1 ? "" : "s") : "";
      });
      const n = items.activeWires.length;
      if (n) counts.push(n + (n === 1 ? " wire" : " wires"));
      const removed = items.voltageSources.filter(v => v.layer === stack.active);
      const affected = items.controlsOf(new Set(removed.map(v => v.id))).filter(p => p.layer !== stack.active);
      if (affected.length) counts.push("control links on " + affected.map(p => p.name).join(", "));
      const loss = items.layerLoss();
      if (loss.reduced) counts.push(loss.reduced + (loss.reduced === 1 ? " via contact" : " via contacts") + " on this layer");
      if (loss.removed.length) counts.push(loss.removed.map(c => c.name).join(", ") + " on all layers");
      if (loss.remote) counts.push(loss.remote + (loss.remote === 1 ? " attached wire" : " attached wires") + " on other layers");
      return counts.filter(Boolean).join(" and ");
    },
    layersChanged(restored = false) {
      items.syncLayers();
      setTool(tool === "probe" && !restored ? "probe" : "select", false);
      if (restored && items.selected) moveCursor(position(items.selected));
    },
  };
}
