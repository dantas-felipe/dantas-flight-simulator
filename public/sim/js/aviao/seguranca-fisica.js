'use strict';
/* V11.6 Numerical safety: impede NaN/Infinity de contaminarem o estado físico. */
const DFS_PHYSICS_GUARD = (() => {
  let faults = 0, last = null;
  function finite(x, fallback=0) { return Number.isFinite(x) ? x : fallback; }
  function vec3(v, fallback=0) {
    if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
      if (v) v.set(fallback, fallback, fallback);
      faults++; return false;
    }
    return true;
  }
  function state(P) {
    const scalars=['thr','pf','rpm','fuel','alpha','beta','alphaDot','betaDot','ias','tas','gs','mach','dynamicPressure','nz','ay'];
    for (const k of scalars) if (!Number.isFinite(P[k])) { P[k]=0; faults++; last=k; }
    vec3(P.pos); vec3(P.vel); vec3(P.w); vec3(P.airVelocity); vec3(P.windVelocity); vec3(P.airBody);
    if (!Number.isFinite(P.q?.x)||!Number.isFinite(P.q?.y)||!Number.isFinite(P.q?.z)||!Number.isFinite(P.q?.w)) { P.q.identity(); faults++; last='q'; }
    return faults === 0;
  }
  function report() { return { faults, last }; }
  return { finite, vec3, state, report };
})();
window.DFS_PHYSICS_GUARD = DFS_PHYSICS_GUARD;
