/**
 * Three.js WebGL2 3D B-Rep CAD Viewport (RFC v3 Section 8.1).
 *
 * Dedicated 3D assembly / folded CAD viewer:
 *   - Multi-member shaded B-Rep mesh with active-member emphasis (inactive members subtly translucent)
 *   - Crisp sharp-edge overlay (`edgePositions`)
 *   - O(1) raycast feature picking via `triFeatureIds[faceIndex]`
 *   - Camera presets (Iso / Front / Top / Fit) and ResizeObserver without ever unmounting `<canvas>`
 *
 * Note: 1D Stick / Flat Sheet cut simulation runs on the unmodified production desktop
 * `CncSimulator` (`../sim/simulator.js`) in its sibling stage.
 */

import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';

const VIEWPORT_BG_HEX = 0x070a0f; // Matches --preview-bg-fixed
const ACTIVE_STEEL_COLOR = 0x8da4be;
const INACTIVE_STEEL_COLOR = 0x64748b;
const INACTIVE_STEEL_OPACITY = 0.42;
const SHARP_EDGE_COLOR = 0xdbe7f5;
const SHARP_EDGE_OPACITY = 0.72;
const HIGHLIGHT_FEATURE_COLOR = 0xfbbf24;

export class LiveViewport3D {
  constructor(containerEl, callbacks = {}) {
    this.container = containerEl;
    this.onPickFeature = callbacks.onPickFeature || (() => {});
    this.onError = callbacks.onError || ((msg) => console.error('[viewport-3d]', msg));

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.modelGroup = null;
    this.highlightMesh = null;

    this.pickableMeshes = [];
    this.lastBuffers = null;
    this.lastProvenance = null;
    this.activeMemberId = null;

    this._rafId = 0;
    this._hasFittedOnce = false;
    this._modelCenter = new THREE.Vector3(0, 0, 0);
    this._modelRadius = 120;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._pointerDownPos = null;

    this._initWebGL();
  }

  _initWebGL() {
    const canvasHost = this.container.querySelector('[data-viewport-canvas]') || this.container;
    const width = Math.max(1, canvasHost.clientWidth || 640);
    const height = Math.max(1, canvasHost.clientHeight || 420);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      this.onError(`WebGL2 initialization failed: ${err && err.message ? err.message : String(err)}`);
      return;
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.setClearColor(VIEWPORT_BG_HEX, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.domElement.className = 'viewport-webgl-canvas';
    canvasHost.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(VIEWPORT_BG_HEX);

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.5, 50000);
    this.camera.up.set(0, 0, 1); // CAD Z-up
    this.camera.position.set(350, -450, 260);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = true;
    this.controls.maxDistance = 20000;

    // 3-point technical studio lighting
    const hemi = new THREE.HemisphereLight(0xe2eefc, 0x1e293b, 0.85);
    hemi.position.set(0, 0, 1000);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(600, -700, 900);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rimLight.position.set(-500, 600, 400);
    this.scene.add(rimLight);

    // Subtle XY floor grid (rotated onto CAD Z=0 plane) + XYZ axes
    const grid = new THREE.GridHelper(2400, 24, 0x334155, 0x182030);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.5;
    this.scene.add(grid);

    const axes = new THREE.AxesHelper(60);
    this.scene.add(axes);

    this.modelGroup = new THREE.Group();
    this.scene.add(this.modelGroup);

    this._wirePicking();
    this._wireResize(canvasHost);
    this._startLoop();
  }

  _wirePicking() {
    if (!this.renderer) return;
    const dom = this.renderer.domElement;

    dom.addEventListener('pointerdown', (e) => {
      this._pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    dom.addEventListener('pointerup', (e) => {
      if (!this._pointerDownPos) return;
      const dist = Math.hypot(e.clientX - this._pointerDownPos.x, e.clientY - this._pointerDownPos.y);
      this._pointerDownPos = null;
      if (dist > 5 || !this.lastBuffers || !this.lastBuffers.triFeatureIds) return;

      const rect = dom.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);

      const hits = this.raycaster.intersectObjects(this.pickableMeshes, false);
      if (hits.length === 0) return;

      const hit = hits[0];
      const triOffset = hit.object.userData.triStart || 0;
      const globalTriIdx = triOffset + (hit.faceIndex ?? 0);
      const featureNumId = this.lastBuffers.triFeatureIds[globalTriIdx];
      if (featureNumId !== undefined) {
        this.onPickFeature(featureNumId, hit.object.userData.memberId || null);
      }
    });
  }

  _wireResize(canvasHost) {
    if (typeof ResizeObserver === 'undefined' || !this.renderer) return;
    this._resizeObserver = new ResizeObserver(() => {
      this.resize();
    });
    this._resizeObserver.observe(canvasHost);
  }

  resize() {
    if (!this.renderer || !this.camera) return;
    const canvasHost = this.renderer.domElement.parentElement;
    if (!canvasHost) return;
    const w = canvasHost.clientWidth;
    const h = canvasHost.clientHeight;
    if (w < 4 || h < 4) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children.pop();
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    }
  }

  _updateWorldBounds() {
    if (!this.modelGroup || this.modelGroup.children.length === 0) return false;
    this.modelGroup.updateMatrixWorld(true);
    const worldBbox = new THREE.Box3().setFromObject(this.modelGroup);
    if (!worldBbox.isEmpty()) {
      const sphere = new THREE.Sphere();
      worldBbox.getBoundingSphere(sphere);
      this._modelCenter.copy(sphere.center);
      this._modelRadius = Math.max(30, sphere.radius);
      return true;
    }
    return false;
  }

  updateScene({
    buffers,
    provenance,
    activeMember,
    activeMemberFrame = null,
    autoFit = false,
  }) {
    if (!this.renderer) return;

    this.activeMemberId = activeMember || null;
    if (provenance) {
      this.lastProvenance = provenance;
    }
    if (!buffers) return;

    this.lastBuffers = buffers;
    this._clearGroup(this.modelGroup);
    this.pickableMeshes = [];
    this.highlightMesh = null;

    const { meshPositions, meshNormals, meshIndices, edgePositions } = buffers;
    const foldOwnerId =
      activeMemberFrame && activeMemberFrame.foldChainOwnerId
        ? activeMemberFrame.foldChainOwnerId
        : null;

    if (meshPositions && meshPositions.length >= 9 && meshIndices && meshIndices.length >= 3) {
      const memberRanges =
        provenance && Array.isArray(provenance.members) && provenance.members.length > 0
          ? provenance.members
          : [{ id: activeMember || 'part', triRange: [0, Math.floor(meshIndices.length / 3)] }];

      const tmpVert = new THREE.Vector3();
      for (const m of memberRanges) {
        const triStart = Math.max(0, m.triRange ? m.triRange[0] : 0);
        const triEnd = Math.min(Math.floor(meshIndices.length / 3), m.triRange ? m.triRange[1] : 0);
        if (triEnd <= triStart) continue;

        const isActive =
          !activeMember ||
          m.id === activeMember ||
          (foldOwnerId !== null && m.id === foldOwnerId) ||
          memberRanges.length === 1;

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(meshPositions, 3));
        if (meshNormals && meshNormals.length === meshPositions.length) {
          geo.setAttribute('normal', new THREE.BufferAttribute(meshNormals, 3));
        }
        const subIdx = meshIndices.subarray(triStart * 3, triEnd * 3);
        geo.setIndex(new THREE.BufferAttribute(subIdx, 1));
        if (!meshNormals || meshNormals.length !== meshPositions.length) {
          geo.computeVertexNormals();
        }

        // Compute tight bounding box strictly over this member's indexed vertices
        const memberBox = new THREE.Box3();
        for (let k = 0; k < subIdx.length; k += 1) {
          const vi = subIdx[k] * 3;
          tmpVert.set(meshPositions[vi], meshPositions[vi + 1], meshPositions[vi + 2]);
          memberBox.expandByPoint(tmpVert);
        }
        geo.boundingBox = memberBox;
        geo.boundingSphere = memberBox.getBoundingSphere(new THREE.Sphere());

        const mat = new THREE.MeshStandardMaterial({
          color: isActive ? ACTIVE_STEEL_COLOR : INACTIVE_STEEL_COLOR,
          metalness: 0.45,
          roughness: 0.42,
          transparent: !isActive,
          opacity: isActive ? 1.0 : INACTIVE_STEEL_OPACITY,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        });

        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData = { memberId: m.id, triStart };
        this.modelGroup.add(mesh);
        this.pickableMeshes.push(mesh);
      }
    }

    if (edgePositions && edgePositions.length >= 6) {
      const edgeGeo = new THREE.BufferGeometry();
      edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgePositions, 3));
      const edgeMat = new THREE.LineBasicMaterial({
        color: SHARP_EDGE_COLOR,
        transparent: true,
        opacity: SHARP_EDGE_OPACITY,
      });
      this.modelGroup.add(new THREE.LineSegments(edgeGeo, edgeMat));
    }

    const hasBounds = this._updateWorldBounds();
    if (hasBounds && (!this._hasFittedOnce || autoFit)) {
      this._hasFittedOnce = true;
      this.setCameraPreset('iso');
    }
  }

  highlightFeatureTriRange(triRange) {
    if (!this.modelGroup || !this.lastBuffers) return;
    if (this.highlightMesh) {
      this.modelGroup.remove(this.highlightMesh);
      this.highlightMesh.geometry.dispose();
      this.highlightMesh.material.dispose();
      this.highlightMesh = null;
    }
    if (!triRange || triRange.length !== 2) return;
    const [triStart, triEnd] = triRange;
    const { meshPositions, meshIndices } = this.lastBuffers;
    if (!meshPositions || !meshIndices || triEnd <= triStart) return;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(meshPositions, 3));
    geo.setIndex(new THREE.BufferAttribute(meshIndices.subarray(triStart * 3, triEnd * 3), 1));
    const mat = new THREE.MeshBasicMaterial({
      color: HIGHLIGHT_FEATURE_COLOR,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    this.highlightMesh = new THREE.Mesh(geo, mat);
    this.highlightMesh.renderOrder = 10;
    this.modelGroup.add(this.highlightMesh);
  }

  setCameraPreset(preset) {
    if (!this.camera || !this.controls) return;
    const c = this._modelCenter;
    const d = Math.max(120, this._modelRadius * 2.4);

    if (preset === 'front') {
      this.camera.position.set(c.x, c.y - d, c.z);
    } else if (preset === 'top') {
      this.camera.position.set(c.x, c.y - 0.01 * d, c.z + d);
    } else {
      // iso / fit
      this.camera.position.set(c.x + d * 0.72, c.y - d * 0.82, c.z + d * 0.56);
    }
    this.controls.target.copy(c);
    this.controls.update();
  }

  _startLoop() {
    const tick = () => {
      this._rafId = requestAnimationFrame(tick);
      if (this.controls) this.controls.update();
      if (this.renderer && this.scene && this.camera) {
        this.renderer.render(this.scene, this.camera);
      }
    };
    this._rafId = requestAnimationFrame(tick);
  }

  destroy() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    if (this._resizeObserver) this._resizeObserver.disconnect();
    if (this.controls) this.controls.dispose();
    if (this.renderer) this.renderer.dispose();
  }
}
