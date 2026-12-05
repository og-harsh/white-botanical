import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

// ============================================================================
// SCENE, CAMERA & RENDERER (Pure Black Studio, Crisp Depth-Tested Rendering)
// ============================================================================
const canvas = document.getElementById('webgl');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#000000');

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 2.2, 11.8);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.6;
controls.minDistance = 4.2;
controls.maxDistance = 20;
controls.target.set(0, 0.45, 0);

const flowerGroup = new THREE.Group();
scene.add(flowerGroup);

// ============================================================================
// CUSTOM GLSL SHADERS (Crisp Depth-Occluded Dots + Organic Growth + Sway)
// ============================================================================
const pointVertexShader = /* glsl */ `
  attribute vec3 aOrigin;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aOrder;

  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;

  float easeOutCubic(float t) {
    return 1.0 - pow(1.0 - t, 3.0);
  }

  void main() {
    // Staggered organic growth from stem bottom -> bud -> unfurling petals
    float localT = clamp((uProgress * 1.42 - aOrder * 0.62) / 0.52, 0.0, 1.0);
    float ease = easeOutCubic(localT);

    vec3 pos = mix(aOrigin, position, ease);

    // Subtle organic unfurl lift during bloom
    float unfurl = sin(localT * 3.14159265) * 0.14 * aOrder;
    pos.y += unfurl;

    // Gentle living breeze (stronger near top of flower, anchored at stem base)
    float heightFactor = clamp((pos.y + 3.6) / 6.5, 0.0, 1.0);
    float sway = sin(uTime * 1.15 + pos.y * 0.45 + pos.x * 0.3) * 0.065 * heightFactor * heightFactor;
    pos.x += sway;
    pos.z += cos(uTime * 0.9 + pos.y * 0.35) * 0.04 * heightFactor * heightFactor;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Crisp perspective point sizing
    float sizeGrow = mix(0.2, 1.0, ease);
    gl_PointSize = aSize * sizeGrow * uPixelRatio * (185.0 / -mvPosition.z);

    // Depth cue: slightly dim very distant back-side dots for 3D readability
    float depthShade = clamp(1.12 - (-mvPosition.z - 8.0) * 0.042, 0.62, 1.08);
    vColor = aColor * depthShade;
    vAlpha = smoothstep(0.0, 0.18, localT);
  }
`;

const pointFragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    // Hard circular cutout so depthWrite works cleanly with zero square overlap
    if (dist > 0.5 || vAlpha < 0.02) discard;

    // Subtle spherical bead highlight inside each dot
    float core = 1.0 - smoothstep(0.28, 0.5, dist);
    vec3 finalColor = vColor * (0.86 + 0.18 * core);

    gl_FragColor = vec4(finalColor, vAlpha);
  }
`;

const lineVertexShader = /* glsl */ `
  attribute vec3 aOrigin;
  attribute vec3 aColor;
  attribute float aOrder;

  uniform float uProgress;
  uniform float uTime;

  varying vec3 vColor;
  varying float vAlpha;

  float easeOutCubic(float t) {
    return 1.0 - pow(1.0 - t, 3.0);
  }

  void main() {
    float localT = clamp((uProgress * 1.42 - aOrder * 0.62) / 0.52, 0.0, 1.0);
    float ease = easeOutCubic(localT);

    vec3 pos = mix(aOrigin, position, ease);
    float heightFactor = clamp((pos.y + 3.6) / 6.5, 0.0, 1.0);
    pos.x += sin(uTime * 1.15 + pos.y * 0.45 + pos.x * 0.3) * 0.065 * heightFactor * heightFactor;
    pos.z += cos(uTime * 0.9 + pos.y * 0.35) * 0.04 * heightFactor * heightFactor;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    vColor = aColor;
    vAlpha = smoothstep(0.05, 0.35, localT) * 0.32;
  }
`;

const lineFragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha < 0.01) discard;
    gl_FragColor = vec4(vColor, vAlpha);
  }
`;

const uniforms = {
  uProgress: { value: 0 },
  uTime: { value: 0 },
  uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) }
};

const pointMaterial = new THREE.ShaderMaterial({
  vertexShader: pointVertexShader,
  fragmentShader: pointFragmentShader,
  uniforms,
  transparent: false,
  depthTest: true,
  depthWrite: true
});

const lineMaterial = new THREE.ShaderMaterial({
  vertexShader: lineVertexShader,
  fragmentShader: lineFragmentShader,
  uniforms,
  transparent: true,
  depthTest: true,
  depthWrite: false
});

// ============================================================================
// BOTANICAL GEOMETRY BUILDER (With 3D Local Transform & Realistic Shading)
// ============================================================================
class BotanicalBuilder {
  constructor() {
    this.positions = [];
    this.origins = [];
    this.colors = [];
    this.sizes = [];
    this.orders = [];

    this.linePositions = [];
    this.lineOrigins = [];
    this.lineColors = [];
    this.lineOrders = [];
  }

  addPoint(x, y, z, ox, oy, oz, r, g, b, size = 0.2, order = 0.5) {
    this.positions.push(x, y, z);
    this.origins.push(ox, oy, oz);
    this.colors.push(r, g, b);
    this.sizes.push(size);
    this.orders.push(order);
  }

  addLine(p1, p2, o1, o2, c1, c2, ord1, ord2) {
    this.linePositions.push(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    this.lineOrigins.push(o1[0], o1[1], o1[2], o2[0], o2[1], o2[2]);
    this.lineColors.push(c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]);
    this.lineOrders.push(ord1, ord2);
  }

  // Transform a local point by scale, Euler rotation, and translation
  transform(lx, ly, lz, cfg) {
    const v = new THREE.Vector3(lx * cfg.scale, ly * cfg.scale, lz * cfg.scale);
    if (cfg.quat) v.applyQuaternion(cfg.quat);
    v.x += cfg.x;
    v.y += cfg.y;
    v.z += cfg.z;
    return v;
  }

  // Realistic White Petal Color Ramp:
  // shadowFactor (0 = deep core shadow, 1 = outer bright rim)
  // tint: 'pearl' | 'ivory' | 'moonstone' | 'alabaster'
  whiteShade(u, vEdge, layerNorm, tint = 'pearl') {
    // Base-to-tip lighting + edge rim light + outer layer brightness
    const baseShadow = 0.28 + 0.58 * Math.pow(u, 0.72);
    const rimLight = 0.18 * Math.pow(vEdge, 2.2);
    const layerLight = 0.72 + 0.28 * layerNorm;
    const lum = Math.min(0.98, (baseShadow + rimLight) * layerLight);

    if (tint === 'ivory') {
      // Warm creamy shadow -> porcelain white tip
      const r = lum * (0.95 + 0.05 * u);
      const g = lum * (0.93 + 0.06 * u);
      const b = lum * (0.86 + 0.12 * u);
      return [r, g, b];
    } else if (tint === 'moonstone') {
      // Cool misty blue-silver shadow -> icy white edge (for Hydrangea)
      const r = lum * (0.76 + 0.22 * u);
      const g = lum * (0.86 + 0.13 * u);
      const b = lum * (0.98 + 0.02 * u);
      return [r, g, b];
    } else if (tint === 'alabaster') {
      // Soft sage-tinted base -> crisp pure white petals (for Lily)
      const baseGreen = Math.max(0, 1.0 - u * 3.0) * 0.16;
      const r = lum * (0.86 + 0.14 * u) - baseGreen * 0.35;
      const g = lum * (0.90 + 0.10 * u) + baseGreen * 0.2;
      const b = lum * (0.88 + 0.12 * u) - baseGreen * 0.3;
      return [Math.max(0.08, r), Math.min(1, g), Math.max(0.08, b)];
    } else {
      // Classic Pearl: cool slate-silver core shadow -> luminous silky white edge
      const r = lum * (0.86 + 0.14 * u);
      const g = lum * (0.89 + 0.11 * u);
      const b = lum * (0.95 + 0.05 * u);
      return [r, g, b];
    }
  }

  // Curved botanical stem from (bx, by, bz) up to head (tx, ty, tz)
  addStem(bx, by, bz, tx, ty, tz, bendX = 0.15, bendZ = 0.1, thickness = 0.055, withLeaves = true) {
    const mx = (bx + tx) * 0.5 + bendX;
    const my = (by + ty) * 0.5;
    const mz = (bz + tz) * 0.5 + bendZ;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(bx, by, bz),
      new THREE.Vector3(mx, my, mz),
      new THREE.Vector3(tx, ty, tz)
    );

    const steps = 95;
    let prev = null;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = curve.getPoint(t);
      const order = t * 0.35;

      // Cylindrical stem thickness with 5 dots around circumference
      const rings = 5;
      for (let k = 0; k < rings; k++) {
        const ang = (k / rings) * Math.PI * 2 + t * 2.0;
        const rad = thickness * (1.15 - t * 0.35);
        const px = p.x + Math.cos(ang) * rad;
        const pz = p.z + Math.sin(ang) * rad;
        const shade = 0.65 + 0.35 * Math.cos(ang - 0.8);
        const r = (0.12 + t * 0.12) * shade;
        const g = (0.38 + t * 0.26) * shade;
        const b = (0.14 + t * 0.12) * shade;
        this.addPoint(px, p.y, pz, bx, by, bz, r, g, b, 0.21, order);
      }

      const c = [0.16 + t * 0.1, 0.45 + t * 0.22, 0.18 + t * 0.1];
      if (prev) {
        this.addLine(prev, [p.x, p.y, p.z], [bx, by, bz], [bx, by, bz], c, c, order, order);
      }
      prev = [p.x, p.y, p.z];
    }

    if (withLeaves) {
      for (let lf = 0; lf < 2; lf++) {
        const attachT = 0.34 + lf * 0.24;
        const base = curve.getPoint(attachT);
        const side = lf === 0 ? 1 : -1;
        const yaw = side * 0.9 + bendX;

        for (let u = 0; u <= 22; u++) {
          const ut = u / 22;
          const width = Math.sin(ut * Math.PI) * 0.34;
          for (let v = -5; v <= 5; v++) {
            const vt = v / 5;
            const lx = ut * 1.25;
            const ly = Math.sin(ut * Math.PI * 0.72) * 0.35 - ut * ut * 0.24 + Math.abs(vt) * 0.06;
            const lz = vt * width;

            const cosY = Math.cos(yaw);
            const sinY = Math.sin(yaw);
            const wx = base.x + lx * cosY - lz * sinY;
            const wy = base.y + ly;
            const wz = base.z + lx * sinY + lz * cosY;

            const vein = 1.0 - Math.abs(vt);
            const edge = Math.abs(vt);
            const r = 0.12 + ut * 0.14 + edge * 0.08;
            const g = 0.36 + ut * 0.28 + vein * 0.12;
            const b = 0.16 + ut * 0.12 + edge * 0.06;
            this.addPoint(wx, wy, wz, base.x, base.y, base.z, r, g, b, 0.18, 0.25 + ut * 0.25);
          }
        }
      }
    }
  }

  // ==========================================================================
  // 1. REALISTIC WHITE GARDEN ROSE (9 Phyllotaxis Whorls + Ruffled Edges)
  // ==========================================================================
  addWhiteRose(cfg) {
    const origin = [cfg.x, cfg.y - 0.15, cfg.z];
    const totalPetals = 54;
    const goldenAngle = 2.39996323; // 137.508 deg

    // Golden-ivory stamen core tucked deep inside
    for (let i = 0; i < 140; i++) {
      const t = i / 140;
      const r = Math.sqrt(t) * 0.24;
      const a = i * goldenAngle;
      const v = this.transform(Math.cos(a) * r, 0.18 + (1 - t) * 0.18, Math.sin(a) * r, cfg);
      this.addPoint(v.x, v.y, v.z, ...origin, 0.88, 0.78, 0.45, 0.17, 0.36);
    }

    for (let p = 0; p < totalPetals; p++) {
      const layerNorm = p / totalPetals; // 0 = tight inner bud, 1 = wide outer petals
      const angle = p * goldenAngle;
      const baseR = 0.12 + Math.pow(layerNorm, 1.15) * 0.62;
      const petalLen = 0.68 + layerNorm * 0.92;
      const petalW = 0.36 + layerNorm * 0.62;
      const openTilt = 0.18 + Math.pow(layerNorm, 1.25) * 1.18;

      const uSteps = 16;
      const vSteps = 14;
      let prevRow = [];

      for (let u = 0; u <= uSteps; u++) {
        const ut = u / uSteps;
        const curRow = [];

        // Rose petal silhouette: broad rounded top with subtle heart-notch & ruffle
        const widthProfile = Math.sin(Math.pow(ut, 0.78) * Math.PI);
        const curW = widthProfile * petalW;

        for (let v = 0; v <= vSteps; v++) {
          const vt = (v / vSteps) * 2 - 1; // -1..1
          const vAbs = Math.abs(vt);

          // Cupping inward + outward reflex curl at the upper lip of outer petals
          const cup = (1.0 - vt * vt) * 0.26 * (1.0 - layerNorm * 0.35);
          const lipCurl = Math.pow(ut, 2.8) * (0.14 + layerNorm * 0.38);
          const ruffle = Math.sin(vt * Math.PI * 2.5 + p * 1.7) * 0.045 * ut * ut * layerNorm;

          const localX = vt * curW;
          const distOut = baseR + ut * petalLen * Math.sin(openTilt) + lipCurl - cup;
          const localY =
            Math.sin(ut * Math.PI * 0.62) * petalLen * Math.cos(openTilt * 0.65) -
            Math.pow(ut, 3.0) * 0.28 * layerNorm +
            ruffle;

          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const rx = localX * cosA - distOut * sinA;
          const rz = localX * sinA + distOut * cosA;

          const world = this.transform(rx, localY, rz, cfg);
          const [r, g, b] = this.whiteShade(ut, vAbs, layerNorm, 'ivory');
          const order = 0.35 + layerNorm * 0.45 + ut * 0.15;

          this.addPoint(world.x, world.y, world.z, ...origin, r, g, b, 0.2, order);
          curRow.push([world.x, world.y, world.z, r, g, b, order]);

          // Delicate petal veins & top rim contour
          if (prevRow[v] && (v === 0 || v === vSteps || v % 4 === 0)) {
            const pr = prevRow[v];
            this.addLine(
              [pr[0], pr[1], pr[2]],
              [world.x, world.y, world.z],
              origin,
              origin,
              [pr[3], pr[4], pr[5]],
              [r, g, b],
              pr[6],
              order
            );
          }
        }
        prevRow = curRow;
      }
    }
  }

  // ==========================================================================
  // 2. REALISTIC WHITE SPIDER LILY (Lycoris Albiflora — Multi-Floret Umbel)
  // ==========================================================================
  addSpiderLily(cfg) {
    const origin = [cfg.x, cfg.y - 0.15, cfg.z];
    const florets = 7;

    for (let f = 0; f < florets; f++) {
      const fAngle = (f / florets) * Math.PI * 2;
      const isCenter = f === 0;
      const fTilt = isCenter ? 0.12 : 0.72 + (f % 2) * 0.15;
      const fBase = new THREE.Vector3(
        isCenter ? 0 : Math.cos(fAngle) * 0.34,
        isCenter ? 0.25 : 0.08,
        isCenter ? 0 : Math.sin(fAngle) * 0.34
      );
      const fQuat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(Math.sin(fAngle) * fTilt, fAngle, -Math.cos(fAngle) * fTilt)
      );

      // 6 narrow wavy recurved ribbon petals per floret
      for (let p = 0; p < 6; p++) {
        const pAng = (p / 6) * Math.PI * 2;
        const uSteps = 32;
        const vSteps = 4;
        let prevCenter = null;

        for (let u = 0; u <= uSteps; u++) {
          const ut = u / uSteps;
          const r = ut * 1.48;
          // Iconic spider-lily arch & dramatic backward curl at tip
          const archY = Math.sin(ut * Math.PI * 0.85) * 0.52 - Math.pow(ut, 2.35) * 0.92;
          const crinkle = Math.sin(ut * 22.0 + p) * 0.045 * Math.sin(ut * Math.PI);
          const halfW = Math.sin(Math.pow(ut, 0.7) * Math.PI) * 0.11;

          for (let v = -vSteps / 2; v <= vSteps / 2; v++) {
            const vt = v / (vSteps / 2);
            const lx = Math.cos(pAng) * r - Math.sin(pAng) * (vt * halfW + crinkle);
            const lz = Math.sin(pAng) * r + Math.cos(pAng) * (vt * halfW + crinkle);
            const ly = archY + Math.abs(vt) * 0.025;

            const lv = new THREE.Vector3(lx, ly, lz).applyQuaternion(fQuat).add(fBase);
            const world = this.transform(lv.x, lv.y, lv.z, cfg);

            const [cr, cg, cb] = this.whiteShade(ut, Math.abs(vt), 0.85, 'pearl');
            const order = 0.38 + ut * 0.42;
            this.addPoint(world.x, world.y, world.z, ...origin, cr, cg, cb, 0.175, order);

            if (v === 0) {
              if (prevCenter) {
                this.addLine(
                  prevCenter,
                  [world.x, world.y, world.z],
                  origin,
                  origin,
                  [cr, cg, cb],
                  [cr, cg, cb],
                  order,
                  order
                );
              }
              prevCenter = [world.x, world.y, world.z];
            }
          }
        }
      }

      // 6 ultra-long sweeping hair-like stamens with glowing pale-gold anther tips
      for (let s = 0; s < 6; s++) {
        const sAng = (s / 6) * Math.PI * 2 + 0.25;
        let prev = null;
        for (let u = 0; u <= 30; u++) {
          const ut = u / 30;
          const r = ut * 2.15;
          // Graceful sweeping upward curve
          const ly = 0.15 + Math.sin(ut * Math.PI * 0.65) * 1.15 + Math.pow(ut, 2.2) * 0.75;
          const lx = Math.cos(sAng) * r;
          const lz = Math.sin(sAng) * r;

          const lv = new THREE.Vector3(lx, ly, lz).applyQuaternion(fQuat).add(fBase);
          const world = this.transform(lv.x, lv.y, lv.z, cfg);
          const isAnther = u >= 28;
          const cr = isAnther ? 1.0 : 0.72 + ut * 0.26;
          const cg = isAnther ? 0.92 : 0.76 + ut * 0.22;
          const cb = isAnther ? 0.52 : 0.82 + ut * 0.18;
          const sz = isAnther ? 0.3 : 0.14;
          const order = 0.45 + ut * 0.5;

          this.addPoint(world.x, world.y, world.z, ...origin, cr, cg, cb, sz, order);
          if (prev) {
            this.addLine(prev, [world.x, world.y, world.z], origin, origin, [cr, cg, cb], [cr, cg, cb], order, order);
          }
          prev = [world.x, world.y, world.z];
        }
      }
    }
  }

  // ==========================================================================
  // 3. REALISTIC WHITE DAHLIA (Phyllotaxis Center + 110 Layered Cupped Petals)
  // ==========================================================================
  addWhiteDahlia(cfg) {
    const origin = [cfg.x, cfg.y - 0.1, cfg.z];
    const goldenAngle = 2.39996323;

    // Dense phyllotaxis golden-champagne heart
    for (let i = 0; i < 650; i++) {
      const t = i / 650;
      const r = Math.sqrt(t) * 0.58;
      const a = i * goldenAngle;
      const domeY = Math.cos(t * Math.PI * 0.5) * 0.24;
      const v = this.transform(Math.cos(a) * r, domeY, Math.sin(a) * r, cfg);

      const coreShadow = 0.45 + 0.55 * t;
      this.addPoint(
        v.x,
        v.y,
        v.z,
        ...origin,
        0.92 * coreShadow,
        0.82 * coreShadow,
        0.48 * coreShadow,
        0.19,
        0.34 + t * 0.15
      );
    }

    // 108 overlapping pointed petals in Fibonacci spiral
    const petalCount = 108;
    for (let p = 0; p < petalCount; p++) {
      const layerNorm = p / petalCount;
      const angle = p * goldenAngle;
      const startR = 0.38 + layerNorm * 0.42;
      const len = 0.65 + layerNorm * 1.15;
      const maxW = 0.18 + layerNorm * 0.16;
      const tilt = 0.35 + layerNorm * 1.25; // inner upright, outer splayed wide

      const uSteps = 14;
      const vSteps = 6;
      let prevMid = null;

      for (let u = 0; u <= uSteps; u++) {
        const ut = u / uSteps;
        const w = Math.sin(Math.pow(ut, 0.75) * Math.PI) * maxW;

        for (let v = -vSteps / 2; v <= vSteps / 2; v++) {
          const vt = v / (vSteps / 2);
          const vAbs = Math.abs(vt);

          const cup = (1 - vt * vt) * 0.08;
          const r = startR + ut * len * Math.sin(tilt);
          const ly =
            Math.sin(ut * Math.PI * 0.6) * len * Math.cos(tilt) -
            Math.pow(ut, 2.2) * 0.22 * layerNorm +
            cup;

          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const lx = vt * w * cosA - r * sinA;
          const lz = vt * w * sinA + r * cosA;

          const world = this.transform(lx, ly, lz, cfg);
          const [cr, cg, cb] = this.whiteShade(ut, vAbs, layerNorm, 'ivory');
          const order = 0.38 + layerNorm * 0.42 + ut * 0.16;

          this.addPoint(world.x, world.y, world.z, ...origin, cr, cg, cb, 0.18, order);
          if (v === 0) {
            if (prevMid) {
              this.addLine(prevMid, [world.x, world.y, world.z], origin, origin, [cr, cg, cb], [cr, cg, cb], order, order);
            }
            prevMid = [world.x, world.y, world.z];
          }
        }
      }
    }
  }

  // ==========================================================================
  // 4. REALISTIC WHITE CASABLANCA LILY (6 Recurved Trumpet Petals + Stamens)
  // ==========================================================================
  addWhiteLily(cfg) {
    const origin = [cfg.x, cfg.y - 0.1, cfg.z];

    for (let p = 0; p < 6; p++) {
      const angle = (p / 6) * Math.PI * 2;
      const isOuter = p % 2 === 0;
      const uSteps = 28;
      const vSteps = 14;
      let prevRow = [];

      for (let u = 0; u <= uSteps; u++) {
        const ut = u / uSteps;
        const curRow = [];
        const width = Math.sin(Math.pow(ut, 0.72) * Math.PI) * (isOuter ? 0.56 : 0.48);

        for (let v = 0; v <= vSteps; v++) {
          const vt = (v / vSteps) * 2 - 1;
          const vAbs = Math.abs(vt);

          // Graceful lily trumpet arch with pointed recurved tip & midrib crease
          const midrib = -Math.exp(-vt * vt * 12.0) * 0.06 * Math.sin(ut * Math.PI);
          const ruffle = Math.sin(ut * 14.0) * 0.03 * vAbs * vAbs;
          const dist = ut * 2.15;
          const ly =
            Math.sin(ut * Math.PI * 0.78) * 1.18 -
            Math.pow(ut, 2.55) * 0.92 +
            midrib +
            ruffle +
            (isOuter ? -0.05 : 0.05);

          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const lx = vt * width * cosA - dist * sinA;
          const lz = vt * width * sinA + dist * cosA;

          const world = this.transform(lx, ly, lz, cfg);
          const [cr, cg, cb] = this.whiteShade(ut, vAbs, isOuter ? 0.92 : 0.8, 'alabaster');
          const order = 0.36 + ut * 0.48;

          this.addPoint(world.x, world.y, world.z, ...origin, cr, cg, cb, 0.19, order);
          curRow.push([world.x, world.y, world.z, cr, cg, cb, order]);

          if (prevRow[v] && (v === 0 || v === vSteps || v === vSteps / 2)) {
            const pr = prevRow[v];
            this.addLine(
              [pr[0], pr[1], pr[2]],
              [world.x, world.y, world.z],
              origin,
              origin,
              [pr[3], pr[4], pr[5]],
              [cr, cg, cb],
              pr[6],
              order
            );
          }
        }
        prevRow = curRow;
      }
    }

    // 6 graceful lily stamens with warm amber-gold pollen anthers
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2 + 0.52;
      let prev = null;
      for (let t = 0; t <= 22; t++) {
        const tt = t / 22;
        const r = Math.sin(tt * Math.PI * 0.6) * 0.52;
        const ly = tt * 1.45;
        const v = this.transform(Math.cos(a) * r, ly, Math.sin(a) * r, cfg);

        const isTip = t >= 20;
        const cr = isTip ? 0.95 : 0.75 + tt * 0.2;
        const cg = isTip ? 0.76 : 0.85 + tt * 0.12;
        const cb = isTip ? 0.28 : 0.65 + tt * 0.2;
        const order = 0.45 + tt * 0.45;

        this.addPoint(v.x, v.y, v.z, ...origin, cr, cg, cb, isTip ? 0.34 : 0.15, order);
        if (prev) {
          this.addLine(prev, [v.x, v.y, v.z], origin, origin, [cr, cg, cb], [cr, cg, cb], order, order);
        }
        prev = [v.x, v.y, v.z];
      }
    }
  }

  // ==========================================================================
  // 5. REALISTIC WHITE HYDRANGEA (85 Individual 4-Petal Florets on Dome)
  // ==========================================================================
  addWhiteHydrangea(cfg) {
    const origin = [cfg.x, cfg.y - 0.15, cfg.z];
    const floretCount = 86;
    const goldenAngle = 2.39996323;
    const domeRadius = 1.48;

    for (let f = 0; f < floretCount; f++) {
      // Fibonacci hemisphere / upper sphere distribution
      const t = (f + 0.5) / floretCount;
      const phi = Math.acos(1 - t * 1.42); // covers top & upper sides naturally
      const theta = f * goldenAngle;

      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.cos(phi);
      const nz = Math.sin(phi) * Math.sin(theta);

      const jitter = 0.94 + Math.sin(f * 13.7) * 0.08;
      const center = new THREE.Vector3(nx * domeRadius * jitter, ny * domeRadius * jitter + 0.4, nz * domeRadius * jitter);
      const up = new THREE.Vector3(0, 1, 0);
      const normal = new THREE.Vector3(nx, ny, nz).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(up, normal);

      // Tiny pearl bud in center of each floret
      const budW = this.transform(center.x, center.y, center.z, cfg);
      this.addPoint(budW.x, budW.y, budW.z, ...origin, 0.72, 0.82, 0.88, 0.24, 0.42 + t * 0.35);

      // 4 rounded diamond petals per floret
      const floretSpin = f * 0.8;
      const heightShade = 0.58 + 0.42 * ((ny + 0.5) / 1.5);

      for (let p = 0; p < 4; p++) {
        const pAng = (p / 4) * Math.PI * 2 + floretSpin;
        for (let u = 1; u <= 8; u++) {
          const ut = u / 8;
          const halfW = Math.sin(ut * Math.PI) * 0.21;
          for (let v = -3; v <= 3; v++) {
            const vt = v / 3;
            const r = ut * 0.36;
            const lx = Math.cos(pAng) * r - Math.sin(pAng) * (vt * halfW);
            const lz = Math.sin(pAng) * r + Math.cos(pAng) * (vt * halfW);
            const ly = Math.sin(ut * Math.PI) * 0.07 - Math.abs(vt) * 0.03;

            const lv = new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(center);
            const world = this.transform(lv.x, lv.y, lv.z, cfg);

            const [cr, cg, cb] = this.whiteShade(ut, Math.abs(vt), heightShade, 'moonstone');
            const order = 0.4 + t * 0.4 + ut * 0.14;
            this.addPoint(world.x, world.y, world.z, ...origin, cr, cg, cb, 0.185, order);
          }
        }
      }
    }
  }

  buildMeshes() {
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    pGeo.setAttribute('aOrigin', new THREE.Float32BufferAttribute(this.origins, 3));
    pGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(this.colors, 3));
    pGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(this.sizes, 1));
    pGeo.setAttribute('aOrder', new THREE.Float32BufferAttribute(this.orders, 1));

    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.Float32BufferAttribute(this.linePositions, 3));
    lGeo.setAttribute('aOrigin', new THREE.Float32BufferAttribute(this.lineOrigins, 3));
    lGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(this.lineColors, 3));
    lGeo.setAttribute('aOrder', new THREE.Float32BufferAttribute(this.lineOrders, 1));

    const group = new THREE.Group();
    group.add(new THREE.Points(pGeo, pointMaterial));
    group.add(new THREE.LineSegments(lGeo, lineMaterial));
    return group;
  }
}

// Helper for 3D Euler orientation
function makeCfg(x, y, z, scale = 1, rx = 0, ry = 0, rz = 0) {
  return {
    x,
    y,
    z,
    scale,
    quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz))
  };
}

// ============================================================================
// FLOWER COMPOSITIONS
// ============================================================================
const TITLES = {
  rose: 'WHITE ROSE · POINT LINES',
  spider: 'WHITE SPIDER LILY · POINT LINES',
  dahlia: 'WHITE DAHLIA · POINT LINES',
  lily: 'WHITE LILY · POINT LINES',
  hydrangea: 'WHITE HYDRANGEA · POINT LINES',
  bouquet: 'WHITE BOUQUET · POINT LINES'
};

function createArrangement(type) {
  const b = new BotanicalBuilder();

  if (type === 'rose') {
    b.addStem(0, -3.5, 0, 0, 0.55, 0, 0.22, 0.12, 0.06, true);
    b.addWhiteRose(makeCfg(0, 0.65, 0, 1.35, 0.25, 0, 0));
  } else if (type === 'spider') {
    // Cluster of 3 spider lily stems like in the video
    b.addStem(0, -3.5, 0, 0, 0.95, 0, 0.1, 0.08, 0.055, false);
    b.addSpiderLily(makeCfg(0, 1.0, 0, 1.15, 0.05, 0, 0));

    b.addStem(-0.18, -3.5, 0.1, -1.35, 0.25, 0.45, -0.35, 0.15, 0.045, false);
    b.addSpiderLily(makeCfg(-1.35, 0.3, 0.45, 0.85, 0.2, 0.6, 0.25));

    b.addStem(0.18, -3.5, -0.1, 1.3, 0.35, -0.35, 0.35, -0.15, 0.045, false);
    b.addSpiderLily(makeCfg(1.3, 0.4, -0.35, 0.82, -0.15, 1.2, -0.25));
  } else if (type === 'dahlia') {
    // 3-head sculptural arrangement inspired by the video's sunflower shot
    b.addStem(0, -3.6, 0, 0.05, 1.1, 0.1, 0.15, 0.05, 0.065, true);
    b.addWhiteDahlia(makeCfg(0.05, 1.15, 0.15, 1.18, 0.95, 0.15, 0));

    b.addStem(-0.2, -3.6, 0.15, -1.25, -0.15, 0.65, -0.35, 0.2, 0.055, false);
    b.addWhiteDahlia(makeCfg(-1.25, -0.1, 0.7, 0.82, 1.05, -0.45, 0.2));

    b.addStem(0.2, -3.6, -0.1, 1.25, 0.15, -0.25, 0.35, -0.1, 0.055, false);
    b.addWhiteDahlia(makeCfg(1.25, 0.2, -0.2, 0.78, 0.9, 0.55, -0.2));
  } else if (type === 'lily') {
    b.addStem(0, -3.5, 0, 0, 0.85, 0, -0.18, 0.1, 0.055, true);
    b.addWhiteLily(makeCfg(0, 0.95, 0, 1.15, 0.35, 0.2, 0));

    b.addStem(-0.15, -3.5, 0.1, -1.25, 0.15, 0.5, -0.35, 0.15, 0.045, false);
    b.addWhiteLily(makeCfg(-1.25, 0.2, 0.5, 0.78, 0.55, -0.6, 0.35));
  } else if (type === 'hydrangea') {
    b.addStem(0, -3.5, 0, 0, 0.45, 0, 0.15, 0.08, 0.068, true);
    b.addWhiteHydrangea(makeCfg(0, 0.55, 0, 1.25, 0.15, 0, 0));
  } else {
    // WHITE BOUQUET: Lush florist composition with 5 distinct white flowers
    // 1. Center-back Spider Lily
    b.addStem(0, -3.6, 0, -0.35, 1.75, -0.35, -0.15, -0.1, 0.045, false);
    b.addSpiderLily(makeCfg(-0.35, 1.8, -0.35, 0.82, 0.18, 0.2, 0.15));

    // 2. Right-top Hydrangea dome
    b.addStem(0.15, -3.6, 0.05, 1.25, 1.05, -0.2, 0.35, -0.1, 0.055, false);
    b.addWhiteHydrangea(makeCfg(1.25, 1.1, -0.2, 0.82, 0.25, 0.4, -0.3));

    // 3. Left-front Grand White Rose
    b.addStem(-0.15, -3.6, 0.1, -1.15, 0.35, 0.65, -0.35, 0.2, 0.055, true);
    b.addWhiteRose(makeCfg(-1.15, 0.4, 0.7, 0.88, 0.65, -0.45, 0.28));

    // 4. Right-front Cupped White Rose
    b.addStem(0.12, -3.6, 0.12, 0.85, -0.05, 0.85, 0.25, 0.25, 0.05, true);
    b.addWhiteRose(makeCfg(0.85, 0.0, 0.9, 0.84, 0.72, 0.5, -0.25));

    // 5. Center-front Casablanca White Lily
    b.addStem(0, -3.6, 0.08, -0.05, 0.75, 0.62, 0.05, 0.18, 0.048, false);
    b.addWhiteLily(makeCfg(-0.05, 0.82, 0.68, 0.75, 0.82, 0.1, 0.05));
  }

  return b.buildMeshes();
}

// ============================================================================
// STATE MANAGEMENT & UI INTERACTIONS
// ============================================================================
let activeMesh = null;
let currentType = 'bouquet';
let growthProgress = 0;

function loadFlower(type) {
  currentType = type;
  document.getElementById('flower-title').textContent = TITLES[type];

  if (activeMesh) {
    activeMesh.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
    });
    flowerGroup.remove(activeMesh);
  }

  activeMesh = createArrangement(type);
  flowerGroup.add(activeMesh);
  growthProgress = 0;
  uniforms.uProgress.value = 0;
}

loadFlower('bouquet');

document.querySelectorAll('.flower-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.flower-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    loadFlower(btn.dataset.flower);
  });
});

document.getElementById('btn-bloom').addEventListener('click', () => {
  growthProgress = 0;
  uniforms.uProgress.value = 0;
});

const rotateBtn = document.getElementById('btn-rotate');
rotateBtn.addEventListener('click', () => {
  controls.autoRotate = !controls.autoRotate;
  rotateBtn.classList.toggle('active', controls.autoRotate);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, 2);
});

// ============================================================================
// RENDER LOOP
// ============================================================================
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  uniforms.uTime.value = clock.getElapsedTime();

  if (growthProgress < 1.0) {
    growthProgress = Math.min(1.0, growthProgress + dt * 0.36);
    uniforms.uProgress.value = growthProgress;
  }

  controls.update();
  renderer.render(scene, camera);
}

animate();