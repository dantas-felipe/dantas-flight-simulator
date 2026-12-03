'use strict';
/* =========================================================================
   RENDERIZADOR, CENA, CÉU
   ========================================================================= */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
let BASE_PR = pixelRatio;
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;   // a sombra é atualizada a cada 2 quadros (metade do custo)
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();
const GPU_NAME = (() => { try { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : ''; } catch (err) { return ''; } })();
window.DFS_GPU = GPU_NAME;
if (/swiftshader|llvmpipe|software|basic render/i.test(GPU_NAME)) setTimeout(() => toast('O navegador está sem aceleração de vídeo (' + GPU_NAME + '). Ative "Usar aceleração de hardware" nas configurações do navegador.', 9), 3500);   // só avisa: a qualidade gráfica é sempre escolha do usuário
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); $('loadErrText').textContent = 'O navegador perdeu o contexto gráfico (pouca memória de vídeo). Reduza a qualidade gráfica e recarregue a página.';
  $('loadErr').classList.remove('hidden');
});

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbcd8f0, 2500, 30000);
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 70000);
const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x5d6b3e, 1.2);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 4000 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const lightDir = new THREE.Vector3(0.5, 0.8, -0.3).normalize();

const skyU = { uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uSunVis: { value: 1 }, uGlow: { value: 0 } };
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
  vertexShader: `varying vec3 vDir; void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vDir = wp.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * wp; }`,
  fragmentShader: `uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunVis; uniform float uGlow; varying vec3 vDir;
    void main() { vec3 d = normalize(vDir); float h = max(d.y, 0.0);
      // gradiente Rayleigh: o azul satura rápido acima do horizonte e há uma faixa de névoa clara rente ao chão
      float zen = pow(clamp(h, 0.0, 1.0), 0.42);
      vec3 col = mix(uHorizon, uTop, smoothstep(0.0, 1.0, zen));
      col = mix(col, uHorizon * 1.06, exp(-h * 18.0) * 0.30);
      float s = max(dot(d, normalize(uSunDir)), 0.0);
      // espalhamento Mie (Henyey-Greenstein): halo largo e suave em volta do Sol
      float mu = dot(d, normalize(uSunDir)), g = 0.78, hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
      col += uSunColor * hg * 0.020 * uSunVis * (0.35 + 0.65 * exp(-h * 3.0));
      col += uSunColor * pow(max(dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5)), 0.0), 5.0) * exp(-h * 5.0) * uGlow * 0.45;
      col += uSunColor * (pow(s, 1500.0) * 9.0 + pow(s, 90.0) * 0.35 + pow(s, 7.0) * 0.12) * uSunVis * step(-0.02, d.y);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(50000, 32, 16), skyMat);
sky.renderOrder = -2; sky.frustumCulled = false; scene.add(sky);
const starsMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
const stars = (() => {
  const r = mulberry32(99), n = 1800, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const th = r() * Math.PI * 2, y = 0.04 + r() * 0.96, rr = Math.sqrt(1 - y * y); a[i * 3] = Math.cos(th) * rr * 45000; a[i * 3 + 1] = y * 45000; a[i * 3 + 2] = Math.sin(th) * rr * 45000; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  const p = new THREE.Points(g, starsMat); p.frustumCulled = false; p.renderOrder = -1; return p;
})();
scene.add(stars);
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat));
let envRT = null, lastEnvT = -99;
function rebuildEnv() { const rt = pmrem.fromScene(envScene, 0.02, 0.1, 200); if (envRT) envRT.dispose(); envRT = rt; scene.environment = rt.texture; lastEnvT = timeOfDay; }
const C = (h) => new THREE.Color(h);
const PAL = {
  night: { top: C(0x040a1c), hor: C(0x18213b), sun: C(0x000000), light: C(0x8fa6d8), li: 0.0, hs: C(0x2a3a66), hg: C(0x0d1014), hi: 0.3 },
  golden: { top: C(0x35589a), hor: C(0xf0a463), sun: C(0xffb36b), light: C(0xffa65c), li: 1.7, hs: C(0x9fb4d8), hg: C(0x5a4a3a), hi: 0.8 },
  day: { top: C(0x2b66cc), hor: C(0xbad6ef), sun: C(0xfff3d6), light: C(0xfff2dc), li: 3.2, hs: C(0xbfd8ff), hg: C(0x5d6b3e), hi: 1.2 },
};
const sunDir = new THREE.Vector3(), skyHor = new THREE.Color();
let timeOfDay = 9.5, night = 0;
