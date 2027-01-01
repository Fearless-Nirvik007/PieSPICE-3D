import type { LayerStack } from "./layers";
import type { WorkspaceObjects } from "./objects";

type Change = { undo(): void; redo(): void };
type Entry = Change & { label: string };

// Keep the original object references so wires, contacts and layers still
// refer to each other after restoration. Retain only changed fields and lists.
export class ChangeSet {
  private comparisons: (() => Change | undefined)[] = [];

  field<T, K extends keyof T>(target: T, key: K) {
    const before = target[key];
    this.comparisons.push(() => {
      const after = target[key];
      if (before === after) return;
      return {
        undo() { target[key] = before; },
        redo() { target[key] = after; },
      };
    });
  }

  list<T>(read: () => T[], write: (items: T[]) => void) {
    const before = read().slice();
    this.comparisons.push(() => {
      const current = read();
      if (current.length === before.length && before.every((item, i) => item === current[i])) return;
      const after = current.slice();
      return {
        undo() { write(before.slice()); },
        redo() { write(after.slice()); },
      };
    });
  }

  finish() {
    return this.comparisons.map(compare => compare()).filter(change => change !== undefined);
  }
}

export class EditHistory {
  private past: Entry[] = [];
  private future: Entry[] = [];
  onChange = () => {};

  constructor(private stack: LayerStack, private items: WorkspaceObjects) {}

  clear() {
    this.past = [];
    this.future = [];
    this.onChange();
  }

  get undoLabel() { return this.past.at(-1)?.label; }
  get redoLabel() { return this.future.at(-1)?.label; }

  private context() {
    const { stack, items } = this;
    const layer = stack.active;
    const { selected, selectedWire } = items;
    return () => {
      stack.select(layer);
      items.selected = selected;
      items.selectedWire = selectedWire;
    };
  }

  // The callback covers one synchronous commit, including any dependent
  // removals. Previews, cancelled dialogs and navigation never enter history.
  edit<T>(label: string, apply: () => T): T {
    const before = this.context();
    const changes = new ChangeSet();
    this.stack.track(changes);
    this.items.track(changes);
    const layer = this.stack.active;
    const result = apply();
    if (layer !== this.stack.active) this.items.syncLayers();
    const edits = changes.finish();
    if (!edits.length) return result;
    const after = this.context();
    this.past.push({
      label,
      undo() { for (const edit of edits) edit.undo(); before(); },
      redo() { for (const edit of edits) edit.redo(); after(); },
    });
    if (this.past.length > 100) this.past.shift();
    this.future = [];
    this.onChange();
    return result;
  }

  undo() {
    const entry = this.past.pop();
    if (!entry) return;
    entry.undo();
    this.future.push(entry);
    this.onChange();
    return entry.label;
  }

  redo() {
    const entry = this.future.pop();
    if (!entry) return;
    entry.redo();
    this.past.push(entry);
    this.onChange();
    return entry.label;
  }
}
