/**
 * Lightweight compass heading (degrees clockwise from true/magnetic north) for a phone held
 * roughly flat. No three.js. onHeading(deg) is called with a smoothed value; only readings that
 * are compass-referenced are used. start() must be called from a user gesture (iOS permission).
 */
export function createHeadingTracker(onHeading) {
  let smooth = null;
  let gotAbsolute = false;
  const emit = (deg) => {
    if (smooth == null) smooth = deg;
    else smooth += ((((deg - smooth) % 360) + 540) % 360 - 180) * 0.3;
    onHeading(((smooth % 360) + 360) % 360);
  };
  const handler = (e) => {
    if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) { emit(e.webkitCompassHeading); return; }
    if (e.type === 'deviceorientationabsolute') gotAbsolute = true;
    else if (gotAbsolute || e.absolute !== true) return;
    if (e.alpha == null) return;
    const rot = (window.screen?.orientation?.angle ?? window.orientation ?? 0) || 0;
    emit(360 - e.alpha + rot);
  };
  return {
    async start() {
      if (typeof DeviceOrientationEvent === 'undefined') return 'unsupported';
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        try { if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') return 'denied'; } catch { return 'denied'; }
      }
      window.addEventListener('deviceorientationabsolute', handler, true);
      window.addEventListener('deviceorientation', handler, true);
      return 'granted';
    },
    stop() {
      window.removeEventListener('deviceorientationabsolute', handler, true);
      window.removeEventListener('deviceorientation', handler, true);
      smooth = null; gotAbsolute = false;
    },
  };
}
