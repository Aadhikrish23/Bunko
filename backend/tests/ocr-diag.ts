import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { createWorker } from 'tesseract.js';
import { indexPdf } from '../src/modules/reader/pdf-indexer';
import { generateScannedPdf } from './fixtures/generate-scanned-pdf';

(async () => {
  console.log('font families', GlobalFonts.families.length, GlobalFonts.families.slice(0, 8).map((f) => f.family));
  const canvas = createCanvas(200, 50);
  const ctx = canvas.getContext('2d');
  ctx.font = '24px sans-serif';
  console.log('text width', ctx.measureText('Chapter One').width);
  const worker = await createWorker('eng');
  const graph = await indexPdf(generateScannedPdf(['Chapter One', 'Some scanned page content.']), { ocrWorker: worker });
  console.log('ocr text', JSON.stringify(graph.units.map((u) => u.text)));
  await worker.terminate();
})();
