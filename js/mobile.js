'use strict';
/* ============================================================
   ColorSiege v2.0 — mobile.js
   Native/mobile hooks: haptics, safe-area insets, background
   audio suspend, portrait lock. No-ops στον desktop browser.
   ============================================================ */

let hapticsOn = true;
try { hapticsOn = localStorage.getItem('colorsiege_haptics') !== '0'; } catch (e) {}
function setHaptics(on) {
  hapticsOn = !!on;
  try { localStorage.setItem('colorsiege_haptics', on ? '1' : '0'); } catch (e) {}
}
function haptic(pattern) {
  try { if (hapticsOn && navigator.vibrate) navigator.vibrate(pattern); } catch (e) {}
}

// safe-area insets (notch / gesture bar) — CSS vars set in style.css
function safeAreaInsets() {
  const cs = getComputedStyle(document.documentElement);
  const p = n => parseFloat(cs.getPropertyValue(n)) || 0;
  return { t: p('--sat'), r: p('--sar'), b: p('--sab'), l: p('--sal') };
}

// app goes to background -> suspend audio (music scheduler stops with the context)
document.addEventListener('visibilitychange', () => {
  if (!AC) return;
  if (document.hidden) {
    if (AC.state === 'running') AC.suspend();
  } else if (AC.state === 'suspended') {
    AC.resume();
  }
});

// try to lock portrait (works inside the Capacitor app / fullscreen)
function lockPortrait() {
  try {
    if (window.screen && screen.orientation && screen.orientation.lock) {
      screen.orientation.lock('portrait').catch(() => {});
    }
  } catch (e) {}
}
lockPortrait();
