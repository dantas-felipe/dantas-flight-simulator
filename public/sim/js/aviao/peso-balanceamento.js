'use strict';
/* =========================================================================
   PESO E BALANCEAMENTO
   Modelo de estações simplificado, mas fisicamente acoplado ao centro de
   gravidade. As massas são configuráveis sem alterar a carga estrutural base.
   Eixo longitudinal: +x = para trás a partir do CG de referência.
   ========================================================================= */
const DFS_WB = (() => {
  const profiles = {
    c172: {
      datum: 0, cgRef: 0,
      emptyMass: 762,
      emptyArm: 0.02,
      fuelArm: 0.05,
      stations: {
        pilot: { arm: -0.16, max: 120 },
        copilot: { arm: -0.16, max: 120 },
        rear: { arm: 0.28, max: 160 },
        baggage: { arm: 0.72, max: 54 },
      },
      cgMin: -0.04, cgMax: 0.34, maxMass: 1157,
      cgRefNorm: 0.02 / 1.49,
    },
    pa46: {
      datum: 0, cgRef: 0,
      emptyMass: 1550,
      emptyArm: 0.03,
      fuelArm: 0.06,
      stations: {
        pilot: { arm: -0.20, max: 120 },
        copilot: { arm: -0.20, max: 120 },
        rear: { arm: 0.20, max: 360 },
        baggage: { arm: 0.65, max: 45 },   // 100 lb
      },
      cgMin: -0.08, cgMax: 0.38, maxMass: 2310,   // MTOW 5.092 lb
      cgRefNorm: 0.03 / 1.50,
    }
  };

  const load = {
    pilot: 82,
    copilot: 0,
    rear: 0,
    baggage: 10,
  };

  function profile() {
    return profiles[window.DFS_CURRENT_AIRCRAFT || 'c172'] || profiles.c172;
  }

  function compute(fuelFrac, ac) {
    const p = profile();
    const fuel = (ac.mf || 0) * clamp(fuelFrac, 0, 1);
    let mass = p.emptyMass + fuel;
    let moment = p.emptyMass * p.emptyArm + fuel * p.fuelArm;
    for (const [key, spec] of Object.entries(p.stations)) {
      const m = clamp(Number(load[key]) || 0, 0, spec.max);
      mass += m;
      moment += m * spec.arm;
    }
    const cg = mass > 0 ? moment / mass : p.emptyArm;
    const cgNorm = cg / Math.max(ac.c || 1, 0.01);
    return {
      mass, fuelMass: fuel, cg, cgNorm,
      min: p.cgMin, max: p.cgMax, maxMass: p.maxMass, cgRefNorm: p.cgRefNorm,
      cgWithin: cgNorm >= p.cgMin && cgNorm <= p.cgMax,
      weightWithin: mass <= p.maxMass,
      within: cgNorm >= p.cgMin && cgNorm <= p.cgMax && mass <= p.maxMass,
      stations: Object.fromEntries(Object.entries(p.stations).map(([k,s]) => [k, { kg: clamp(Number(load[k]) || 0, 0, s.max), arm: s.arm }]))
    };
  }

  function apply(ac, P) {
    const wb = compute(P.fuel, ac);
    ac.mass = wb.mass;
    P.mass = wb.mass;
    P.cg = wb.cg;
    P.cgNorm = wb.cgNorm;
    P.cgRefNorm = wb.cgRefNorm;
    P.wb = wb;
    // Inércias variam com a massa e aumentam levemente quando a carga fica
    // mais distante do CG de referência.
    const km = wb.mass / Math.max(ac.mRef, 1);
    const spread = 1 + Math.min(0.08, Math.abs(wb.cgNorm) * 0.10);
    P.inertiaScale = km * spread;
    return wb;
  }

  function setLoad(name, kg) {
    const p = profile(), s = p.stations[name];
    if (!s) return false;
    load[name] = clamp(Number(kg) || 0, 0, s.max);
    return true;
  }

  function getLoad() { return { ...load }; }
  function reset() { load.pilot = 82; load.copilot = 0; load.rear = 0; load.baggage = 10; }

  return { profiles, load, compute, apply, setLoad, getLoad, reset };
})();
window.DFS_WB = DFS_WB;
