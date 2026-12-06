'use strict';
/* =========================================================================
   ÁGUA REALISTA (mar)
   Troca apenas o material do oceano criado em agua.js; nada mais é alterado.
   - fim do pisca-pisca: o mar ficava exatamente na mesma altura do terreno
     (cota 0 nas regiões de litoral) e era um plano de só 2 triângulos de 90 km,
     então os dois disputavam cada pixel; agora a superfície sobe alguns
     centímetros (um pouco mais com a altitude) e a malha é fina perto da câmera;
   - fim do padrão repetido/cintilante: ondas em várias escalas e direções,
     com o detalhe fino sumindo com a distância;
   - reflexo do céu por Fresnel, trilha de brilho do Sol/Lua, cor do fundo e
     neblina iguais às do céu (o horizonte emenda com o céu).
   Se algo falhar, o material original volta sozinho.
   ========================================================================= */
(function () {
  if (typeof ocean === 'undefined' || !ocean || !ocean.material || typeof THREE === 'undefined') return;
  const original = ocean.material, originalGeo = ocean.geometry;
  const warn = (e, where) => { if (window.DFS_SAFE && DFS_SAFE.fail) DFS_SAFE.fail('Weather', e, where); else console.error('[DFS][Weather]', where, e); };
  const restore = (e, where) => { ocean.material = original; ocean.geometry = originalGeo; ocean.onBeforeRender = function () {}; ocean.onAfterRender = function () {}; warn(e, where + ' (usando a água original)'); };

  try {
    // quatro camadas de ondas: [tamanho do ladrilho em m, rotação em rad, velocidade em m/s]
    const LAYERS = [[19, 0.61, 1.1], [67, -1.07, 2.0], [173, 1.93, 3.1], [521, -2.45, 4.6]];
    const U = {
      uN: { value: waterNormal },
      uO: { value: LAYERS.map(() => new THREE.Vector2()) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uGlint: { value: new THREE.Color(1, 1, 1) },     // cor/força do brilho do Sol ou da Lua
      uLight: { value: new THREE.Color(1, 1, 1) },     // luz direta que ilumina o corpo d'água
      uTop: skyU.uTop, uHor: skyU.uHorizon,            // mesmas cores do céu (por referência)
      uFogCol: { value: scene.fog.color },
      uFogNear: { value: 2500 }, uFogFar: { value: 30000 },
      uChop: { value: 1 },                             // agitação (vento)
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: U, transparent: true, fog: false, toneMapped: false,
      vertexShader: `
        varying vec3 vW;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          wp.y += 0.06 + max(cameraPosition.y, 0.0) * 0.00025;   // nunca coplanar com o terreno na cota 0
          vW = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D uN; uniform vec2 uO[4];
        uniform vec3 uSunDir, uGlint, uLight, uTop, uHor, uFogCol;
        uniform float uFogNear, uFogFar, uChop;
        varying vec3 vW;
        #include <common>
        #include <logdepthbuf_pars_fragment>
        vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
        vec2 wave(vec2 p, float size, float a, vec2 off) { return rot(texture2D(uN, rot(p, a) / size + off).xy * 2.0 - 1.0, -a); }
        vec3 skyCol(vec3 d) {
          float h = max(d.y, 0.0), zen = pow(h, 0.42);
          vec3 c = mix(uHor, uTop, smoothstep(0.0, 1.0, zen));
          return mix(c, uHor * 1.06, exp(-h * 18.0) * 0.30);
        }
        void main() {
          #include <logdepthbuf_fragment>
          vec3 dv = cameraPosition - vW; float dist = length(dv); vec3 V = dv / dist;
          float fog = smoothstep(uFogNear, uFogFar, dist);
          vec2 p = vW.xz;
          // o detalhe fino some com a distância (sem cintilação) e a ondulação larga permanece
          float f0 = 1.0 - smoothstep(150.0, 1400.0, dist), f1 = 1.0 - smoothstep(900.0, 5000.0, dist);
          float f2 = 1.0 - smoothstep(3500.0, 14000.0, dist), f3 = 1.0 - 0.75 * smoothstep(9000.0, 30000.0, dist);
          float calm = 0.55 + 0.9 * texture2D(uN, p / 3900.0 + uO[3] * 0.13).r;   // manchas de mar mais calmo/mais agitado
          vec2 s = wave(p, 19.0, 0.61, uO[0]) * 0.50 * f0 + wave(p, 67.0, -1.07, uO[1]) * 0.75 * f1
                 + wave(p, 173.0, 1.93, uO[2]) * 0.85 * f2 + wave(p, 521.0, -2.45, uO[3]) * 0.80 * f3;
          s *= 0.30 * uChop * calm;
          vec3 N = normalize(vec3(s.x, 1.0, s.y));
          float nv = clamp(dot(N, V), 0.0, 1.0);
          float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
          vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02; R = normalize(R);
          vec3 refl = skyCol(R) + uGlint * pow(max(dot(R, uSunDir), 0.0), 6.0) * 0.06;
          // corpo d'água: azul profundo, mais esverdeado visto de cima e nas cristas viradas para a luz
          vec3 amb = uHor * 0.55 + uTop * 0.65;
          vec3 lit = amb + uLight * (0.35 + 0.65 * max(uSunDir.y, 0.0));
          float crest = clamp(length(s) * 1.6, 0.0, 1.0) * max(dot(normalize(vec3(s.x, 0.0, s.y) + 1e-5), -V), 0.0);
          vec3 body = mix(vec3(0.010, 0.060, 0.115), vec3(0.030, 0.200, 0.215), clamp(0.22 * V.y + 0.45 * crest, 0.0, 1.0)) * lit;
          vec3 col = mix(body, refl, F);
          // trilha de brilho do Sol/Lua: lobo mais largo ao longe (reflexo contínuo em vez de pontos piscando)
          vec3 H = normalize(V + uSunDir);
          float shin = mix(380.0, 70.0, smoothstep(100.0, 7000.0, dist));
          float sp = pow(max(dot(N, H), 0.0), shin) * mix(1.6, 0.75, smoothstep(100.0, 7000.0, dist));
          float Fh = 0.04 + 0.96 * pow(1.0 - clamp(dot(V, H), 0.0, 1.0), 5.0);
          col += uGlint * sp * (0.25 + 2.2 * Fh) * step(0.0, uSunDir.y);
          col = mix(col, uFogCol, fog);
          float a = max(mix(0.80, 0.99, pow(1.0 - nv, 3.0)), fog);
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });

    const _moon = new THREE.Color(0.62, 0.71, 0.91);
    let checked = false, frames = 0;
    const tick = () => {
      const t = performance.now() / 1000;
      for (let i = 0; i < LAYERS.length; i++) {   // deslocamento de cada camada, sempre em [0,1) para não perder precisão
        const [size, , speed] = LAYERS[i], d = t * speed / size, a = 0.9 + i * 1.7;
        U.uO.value[i].set((d * Math.cos(a)) % 1, (d * Math.sin(a)) % 1);
      }
      const cover = (typeof wx !== 'undefined' && wx && isFinite(wx.cover)) ? Math.min(Math.max(wx.cover, 0), 1) : 0;
      const si = Math.min(Math.max(sun.intensity / 3, 0), 1.1);
      U.uSunDir.value.copy(lightDir);
      U.uLight.value.copy(sun.color).multiplyScalar(si * 0.9);
      const isMoon = typeof sunDir !== 'undefined' && lightDir.dot(sunDir) < 0.999;
      if (isMoon) U.uGlint.value.copy(_moon).multiplyScalar(Math.min(sun.intensity * 2.2, 0.9) * (1 - 0.9 * cover));
      else U.uGlint.value.copy(skyU.uSunColor.value).multiplyScalar(skyU.uSunVis.value);
      U.uFogNear.value = scene.fog.near; U.uFogFar.value = scene.fog.far;
      const kt = (typeof windKt !== 'undefined' && isFinite(windKt)) ? windKt : 8;
      U.uChop.value = 0.75 + Math.min(Math.max(kt, 0), 35) / 35 * 0.9;
    };
    ocean.onBeforeRender = function () { try { tick(); } catch (e) { restore(e, 'água realista'); } };
    ocean.onAfterRender = function (renderer) {   // se o shader não compilar neste aparelho, volta para a água original
      if (checked || ++frames < 2) return;
      try {
        const pr = renderer.properties.get(mat), prog = pr && pr.currentProgram;
        if (prog) { checked = true; if (prog.diagnostics && prog.diagnostics.runnable === false) restore(new Error(prog.diagnostics.programLog || 'shader'), 'água realista'); }
        else if (frames > 120) checked = true;
      } catch (e) { checked = true; }
    };
    // malha fina perto da câmera e larga ao longe: com só 2 triângulos de 90 km a profundidade de cada pixel
    // era interpolada com erro de metros, e o mar ora aparecia, ora sumia sob o terreno (pisca-pisca)
    const half = WATER_SIZE / 2, geo = new THREE.PlaneGeometry(2, 2, 96, 96).rotateX(-Math.PI / 2), gp = geo.attributes.position;
    const spread = (u) => Math.sign(u) * half * Math.pow(Math.abs(u), 2.2);
    for (let i = 0; i < gp.count; i++) gp.setXYZ(i, spread(gp.getX(i)), 0, spread(gp.getZ(i)));
    gp.needsUpdate = true; geo.computeBoundingSphere(); geo.computeBoundingBox();
    ocean.geometry = geo;
    ocean.material = mat;
    window.DFS_AGUA = { material: mat, original, restore: () => restore(new Error('manual'), 'água realista') };
  } catch (e) { restore(e, 'água realista'); }
})();
