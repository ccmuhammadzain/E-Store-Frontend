import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  NgZone,
  OnDestroy,
  ViewChild,
} from '@angular/core';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/Addons.js';
import { RenderPass } from 'three/examples/jsm/Addons.js';
import { UnrealBloomPass } from 'three/examples/jsm/Addons.js';
import { ShaderPass } from 'three/examples/jsm/Addons.js';
import { FXAAShader } from 'three/examples/jsm/Addons.js';

@Component({
  selector: 'app-three-background',
  standalone: true,
  template: `<canvas #canvas class="three-canvas"></canvas>`,
  styleUrls: ['./three-background.component.css'],
})
export class ThreeBackgroundComponent implements AfterViewInit, OnDestroy {
  @ViewChild('canvas', { static: true }) canvasRef!: ElementRef<HTMLCanvasElement>;

  // Three essentials
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private composer!: EffectComposer;

  // Scene groups
  private root = new THREE.Group();
  private silhouettes = new THREE.Group();
  private circuits = new THREE.Group();
  private particlesFar!: THREE.Points;
  private particlesNear!: THREE.Points;

  // Interaction
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(0, 0);
  private lastPointer = new THREE.Vector2(0, 0);
  private hoverTarget: THREE.Object3D | null = null;

  // Animation / perf
  private frameId = 0;
  private startTime = performance.now();
  private pixelRatioCap = 1.6;
  private prefersReducedMotion = false;

  constructor(private ngZone: NgZone) {}

  ngAfterViewInit(): void {
    this.prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.initThree();
    this.buildScene();
    // Run animation outside Angular to avoid change detection thrash
    this.ngZone.runOutsideAngular(() => this.animate());
    // Pause if tab hidden
    document.addEventListener('visibilitychange', this.onVisibilityChange, false);
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.frameId);
    document.removeEventListener('visibilitychange', this.onVisibilityChange, false);
    this.disposeAll();
  }

  // ---------- Initialization ----------
  private initThree() {
    const canvas = this.canvasRef.nativeElement;

    // Scene
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x000000, 0.0025);

    // Camera
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.1, 1000);
    this.camera.position.set(0, 3.5, 18);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.pixelRatioCap));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ReinhardToneMapping;

    // Add root
    this.scene.add(this.root);

    // Lights
    const key = new THREE.PointLight(0xfacc15, 1.1, 200);
    key.position.set(8, 12, 10);
    const fill = new THREE.AmbientLight(0x666666, 0.7);
    const rim = new THREE.PointLight(0x38bdf8, 0.35, 200);
    rim.position.set(-10, 6, -10);
    this.scene.add(key, fill, rim);

    // Composer: Render -> FXAA -> Bloom
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    // FXAA (anti-alias)
    const fxaa = new ShaderPass(FXAAShader);
    fxaa.material.uniforms['resolution'].value.set(1 / window.innerWidth, 1 / window.innerHeight);
    this.composer.addPass(fxaa);

    // Bloom (glow)
    const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.9, 0.6, 0.02);
    bloom.threshold = 0.12;
    bloom.strength = 0.9;
    bloom.radius = 0.8;
    this.composer.addPass(bloom);
  }

  // ---------- Scene construction ----------
  private buildScene() {
    // Add layered neon floor grid (two layers for depth)
    this.addGridLayer(0x1f2937, 0x0ea5e9, -5, 0.12); // deep
    this.addGridLayer(0x0b1220, 0xfacc15, -6, 0.06); // subtle glow line

    // Add circuit nodes and links (glowing dots + lines)
    this.buildCircuits();

    // Add particles: far slow, near faster
    this.buildParticles();

    // Add silhouettes (glowing outlines of phone/tablet/laptop/headphones)
    this.buildSilhouettes();

    // Slight root tilt to start
    this.root.rotation.x = -0.08;
  }

  // Grid helper but custom material for neon look
  private addGridLayer(baseColor: number, lineColor: number, y: number, opacity = 0.12) {
    const size = 180;
    const divisions = 90;
    const grid = new THREE.GridHelper(size, divisions, lineColor, baseColor);
    (grid.material as THREE.Material).opacity = opacity;
    (grid.material as any).transparent = true;
    grid.position.y = y;
    // rotate so it faces camera perspective nicely (slight tilt)
    grid.rotation.x = Math.PI / 2;
    this.root.add(grid);
  }

  // Circuits: nodes + links
  private buildCircuits() {
    const nodeGeo = new THREE.SphereGeometry(0.08, 10, 10);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0x0b0b0b,
      emissive: 0xfacc15,
      emissiveIntensity: 1,
      metalness: 0.5,
      roughness: 0.2,
    });

    const positions: THREE.Vector3[] = [];
    const nodeCount = 60;
    for (let i = 0; i < nodeCount; i++) {
      const x = THREE.MathUtils.randFloatSpread(36);
      const y = THREE.MathUtils.randFloat(-1, 9);
      const z = THREE.MathUtils.randFloat(-40, 6);
      const node = new THREE.Mesh(nodeGeo, nodeMat.clone());
      node.position.set(x, y, z);
      (node.material as THREE.MeshStandardMaterial).emissiveIntensity = THREE.MathUtils.randFloat(0.5, 1.2);
      this.circuits.add(node);
      positions.push(node.position.clone());
    }

    // links
    const linkPositions: number[] = [];
    for (let i = 0; i < positions.length; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        if (positions[i].distanceTo(positions[j]) < 6 && Math.random() < 0.15) {
          linkPositions.push(positions[i].x, positions[i].y, positions[i].z);
          linkPositions.push(positions[j].x, positions[j].y, positions[j].z);
        }
      }
    }
    const linkGeo = new THREE.BufferGeometry();
    linkGeo.setAttribute('position', new THREE.Float32BufferAttribute(linkPositions, 3));
    const linkMat = new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.35 });
    const links = new THREE.LineSegments(linkGeo, linkMat);
    this.circuits.add(links);

    this.root.add(this.circuits);
  }

  // Particles: far + near layers for parallax
  private buildParticles() {
    // Far particles
    const farGeo = new THREE.BufferGeometry();
    const farCount = 400;
    const farPos = new Float32Array(farCount * 3);
    for (let i = 0; i < farCount; i++) {
      farPos[i * 3] = THREE.MathUtils.randFloatSpread(220);
      farPos[i * 3 + 1] = THREE.MathUtils.randFloatSpread(60);
      farPos[i * 3 + 2] = THREE.MathUtils.randFloatSpread(300) - 50;
    }
    farGeo.setAttribute('position', new THREE.BufferAttribute(farPos, 3));
    const farMat = new THREE.PointsMaterial({ size: 0.06, color: 0xfacc15, transparent: true, opacity: 0.7 });
    this.particlesFar = new THREE.Points(farGeo, farMat);
    this.root.add(this.particlesFar);

    // Near particles (a little brighter & faster)
    const nearGeo = new THREE.BufferGeometry();
    const nearCount = 220;
    const nearPos = new Float32Array(nearCount * 3);
    for (let i = 0; i < nearCount; i++) {
      nearPos[i * 3] = THREE.MathUtils.randFloatSpread(120);
      nearPos[i * 3 + 1] = THREE.MathUtils.randFloatSpread(36);
      nearPos[i * 3 + 2] = THREE.MathUtils.randFloatSpread(160) - 20;
    }
    nearGeo.setAttribute('position', new THREE.BufferAttribute(nearPos, 3));
    const nearMat = new THREE.PointsMaterial({ size: 0.09, color: 0xffffff, transparent: true, opacity: 0.75 });
    this.particlesNear = new THREE.Points(nearGeo, nearMat);
    this.root.add(this.particlesNear);
  }

  // Build stylized silhouettes (flat shapes with neon edges)
  private buildSilhouettes() {
    // Helper: rounded rectangle shape (phone/tablet)
    const roundedRect = (w: number, h: number, r = 0.18) => {
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2 + r, -h / 2);
      shape.lineTo(w / 2 - r, -h / 2);
      shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
      shape.lineTo(w / 2, h / 2 - r);
      shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
      shape.lineTo(-w / 2 + r, h / 2);
      shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
      shape.lineTo(-w / 2, -h / 2 + r);
      shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
      return shape;
    };

    // Neon material for faces + edge line for glow
    const faceMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0b, metalness: 0.7, roughness: 0.25, emissive: 0x000000 });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, linewidth: 2, transparent: true, opacity: 0.95 });

    // Phone silhouette
    const phoneShape = roundedRect(0.9, 1.8, 0.12);
    const phoneGeo = new THREE.ExtrudeGeometry(phoneShape, { depth: 0.06, bevelEnabled: false });
    const phone = new THREE.Mesh(phoneGeo, faceMat);
    const phoneEdges = new THREE.LineSegments(new THREE.EdgesGeometry(phoneGeo), edgeMat.clone());
    phone.position.set(-6, 2.2, -10);
    phone.scale.setScalar(1.0);
    (phone as any).typeTag = 'phone';
    this.silhouettes.add(phone, phoneEdges);

    // Tablet silhouette
    const tabShape = roundedRect(1.4, 2.1, 0.14);
    const tabGeo = new THREE.ExtrudeGeometry(tabShape, { depth: 0.06, bevelEnabled: false });
    const tablet = new THREE.Mesh(tabGeo, faceMat.clone());
    const tabletEdges = new THREE.LineSegments(new THREE.EdgesGeometry(tabGeo), edgeMat.clone());
    tablet.position.set(4.5, 4.8, -14);
    tablet.scale.setScalar(1.1);
    (tablet as any).typeTag = 'tablet';
    this.silhouettes.add(tablet, tabletEdges);

    // Laptop silhouette (base + screen)
    const baseGeo = new THREE.BoxGeometry(2.2, 0.12, 1.4);
    const screenGeo = new THREE.BoxGeometry(2.2, 1.2, 0.06);
    const base = new THREE.Mesh(baseGeo, faceMat.clone());
    const screen = new THREE.Mesh(screenGeo, faceMat.clone());
    const edgesBase = new THREE.LineSegments(new THREE.EdgesGeometry(baseGeo), edgeMat.clone());
    const edgesScreen = new THREE.LineSegments(new THREE.EdgesGeometry(screenGeo), edgeMat.clone());
    base.position.set(0, 2.6, -17);
    screen.position.set(0, 3.2, -17.7);
    (base as any).typeTag = 'laptop';
    (screen as any).typeTag = 'laptopScreen';
    this.silhouettes.add(base, screen, edgesBase, edgesScreen);

    // Headphones silhouette (two rings + band)
    const tor = new THREE.TorusGeometry(0.5, 0.12, 12, 24);
    const earL = new THREE.Mesh(tor, faceMat.clone());
    const earR = new THREE.Mesh(tor, faceMat.clone());
    earL.position.set(-9, 3.6, -15);
    earR.position.set(-7, 3.6, -15);
    const edgesL = new THREE.LineSegments(new THREE.EdgesGeometry(tor), edgeMat.clone());
    const edgesR = new THREE.LineSegments(new THREE.EdgesGeometry(tor), edgeMat.clone());
    (earL as any).typeTag = 'headphones';
    (earR as any).typeTag = 'headphones';
    this.silhouettes.add(earL, earR, edgesL, edgesR);

    // Scatter some smaller silhouettes for variety
    const smallPhone = phone.clone();
    smallPhone.position.set(7.5, 1.4, -22);
    smallPhone.scale.setScalar(0.7);
    const smallEdges = new THREE.LineSegments(new THREE.EdgesGeometry(phoneGeo), edgeMat.clone());
    smallEdges.position.copy(smallPhone.position);
    this.silhouettes.add(smallPhone, smallEdges);

    // Finally add silhouettes group
    this.root.add(this.silhouettes);
  }

  // ---------- Animation loop ----------
  private animate = () => {
    this.frameId = requestAnimationFrame(this.animate);
    const t = (performance.now() - this.startTime) * 0.001;

    // Cinematic camera drift + delicate parallax from pointer
    const pointerLerpX = THREE.MathUtils.lerp(this.lastPointer.x, this.pointer.x, 0.06);
    const pointerLerpY = THREE.MathUtils.lerp(this.lastPointer.y, this.pointer.y, 0.06);
    this.lastPointer.set(pointerLerpX, pointerLerpY);

    // camera position influenced by pointer and slow float
    const camX = Math.sin(t * 0.12) * 1.2 + pointerLerpX * 2.2;
    const camY = 3.2 + Math.cos(t * 0.08) * 0.22 + pointerLerpY * 0.9;
    const camZ = 18 + Math.cos(t * 0.09) * 0.9 - Math.abs(pointerLerpX) * 0.6;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, 2, -4);

    // Root subtle rotation for depth
    this.root.rotation.y += 0.0008;
    this.root.rotation.x += (pointerLerpY * 0.03 - this.root.rotation.x) * 0.04;

    // Particles move: near faster than far
    this.particlesNear.position.z += 0.28;
    this.particlesFar.position.z += 0.08;
    if (this.particlesNear.position.z > 50) this.particlesNear.position.z = -140;
    if (this.particlesFar.position.z > 50) this.particlesFar.position.z = -220;

    // Circuits pulse
    (this.circuits.children || []).forEach((c, i) => {
      if ((c as THREE.Mesh).material) {
        const mat = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.7 + Math.sin(t * 2 + i) * 0.35;
      }
    });

    // Silhouettes: float + subtle rotation, and hover pulse
    this.silhouettes.children.forEach((s: any, idx) => {
      // avoid edges only; slightly move everything for organic feel
      s.position.y += Math.sin(t * 0.6 + idx) * 0.002;
      s.rotation.y += 0.002 + (idx % 5) * 0.0004;

      // hover highlight
      if (this.hoverTarget && (s === this.hoverTarget || s.parent === this.hoverTarget)) {
        // pulse scale gently
        s.scale.lerp(new THREE.Vector3(1.12, 1.12, 1.12), 0.08);
        // emissive pulse for materials
        if ((s as any).material && (s as any).material.emissive) {
          (s.material as THREE.MeshStandardMaterial).emissiveIntensity =
            1.5 + Math.sin(t * 6) * 0.6;
        }
      } else {
        s.scale.lerp(new THREE.Vector3(1, 1, 1), 0.06);
        if ((s as any).material && (s as any).material.emissive) {
          (s.material as THREE.MeshStandardMaterial).emissiveIntensity =
            0.8 + Math.sin(t * (0.8 + idx * 0.02)) * 0.25;
        }
      }
    });

    // Render using composer for bloom & FXAA
    if (!this.prefersReducedMotion) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  };

  // ---------- Events ----------
  @HostListener('window:resize')
  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    // Update FXAA resolution
    const fxaaPass = (this.composer.passes.find((p: any) => p instanceof ShaderPass && (p as any).material?.uniforms?.resolution) as any);
    if (fxaaPass) fxaaPass.material.uniforms['resolution'].value.set(1 / w, 1 / h);
  }

  @HostListener('window:mousemove', ['$event'])
  onPointerMove(e: MouseEvent) {
    // Normalized pointer in [-1,1]
    this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    this.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;

    // Raycast for hover interaction (only test silhouettes)
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const intersects = this.raycaster.intersectObjects(this.silhouettes.children, true);
    if (intersects.length > 0) {
      // pick top-level parent so edges/meshes map together
      const hit = intersects[0].object;
      const parent = hit.parent && hit.parent !== this.silhouettes ? hit.parent : hit;
      this.hoverTarget = parent;
    } else {
      this.hoverTarget = null;
    }
  }

  @HostListener('window:scroll')
  onScroll() {
    // gentle scroll parallax: move root up slightly based on scroll position
    const s = window.scrollY || window.pageYOffset;
    this.root.position.y = THREE.MathUtils.lerp(this.root.position.y, -s * 0.005, 0.08);
  }

  // Pause animation when user tabs away
  private onVisibilityChange = () => {
    if (document.hidden) {
      cancelAnimationFrame(this.frameId);
    } else {
      this.startTime = performance.now();
      this.ngZone.runOutsideAngular(() => this.animate());
    }
  };

  // ---------- Cleanup helpers ----------
  private disposeAll() {
    try {
      this.scene.traverse((obj) => {
        if ((obj as any).geometry) {
          (obj as any).geometry.dispose();
        }
        if ((obj as any).material) {
          const m = (obj as any).material;
          if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
          else m.dispose();
        }
      });
      this.composer?.dispose();
      this.renderer?.dispose();
    } catch (err) {
      console.warn('Error disposing three objects', err);
    }
  }
}
