// Standalone toolchain fixture. There is no application UI at this stage.
import { BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, WebGLRenderer } from "three";

const renderer = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setSize(128, 128);
document.body.appendChild(renderer.domElement);

const scene = new Scene();
const camera = new PerspectiveCamera(55, 1, 0.1, 10);
camera.position.z = 3;
const cube = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ color: 0x00ff00 }));
cube.rotation.set(0.3, 0.6, 0);
scene.add(cube);
renderer.render(scene, camera);
