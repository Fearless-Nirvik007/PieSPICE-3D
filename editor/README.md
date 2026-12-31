# Editor

Run `npm run dev` from the repository root to preview changes on loopback. Run `npm run build` to package the [offline workspace](../docs/workspace.md). The build inlines the stylesheet and a single JavaScript bundle. Keep assets local and check the resulting file offline.

The HTML defines the workspace regions. TypeScript controls menus, panel visibility, tabs and help. `coordinates.ts` handles projection and inverse lookup with Three.js. `grid.ts` draws the reference geometry as SVG and handles pointer, touch and keyboard input. The grid redraws on resize and updates only the marker and guides during inspection. Screen coordinates must never determine electrical contact.
