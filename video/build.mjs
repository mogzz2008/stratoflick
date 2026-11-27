// Edits the demo: recorded gameplay frames + stills + TTS narration + the game's own procedural audio
// (rendered offline from the recorded event timeline) -> docs/demo/demo.mp4 (1280x720, 30 fps, captions burned in).
// Usage: node video/record.mjs && node video/stills.mjs && node video/build.mjs
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import { startServer } from '../scripts/serve.mjs';

const sh = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
const dur = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim());
const tl = JSON.parse(await readFile('video/timeline.json', 'utf8'));
const lines = JSON.parse(await readFile('video/narration.json', 'utf8')).map((l) => ({ ...l, len: dur(`video/narr/${l.id}.mp3`) }));
const byId = Object.fromEntries(lines.map((l) => [l.id, l]));
await rm('video/clips', { recursive: true, force: true });
await mkdir('video/clips', { recursive: true });
await mkdir('docs/demo', { recursive: true });

// ---- timeline layout ----
const stageT = Object.fromEntries(tl.events.filter((e) => e.type === 'stage').map((e) => [`stage${e.stage}`, e.t]));
const footageLen = tl.total;
const hold = Math.max(0, tl.marks.saved + 0.8 + byId.l10.len + 0.4 - footageLen); // freeze the saved screen until l10 ends
const stills = [
  { id: 'board', img: 'video/board.png', line: 'l11' },
  { id: 'card', img: 'video/card-composite.png', line: null, min: 3.2 },
  { id: 'booth', img: 'video/slide-booth.png', line: 'l12' },
  { id: 'jetbrains', img: 'video/slide-jetbrains.png', line: 'l13' },
  { id: 'balance', img: 'video/slide-balance.png', line: 'l14' },
  { id: 'end', img: 'video/slide-end.png', line: 'l15' },
];
const marks = { ...tl.marks, ...stageT };
let cursor = footageLen + hold;
for (const s of stills) {
  s.start = cursor;
  s.len = Math.max(s.min || 4, s.line ? byId[s.line].len + 1.1 : 0);
  if (s.id === 'card') s.len = Math.max(s.len, byId.l11.len - 4.6 + 0.5);
  marks[s.id] = cursor;
  cursor += s.len;
}
const total = cursor;
// Narration placement with an overlap guard.
let lastEnd = 0;
for (const l of lines) {
  const [k, off] = l.at.split('+');
  l.t = Math.max(marks[k] + Number(off), lastEnd + 0.25);
  lastEnd = l.t + l.len;
}
if (lastEnd > total) throw new Error(`narration overruns video: ${lastEnd} > ${total}`);
if (total >= 180) throw new Error(`video must be under 3 minutes, got ${total}`);
console.log('total', total.toFixed(2), 's; hold', hold.toFixed(2));

// ---- phone card composite ----
sh(['-i', `video/frames/${String(Math.floor(tl.total * tl.fps) - 1).padStart(5, '0')}.jpg`, '-i', 'video/card-phone.png', '-filter_complex',
  '[0]boxblur=18:2,eq=brightness=-0.12[bg];[1]scale=-1:640[ph];[bg][ph]overlay=(W-w)/2:(H-h)/2', '-frames:v', '1', 'video/card-composite.png']);

// ---- video clips ----
sh(['-framerate', String(tl.fps), '-i', 'video/frames/%05d.jpg', '-vf', `tpad=stop_mode=clone:stop_duration=${hold.toFixed(3)},format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-r', '30', 'video/clips/00-footage.mp4']);
let i = 1;
const parts = ['video/clips/00-footage.mp4'];
for (const s of stills) {
  const frames = Math.round(s.len * 30);
  const out = `video/clips/${String(i++).padStart(2, '0')}-${s.id}.mp4`;
  // Slow push-in so stills never feel static; quick fade in/out between beats.
  sh(['-loop', '1', '-i', s.img, '-vf', `scale=2560:1440,zoompan=z='min(1+0.0005*on,1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1280x720:fps=30,fade=t=in:st=0:d=0.25,fade=t=out:st=${(s.len - 0.25).toFixed(3)}:d=0.25,format=yuv420p`,
    '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-r', '30', out]);
  parts.push(out);
}
await writeFile('video/clips/list.txt', parts.map((p) => `file '${p.replace('video/clips/', '')}'`).join('\n'));
sh(['-f', 'concat', '-safe', '0', '-i', 'video/clips/list.txt', '-c', 'copy', 'video/clips/video.mp4']);

// ---- game audio: the real procedural SFX + music, rendered offline from the event log ----
const server = await startServer(0);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'], protocolTimeout: 600000 });
const page = await browser.newPage();
await page.goto(`http://localhost:${server.address().port}/card.html`);
const music = [
  [0, marks.start, 0], [marks.start, marks.stage1, 0], [marks.stage1, marks.stage2, 1], [marks.stage2, marks.results, 2], [marks.results, total - 0.5, 0],
];
const b64 = await page.evaluate(async (events, spans, len) => {
  const { createAudio } = await import('/src/audio.js');
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(len * rate), rate);
  const a = createAudio({ context: ctx });
  a.prepare();
  for (const [from, to, lvl] of spans) a.musicSpan(from, to, lvl);
  for (const e of events) if (e.type !== 'spawn') a.play(e, e.combo || 0, e.t);
  const buf = await ctx.startRendering();
  const n = buf.length;
  const out = new DataView(new ArrayBuffer(44 + n * 4));
  const w = (o, s) => { for (let k = 0; k < s.length; k++) out.setUint8(o + k, s.charCodeAt(k)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * 4, true);
  const L = buf.getChannelData(0); const R = buf.getChannelData(1);
  for (let k = 0; k < n; k++) { out.setInt16(44 + k * 4, Math.max(-1, Math.min(1, L[k])) * 32767, true); out.setInt16(46 + k * 4, Math.max(-1, Math.min(1, R[k])) * 32767, true); }
  const bytes = new Uint8Array(out.buffer);
  let s = '';
  for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return btoa(s);
}, tl.events, music, total);
await writeFile('video/game-audio.wav', Buffer.from(b64, 'base64'));
await browser.close();
server.close();

// ---- narration track + captions ----
const inputs = lines.flatMap((l) => ['-i', `video/narr/${l.id}.mp3`]);
const delays = lines.map((l, k) => `[${k}]adelay=${Math.round(l.t * 1000)}|${Math.round(l.t * 1000)},aresample=44100[n${k}]`).join(';');
sh([...inputs, '-filter_complex', `${delays};${lines.map((_, k) => `[n${k}]`).join('')}amix=inputs=${lines.length}:normalize=0,apad=whole_dur=${total.toFixed(3)}[out]`, '-map', '[out]', '-ac', '2', 'video/narration.wav']);
const ts = (t) => { const ms = Math.round(t * 1000); const h = Math.floor(ms / 3600000); const m = Math.floor(ms / 60000) % 60; const s = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
await writeFile('docs/demo/demo.srt', lines.map((l, k) => `${k + 1}\n${ts(l.t)} --> ${ts(l.t + l.len)}\n${l.text}\n`).join('\n'));

// ---- final mix: game audio ducked under the voice, loudness-normalized ----
sh(['-i', 'video/clips/video.mp4', '-i', 'video/game-audio.wav', '-i', 'video/narration.wav', '-filter_complex',
  '[2]asplit=2[voice][key];[1]volume=0.9[game];[game][key]sidechaincompress=threshold=0.04:ratio=5:attack=15:release=350[duck];[duck][voice]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[a];' +
  "[0]subtitles=docs/demo/demo.srt:force_style='FontName=DejaVu Sans,FontSize=17,Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=1,Outline=2,Shadow=0,MarginV=26'[v]",
  '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-t', total.toFixed(3), 'docs/demo/demo.mp4']);
await writeFile('video/layout.json', JSON.stringify({ total, hold, marks, lines: lines.map(({ id, t, len, text }) => ({ id, t, len, text })) }, null, 1));
console.log('wrote docs/demo/demo.mp4', dur('docs/demo/demo.mp4').toFixed(2), 's');
