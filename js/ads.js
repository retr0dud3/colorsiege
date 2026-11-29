'use strict';
/* ============================================================
   ColorSiege — ads.js (GDD v2.3 βήμα 10, προαιρετικό)
   Rewarded ad stub: OFF από config (ADS_ENABLED=false) και web.
   Σε native build με AdMob θα γέμιζε εδώ — το revive είναι dormant.
   ============================================================ */

const Ads = {
  get available() {
    return ADS_ENABLED && typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  },
  // rewarded: "συνέχεια" μετά το game over, 1 φορά ανά run
  revive(cb) {
    if (!this.available) { cb(false); return; }
    // placeholder — το πραγματικό AdMob rewarded event έρχεται εδώ
    console.debug('[ads] rewarded revive requested');
    cb(false);
  }
};
