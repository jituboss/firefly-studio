/**
 * Screens with a system strip down one side.
 *
 * A folded iPhone Duo moves the clock, Wi-Fi and battery into an 84-point strip
 * at the side of the screen, and an app installed to the Home Screen draws
 * underneath it. Safari gives no way to ask "is this a Duo", and WebKit's advice
 * is not to sniff for one, so this looks at the shape instead: a large safe-area
 * inset on ONE side of a phone-sized screen. An ordinary iPhone has no side
 * insets in portrait and equal ones in landscape, so it never matches.
 *
 * When it matches, <html> gets `data-rail="right"` (or "left") and
 * `--rail-width`. app/globals.css turns those into the `rail:` variant and the
 * `--strip-*` / `--inset-*` variables that the shell and overlays use.
 *
 * It is a string because it has to run inline, before first paint: decided in an
 * effect, the bottom bar would be drawn and then jump to the side on every load.
 * Plain ES5-style code, no build step touches it. tests/unit/screen.test.ts
 * runs this exact string.
 */
export const SCREEN_EVENT = 'fs:screen';

export const SCREEN_SCRIPT = `(function () {
  var root = document.documentElement;
  var MIN_STRIP = 64;
  var PHONE = 500;
  function near(a, b) { return Math.abs(a - b) <= 2; }
  function detect() {
    var style = getComputedStyle(root);
    var left = parseFloat(style.getPropertyValue('--safe-left')) || 0;
    var right = parseFloat(style.getPropertyValue('--safe-right')) || 0;
    // The root's client size, not innerHeight: the keyboard must not change it.
    var short = Math.min(root.clientWidth, root.clientHeight);
    var long = Math.max(root.clientWidth, root.clientHeight);
    if (short < PHONE && Math.abs(right - left) >= MIN_STRIP) {
      return right > left ? ['right', right] : ['left', left];
    }
    // Installed, full screen, exactly the Duo's outer display, and no inset
    // reported: iOS is not telling us about the strip, so use its known width.
    if (left === 0 && right === 0 && near(short, 466) && near(long, 678) &&
        matchMedia('(pointer: coarse)').matches &&
        (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches)) {
      return ['right', 84];
    }
    return null;
  }
  function apply() {
    var found = detect();
    var side = found ? found[0] : '';
    var width = found ? found[1] + 'px' : '';
    if ((root.dataset.rail || '') === side && root.style.getPropertyValue('--rail-width') === width) return;
    if (found) {
      root.dataset.rail = side;
      root.style.setProperty('--rail-width', width);
    } else {
      delete root.dataset.rail;
      root.style.removeProperty('--rail-width');
    }
    window.dispatchEvent(new Event('${SCREEN_EVENT}'));
  }
  // Folding resizes the page in place, and iOS can report the new insets a
  // moment after the resize, so look again once it has settled.
  function onChange() {
    apply();
    setTimeout(apply, 100);
    setTimeout(apply, 400);
  }
  apply();
  window.addEventListener('resize', onChange);
  window.addEventListener('orientationchange', onChange);
  window.addEventListener('pageshow', onChange);
})();`;
