import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import { mkdtemp, readdir, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

type TsvWord = {
  left: number;
  top: number;
  width: number;
  height: number;
  text: string;
};

/**
 * Reconstructs clean visual table lines from Tesseract TSV word coordinates,
 * separating columns by tabs when horizontal gaps are significant.
 */
function reconstructLinesFromTsv(tsv: string): string {
  const words: TsvWord[] = [];
  const rawLines = (tsv || '').split(/\r?\n/);
  for (let i = 1; i < rawLines.length; i++) {
    const cols = rawLines[i].split('\t');
    if (cols.length < 12) continue;
    const text = (cols[11] || '').trim();
    if (!text) continue;
    const conf = Number(cols[10]);
    if (Number.isFinite(conf) && conf < 0) continue;
    const left = parseInt(cols[6], 10) || 0;
    const top = parseInt(cols[7], 10) || 0;
    const width = parseInt(cols[8], 10) || 0;
    const height = parseInt(cols[9], 10) || 12;
    words.push({ left, top, width, height, text });
  }
  if (!words.length) return '';

  // Sort top-to-bottom, then cluster words belonging to the same visual row
  words.sort((a, b) => a.top - b.top || a.left - b.left);
  const rows: TsvWord[][] = [];
  for (const w of words) {
    const wMid = w.top + w.height / 2;
    let placed = false;
    for (let r = rows.length - 1; r >= Math.max(0, rows.length - 4); r--) {
      const ref = rows[r][0];
      const refMid = ref.top + ref.height / 2;
      const tol = Math.max(10, Math.min(24, Math.max(w.height, ref.height) * 0.65));
      if (Math.abs(wMid - refMid) <= tol) {
        rows[r].push(w);
        placed = true;
        break;
      }
    }
    if (!placed) rows.push([w]);
  }

  const outLines: string[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.left - b.left);
    let line = '';
    for (let i = 0; i < row.length; i++) {
      const cur = row[i];
      if (i > 0) {
        const prev = row[i - 1];
        const gap = cur.left - (prev.left + prev.width);
        // Large horizontal gap => column break (\t), otherwise single space
        line += gap > Math.max(28, cur.height * 1.6) ? '\t' : ' ';
      }
      line += cur.text;
    }
    if (line.trim()) outLines.push(line.trim());
  }
  return outLines.join('\n');
}

/**
 * Runs local Poppler (pdftoppm) + Tesseract OCR (fra) sequentially page-by-page
 * with OMP_THREAD_LIMIT=1 to stay memory-safe on small VPS instances.
 */
export async function ocrScannedPdfBuffer(
  pdfBuffer: Buffer,
  maxPages = 40,
): Promise<{ text: string; pagesOcred: number; available: boolean }> {
  const workDir = await mkdtemp(join(tmpdir(), `kora-ocr-${randomUUID().slice(0, 8)}-`));
  try {
    const pdfPath = join(workDir, 'input.pdf');
    await writeFile(pdfPath, pdfBuffer);
    const outPrefix = join(workDir, 'page');

    try {
      await execFileAsync(
        'pdftoppm',
        ['-png', '-r', '220', '-f', '1', '-l', String(maxPages), pdfPath, outPrefix],
        { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 },
      );
    } catch (err: any) {
      if (err?.code === 'ENOENT') {
        return { text: '', pagesOcred: 0, available: false };
      }
      throw err;
    }

    const files = (await readdir(workDir))
      .filter((f) => /^page-\d+\.png$/i.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    const pageTexts: string[] = [];
    for (const file of files) {
      const imgPath = join(workDir, file);
      try {
        const { stdout } = await execFileAsync(
          'tesseract',
          [imgPath, 'stdout', '-l', 'fra', '--psm', '6', 'tsv'],
          {
            timeout: 45_000,
            maxBuffer: 15 * 1024 * 1024,
            env: { ...process.env, OMP_THREAD_LIMIT: '1' },
          },
        );
        const reconstructed = reconstructLinesFromTsv(stdout);
        if (reconstructed) {
          pageTexts.push(reconstructed);
        }
      } catch (err: any) {
        if (err?.code === 'ENOENT') {
          return { text: '', pagesOcred: 0, available: false };
        }
        // Fallback to plain text mode on that page if TSV failed
        try {
          const { stdout } = await execFileAsync(
            'tesseract',
            [imgPath, 'stdout', '-l', 'fra', '--psm', '6'],
            {
              timeout: 45_000,
              maxBuffer: 10 * 1024 * 1024,
              env: { ...process.env, OMP_THREAD_LIMIT: '1' },
            },
          );
          if (stdout.trim()) pageTexts.push(stdout.trim());
        } catch {
          // skip unreadable page
        }
      }
    }

    return {
      text: pageTexts.join('\n\n'),
      pagesOcred: files.length,
      available: true,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
