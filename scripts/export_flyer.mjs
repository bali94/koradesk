import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const HTML_PATH = resolve('/Users/x/development/koradesk/web/flyer-dirigeants.html');
const PNG_PATH = resolve('/Users/x/development/koradesk/web/flyer-koradesk-dirigeants.png');
const PDF_PATH = resolve('/Users/x/development/koradesk/web/flyer-koradesk-dirigeants.pdf');
const ARTIFACT_DIR = '/Users/x/.gemini/antigravity/brain/b9c57c4c-22d1-4329-ad58-735381d12cd1';

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log('Launching headless Chrome to render executive flyer...');
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless',
      '--remote-debugging-port=9229',
      '--window-size=1200,1700',
      '--disable-gpu',
      '--hide-scrollbars',
      '--allow-file-access-from-files',
      `file://${HTML_PATH}`,
    ],
    { stdio: 'ignore' }
  );

  try {
    let pageTarget = null;
    for (let i = 0; i < 20; i++) {
      await sleep(400);
      try {
        const res = await fetch('http://127.0.0.1:9229/json/list');
        const list = await res.json();
        pageTarget = list.find((t) => t.type === 'page' && t.url.includes('flyer-dirigeants.html'));
        if (pageTarget) break;
      } catch (e) {}
    }

    if (!pageTarget) throw new Error('Could not find flyer page target in Chrome');

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });

    let msgId = 1;
    function send(method, params = {}) {
      return new Promise((res, rej) => {
        const curId = msgId++;
        const handler = (evt) => {
          const data = JSON.parse(evt.data);
          if (data.id === curId) {
            ws.removeEventListener('message', handler);
            if (data.error) rej(data.error);
            else res(data.result);
          }
        };
        ws.addEventListener('message', handler);
        ws.send(JSON.stringify({ id: curId, method, params }));
      });
    }

    await send('Page.enable');
    await send('DOM.enable');

    // Wait for fonts and images to settle
    await sleep(1500);

    // 1. Export High-Res PNG (Retina 2x)
    console.log('Capturing High-Resolution PNG...');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1200,
      height: 1700,
      deviceScaleFactor: 2,
      mobile: false,
    });

    await sleep(500);

    const screenshotRes = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
    });

    const pngBuffer = Buffer.from(screenshotRes.data, 'base64');
    writeFileSync(PNG_PATH, pngBuffer);
    writeFileSync(`${ARTIFACT_DIR}/flyer-koradesk-dirigeants.png`, pngBuffer);
    console.log(`PNG saved: ${PNG_PATH} (${pngBuffer.length} bytes)`);

    // 2. Export Print-Ready PDF
    console.log('Generating Print-Ready A4 PDF...');
    const pdfRes = await send('Page.printToPDF', {
      printBackground: true,
      paperWidth: 8.27,
      paperHeight: 11.69,
      marginTop: 0,
      marginBottom: 0,
      marginLeft: 0,
      marginRight: 0,
      preferCSSPageSize: true,
    });
    const pdfBuffer = Buffer.from(pdfRes.data, 'base64');
    writeFileSync(PDF_PATH, pdfBuffer);
    writeFileSync(`${ARTIFACT_DIR}/flyer-koradesk-dirigeants.pdf`, pdfBuffer);
    console.log(`PDF saved: ${PDF_PATH} (${pdfBuffer.length} bytes)`);

    ws.close();
  } finally {
    chrome.kill('SIGKILL');
  }
}

main().catch((err) => {
  console.error('Export failed:', err);
  process.exit(1);
});
