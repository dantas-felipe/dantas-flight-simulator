'use strict';
/* =========================================================================
   QUALIDADE GRÁFICA (Baixa / Média / Alta)
   ========================================================================= */
const QUAL = {
  low:  { name: 'Baixa', shadows: false, smap: 1024, pr: 1.0,  treeR: 1500, clouds: 0.45, tex: 512 },
  med:  { name: 'Média', shadows: true,  smap: 1024, pr: 1.25, treeR: 2200, clouds: 0.75, tex: 1024 },
  high: { name: 'Alta',  shadows: true,  smap: 2048, pr: 1.5,  treeR: 2600, clouds: 1.0, tex: 2048 },
};
let qual = 'high';
function applyQuality(k, silent, noSave) {
  const q = QUAL[k]; if (!q) return; qual = k;
  BASE_PR = Math.min(window.devicePixelRatio || 1, q.pr); pixelRatio = BASE_PR; renderer.setPixelRatio(pixelRatio);
  sun.castShadow = q.shadows; sun.shadow.mapSize.set(q.smap, q.smap);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  TREE_R = q.treeR;
  if (cloudMesh) cloudMesh.count = Math.floor(cloudPuffs.length * q.clouds);
  document.querySelectorAll('.qb').forEach((b) => b.classList.toggle('on', b.dataset.q === k));
  if (window.DFST) window.DFST.setQuality(k);
  if (!silent) toast(`Gráficos: ${q.name}`);
}
document.querySelectorAll('.qb').forEach((b) => b.addEventListener('click', () => applyQuality(b.dataset.q)));
