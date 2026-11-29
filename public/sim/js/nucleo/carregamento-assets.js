'use strict';
/* =========================================================================
   CARREGAMENTO DOS ASSETS (gerados no Blender)
   ========================================================================= */
const loadParts = {};
function progress(name, frac, text) {
  loadParts[name] = frac;
  const v = Object.values(loadParts), p = v.reduce((a, b) => a + Math.min(1, b), 0) / Math.max(1, v.length);
  $('loadBar').style.width = (p * 100).toFixed(0) + '%';
  if (text) $('loadText').textContent = text;
}
async function fetchBytes(url, name) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Falha ao baixar ${url} (${res.status})`);
  const total = +res.headers.get('content-length') || 0;
  if (!res.body || !total) { const b = await res.blob(); progress(name, 1); return b; }
  const reader = res.body.getReader(); const chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length; progress(name, got / total);
  }
  progress(name, 1);
  return new Blob(chunks);
}
async function decodePixels(blob) {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  return { w: bmp.width, h: bmp.height, data: g.getImageData(0, 0, bmp.width, bmp.height).data };
}
