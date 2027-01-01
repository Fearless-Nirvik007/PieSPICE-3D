import type { GridPoint, gridProjection } from "./coordinates";
import type { EditHistory } from "./history";
import type { WorkspaceObjects } from "./objects";
import { pinLabel, routePoints, type Pin, type Route, type Wire } from "./wires";
import { drawRoute, pinsAt, snapPin } from "./wire-view";

export function wireEditor(items: WorkspaceObjects, history: EditHistory,
  refresh: () => void, finish: (wire: Wire) => void) {
  const dialog = document.querySelector<HTMLDialogElement>("#pin-dialog")!;
  const options = document.getElementById("pin-options")!;
  const hint = document.getElementById("grid-help")!;
  let route: Route | undefined;
  let ghost: SVGGElement | undefined;
  let issue: { point: GridPoint; message: string } | undefined;

  function choose(pin: Pin, point: GridPoint) {
    if (!route) {
      route = { start: pin, bends: [], xFirst: pin.part.angle % 180 === 0 };
    } else {
      const draft = route;
      const result = history.edit("draw wire", () => {
        const wire = items.connect(draft, pin);
        if (typeof wire !== "string") items.selectedWire = wire;
        return wire;
      });
      if (typeof result !== "string") return finish(result);
      issue = { point, message: result };
    }
    refresh();
  }

  function pick(point: GridPoint | null) {
    if (!point) return;
    issue = undefined;
    const pins = pinsAt(items.pins, point);
    if (pins.length === 1) return choose(pins[0], point);
    if (pins.length > 1) {
      options.replaceChildren();
      for (const pin of pins) {
        const button = document.createElement("button");
        button.textContent = pinLabel(pin);
        button.onclick = () => {
          dialog.close();
          choose(pin, point);
        };
        options.append(button);
      }
      dialog.showModal();
      return;
    }
    if (!route) issue = { point, message: "Choose a component pin, junction or via contact on the active layer." };
    else route.bends.push({ point, xFirst: route.xFirst });
    refresh();
  }

  return {
    pick,
    get started() { return !!route; },
    reset() { route = undefined; issue = undefined; },
    flip() {
      if (route) route.xFirst = !route.xFirst;
      issue = undefined;
      refresh();
    },
    back() {
      if (!route?.bends.pop()) route = undefined;
      issue = undefined;
      refresh();
    },
    snap(view: ReturnType<typeof gridProjection>, x: number, y: number, touch: boolean) {
      return snapPin(view, items.pins, x, y, touch ? 13 : 8);
    },
    preview(svg: SVGSVGElement, view: ReturnType<typeof gridProjection>, point: GridPoint) {
      ghost?.remove();
      if (view.edgeOn) return;
      const pins = pinsAt(items.pins, point);
      ghost = drawRoute(svg, view, route ? routePoints(route, point) : [point], !!pins.length);
      const target = pins.length > 1 ? "Choose overlapping pin" : pins.length ? pinLabel(pins[0]) : "";
      if (issue?.point !== point) issue = undefined;
      hint.classList.toggle("error", !!issue);
      hint.textContent = issue?.message || (route ?
        pinLabel(route.start) + " → " + (target || "pin or bend") + " · R flips bend · Esc cancels" :
        "Wire · " + (target || "Choose a starting pin") + " · Click or Enter · Esc cancels");
    },
  };
}
