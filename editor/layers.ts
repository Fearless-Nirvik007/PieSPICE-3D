import type { ChangeSet } from "./history";

// Schematic positions only. No conductor or device is implied by a plane.
export type Layer = { readonly id: number; readonly uuid: string; readonly z: number; name: string; hidden: boolean };
const spacing = 5;
const key = (name: string) => name.trim().normalize("NFC").toLowerCase();

export class LayerStack {
  private nextId = 2;
  private rows: Layer[] = [{ id: 1, uuid: crypto.randomUUID(), name: "Layer 1", z: 0, hidden: false }];
  private current = this.rows[0];
  private solo = false;

  get sequence() { return this.nextId; }

  replace(rows: Layer[], active: Layer, isolated: boolean, nextId: number) {
    this.rows = rows;
    this.current = active;
    this.solo = isolated;
    this.nextId = nextId;
  }

  get layers(): readonly Layer[] { return this.rows; }
  get active() { return this.current; }
  get isolated() { return this.solo; }
  get visible() {
    return this.solo ? [this.current] : this.rows.filter(layer => !layer.hidden);
  }

  track(changes: ChangeSet) {
    changes.list(() => this.rows, rows => {
      this.rows = rows;
      if (rows.length === 1) this.solo = false;
    });
    for (const layer of this.rows) changes.field(layer, "name");
  }

  add() {
    const id = this.nextId++;
    const z = this.rows[this.rows.length - 1].z + spacing;
    let name = "Layer " + id;
    let suffix = 2;
    while (this.rows.some(layer => key(layer.name) === key(name))) name = "Layer " + id + " (" + suffix++ + ")";
    this.current = { id, uuid: crypto.randomUUID(), z, name, hidden: false };
    this.rows.push(this.current);
    this.solo = false;
  }

  rename(name: string) {
    const cleaned = name.trim().normalize("NFC");
    if (!cleaned || cleaned.length > 48) return "Enter a layer name of 1–48 characters.";
    if (/[\p{C}\p{Z}]/u.test(cleaned.replaceAll(" ", ""))) return "Use printable characters in the layer name.";
    if (this.rows.some(layer => layer !== this.current && key(layer.name) === key(cleaned))) {
      return "Another layer already has this name.";
    }
    this.current.name = cleaned;
    return "";
  }

  select(layer: Layer) {
    if (!this.rows.includes(layer)) return;
    this.current = layer;
    if (!this.solo) layer.hidden = false;
  }

  // Prefer the closest visible plane below or above. Ties favor the lower one.
  private recover() {
    if (this.rows.includes(this.current) && !this.current.hidden) return;
    const distance = (row: Layer) => Math.abs(row.z - this.current.z);
    const visible = this.rows.filter(row => !row.hidden);
    this.current = (visible.length ? visible : this.rows)
      .reduce((a, b) => distance(a) <= distance(b) ? a : b);
    this.current.hidden = false;
  }

  toggleVisibility(layer: Layer) {
    if (this.solo || !this.rows.includes(layer)) return;
    if (!layer.hidden && this.visible.length === 1) return;
    layer.hidden = !layer.hidden;
    this.recover();
  }

  toggleIsolation() {
    if (this.rows.length < 2) return;
    this.solo = !this.solo;
    if (!this.solo) this.recover();
  }

  showAll() {
    this.solo = false;
    for (const layer of this.rows) layer.hidden = false;
  }

  removeActive() {
    if (this.rows.length === 1) return;
    this.rows = this.rows.filter(row => row !== this.current);
    this.solo = false;
    this.recover();
  }
}
