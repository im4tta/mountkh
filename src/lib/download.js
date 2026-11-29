import { toGpx } from './hiking';

export function downloadText(filename, text, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadGpx(hike, fallbackName) {
  const name = hike.target?.name || fallbackName;
  const stamp = new Date(hike.startedAt).toISOString().slice(0, 10);
  downloadText(`mountkh-${stamp}.gpx`, toGpx(`${name} ${stamp}`, hike.points), 'application/gpx+xml');
}
