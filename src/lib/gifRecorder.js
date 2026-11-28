// Encodes captured RGBA frames into an animated GIF (gifenc, loaded on demand).
export async function encodeGif(frames, { width, height, fps = 10, onProgress }) {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const gif = GIFEncoder();
  for (let i = 0; i < frames.length; i++) {
    const data = frames[i];
    const palette = quantize(data, 256, { format: 'rgb565' }); // smoother sky gradients than rgb444
    const index = applyPalette(data, palette, 'rgb565');
    gif.writeFrame(index, width, height, { palette, delay: Math.round(1000 / fps), repeat: 0 });
    onProgress?.(i + 1, frames.length);
    await new Promise((resolve) => setTimeout(resolve, 0)); // keep the UI responsive
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}

export function drawCaption(ctx, w, h, name, elev) {
  const g = ctx.createLinearGradient(0, h - 58, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.65)');
  ctx.fillStyle = g;
  ctx.fillRect(0, h - 58, w, 58);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff';
  ctx.font = '700 17px Georgia, "Noto Serif Khmer", serif';
  ctx.fillText(name, 12, h - 27, w - 24);
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = '600 12px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(elev ? `${elev.toLocaleString('en-US')} m` : '', 12, h - 9);
  ctx.textAlign = 'right';
  ctx.fillText(`MountKH · ${location.host}`, w - 12, h - 9);
  ctx.textAlign = 'left';
}
