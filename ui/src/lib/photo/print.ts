/** The photo sheets on paper: a page each, in true size (the page itself goes to the printer, not a file). */
import { photoSheet } from '../wasm/pkg/kerf_wasm.js';
import { loadCam } from '../cam/wasm';
import { m } from '../i18n/i18n.svelte';
import { SHEET_H, SHEET_W } from './photo.svelte';

/** Paper laid across (mm). Letter where A4 is hard to get. */
const paper = () => (/^(en-(US|CA)|es-(MX|US)|fr-CA)$/i.test(navigator.language) ? { w: 279.4, h: 215.9 } : { w: 297, h: 210 });

/** Prints the sheets with these numbers (from 1). */
export async function printSheets(numbers: number[]) {
  await loadCam();
  const { w, h } = paper();
  const [x, y] = [(w - SHEET_W) / 2, (h - SHEET_H) / 2];
  const box = document.createElement('div');
  box.id = 'kerf-print';
  box.innerHTML = `<style>
    @page { size: ${w}mm ${h}mm; margin: 0; }
    @media screen { #kerf-print { display: none; } }
    @media print {
      html, body { display: block !important; height: auto !important; min-height: 0 !important; overflow: visible !important; background: none !important; }
      body > :not(#kerf-print) { display: none !important; }
      #kerf-print svg { display: block; width: ${w}mm; height: ${h - 0.5}mm; break-after: page; }
      #kerf-print svg:last-child { break-after: auto; }
    }
  </style>${numbers.map((n) => `<svg viewBox="0 0 ${w} ${h - 0.5}"><path transform="translate(${x} ${y})" d="${photoSheet(n - 1)}"/><text x="${w / 2}" y="${y + SHEET_H - 7}" text-anchor="middle" font-family="sans-serif" font-size="3.6"></text></svg>`).join('')}`;
  box.querySelectorAll('text').forEach((t, i) => (t.textContent = m().photo.footer(numbers[i]!)));
  document.getElementById('kerf-print')?.remove();
  document.body.append(box);
  addEventListener('afterprint', () => box.remove(), { once: true });
  window.print();
}
