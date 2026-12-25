// Gør et foto klar til scanning: rigtig vej op, mindre fil, uden stedoplysninger.
const MAX_SIDE = 2000;

function draw(img, scale) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return [canvas, ctx];
}

/** Spredning i kanter: lav, når billedet er sløret eller uden tekst. */
export function sharpness({ data, width, height }) {
  const g = new Float32Array(width * height);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  let sum = 0;
  let squares = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - width] - g[i + width];
      sum += v; squares += v * v; n++;
    }
  }
  return n ? squares / n - (sum / n) ** 2 : 0;
}
const BLURRY = 25;

/** Returnerer { image: JPEG som data-URL, blurry }. Kaster, hvis filen ikke er et billede. */
export async function prepareImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    // onload frem for decode(), som kan hænge, hvis siden stadig er skjult efter kameraet.
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('Ikke et billede')); img.src = url; });
    const long = Math.max(img.naturalWidth, img.naturalHeight);
    const [canvas] = draw(img, Math.min(1, MAX_SIDE / long));
    const [small, ctx] = draw(img, Math.min(1, 900 / long));
    return { image: canvas.toDataURL('image/jpeg', 0.82), blurry: sharpness(ctx.getImageData(0, 0, small.width, small.height)) < BLURRY };
  } finally { URL.revokeObjectURL(url); }
}
