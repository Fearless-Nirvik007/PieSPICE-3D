import type { Layer } from "./layers";
import type { GridPoint } from "./coordinates";

// One position for the whole column. Each landing is a separate wire endpoint.
export class Via {
  contacts: ViaContact[];
  x: number;
  y: number;

  constructor(readonly name: string, layers: readonly Layer[], point: GridPoint,
    readonly id: string = crypto.randomUUID(), contacts?: readonly string[]) {
    this.x = point.x;
    this.y = point.y;
    this.contacts = layers.map((layer, i) => new ViaContact(this, layer, contacts?.[i]));
  }

  get label() {
    return this.contacts.map(c => "L" + c.layer.id).join(" ↕ ");
  }

  record() {
    return { id: this.id, junction_ids: this.contacts.map(c => c.id) };
  }
}

export class ViaContact {
  readonly type = "via";
  readonly angle = 0;
  readonly terminals;

  constructor(readonly via: Via, readonly layer: Layer, readonly id: string = crypto.randomUUID()) {
    this.terminals = [{ id: this.id, name: "L" + layer.id }] as const;
  }

  get x() { return this.via.x; }
  get y() { return this.via.y; }
  get name() { return this.via.name; }

  record() {
    return { id: this.id, layer_id: this.layer.uuid, x: this.x, y: this.y };
  }
}
