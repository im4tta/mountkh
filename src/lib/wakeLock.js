/** Keep the screen awake. Returns a release function. */
export async function requestWakeLock() {
  try {
    const lock = await navigator.wakeLock?.request('screen');
    return () => { lock?.release().catch(() => {}); };
  } catch { return () => {}; }
}
