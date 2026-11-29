'use strict';
{ const b = document.createElement('div'); b.id = 'cityBanner'; $('hud').appendChild(b);   // cidade sobrevoada
  b.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);pointer-events:none;white-space:nowrap;z-index:6;top:46px;padding:5px 16px;border-radius:18px;background:rgba(10,16,28,.58);backdrop-filter:blur(6px);color:#fff;font:600 15px system-ui,sans-serif;letter-spacing:.3px;opacity:0;transition:opacity .6s'; }
Object.assign(window.DFS_ACT, { livery: LIV.select, livCustom: LIV.custom, livReg: LIV.setReg });
{ const ui1 = window.DFS_UI; window.DFS_UI = () => Object.assign(ui1(), LIV.ui()); }
