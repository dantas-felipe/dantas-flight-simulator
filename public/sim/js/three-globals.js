/* Único arquivo "module": importa o Three.js do CDN e o expõe como variáveis globais
   para os demais arquivos em js/ (que são scripts comuns e compartilham o mesmo escopo). */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';   // permite carregar GLBs comprimidos com gltfpack/meshopt (aviões de 22–26 MB → ~3–6 MB)
window.THREE = THREE;
window.GLTFLoader = GLTFLoader;
window.mergeGeometries = mergeGeometries;
window.MeshoptDecoder = MeshoptDecoder;
window.__aeroReady = true;
