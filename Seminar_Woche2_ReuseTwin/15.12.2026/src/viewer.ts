// 3D view: renders the backend GLB and applies what the view state says (membership, colours, selection, and in
// the sorted arrangement the per-element matrices). It never decides membership, colours or placement itself —
// callers pass what the backend computed.
// Several models can live in the same scene at once: each is loaded once into its own group (its own coordinates,
// its own view state) and is switched on and off by visibility, never by loading it again.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

export type DisplayMode = "isolate" | "ghost" | "all";

/** A box in world space, as three numbers for the minimum and three for the maximum. */
export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

/** An element in its own coordinate system: its box there and the direction of its three axes. */
export interface ElementFrame {
  /** The lower corner of the geometry in the element's own coordinates. */
  min: [number, number, number];
  /** The upper corner of the geometry in the element's own coordinates. */
  max: [number, number, number];
  /** Where the middle of the geometry stands in the scene. */
  centre: [number, number, number];
  /** Where the element's local axes point in the scene. */
  axes: {
    x: [number, number, number];
    y: [number, number, number];
    z: [number, number, number];
  };
}

/** An element in its own coordinate system: its box there and the direction of its three axes. */
export interface ElementFrame {
  /** The lower corner of the geometry in the element's own coordinates. */
  min: [number, number, number];
  /** The upper corner of the geometry in the element's own coordinates. */
  max: [number, number, number];
  /** Where the element's local axes point in the scene. */
  axes: {
    x: [number, number, number];
    y: [number, number, number];
    z: [number, number, number];
  };
}

export interface Label {
  el: HTMLElement; // positioned by the viewer; created and owned by the caller
  at: [number, number, number]; // scene (glTF) point at the label's bottom-left corner
}

function convexHull(points: [number, number][]): [number, number][] {
  if (points.length <= 3) return points;
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const point of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const point = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

export interface PlanEdgeMeasurement {
  angleDeg: number;
  length: number;
}

export function measurePlanEdge(meshes: Iterable<THREE.Mesh>): PlanEdgeMeasurement | null {
  const points: [number, number][] = [];
  const seen = new Set<string>();
  const vertex = new THREE.Vector3();
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const position = mesh.geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const key = `${Math.round(vertex.x * 100000)},${Math.round(vertex.z * 100000)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      points.push([vertex.x, vertex.z]);
    }
  }
  if (points.length < 2) return null;
  const hull = convexHull(points);
  let longest: PlanEdgeMeasurement | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    if (length <= 1e-5 || (longest && length <= longest.length)) continue;
    longest = { angleDeg: THREE.MathUtils.radToDeg(Math.atan2(dz, dx)), length };
  }
  return longest;
}

export function measureEdgeInPlane(
  meshes: Iterable<THREE.Mesh>,
  normal: THREE.Vector3,
  referenceAxis: THREE.Vector3,
): PlanEdgeMeasurement | null {
  const tangent = referenceAxis.clone().projectOnPlane(normal);
  if (tangent.lengthSq() < 1e-8) return null;
  tangent.normalize();
  const bitangent = tangent.clone().cross(normal).normalize();
  const points: [number, number][] = [];
  const seen = new Set<string>();
  const vertex = new THREE.Vector3();
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const position = mesh.geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const x = vertex.dot(tangent);
      const y = vertex.dot(bitangent);
      const key = `${Math.round(x * 100000)},${Math.round(y * 100000)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      points.push([x, y]);
    }
  }
  if (points.length < 2) return null;
  const hull = convexHull(points);
  let longest: PlanEdgeMeasurement | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (length <= 1e-5 || (longest && length <= longest.length)) continue;
    longest = { angleDeg: THREE.MathUtils.radToDeg(Math.atan2(dy, dx)), length };
  }
  return longest;
}

export interface PickEvent {
  key: string | null;
  double: boolean;
  /** The model the picked element belongs to (null: the click hit nothing). */
  model: string | null;
  /** True when the click carried Ctrl or Cmd: the selection is added to instead of replaced. */
  additive: boolean;
}

/** One model in the 3D view. */
export interface ModelInfo {
  label: string;
  /** Element keys drawn in 3D for this model. */
  keys: string[];
  visible: boolean;
}

/** A model in the scene: its own group (its own coordinates), its elements and its own view state. */
interface ModelState {
  label: string;
  group: THREE.Group;
  elements: Map<string, Element3D>;
  visible: boolean;
  members: Set<string>;
  translucent: Set<string>;
  mode: DisplayMode;
  colorOf: (key: string) => THREE.Color | null;
  /** The centre of the model as it was loaded — the frame the core wrote it in. */
  centre: THREE.Vector3;
}

interface Element3D {
  meshes: THREE.Mesh[];
  source: THREE.Material[]; // source style per mesh (IFC surface style or IfcOpenShell default)
}

const GHOST_OPACITY = 0.07;
const STILL = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const FLY_MS = 480; // camera moves to a framed set (eased); instant with "reduce motion"
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

interface Flight {
  from: [THREE.Vector3, THREE.Vector3]; // camera position, target
  to: [THREE.Vector3, THREE.Vector3];
  clip: [number, number]; // near, far at the end of the move
  t0: number;
}
const SELECT = new THREE.Color("#c8643b"); // Akzentfarbe (Terrakotta)
const HOVER = new THREE.Color("#e7a582");

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.05, 5000);
  readonly controls: OrbitControls;
  private states = new Map<string, ModelState>(); // every loaded model, by label
  private active: string | null = null; // the model the panels talk about
  private pickables: THREE.Mesh[] = [];
  private materials = new Map<string, THREE.Material>();
  private raycaster = new THREE.Raycaster();
  private dirty = true;
  private stale = true; // membership / colours / highlight changed: materials are set once, before the next frame
  private flight: Flight | null = null;
  private pickHandlers: ((e: PickEvent) => void)[] = [];
  private hoverHandlers: ((key: string | null, model: string | null) => void)[] = [];
  // The selection and the hover belong to a model, because two models can share an element key. The
  // selection is a map so that a selection can span several models at once.
  private selection = new Map<string, Set<string>>();
  private hover = new Set<string>();
  private hoverModel: string | null = null;
  private lastColors: ((key: string) => THREE.Color | null) | null = null;
  private lastFrameMs = 0;
  private labels: { el: HTMLElement; at: THREE.Vector3; w: number; h: number }[] = [];
  /** Die Rahmen der Elemente in ihrem eigenen Koordinatensystem (Cache: die Ausgangslage aendert sich nicht). */
  private frames: Map<string, Map<string, ElementFrame>> | null = null;
  private clippingPlane: THREE.Plane | null = null;
  /** Die Kanten je Geometrie fuer den 2D-Katalog (werden einmal berechnet). */
  private readonly edgeCache = new WeakMap<THREE.BufferGeometry, THREE.EdgesGeometry>();
  /** Die Kugel um alles, was gezeichnet wird (fuer die Sichtweite); null = neu berechnen. */
  private sceneSphere: THREE.Sphere | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    // transparent: the page's dot grid shows behind the model
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(0.6, 1, 0.4);
    this.scene.add(sun);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !STILL; // a little inertia after a drag
    this.controls.dampingFactor = 0.14;
    // Zoomen zum Mauszeiger: der Drehpunkt wandert mit dorthin, wo man hineinzoomt, statt weit weg zu bleiben.
    this.controls.zoomToCursor = true;
    this.controls.addEventListener("change", () => this.invalidate());
    this.controls.addEventListener("start", () => (this.flight = null)); // a drag takes over from a camera move
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.bindPointer();
    this.loop();
  }

  /** Load a GLB written by reuse-twin as the model `label`; returns the element keys it contains (node extras.key).
   *  The model is added to the scene unchanged, so it keeps the coordinates the core computed for it — models of the
   *  same building therefore stay where they belong. */
  async load(url: string, label: string): Promise<string[]> {
    const gltf = await new GLTFLoader().loadAsync(url);
    const elements = new Map<string, Element3D>();
    for (const node of gltf.scene.children) {
      const key = node.userData.key as string | undefined;
      if (!key) continue;
      const meshes: THREE.Mesh[] = [];
      node.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
      });
      const source = meshes.map((m) => this.sourceMaterial(m.material as THREE.MeshStandardMaterial));
      for (const m of meshes) {
        m.userData.key = key;
        m.userData.model = label;
        m.matrixAutoUpdate = false;
        m.userData.home = m.matrix.clone(); // in-place matrix from the GLB
      }
      elements.set(key, { meshes, source });
    }
    gltf.scene.updateMatrixWorld(true);
    const group = new THREE.Group();
    group.name = label;
    group.add(gltf.scene);
    this.scene.add(group);
    this.scene.updateMatrixWorld(true);
    // The centre of the model as the core wrote it: the frame its coordinates are in.
    const box = new THREE.Box3();
    for (const el of elements.values()) for (const mesh of el.meshes) box.expandByObject(mesh);
    const centre = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
    this.frames = null; // ein neues Modell aendert die Rahmen
    this.sceneSphere = null;
    this.states.set(label, {
      label, group, elements, visible: true, centre,
      members: new Set(elements.keys()), translucent: new Set(), mode: "all", colorOf: () => null,
    });
    if (!this.active) this.active = label;
    this.apply();
    return [...elements.keys()];
  }

  /** The centre of a model as it was loaded, before any placement offset. */
  loadedCentre(label: string): THREE.Vector3 | null {
    return this.states.get(label)?.centre ?? null;
  }

  /** Places a model in the scene (metres): the geometry is not touched, only the group moves.
   *  Used to bring models that share a world coordinate system onto each other. */
  setModelOffset(label: string, offset: [number, number, number]): void {
    const st = this.states.get(label);
    if (!st) return;
    st.group.position.set(offset[0], offset[1], offset[2]);
    this.scene.updateMatrixWorld(true);
    this.invalidate();
  }

  has(key: string): boolean {
    return this.ownerOf(key) !== null;
  }

  /** The models in the view. */
  models(): ModelInfo[] {
    return [...this.states.values()].map((s) => ({
      label: s.label, keys: [...s.elements.keys()], visible: s.visible,
    }));
  }

  /** Original element meshes and their loaded-model transforms, independent of temporary arrangements. */
  elementMeshes(model: string, key: string): { geometry: THREE.BufferGeometry; transform: THREE.Matrix4 }[] {
    const element = this.states.get(model)?.elements.get(key);
    if (!element) return [];
    this.scene.updateMatrixWorld(true);
    return element.meshes.map((mesh) => {
      const parent = mesh.parent?.matrixWorld ?? new THREE.Matrix4();
      const home = mesh.userData.home as THREE.Matrix4;
      return { geometry: mesh.geometry, transform: new THREE.Matrix4().multiplyMatrices(parent, home) };
    });
  }

  /** The model the panels talk about (its elements are picked, coloured and framed). */
  activeModel(): string | null {
    return this.active;
  }

  setActiveModel(label: string): void {
    if (!this.states.has(label)) return;
    this.active = label;
    const st = this.states.get(label)!;
    if (this.lastColors) st.colorOf = this.lastColors; // the colours follow the active model
    this.apply();
  }

  /** Shows or hides a model. The geometry stays loaded; only its visibility changes. */
  setModelVisible(label: string, visible: boolean): void {
    const st = this.states.get(label);
    if (!st || st.visible === visible) return;
    st.visible = visible;
    this.sceneSphere = null;
    st.group.visible = visible;
    this.apply();
  }

  isModelVisible(label: string): boolean {
    return this.states.get(label)?.visible ?? false;
  }

  /** The model an element key belongs to: the given one, else the active one, else whoever has the key. */
  private ownerOf(key: string, preferred?: string): string | null {
    if (preferred && this.states.get(preferred)?.elements.has(key)) return preferred;
    if (this.active && this.states.get(this.active)?.elements.has(key)) return this.active;
    for (const s of this.states.values()) if (s.elements.has(key)) return s.label;
    return null;
  }

  /** The model a view-state call applies to: the given one, else the active one. */
  private state(model?: string): ModelState | null {
    const label = model ?? this.active;
    return label ? this.states.get(label) ?? null : null;
  }

  /** Members of the current set and how non-members are shown (of the active model, or of `model`). */
  setDisplay(members: Iterable<string>, mode: DisplayMode, model?: string): void {
    const st = this.state(model);
    if (!st) return;
    st.members = new Set(members);
    st.mode = mode;
    this.apply();
  }

  /** Sorted arrangement: per element a matrix (GLB → layout, column-major) from the backend; null = in place. */
  /**
   * The arrangement of the 3D view: per model, per element a matrix in world space (column-major).
   * null = the elements stand where the file puts them.
   *
   * The matrices are only for the picture. The home matrix of every element - the one the GLB was
   * loaded with - stays untouched, so putting the arrangement back to null restores the original
   * IFC positions exactly, to the last bit.
   */
  setArrangement(arrangements: Map<string, Map<string, number[]>> | null): void {
    this.scene.updateMatrixWorld(true);
    const t = new THREE.Matrix4();
    for (const st of this.states.values()) {
      const perModel = arrangements?.get(st.label);
      for (const [key, el] of st.elements) {
        const m = perModel?.get(key);
        for (const mesh of el.meshes) {
          const home = mesh.userData.home as THREE.Matrix4;
          if (!m) mesh.matrix.copy(home);
          else {
            // world = T * (parent * home)  ->  local = parent^-1 * T * parent * home
            const parent = mesh.parent ? mesh.parent.matrixWorld : new THREE.Matrix4();
            t.fromArray(m);
            mesh.matrix.copy(parent).invert().multiply(t).multiply(parent).multiply(home);
          }
        }
      }
    }
    this.scene.updateMatrixWorld(true);
    this.sceneSphere = null;
    this.invalidate();
  }

  /**
   * The world box of every element: model -> element key -> box. The boxes are in the scene, so they
   * include the offset that brings two models of one building onto each other. The explosion uses
   * them to find the groups and the distances between them; the IFC coordinates themselves are not
   * touched by it.
   */
  elementBounds(): Map<string, Map<string, Bounds>> {
    this.scene.updateMatrixWorld(true);
    const out = new Map<string, Map<string, Bounds>>();
    for (const st of this.states.values()) {
      const perModel = new Map<string, Bounds>();
      for (const [key, el] of st.elements) {
        const box = new THREE.Box3();
        for (const mesh of el.meshes) box.expandByObject(mesh);
        if (box.isEmpty()) continue;
        perModel.set(key, {
          min: [box.min.x, box.min.y, box.min.z],
          max: [box.max.x, box.max.y, box.max.z],
        });
      }
      out.set(st.label, perModel);
    }
    return out;
  }

  elementPlanEdges(keysByModel?: Map<string, ReadonlySet<string>>): Map<string, Map<string, PlanEdgeMeasurement>> {
    this.scene.updateMatrixWorld(true);
    const out = new Map<string, Map<string, PlanEdgeMeasurement>>();
    for (const st of this.states.values()) {
      const perModel = new Map<string, PlanEdgeMeasurement>();
      for (const [key, element] of st.elements) {
        if (keysByModel && !keysByModel.get(st.label)?.has(key)) continue;
        const measurement = measurePlanEdge(element.meshes);
        if (measurement) perModel.set(key, measurement);
      }
      out.set(st.label, perModel);
    }
    return out;
  }

  /** Clone selected IFC meshes into a new group relative to a world-space origin.
   *  Geometry is shared read-only; materials are copied so later view changes do not affect the clone. */
  cloneElements(
    references: readonly { model: string; key: string }[],
    origin: THREE.Vector3,
  ): THREE.Group {
    this.scene.updateMatrixWorld(true);
    const group = new THREE.Group();
    const originMatrix = new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z);
    const materials = new Map<THREE.Material, THREE.Material>();
    const seen = new Set<string>();
    let meshCount = 0;
    for (const reference of references) {
      const identity = `${reference.model}\0${reference.key}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      const state = this.states.get(reference.model);
      const element = state?.elements.get(reference.key);
      if (!state || !element) continue;
      const colour = state.colorOf(reference.key);
      for (let i = 0; i < element.meshes.length; i++) {
        const mesh = element.meshes[i];
        const clone = mesh.clone(false);
        clone.visible = true;
        clone.renderOrder = 0;
        clone.matrixAutoUpdate = false;
        clone.matrix.copy(originMatrix).multiply(mesh.matrixWorld);
        clone.matrixWorldNeedsUpdate = true;
        const cloneMaterial = (material: THREE.Material): THREE.Material => {
          let copy = materials.get(material);
          if (!copy) {
            copy = material.clone();
            copy.transparent = false;
            copy.opacity = 1;
            copy.depthWrite = true;
            copy.needsUpdate = true;
            materials.set(material, copy);
          }
          return copy;
        };
        const material = colour ? this.solid(colour) : element.source[i];
        clone.material = Array.isArray(mesh.material)
          ? mesh.material.map(() => cloneMaterial(material))
          : cloneMaterial(material);
        clone.userData.reuseTwinOwnedMaterials = true;
        group.add(clone);
        meshCount++;
      }
    }
    if (!meshCount) throw new Error("Für das Bauteil ist keine kopierbare 3D-Geometrie vorhanden.");
    return group;
  }

  /**
   * Wie viele Bauteile je Modell gerade zu sehen sind (nach der Sichtbarkeitseinstellung). */
  visibleCount(): { model: string; shown: number; total: number }[] {
    return [...this.states.values()].map((st) => ({
      model: st.label,
      total: st.elements.size,
      shown: st.mode === "isolate" ? [...st.members].filter((k) => st.elements.has(k)).length : st.elements.size,
    }));
  }

  /**
   * Die Box und die Achsrichtung jedes Elements in seinem eigenen Koordinatensystem: die Box aus
   * der Geometrie (nicht aus der Welt-Bounding-Box, die bei gedrehten Elementen zu gross waere) und
   * die Richtung, in die seine drei lokalen Achsen im Szenenraum zeigen. Der Katalog braucht beides,
   * um die Bauteile einheitlich auszurichten. Die Ausgangslage wird genommen - der Katalog darf sie
   * nicht veraendern.
   */
  elementFrames(keysByModel?: Map<string, ReadonlySet<string>>): Map<string, Map<string, ElementFrame>> {
    // Die Ausgangslage aendert sich nicht: das vollstaendige Ergebnis wird einmal berechnet und dann gehalten.
    if (!keysByModel && this.frames) return this.frames;
    this.scene.updateMatrixWorld(true);
    const out = new Map<string, Map<string, ElementFrame>>();
    const inv = new THREE.Matrix4();
    const full = new THREE.Matrix4();
    const v = new THREE.Vector3();
    for (const st of this.states.values()) {
      const perModel = new Map<string, ElementFrame>();
      for (const [key, el] of st.elements) {
        if (keysByModel && !keysByModel.get(st.label)?.has(key)) continue;
        const min = new THREE.Vector3(Infinity, Infinity, Infinity);
        const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
        const axes = { x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() };
        let any = false;
        for (const mesh of el.meshes) {
          const home = mesh.userData.home as THREE.Matrix4;
          const parent = mesh.parent ? mesh.parent.matrixWorld : new THREE.Matrix4();
          // Die Weltmatrix der Ausgangslage: die Achsen des Elements im Szenenraum.
          full.multiplyMatrices(parent, home);
          const e = full.elements;
          axes.x.set(e[0], e[1], e[2]).normalize();
          axes.y.set(e[4], e[5], e[6]).normalize();
          axes.z.set(e[8], e[9], e[10]).normalize();
          // Die Box der Geometrie im Koordinatensystem des Elements.
          const geo = mesh.geometry;
          if (!geo.boundingBox) geo.computeBoundingBox();
          const bb = geo.boundingBox;
          if (!bb) continue;
          inv.copy(home).invert();
          for (let i = 0; i < 8; i++) {
            v.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z);
            v.applyMatrix4(inv);
            min.min(v);
            max.max(v);
          }
          any = true;
        }
        if (!any) continue;
        // Die Mitte der Geometrie in der Szene: der Mittelpunkt der Box im eigenen System,
        // mit der Ausgangsmatrix in die Szene gerechnet.
        v.set((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
        v.applyMatrix4(full);
        perModel.set(key, {
          min: [min.x, min.y, min.z],
          max: [max.x, max.y, max.z],
          centre: [v.x, v.y, v.z],
          axes: { x: [axes.x.x, axes.x.y, axes.x.z], y: [axes.y.x, axes.y.y, axes.y.z], z: [axes.z.x, axes.z.y, axes.z.z] },
        });
      }
    if (!keysByModel) this.frames = out;
      out.set(st.label, perModel);
    }
    return out;
  }

  /** Render selected elements translucently without changing the model or the other elements. */
  setTransparent(keys: Iterable<string>, enabled: boolean, model?: string): void {
    const st = this.state(model);
    if (!st) return;
    st.translucent = enabled ? new Set(keys) : new Set();
    this.apply();
  }

  /** Apply a view-local clipping plane; null restores the full geometry. */
  setClippingPlane(plane: THREE.Plane | null): void {
    this.clippingPlane = plane?.clone() ?? null;
    this.renderer.localClippingEnabled = this.clippingPlane !== null;
    for (const material of this.materials.values()) {
      material.clippingPlanes = this.clippingPlane ? [this.clippingPlane] : null;
      material.needsUpdate = true;
    }
    this.invalidate();
  }

  /**
   * Eine echte orthografische 2D-Zeichnung eines Elements aus seiner Ausgangsgeometrie: die Kanten der
   * Dreiecksnetze (nur Kanten mit einem Knick, keine Dreiecksdiagonalen) und der Umriss. `rotation` ist die
   * Katalogdrehung (3x3, spaltenweise), `view` die Blickrichtung im Katalog: "front" = Ansicht von vorn
   * (x nach rechts, y nach oben), "top" = Draufsicht (x nach rechts, z nach unten). Laengen in Metern.
   */
  elementDrawing(model: string, key: string, rotation: number[], view: "front" | "top"):
    { edges: number[]; outline: [number, number][]; min: [number, number]; max: [number, number] } | null {
    const st = this.states.get(model);
    const el = st?.elements.get(key);
    if (!st || !el) return null;
    const rot = new THREE.Matrix4().setFromMatrix3(new THREE.Matrix3().fromArray(rotation));
    const full = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const project = (p: THREE.Vector3): [number, number] => view === "front" ? [p.x, -p.y] : [p.x, p.z];
    const edges: number[] = [];
    const points = new Map<string, [number, number]>();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const mesh of el.meshes) {
      const geometry = mesh.geometry;
      if (!geometry.getAttribute("position")) continue;
      const home = mesh.userData.home as THREE.Matrix4;
      const parent = mesh.parent ? mesh.parent.matrixWorld : new THREE.Matrix4();
      full.copy(rot).multiply(parent).multiply(home);
      let edgeGeometry = this.edgeCache.get(geometry);
      if (!edgeGeometry) {
        edgeGeometry = new THREE.EdgesGeometry(geometry, 20);
        this.edgeCache.set(geometry, edgeGeometry);
      }
      const ep = edgeGeometry.getAttribute("position");
      for (let i = 0; i < ep.count; i++) {
        v.set(ep.getX(i), ep.getY(i), ep.getZ(i)).applyMatrix4(full);
        const [x, y] = project(v);
        edges.push(x, y);
      }
      const pos = geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(full);
        const pt = project(v);
        minX = Math.min(minX, pt[0]); maxX = Math.max(maxX, pt[0]);
        minY = Math.min(minY, pt[1]); maxY = Math.max(maxY, pt[1]);
        points.set(`${pt[0].toFixed(4)},${pt[1].toFixed(4)}`, pt);
      }
    }
    if (!points.size) return null;
    return { edges, outline: convexHull([...points.values()]), min: [minX, minY], max: [maxX, maxY] };
  }

  /** HTML labels pinned to scene points; overlapping ones are hidden (earlier labels win). */
  setLabels(labels: Label[]): void {
    for (const l of this.labels) l.el.remove();
    const box = this.canvas.parentElement!;
    this.labels = labels.map((l) => {
      box.append(l.el);
      return { el: l.el, at: new THREE.Vector3(...l.at), w: l.el.offsetWidth, h: l.el.offsetHeight };
    });
    this.invalidate();
  }

  /** Colour per element; null means "source style" (the GLB material). The last function given is kept, so it also
   *  applies to a model that becomes active later. */
  setColors(colorOf: (key: string) => THREE.Color | null, model?: string): void {
    this.lastColors = colorOf;
    const st = this.state(model);
    if (!st) return;
    st.colorOf = colorOf;
    this.apply();
  }

  /** The selected elements (of the active model, or of `model`). */
  setSelection(keys: Iterable<string>, model?: string): void {
    const m = model ?? this.active;
    this.selection = new Map();
    if (m) this.selection.set(m, new Set(keys));
    this.apply();
  }

  /** The selected elements, per model — for a selection that spans several models. */
  setSelectionByModel(selections: Map<string, Iterable<string>>): void {
    this.selection = new Map();
    for (const [model, keys] of selections) this.selection.set(model, new Set(keys));
    this.apply();
  }

  /** The current selection, per model. */
  selectedByModel(): Map<string, string[]> {
    return new Map([...this.selection].map(([model, keys]) => [model, [...keys]]));
  }

  /** Transient highlight (hover over 3D or a chart bar); not part of the view state. */
  setHover(keys: Iterable<string>, model?: string): void {
    this.hover = new Set(keys);
    this.hoverModel = model ?? this.active;
    this.apply();
  }

  /** Fit the camera to the given elements (default: the members of every visible model); ``from`` = view direction
   *  (default: keep). The camera eases there unless ``fly`` is false or motion is reduced. */
  frame(keys?: Iterable<string>, from?: [number, number, number], fly = true): void {
    const box = new THREE.Box3();
    if (keys) {
      for (const k of keys) {
        const owner = this.ownerOf(k);
        if (!owner) continue;
        for (const m of this.states.get(owner)?.elements.get(k)?.meshes ?? []) box.expandByObject(m);
      }
    } else {
      for (const st of this.states.values()) {
        if (!st.visible) continue;
        for (const k of st.members) for (const m of st.elements.get(k)?.meshes ?? []) box.expandByObject(m);
      }
    }
    this.flyTo(box, from, fly);
  }

  /**
   * Fits the camera to the given elements, each with the model it belongs to. The model is named
   * explicitly, because two models can share an element key. The box is taken from where the
   * element stands right now - so a part that was moved (in an exploded view) is framed where it
   * is, not where it was.
   */
  focus(entries: { model: string; key: string }[], from?: [number, number, number], fly = true): void {
    const box = new THREE.Box3();
    for (const e of entries) {
      for (const m of this.states.get(e.model)?.elements.get(e.key)?.meshes ?? []) box.expandByObject(m);
    }
    this.flyTo(box, from, fly);
  }

  /** Moves the camera to a box: its centre in view, far enough that the box fits. */
  private flyTo(box: THREE.Box3, from: [number, number, number] | undefined, fly: boolean): void {
    if (box.isEmpty()) return;
    const centre = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.5);
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dir = from ? new THREE.Vector3(...from).normalize() : this.camera.position.clone().sub(this.controls.target).normalize();
    if (dir.lengthSq() === 0 || !Number.isFinite(dir.x)) dir.set(1, 0.8, 1).normalize();
    const position = centre.clone().addScaledVector(dir, dist);
    const clip: [number, number] = [Math.max(dist / 1000, 0.01), dist * 20];
    if (fly && !STILL) {
      this.camera.near = Math.min(this.camera.near, clip[0]); // nothing is clipped on the way
      this.camera.far = Math.max(this.camera.far, clip[1]);
      this.flight = { from: [this.camera.position.clone(), this.controls.target.clone()], to: [position, centre], clip, t0: performance.now() };
    } else {
      this.flight = null;
      [this.camera.near, this.camera.far] = clip;
      this.controls.target.copy(centre);
      this.camera.position.copy(position);
      this.controls.update();
    }
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  onPick(handler: (e: PickEvent) => void): void {
    this.pickHandlers.push(handler);
  }

  onHover(handler: (key: string | null, model: string | null) => void): void {
    this.hoverHandlers.push(handler);
  }

  stats(): { elements: number; drawCalls: number; triangles: number; frameMs: number } {
    const r = this.renderer.info.render;
    const elements = [...this.states.values()].reduce((n, s) => n + s.elements.size, 0);
    return { elements, drawCalls: r.calls, triangles: r.triangles, frameMs: this.lastFrameMs };
  }

  invalidate(): void {
    this.dirty = true;
  }

  private sourceMaterial(m: THREE.MeshStandardMaterial): THREE.Material {
    const transparent = m.opacity < 1;
    return this.material(`src|${m.color.getHexString()}|${m.opacity.toFixed(3)}`, () =>
      new THREE.MeshLambertMaterial({
        color: m.color.clone(), flatShading: true, side: THREE.DoubleSide,
        transparent, opacity: m.opacity, depthWrite: !transparent,
      }));
  }

  private material(id: string, make: () => THREE.Material): THREE.Material {
    let m = this.materials.get(id);
    if (!m) {
      m = make();
      m.clippingPlanes = this.clippingPlane ? [this.clippingPlane] : null;
      this.materials.set(id, m);
    }
    return m;
  }

  private solid(color: THREE.Color): THREE.Material {
    return this.material(`c|${color.getHexString()}`, () =>
      new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide }));
  }

  private ghost(): THREE.Material {
    return this.material("ghost", () =>
      new THREE.MeshLambertMaterial({ color: 0x9aa3ad, transparent: true, opacity: GHOST_OPACITY, depthWrite: false }));
  }

  /** Materials and visibility follow at the next frame: several changes within one frame cost one pass. */
  private apply(): void {
    this.stale = true;
    this.invalidate();
  }

  private applyNow(): void {
    this.stale = false;
    this.pickables = [];
    for (const st of this.states.values()) {
      for (const [key, el] of st.elements) {
        const member = st.members.has(key);
        const visible = st.visible && (member || st.mode !== "isolate");
        const ghosted = st.translucent.has(key) || (!member && st.mode === "ghost");
        const selected = this.selection.get(st.label)?.has(key) ?? false;
        const hovered = st.label === this.hoverModel && this.hover.has(key);
        const highlight = selected ? SELECT : hovered ? HOVER : null;
        const colour = member ? st.colorOf(key) : null;
        el.meshes.forEach((mesh, i) => {
          mesh.visible = visible;
          if (!visible) return;
          mesh.material = highlight ? this.solid(highlight) : ghosted ? this.ghost() : colour ? this.solid(colour) : el.source[i];
          mesh.renderOrder = ghosted ? 1 : 0;
          if (!ghosted) this.pickables.push(mesh);
        });
      }
    }
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    if (this.flight) {
      const f = this.flight;
      const t = Math.min(1, (performance.now() - f.t0) / FLY_MS), k = easeInOut(t);
      this.camera.position.lerpVectors(f.from[0], f.to[0], k);
      this.controls.target.lerpVectors(f.from[1], f.to[1], k);
      if (t === 1) {
        [this.camera.near, this.camera.far] = f.clip;
        this.camera.updateProjectionMatrix();
        this.flight = null;
      }
      this.dirty = true;
    }
    this.controls.update(); // damping: keeps moving a little after a drag ("change" marks the frame dirty)
    if (this.stale) this.applyNow();
    if (!this.dirty) return;
    this.dirty = false;
    if (!this.flight) this.fitClipping();
    const t0 = performance.now();
    this.renderer.render(this.scene, this.camera);
    this.lastFrameMs = performance.now() - t0;
    if (this.labels.length) this.placeLabels();
  };

  /**
   * Passt die Sichtweite (near/far) an die Kamera und alles Gezeichnete an, damit beim Drehen, Zoomen und
   * Verschieben nichts abgeschnitten wird - auch im weitlaeufigen Bauteilkatalog.
   */
  private fitClipping(): void {
    if (!this.sceneSphere) {
      const box = new THREE.Box3();
      for (const st of this.states.values()) if (st.visible) box.expandByObject(st.group);
      this.sceneSphere = box.isEmpty() ? null : box.getBoundingSphere(new THREE.Sphere());
    }
    const s = this.sceneSphere;
    if (!s) return;
    const d = this.camera.position.distanceTo(s.center);
    const far = Math.max(d + s.radius * 1.05, 1);
    const near = Math.max(Math.min(Math.max(d - s.radius, 0) * 0.5, far / 2000), far / 20000, 0.005);
    if (Math.abs(this.camera.far - far) > far * 0.01 || Math.abs(this.camera.near - near) > near * 0.05) {
      this.camera.far = far;
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  private placeLabels(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const v = new THREE.Vector3();
    const taken: [number, number, number, number][] = [];
    for (const l of this.labels) {
      v.copy(l.at).project(this.camera);
      const x = ((v.x + 1) / 2) * w;
      const y = ((1 - v.y) / 2) * h - l.h;
      const free = v.z < 1 && x + l.w > 0 && x < w && y + l.h > 0 && y < h &&
        !taken.some(([a, b, c, d]) => x < c && a < x + l.w && y < d && b < y + l.h);
      l.el.style.visibility = free ? "visible" : "hidden";
      if (!free) continue;
      l.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      taken.push([x, y, x + l.w, y + l.h]);
    }
  }

  /** The element under the pointer: its key and the model it belongs to. */
  private keyAt(ev: PointerEvent | MouseEvent): { key: string | null; model: string | null } {
    if (this.stale) this.applyNow(); // pick what is shown now, not before the last change
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
    return {
      key: (hit?.object.userData.key as string | undefined) ?? null,
      model: (hit?.object.userData.model as string | undefined) ?? null,
    };
  }

  private bindPointer(): void {
    let down: { x: number; y: number } | null = null;
    let lastHover: { key: string | null; model: string | null } = { key: null, model: null };
    this.canvas.addEventListener("pointerdown", (ev) => (down = { x: ev.clientX, y: ev.clientY }));
    this.canvas.addEventListener("pointerup", (ev) => {
      const moved = down ? Math.hypot(ev.clientX - down.x, ev.clientY - down.y) : 99;
      down = null;
      if (moved > 4 || ev.button !== 0) return; // orbit/pan, not a click
      const { key, model } = this.keyAt(ev);
      this.pickHandlers.forEach((h) => h({ key, model, double: false, additive: ev.ctrlKey || ev.metaKey }));
    });
    this.canvas.addEventListener("dblclick", (ev) => {
      const { key, model } = this.keyAt(ev);
      if (key) this.pickHandlers.forEach((h) => h({ key, model, double: true, additive: false }));
    });
    this.canvas.addEventListener("pointermove", (ev) => {
      if (down || ev.buttons) return;
      const { key, model } = this.keyAt(ev);
      if (key === lastHover.key && model === lastHover.model) return;
      lastHover = { key, model };
      this.hoverHandlers.forEach((h) => h(key, model));
    });
  }
}
