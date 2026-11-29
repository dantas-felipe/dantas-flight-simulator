'use strict';
/* =========================================================================
   CÂMERAS: transição suave entre as vistas
   ========================================================================= */
const CAMS = ['cockpit', 'chase', 'tail', 'side', 'orbit'];
const CAM_NAMES = { cockpit: 'Cockpit (botão direito olha ao redor)', chase: 'Perseguição', tail: 'Traseira (presa à aeronave)', side: 'Lateral', orbit: 'Livre (arraste com o botão direito)' };
const camBlend = { o: new THREE.Vector3(), q: new THREE.Quaternion(), t: 1 };
function setCam(m) {
  if (m === camMode || !CAMS.includes(m)) return;
  camBlend.o.copy(camera.position).sub(P.pos); camBlend.q.copy(camera.quaternion); camBlend.t = 0;
  camMode = m; toast(`Câmera: ${CAM_NAMES[m]}`);
}
const _tq = new THREE.Quaternion();
