// Decimoctava prueba: las cajas que se dibujan en los 8 lugares de cada feed y sus máscaras, para mirar las mallas en la PC.
//   node tools/t18/cajas.mjs extrema,varios   -> C:/sn/tmp/t18/cajas/<feed>/{lugares.json, *.bin}
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { BASE, pedir, soltar, tomar } from './banco.mjs';
const ADB = 'C:/Android/sdk/platform-tools/adb.exe', TEL = '/sdcard/Android/data/com.soulnet.spike3/files';
const adb = (a) => execFileSync(ADB, a, { encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true });
const v = process.argv[3] || 'x:475712+j:fp';
await tomar();
try {
  for (const f of process.argv[2].split(',')) {
    const t0 = Date.now(), dir = `C:/sn/tmp/t18/cajas/${f}`;
    adb(['shell', `am force-stop com.soulnet.spike3; rm -rf ${TEL}/cajas; mkdir -p ${TEL}/cajas`]);
    const r = await pedir(f, `que=cajas;v=${v}`, { base: `${BASE},x18-2147483648` });
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    adb(['shell', `cd ${TEL}/cajas && tar cf ../cajas.tar .`]);
    adb(['pull', `${TEL}/cajas.tar`, `${dir}/cajas.tar`]);
    execFileSync('C:/Windows/System32/tar.exe', ['xf', 'cajas.tar'], { cwd: dir, windowsHide: true });
    rmSync(`${dir}/cajas.tar`);
    adb(['shell', `rm -rf ${TEL}/cajas ${TEL}/cajas.tar`]);
    writeFileSync(`${dir}/lugares.json`, JSON.stringify(r.lugares.map((l) => ({ at: l.at, ...l.r[0] }))));
    console.log(f, r.lugares.map((l) => `${l.at}: ${l.r[0].d.length} cajas`).join(', '), `(${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
} finally { soltar(); }
