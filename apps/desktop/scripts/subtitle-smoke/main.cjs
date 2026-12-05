/* eslint-disable @typescript-eslint/no-require-imports -- plain CommonJS script run by Electron */
// Smoke test: proves the subtitle utility process loads sherpa-onnx under Electron and turns a
// 16 kHz mono WAV into text. Run: electron scripts/subtitle-smoke/main.cjs <modelDir> <wavFile> [workerJs]
// (modelDir holds the four pinned model files; see src/main/subtitles/model-manager.ts).
const { app, utilityProcess, MessageChannelMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const [modelDir, wavArg, workerArg] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith('--') && !a.endsWith('main.cjs') && a !== '.');
const wavFile = wavArg ?? process.env.HOSTBRIDGE_SMOKE_WAV; // no WAV is stored in the repo
const worker = workerArg ?? path.join(__dirname, '../../out/main/subtitle-worker.js');

app.whenReady().then(() => {
  const wav = fs.readFileSync(wavFile);
  const data = wav.indexOf('data') + 8;
  const pcm = new Int16Array(
    wav.buffer.slice(
      wav.byteOffset + data,
      wav.byteOffset + wav.length - ((wav.length - data) % 2),
    ),
  );
  const { port1, port2 } = new MessageChannelMain();
  const child = utilityProcess.fork(worker, [], { stdio: 'pipe' });
  child.stderr.on('data', (d) => console.log('STDERR', String(d).slice(0, 800)));
  child.stdout.on('data', (d) => console.log('STDOUT', String(d).slice(0, 800)));
  const lines = [];
  const started = Date.now();
  port1.on('message', (e) => {
    if (e.data.final) lines.push(e.data.text);
  });
  port1.start();
  child.on('exit', (c) => console.log('worker exit', c));
  child.on('message', (m) => {
    if (m.type === 'error') {
      console.log('SMOKE FAIL', m.message);
      app.exit(1);
    }
    if (m.type !== 'ready') return;
    console.log(`worker ready in ${Date.now() - started} ms; memory`, process.memoryUsage().rss);
    // Real-time pacing: 100 ms chunks (1600 samples at 16 kHz) every 100 ms, because the
    // engine rate limit (3x real time plus 1 s burst) drops a burst.
    const chunk = 1600;
    let i = 0;
    let silence = 0;
    const timer = setInterval(() => {
      if (i < pcm.length) {
        port1.postMessage({ sourceId: 'smoke', pcm: pcm.slice(i, i + chunk) });
        i += chunk;
      } else if (silence++ < 30) {
        // trailing silence so the endpoint fires
        port1.postMessage({ sourceId: 'smoke', pcm: new Int16Array(chunk) });
      } else {
        clearInterval(timer);
        setTimeout(() => {
          console.log('SMOKE TEXT:', lines.join(' | '));
          child.kill();
          app.exit(lines.length ? 0 : 1);
        }, 2000);
      }
    }, 100);
  });
  child.postMessage(
    {
      type: 'init',
      encoder: path.join(modelDir, 'encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx'),
      decoder: path.join(modelDir, 'decoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx'),
      joiner: path.join(modelDir, 'joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx'),
      tokens: path.join(modelDir, 'tokens.txt'),
    },
    [port2],
  );
});
