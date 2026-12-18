import { spawn } from 'node:child_process';

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log('Launching headless Chrome to inspect https://www.koradesk.net/#site/sirius...');
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless',
      '--remote-debugging-port=9244',
      '--window-size=1200,900',
      '--disable-gpu',
      'https://www.koradesk.net/#site/sirius',
    ],
    { stdio: 'ignore' }
  );

  try {
    let pageTarget = null;
    for (let i = 0; i < 20; i++) {
      await sleep(400);
      try {
        const res = await fetch('http://127.0.0.1:9244/json/list');
        const list = await res.json();
        pageTarget = list.find((t) => t.type === 'page');
        if (pageTarget) break;
      } catch (e) {}
    }

    if (!pageTarget) throw new Error('Could not find page target in Chrome');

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

    ws.addEventListener('message', (evt) => {
      const data = JSON.parse(evt.data);
      if (data.method === 'Console.messageAdded') {
        console.log('CONSOLE:', data.params.message.text);
      }
      if (data.method === 'Runtime.consoleAPICalled') {
        console.log('CONSOLE API:', data.params.type, data.params.args.map((a) => a.value || a.description).join(' '));
      }
      if (data.method === 'Runtime.exceptionThrown') {
        console.error('EXCEPTION:', JSON.stringify(data.params.exceptionDetails));
      }
      if (data.method === 'Network.responseReceived') {
        console.log('NETWORK:', data.params.response.status, data.params.response.url);
      }
    });

    await send('Page.enable');
    await send('Console.enable');
    await send('Runtime.enable');
    await send('Network.enable');

    await sleep(4000);

    const doc = await send('Runtime.evaluate', {
      expression: 'document.body.innerHTML',
    });
    console.log('PAGE BODY LENGTH:', doc.result.value?.length);
    console.log('PAGE BODY SNIPPET:', doc.result.value?.slice(0, 500));

    ws.close();
  } finally {
    chrome.kill('SIGKILL');
  }
}

main().catch(console.error);
