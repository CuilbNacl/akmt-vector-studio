import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { cardHeight, cardWidth, CardConfig, PrintLayersResult } from './types';
import { getTemplate, Loop } from './templates';

const PT_TO_WORLD = 25.4 / 72 / 10; // 1 world unit = 10 mm (4mm = 0.4 units)

/**
 * Default 'hero' camera azimuth, in degrees.
 * Positive = camera sits to the RIGHT of the piece = the acrylic reads as
 * tilting LEFT on screen. Raise it to fan harder, drop it toward 0 for head-on.
 */
export const HERO_AZIMUTH_DEG = 5;

/** Gap (mm) between the acrylic and the backdrop plane that catches the drop shadow. */
export const DEFAULT_BACKDROP_MM = 8;
export const BACKDROP_MIN_MM = 1;
export const BACKDROP_MAX_MM = 40;

/**
 * PDF points -> world units, centred on the active template's artboard.
 * 1 world unit = 10mm, so a 4mm sheet is 0.4 units thick.
 */
function toWorldX(lx: number): number {
  const t = getTemplate();
  return (lx - t.originX) * PT_TO_WORLD;
}

function toWorldY(ly: number): number {
  const t = getTemplate();
  return (ly - t.originY) * PT_TO_WORLD;
}

/**
 * Builds the cut shape for the active template from its point-space contour.
 *
 * The RAM stick used hand-tuned bezier curves; a polygon built from the same
 * control points is indistinguishable at print scale and keeps both products on
 * one code path. The card is a genuinely mitred polygon, so this is exact.
 */
function createCutlineShape(): THREE.Shape {
  const t = getTemplate();
  const s = new THREE.Shape();
  const build = (loop: Loop, target: THREE.Shape | THREE.Path) => {
    if (loop.length === 0) return;
    target.moveTo(toWorldX(loop[0][0]), toWorldY(loop[0][1]));
    for (let i = 1; i < loop.length; i++) {
      target.lineTo(toWorldX(loop[i][0]), toWorldY(loop[i][1]));
    }
    target.closePath();
  };

  build(t.outer, s);
  for (const hole of t.holes) {
    const p = new THREE.Path();
    build(hole, p);
    s.holes.push(p);
  }
  return s;
}

/**
 * Maps world-space vertices onto the print artwork's 0..1 UV space.
 * Derived from the active template so the card art lines up with its cutline.
 */
function assignCardUVs(geom: THREE.BufferGeometry, flipU = false) {
  const t = getTemplate();
  const pos = geom.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i);
    const wy = pos.getY(i);
    const xPt = wx / PT_TO_WORLD + t.originX;
    const yPt = wy / PT_TO_WORLD + t.originY;
    uvs[i * 2] = flipU ? 1 - xPt / t.artboardW : xPt / t.artboardW;
    uvs[i * 2 + 1] = yPt / t.artboardH;
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

function makeCanvasTexture(canvas: HTMLCanvasElement, maxAniso: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

let topoBgImgPromise: Promise<HTMLImageElement | null> | null = null;
let topoBgImgLoaded: HTMLImageElement | null = null;

export function loadTopoBgImage(): Promise<HTMLImageElement | null> {
  if (topoBgImgLoaded) return Promise.resolve(topoBgImgLoaded);
  if (!topoBgImgPromise) {
    topoBgImgPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        topoBgImgLoaded = img;
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = './templates/topo-bg.svg';
    });
  }
  return topoBgImgPromise;
}

/**
 * Generates the topographic studio poster background:
 *   - Light (`light`): `#faf9f5` base + theme-colored topographic contour lines
 *   - Dark (`dark`): `#606060` base + low-opacity white topographic contour lines
 */
export function renderPosterBackgroundCanvas(
  colorTop: string,
  width = 2048,
  height = 2048,
  tone: 'light' | 'dark' = 'light',
  topoImg: HTMLImageElement | null = topoBgImgLoaded
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = tone === 'dark' ? '#606060' : '#faf9f5';
  ctx.fillRect(0, 0, width, height);

  if (topoImg && (topoImg.naturalWidth || topoImg.width)) {
    const iw = topoImg.naturalWidth || topoImg.width;
    const ih = topoImg.naturalHeight || topoImg.height;
    const scale = Math.max(width / iw, height / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (width - dw) / 2;
    const dy = (height - dh) / 2;

    if (tone === 'dark') {
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.drawImage(topoImg, dx, dy, dw, dh);
      ctx.restore();
    } else {
      const tinted = document.createElement('canvas');
      tinted.width = width;
      tinted.height = height;
      const tCtx = tinted.getContext('2d')!;
      tCtx.drawImage(topoImg, dx, dy, dw, dh);
      tCtx.globalCompositeOperation = 'source-in';
      tCtx.fillStyle = colorTop || '#6e9d41';
      tCtx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(tinted, 0, 0);
      ctx.restore();
    }
  }

  return canvas;
}

export type Layout3DMode = 'dual' | 'front' | 'back';

/** Thrown when the browser cannot create a WebGL context for the 3D preview. */
export class WebGLUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebGLUnavailableError';
  }
}
export type CameraPreset3D = 'hero' | 'edge' | 'flat';

export class Acrylic3DStudio {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private rootGroup: THREE.Group;
  private frontCard: THREE.Group;
  private backCard: THREE.Group;
  private shadowPlane!: THREE.Mesh;
  private showBackdropShadow = true;

  private shape: THREE.Shape;
  private thicknessMm = 4.0;
  /** Distance from the acrylic to the backdrop (shadow catcher) plane, in mm. */
  private backdropDistanceMm = DEFAULT_BACKDROP_MM;
  private layoutMode: Layout3DMode = 'dual';
  private lightAngleDeg = 135;
  private autoRotate = false;
  private rafId = 0;

  // Each acrylic now spins around its OWN centre instead of both orbiting a
  // shared group centre. back keeps a +PI base so it faces away from us;
  // the stored values are deltas applied on top of that base.
  private frontAngleDeg = 0;
  private backAngleDeg = 0;
  private lastAngleNotify = 0;

  /** Fired whenever the two card angles change (user drag or auto-rotate). */
  public onAngles?: (frontDeg: number, backDeg: number) => void;

  private texTop: THREE.CanvasTexture | null = null;
  private texMid: THREE.CanvasTexture | null = null;
  private texMidNoWhiteInk: THREE.CanvasTexture | null = null;
  private texWhiteInk: THREE.CanvasTexture | null = null;
  private texBack: THREE.CanvasTexture | null = null;
  private texTextGhost: THREE.CanvasTexture | null = null;
  private texShadowMask: THREE.CanvasTexture | null = null;
  private textGhostMat: THREE.MeshBasicMaterial;
  private shadowCasterMat: THREE.MeshBasicMaterial;
  private shadowDepthMat: THREE.MeshDepthMaterial;

  private acrylicFaceMat: THREE.MeshPhysicalMaterial;
  private acrylicEdgeMat: THREE.MeshPhysicalMaterial;
  private topMat: THREE.MeshStandardMaterial;
  private midMat: THREE.MeshStandardMaterial;
  private midNoWhiteInkMat: THREE.MeshStandardMaterial;
  private whiteInkMat: THREE.MeshStandardMaterial;
  private backMat: THREE.MeshStandardMaterial;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;

  constructor(container: HTMLElement) {
    this.container = container;
    this.shape = createCutlineShape();

    // WebGL can be unavailable on machines without a usable GPU/driver, or when
    // hardware acceleration is off. Throwing here would propagate out of the
    // React effect and blank the whole page, so fail with a typed error the
    // view can catch and render a message for instead.
    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
      });
    } catch (err) {
      throw new WebGLUnavailableError(
        'WebGL 初始化失败：' + (err instanceof Error ? err.message : String(err))
      );
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.5;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    this.camera.position.set(0, 0.3, 25);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 45;
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: undefined as unknown as THREE.MOUSE,
    };

    // Studio lighting
    const hemi = new THREE.HemisphereLight(0xffffff, 0xdbe4f0, 0.18);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 0.68);
    this.keyLight.position.set(-9.9, 9.9, 12);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 60;
    this.keyLight.shadow.camera.left = -12;
    this.keyLight.shadow.camera.right = 12;
    this.keyLight.shadow.camera.top = 12;
    this.keyLight.shadow.camera.bottom = -12;
    this.keyLight.shadow.bias = -0.0006;
    this.keyLight.shadow.normalBias = 0.015;
    this.scene.add(this.keyLight);
    // The target must live in the scene graph, otherwise its world matrix is
    // never refreshed and the light keeps aiming at a stale origin — which is
    // what threw the cast off in the wrong direction.
    this.keyLight.target.position.set(0, 0, 0);
    this.scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0xeef6ff, 0.35);
    this.rimLight.position.set(6.9, -4.0, -8);
    this.scene.add(this.rimLight);
    this.setLightDirection(135);

    this.acrylicFaceMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      opacity: 0.02,
      transparent: true,
      roughness: 0.02,
      metalness: 0.02,
      clearcoat: 0.7,
      clearcoatRoughness: 0.04,
      envMapIntensity: 0.65,
      depthWrite: false,
    });
    this.acrylicEdgeMat = new THREE.MeshPhysicalMaterial({
      color: 0xeaf4ff,
      opacity: 0.36,
      transparent: true,
      roughness: 0.04,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.8,
      depthWrite: false,
    });

    this.topMat = new THREE.MeshStandardMaterial({
      transparent: true,
      alphaTest: 0,
      depthWrite: false,
      roughness: 0.78,
      metalness: 0,
      envMapIntensity: 0.08,
      side: THREE.FrontSide,
    });
    this.midMat = new THREE.MeshStandardMaterial({
      transparent: true,
      alphaTest: 0.02,
      roughness: 0.78,
      metalness: 0,
      envMapIntensity: 0.08,
      side: THREE.FrontSide,
    });
    this.midNoWhiteInkMat = new THREE.MeshStandardMaterial({
      transparent: true,
      opacity: 0.7,
      roughness: 0.42,
      metalness: 0,
      envMapIntensity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
      visible: false,
    });
    this.textGhostMat = new THREE.MeshBasicMaterial({
      color: 0x0a1020,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    this.shadowCasterMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.shadowDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      alphaTest: 0.25,
      side: THREE.DoubleSide,
    });

    this.whiteInkMat = new THREE.MeshStandardMaterial({
      transparent: true,
      alphaTest: 0.02,
      roughness: 0.82,
      metalness: 0,
      envMapIntensity: 0.08,
      side: THREE.FrontSide,
    });
    this.backMat = new THREE.MeshStandardMaterial({
      transparent: true,
      alphaTest: 0.02,
      roughness: 0.78,
      metalness: 0,
      envMapIntensity: 0.08,
      side: THREE.BackSide,
    });

    this.rootGroup = new THREE.Group();
    this.scene.add(this.rootGroup);

    this.frontCard = new THREE.Group();
    this.backCard = new THREE.Group();
    this.rootGroup.add(this.frontCard, this.backCard);

    const castGeo = new THREE.PlaneGeometry(64, 64);
    const castMat = new THREE.ShadowMaterial({ opacity: 0.30 });

    this.shadowPlane = new THREE.Mesh(castGeo, castMat);
    this.shadowPlane.receiveShadow = true;
    this.shadowPlane.renderOrder = -2;
    this.scene.add(this.shadowPlane);

    this.setBackdropDistanceMm(this.backdropDistanceMm);

    this.rebuildCards();
    this.applyLayout();
    this.setPreset('hero');
    this.resize();
    this.animate();
  }

  private buildSingleCardGroup(target: THREE.Group) {
    while (target.children.length > 0) {
      const child = target.children[0] as THREE.Mesh;
      child.geometry?.dispose();
      target.remove(child);
    }

    const depth = this.thicknessMm / 10;
    const extrudeGeo = new THREE.ExtrudeGeometry(this.shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.012,
      bevelSegments: 3,
      curveSegments: 32,
    });
    extrudeGeo.translate(0, 0, -depth / 2);

    const acrylicMesh = new THREE.Mesh(extrudeGeo, [
      this.acrylicFaceMat,
      this.acrylicEdgeMat,
    ]);
    acrylicMesh.castShadow = false;
    acrylicMesh.receiveShadow = true;
    target.add(acrylicMesh);

    const makeLayerMesh = (
      mat: THREE.Material,
      z: number,
      flipU = false,
      castsShadow = false
    ) => {
      const geo = new THREE.ShapeGeometry(this.shape, 32);
      assignCardUVs(geo, flipU);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.z = z;
      mesh.castShadow = castsShadow;
      target.add(mesh);
    };

    // Physical UV-printed acrylic sandwich.
    //
    // The sheet spans +depth/2 .. -depth/2, so every inner plane must be
    // expressed RELATIVE to those faces, never as a bare literal.
    //
    // The artwork used to be pinned at z = 0.005 while the white backing sat at
    // -depth/2 + 0.012 = -0.188: a ~1.9mm gap that made 人物层 float in the
    // middle of the sheet. From a side angle that reads as the artwork being
    // buried inside the acrylic instead of lying against the back.
    const backFace = -depth / 2;
    makeLayerMesh(this.topMat, depth / 2 + 0.018, false, false);
    // Text shadow sits just in front of the artwork; both hug the back face.
    makeLayerMesh(this.textGhostMat, backFace + 0.024, false, false);
    makeLayerMesh(this.midMat, backFace + 0.018, false, false);
    // Translucent no-white-ink background (e.g. pass2 E2 background, visible from both sides through clear acrylic)
    makeLayerMesh(this.midNoWhiteInkMat, backFace + 0.015, false, false);
    makeLayerMesh(this.whiteInkMat, backFace + 0.012, false, false);
    // Back face (-Z): 背面 (BackSide + flipped U so it aligns with cutline)
    makeLayerMesh(this.backMat, backFace - 0.018, true, false);

    // Invisible ink-mask shadow caster so only printed ink regions cast shadows
    const casterGeo = new THREE.ShapeGeometry(this.shape, 32);
    assignCardUVs(casterGeo, false);
    const casterMesh = new THREE.Mesh(casterGeo, this.shadowCasterMat);
    // Cast from the artwork plane, not the sheet centre.
    casterMesh.position.z = backFace + 0.018;
    casterMesh.castShadow = true;
    casterMesh.receiveShadow = false;
    casterMesh.customDepthMaterial = this.shadowDepthMat;
    target.add(casterMesh);
  }

  private rebuildCards() {
    this.buildSingleCardGroup(this.frontCard);
    this.buildSingleCardGroup(this.backCard);
  }

  public setPanMode(pan: boolean) {
    this.controls.mouseButtons.LEFT = pan
      ? THREE.MOUSE.PAN
      : THREE.MOUSE.ROTATE;
  }

  public setLightDirection(angleDeg: number) {
    this.lightAngleDeg = ((angleDeg % 360) + 360) % 360;
    const rad = (this.lightAngleDeg * Math.PI) / 180;
    const x = Math.cos(rad) * 14;
    const y = Math.sin(rad) * 14;
    this.keyLight.position.set(x, y, 12);
    this.rimLight.position.set(-x * 0.7, -y * 0.4, -8);
    this.refreshCastShadows();
  }

  public setExposure(exposure: number) {
    this.renderer.toneMappingExposure = THREE.MathUtils.clamp(exposure, 0.25, 1.6);
  }

  /**
   * The cutline is NOT centred on its own bounding box: the hanging-slot end
   * tops out at y=+18.99pt while the bottom edge is at y=-321.17pt, so the
   * shape spans world y = -6..+6 rather than being centred on 0.
   *
   * Both cards also render an identical 1205x2929 artwork on identical geometry,
   * so they are already flush at the bottom and any shared offset just pushes
   * them out of frame (that mistake once shoved the pair 16.66 units up, fully
   * off screen). The correct shared offset is therefore zero.
   */
  private applyLayout() {
    const fY = THREE.MathUtils.degToRad(this.frontAngleDeg);
    const bY = Math.PI + THREE.MathUtils.degToRad(this.backAngleDeg);
    const baseY = 0;

    if (this.layoutMode === 'dual') {
      this.frontCard.visible = true;
      this.backCard.visible = true;
      if (getTemplate().id === 'card' || getTemplate().id === 'nameplate') {
        this.frontCard.position.set(0, 3.05, 0);
        this.backCard.position.set(0, -3.05, 0);
      } else if (getTemplate().id === 'floppy') {
        this.frontCard.position.set(-5.25, baseY, 0);
        this.backCard.position.set(5.25, baseY, 0);
      } else if (getTemplate().id === 'hangtag') {
        this.frontCard.position.set(-4.85, baseY, 0);
        this.backCard.position.set(4.85, baseY, 0);
      } else if (getTemplate().id === 'badge') {
        this.frontCard.position.set(-3.3, baseY, 0);
        this.backCard.position.set(3.3, baseY, 0);
      } else if (
        getTemplate().id === 'pass1' ||
        getTemplate().id === 'pass2' ||
        getTemplate().id === 'endfield' ||
        getTemplate().id === 'elite' ||
        getTemplate().id === 'as25' ||
        getTemplate().id === 'skinpass'
      ) {
        this.frontCard.position.set(-3.1, baseY, 0);
        this.backCard.position.set(3.1, baseY, 0);
      } else {
        this.frontCard.position.set(-2.75, baseY, 0);
        this.backCard.position.set(2.75, baseY, 0);
      }
      this.frontCard.rotation.set(0, fY, 0);
      this.backCard.rotation.set(0, bY, 0);
    } else if (this.layoutMode === 'front') {
      this.frontCard.visible = true;
      this.backCard.visible = false;
      this.frontCard.position.set(0, baseY, 0);
      this.frontCard.rotation.set(0, fY, 0);
    } else {
      this.frontCard.visible = false;
      this.backCard.visible = true;
      this.backCard.position.set(0, baseY, 0);
      this.backCard.rotation.set(0, bY, 0);
    }
  }

  setLayoutMode(mode: Layout3DMode) {
    this.layoutMode = mode;
    this.applyLayout();
    this.refreshCastShadows();
  }

  /**
   * Spin each acrylic around its own vertical axis (degrees, 0-360).
   * The two cards are no longer a single rigid unit - pass a different value
   * for each to fan them open.
   */
  setAngles(frontDeg: number, backDeg: number, notify = true) {
    this.frontAngleDeg = ((frontDeg % 360) + 360) % 360;
    this.backAngleDeg = ((backDeg % 360) + 360) % 360;
    this.applyLayout();
    this.refreshCastShadows();
    if (notify && this.onAngles) {
      this.onAngles(this.frontAngleDeg, this.backAngleDeg);
    }
  }

  getAngles(): { front: number; back: number } {
    return { front: this.frontAngleDeg, back: this.backAngleDeg };
  }

  setThicknessMm(mm: number) {
    if (Math.abs(mm - this.thicknessMm) < 0.05) return;
    this.thicknessMm = mm;
    this.rebuildCards();
    this.refreshCastShadows();
  }

  setShowBackdropShadow(visible: boolean) {
    this.showBackdropShadow = visible;
    if (this.shadowPlane) {
      this.shadowPlane.visible = visible;
    }
  }

  /**
   * Distance (mm) between the acrylic and the backdrop plane behind it.
   * Smaller values tuck the acrylic closer to the backdrop: the contact shadow
   * tightens and darkens. Larger values throw a longer, fainter shadow.
   */
  setBackdropDistanceMm(mm: number) {
    this.backdropDistanceMm = THREE.MathUtils.clamp(
      mm,
      BACKDROP_MIN_MM,
      BACKDROP_MAX_MM
    );
    this.refreshCastShadows();
  }

  private refreshCastShadows() {
    if (!this.shadowPlane) return;

    const halfDepth = this.thicknessMm / 10 / 2;
    const halfCardW = (getTemplate().artboardW * PT_TO_WORLD) / 2;
    const rotClearance =
      Math.max(
        Math.abs(Math.sin(THREE.MathUtils.degToRad(this.frontAngleDeg))),
        Math.abs(Math.sin(THREE.MathUtils.degToRad(this.backAngleDeg)))
      ) * halfCardW;
    const d = this.backdropDistanceMm / 10;
    const t =
      (this.backdropDistanceMm - BACKDROP_MIN_MM) /
      (BACKDROP_MAX_MM - BACKDROP_MIN_MM);

    this.shadowPlane.visible = this.showBackdropShadow;
    this.shadowPlane.position.set(0, 0, -(halfDepth + rotClearance + d));
    (this.shadowPlane.material as THREE.ShadowMaterial).opacity = 0.34 - t * 0.2;
    this.keyLight.shadow.radius = 1.5 + t * 5.5;

    if (this.texTextGhost) {
      const rad = THREE.MathUtils.degToRad(this.lightAngleDeg);
      // The text layer sits at +depth/2 and the artwork now hugs -depth/2, so
      // the separation is essentially the full sheet thickness. 0.35 assumed a
      // mid-sandwich artwork and reads far too weak from a side angle.
      const shift = (this.thicknessMm / 10) * 0.7;
      const dx = -Math.cos(rad) * shift;
      const dy = -Math.sin(rad) * shift;
      const cardWorldW = getTemplate().artboardW * PT_TO_WORLD;
      const cardWorldH = getTemplate().artboardH * PT_TO_WORLD;
      this.texTextGhost.offset.set(-dx / cardWorldW, -dy / cardWorldH);
    }
  }

  setAutoRotate(enabled: boolean) {
    this.autoRotate = enabled;
  }

  setPreset(preset: CameraPreset3D) {
    this.controls.target.set(0, 0, 0);
    const tid = getTemplate().id;
    const isCard = tid === 'card';
    const isWideDual = tid === 'floppy' || tid === 'hangtag';
    const dist = this.layoutMode === 'dual' ? (isWideDual ? 29 : isCard ? 23 : 24) : (isCard ? 15 : 21);
    if (preset === 'hero') {
      // Elevation is untouched (y = 0.04 * dist); only the azimuth changes.
      // Sign note: a POSITIVE azimuth puts the camera to the RIGHT of the
      // piece, which reads on screen as the acrylic tilting LEFT. The old
      // negative value was the mirror image of this, hence the reversal.
      const az = THREE.MathUtils.degToRad(HERO_AZIMUTH_DEG);
      this.camera.position.set(
        Math.sin(az) * dist,
        dist * 0.04,
        Math.cos(az) * dist
      );
    } else if (preset === 'edge') {
      this.camera.position.set(dist * 0.52, dist * 0.14, dist * 0.84);
    } else {
      this.camera.position.set(0, 0, dist);
    }
    this.controls.update();
  }

  updateTextures(
    layers: PrintLayersResult,
    backUnmirrored: HTMLCanvasElement,
    noWhiteInkOpacity = 0.7
  ) {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // 1. Top surface: use `layers.textOverlay` (includes `渐变透色` + 文字层-彩 + 文字层-白 for pass1/pass2), else 文字层-彩 + 文字层-白
    const topCanvas = document.createElement('canvas');
    topCanvas.width = cardWidth();
    topCanvas.height = cardHeight();
    const tCtx = topCanvas.getContext('2d')!;
    if (getTemplate().id === 'nameplate' || getTemplate().id === 'floppy') {
      // Nameplate / Floppy 2mm: 背景层 (textColor) sits in middle, 文字人物层 (character) sits on top surface
      tCtx.drawImage(layers.character, 0, 0);
    } else if (layers.textOverlay) {
      tCtx.drawImage(layers.textOverlay, 0, 0);
    } else {
      tCtx.drawImage(layers.textColor, 0, 0);
      tCtx.drawImage(layers.textWhite, 0, 0);
    }

    // 2. White ink backing: convert black alpha mask of `背面白墨` into crisp #f6f8fb white ink
    const whiteInkCanvas = document.createElement('canvas');
    whiteInkCanvas.width = cardWidth();
    whiteInkCanvas.height = cardHeight();
    const wCtx = whiteInkCanvas.getContext('2d')!;
    wCtx.drawImage(layers.whiteInkBack, 0, 0);
    wCtx.globalCompositeOperation = 'source-in';
    wCtx.fillStyle = '#f6f8fb';
    wCtx.fillRect(0, 0, cardWidth(), cardHeight());

    // 3. Back unmirrored texture needs X flipped because back plane is rotated 180 deg around Y
    // Wait: rotating a front-facing plane by Math.PI around Y already mirrors its X in world space,
    // so drawing `backUnmirrored` normally on that rotated plane reads left-to-right!
    this.texTop?.dispose();
    this.texMid?.dispose();
    this.texMidNoWhiteInk?.dispose();
    this.texWhiteInk?.dispose();
    this.texBack?.dispose();

    const opaqueCharCanvas =
      getTemplate().id === 'nameplate' || getTemplate().id === 'floppy'
        ? layers.textColor
        : layers.characterOpaque ?? layers.character;
    this.texTop = makeCanvasTexture(topCanvas, maxAniso);
    this.texMid = makeCanvasTexture(opaqueCharCanvas, maxAniso);
    this.texMidNoWhiteInk = layers.characterNoWhiteInk
      ? makeCanvasTexture(layers.characterNoWhiteInk, maxAniso)
      : null;
    this.texWhiteInk = makeCanvasTexture(whiteInkCanvas, maxAniso);
    this.texBack = makeCanvasTexture(backUnmirrored, maxAniso);

    // ---- 1/2-res ink mask for accurate cast shadows (only white-inked / opaque areas cast solid shadows) ----
    const maskW = Math.round(cardWidth() / 2);
    const maskH = Math.round(cardHeight() / 2);
    const shadowMaskCanvas = document.createElement('canvas');
    shadowMaskCanvas.width = maskW;
    shadowMaskCanvas.height = maskH;
    const mCtx = shadowMaskCanvas.getContext('2d')!;
    mCtx.drawImage(layers.textColor, 0, 0, maskW, maskH);
    mCtx.drawImage(layers.textWhite, 0, 0, maskW, maskH);
    mCtx.drawImage(opaqueCharCanvas, 0, 0, maskW, maskH);
    mCtx.drawImage(layers.whiteInkBack, 0, 0, maskW, maskH);

    // ---- 1/4-res blurred text ghost (offset dynamically by lightAngle & thickness) ----
    const ghostW = Math.round(cardWidth() / 4);
    const ghostH = Math.round(cardHeight() / 4);
    const frontGhost = document.createElement('canvas');
    frontGhost.width = ghostW;
    frontGhost.height = ghostH;
    const fCtx = frontGhost.getContext('2d')!;
    fCtx.filter = 'blur(2.5px)';
    if (getTemplate().id === 'nameplate' || getTemplate().id === 'floppy') {
      // Top surface is `文字人物层` (layers.character), NOT `背景层` (layers.textColor)!
      fCtx.drawImage(topCanvas, 0, 0, ghostW, ghostH);
    } else {
      fCtx.drawImage(layers.textColor, 0, 0, ghostW, ghostH);
      fCtx.drawImage(layers.textWhite, 0, 0, ghostW, ghostH);
    }
    fCtx.filter = 'none';
    fCtx.globalCompositeOperation = 'source-in';
    fCtx.fillStyle = '#ffffff';
    fCtx.fillRect(0, 0, ghostW, ghostH);
    fCtx.globalCompositeOperation = 'source-over';
    fCtx.clearRect(0, 0, ghostW, 2);
    fCtx.clearRect(0, ghostH - 2, ghostW, 2);
    fCtx.clearRect(0, 0, 2, ghostH);
    fCtx.clearRect(ghostW - 2, 0, 2, ghostH);

    this.texTextGhost?.dispose();
    this.texShadowMask?.dispose();
    this.texTextGhost = makeCanvasTexture(frontGhost, maxAniso);
    this.texShadowMask = makeCanvasTexture(shadowMaskCanvas, maxAniso);

    this.topMat.map = this.texTop;
    this.topMat.needsUpdate = true;
    this.midMat.map = this.texMid;
    this.midMat.needsUpdate = true;
    this.midNoWhiteInkMat.map = this.texMidNoWhiteInk;
    this.midNoWhiteInkMat.opacity = Math.max(0.1, Math.min(1, noWhiteInkOpacity));
    this.midNoWhiteInkMat.visible = !!this.texMidNoWhiteInk;
    this.midNoWhiteInkMat.needsUpdate = true;
    this.whiteInkMat.map = this.texWhiteInk;
    this.whiteInkMat.needsUpdate = true;
    this.backMat.map = this.texBack;
    this.backMat.needsUpdate = true;

    this.textGhostMat.map = this.texTextGhost;
    this.textGhostMat.needsUpdate = true;
    this.shadowDepthMat.map = this.texShadowMask;
    this.shadowDepthMat.needsUpdate = true;
    this.refreshCastShadows();

  }

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private animate = () => {
    this.rafId = requestAnimationFrame(this.animate);
    if (this.autoRotate) {
      // Same delta on both so a synced pair stays parallel, but each spins
      // around its own centre instead of orbiting the shared group origin.
      // Rotation.y is right-handed: +delta makes the right edge recede, which
      // reads as counter-clockwise on screen. The initial direction is therefore
      // negative to spin clockwise.
      this.setAngles(this.frontAngleDeg - 0.4, this.backAngleDeg - 0.4, false);
      const now = performance.now();
      if (now - this.lastAngleNotify > 120) {
        this.lastAngleNotify = now;
        this.onAngles?.(this.frontAngleDeg, this.backAngleDeg);
      }
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  async exportPng(
    size: number,
    bgMode: 'poster' | 'solid' | 'transparent' | 'image',
    config: CardConfig,
    solidColor: string,
    customBg: HTMLImageElement | null,
    posterTone: 'light' | 'dark' = 'light'
  ): Promise<Blob> {
    const topoImg = bgMode === 'poster' ? await loadTopoBgImage() : null;
    const prevW = this.container.clientWidth;
    const prevH = this.container.clientHeight;
    const prevAspect = this.camera.aspect;
    const prevShadowVis = this.shadowPlane.visible;

    const showCast = bgMode !== 'transparent';
    this.shadowPlane.visible = showCast;
    this.camera.aspect = 1;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(size, size, false);
    this.renderer.render(this.scene, this.camera);

    const out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    const ctx = out.getContext('2d')!;

    if (bgMode === 'poster') {
      const themeHex = getTemplate().id === 'badge' ? config.badgeThemeColor || '#6e9d41' : config.colorTop;
      const bg = renderPosterBackgroundCanvas(themeHex, size, size, posterTone, topoImg);
      ctx.drawImage(bg, 0, 0);
    } else if (bgMode === 'solid') {
      ctx.fillStyle = solidColor;
      ctx.fillRect(0, 0, size, size);
    } else if (bgMode === 'image' && customBg) {
      const iw = customBg.naturalWidth || customBg.width;
      const ih = customBg.naturalHeight || customBg.height;
      const s = Math.max(size / iw, size / ih);
      ctx.drawImage(customBg, (size - iw * s) / 2, (size - ih * s) / 2, iw * s, ih * s);
    }

    ctx.drawImage(this.renderer.domElement, 0, 0, size, size);

    // Restore viewport size
    this.shadowPlane.visible = prevShadowVis;
    this.camera.aspect = prevAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(Math.max(1, prevW), Math.max(1, prevH), false);

    return new Promise((resolve, reject) => {
      out.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode 3D PNG'));
      }, 'image/png');
    });
  }

  /**
   * Safe to call even when the constructor bailed out early (e.g. WebGL
   * unavailable), so every member is probed before use.
   */
  dispose() {
    cancelAnimationFrame(this.rafId);
    this.controls?.dispose();
    this.texTop?.dispose();
    this.texMid?.dispose();
    this.texMidNoWhiteInk?.dispose();
    this.texWhiteInk?.dispose();
    this.texBack?.dispose();
    this.texTextGhost?.dispose();
    this.texShadowMask?.dispose();
    this.textGhostMat?.dispose();
    this.shadowCasterMat?.dispose();
    this.shadowDepthMat?.dispose();
    this.shadowPlane?.geometry?.dispose();
    (this.shadowPlane?.material as THREE.Material | undefined)?.dispose?.();
    this.acrylicFaceMat?.dispose();
    this.acrylicEdgeMat?.dispose();
    this.topMat?.dispose();
    this.midMat?.dispose();
    this.midNoWhiteInkMat?.dispose();
    this.whiteInkMat?.dispose();
    this.backMat?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement?.remove();
  }
}
