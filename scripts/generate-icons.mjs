import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Gera ícones PNG reais (16, 48, 128px) de um escudo estilizado sem dependências externas.

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

// Distância com sinal aproximada para o formato de escudo (coordenadas normalizadas [-1, 1])
function insideShield(nx, ny) {
  const ax = Math.abs(nx);
  if (ny < -0.84 || ny > 0.90) return false;

  // Topo levemente curvado em ponta suave
  const topY = -0.84 + 0.14 * (ax * ax);
  if (ny < topY) return false;

  // Largura varia do topo até a ponta inferior
  if (ny <= 0.08) {
    // Parte superior quase reta com leve afinamento
    const maxW = 0.78 - 0.04 * ((ny + 0.84) / 0.92);
    return ax <= maxW;
  }
  // Curva inferior convergindo para (0, 0.90)
  const t = (ny - 0.08) / 0.82;
  const maxW = 0.74 * Math.pow(1 - t, 0.72);
  return ax <= maxW;
}

function insideInnerCheck(nx, ny) {
  // Sinal de check/escudo interno estilizado (dois segmentos)
  const distToSeg = (px, py, x1, y1, x2, y2) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    const cx = x1 + t * dx;
    const cy = y1 + t * dy;
    return Math.hypot(px - cx, py - cy);
  };
  const d1 = distToSeg(nx, ny, -0.32, 0.02, -0.06, 0.28);
  const d2 = distToSeg(nx, ny, -0.06, 0.28, 0.36, -0.22);
  return Math.min(d1, d2) <= 0.115;
}

function renderShieldIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4; // supersampling 4x4 para bordas suaves

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;
          const nx = (px / size) * 2 - 1;
          const ny = (py / size) * 2 - 1;

          if (!insideShield(nx, ny)) continue;

          // Gradiente laranja/coral inspirado no Brave Shields com brilho sutil na metade esquerda
          const grad = Math.max(0, Math.min(1, (ny + 0.84) / 1.74));
          let r = Math.round(255 - grad * 28);
          let g = Math.round(108 - grad * 62);
          let b = Math.round(38 + grad * 10);

          // Sombra geométrica sutil no lado direito do escudo
          if (nx > 0) {
            r = Math.round(r * 0.88);
            g = Math.round(g * 0.86);
            b = Math.round(b * 0.90);
          }

          // Check branco limpo no centro
          if (insideInnerCheck(nx, ny)) {
            r = 255;
            g = 255;
            b = 255;
          }

          rAcc += r;
          gAcc += g;
          bAcc += b;
          aAcc += 255;
        }
      }

      const total = samples * samples;
      const idx = (y * size + x) * 4;
      if (aAcc > 0) {
        rgba[idx] = Math.round(rAcc / (aAcc / 255));
        rgba[idx + 1] = Math.round(gAcc / (aAcc / 255));
        rgba[idx + 2] = Math.round(bAcc / (aAcc / 255));
        rgba[idx + 3] = Math.round(aAcc / total);
      }
    }
  }

  return encodePNG(size, size, rgba);
}

const outDir = path.resolve(process.cwd(), 'icons');
fs.mkdirSync(outDir, { recursive: true });

for (const size of [16, 48, 128]) {
  const png = renderShieldIcon(size);
  const filePath = path.join(outDir, `icon-${size}.png`);
  fs.writeFileSync(filePath, png);
  console.log(`Gerado ${filePath} (${size}x${size}, ${png.length} bytes)`);
}
