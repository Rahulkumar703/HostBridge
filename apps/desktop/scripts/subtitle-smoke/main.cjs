/* eslint-disable @typescript-eslint/no-require-imports -- plain CommonJS script run by Electron */
// Smoke test: proves the subtitle utility process loads sherpa-onnx under Electron and turns a
// 16 kHz mono WAV into text with the real engine (Silero VAD, then offline Parakeet per phrase).
// Run: electron scripts/subtitle-smoke/main.cjs <modelDir> <wavFile> [workerJs] [--threads=2] [--terms=A,B]
// modelDir holds encoder.int8.onnx, decoder.int8.onnx, joiner.int8.onnx, tokens.txt and
// silero_vad.onnx (the Parakeet 110M int8 file names; see src/main/subtitles/model-catalog.ts).
// Build first (pnpm build) so out/main/subtitle-worker.js exists. Driver only: the engine runs
// inside the worker, this script just sends init and paced PCM.
const { app, utilityProcess, MessageChannelMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const [modelDir, wavArg, workerArg] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith('--') && !a.endsWith('main.cjs') && a !== '.');
const flag = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const terms = (flag('terms') ?? '').split(',').filter(Boolean);
const threads = Number(flag('threads') ?? 2);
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
  const mem = () => {
    const m = app.getAppMetrics().find((x) => x.pid === child.pid);
    return m ? `${Math.round((m.memory.privateBytes ?? 0) / 1024)} MB private` : 'n/a';
  };
  let lastSpeech = Date.now(); // send time of the last non-silent chunk
  port1.on('message', (e) => {
    if (e.data.type === 'text' && e.data.final) {
      lines.push(`${Date.now() - lastSpeech} ms after last speech chunk sent: ${e.data.text}`);
    }
  });
  port1.start();
  child.on('exit', (c) => console.log('worker exit', c));
  child.on('message', (m) => {
    if (m.type === 'error') {
      console.log('SMOKE FAIL', m.message);
      app.exit(1);
    }
    if (m.type !== 'ready') return;
    console.log(`worker ready in ${Date.now() - started} ms; worker memory ${mem()}`);
    // Real-time pacing: 100 ms chunks (1600 samples at 16 kHz) every 100 ms, because the
    // engine rate limit (3x real time plus 4 s burst) drops a burst.
    const chunk = 1600;
    let i = 0;
    let silence = 0;
    const timer = setInterval(() => {
      if (i < pcm.length) {
        const c = pcm.slice(i, i + chunk);
        if (c.some((v) => Math.abs(v) > 500)) lastSpeech = Date.now();
        port1.postMessage({ sourceId: 'smoke', pcm: c });
        i += chunk;
      } else if (silence++ < 30) {
        // trailing silence so the VAD closes the last phrase
        port1.postMessage({ sourceId: 'smoke', pcm: new Int16Array(chunk) });
      } else {
        clearInterval(timer);
        setTimeout(() => {
          console.log('SMOKE TEXT:', lines.join(' | '));
          console.log('worker memory after run:', mem());
          const m = app.getAppMetrics().find((x) => x.pid === child.pid);
          console.log(
            `worker CPU ${(m?.cpu.cumulativeCPUUsage ?? 0).toFixed(2)} s over ${((Date.now() - started) / 1000).toFixed(1)} s`,
          );
          child.kill();
          app.exit(lines.length ? 0 : 1);
        }, 3000);
      }
    }, 100);
  });
  const f = (name) => path.join(modelDir, name);
  child.postMessage(
    {
      type: 'init',
      encoder: f('encoder.int8.onnx'),
      decoder: f('decoder.int8.onnx'),
      joiner: f('joiner.int8.onnx'),
      tokens: f('tokens.txt'),
      vad: f('silero_vad.onnx'),
      numThreads: threads,
      userTerms: terms,
    },
    [port2],
  );
});
