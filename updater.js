// 灵幻 · 应用内更新器
// 由主程序以 ELECTRON_RUN_AS_NODE=1 独立启动：等旧进程退出 -> 校验 zip -> 解压覆盖 -> 重启
// 个人配置与登录态在 %APPDATA%\ddnet-douyin-overlay，不参与覆盖
// Electron 运行时会把 .asar 文件当成虚拟目录，必须关掉 asar 支持，否则复制 default_app.asar 会出错
try { process.noAsar = true; } catch (e) {}
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const args = {};
for (let i = 2; i < process.argv.length; i += 2) {
  args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1] || '';
}
function log(m) {
  try { fs.appendFileSync(args.log, '[' + new Date().toISOString() + '] ' + m + '\n'); } catch (e) {}
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function alive(pid) {
  if (!pid) return false;
  try { process.kill(Number(pid), 0); return true; } catch (e) { return false; }
}
function waitPids(pids, ms) {
  return new Promise((resolve) => {
    const started = Date.now();
    const iv = setInterval(() => {
      const left = pids.filter(alive);
      if (!left.length || Date.now() - started > ms) { clearInterval(iv); resolve(left); }
    }, 200);
  });
}
function sameContent(a, b) {
  if (!fs.existsSync(b)) return false;
  const sa = fs.statSync(a), sb = fs.statSync(b);
  if (sa.size !== sb.size) return false;
  const ha = crypto.createHash('sha256').update(fs.readFileSync(a)).digest('hex');
  const hb = crypto.createHash('sha256').update(fs.readFileSync(b)).digest('hex');
  return ha === hb;
}
function shaFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const st = fs.createReadStream(file);
    st.on('data', (c) => hash.update(c));
    st.on('end', () => resolve(hash.digest('hex')));
    st.on('error', reject);
  });
}
function run(cmd, cmdArgs) {
  return new Promise((resolve, reject) => {
    const c = spawn(cmd, cmdArgs, { stdio: 'ignore', windowsHide: true });
    c.on('error', reject);
    c.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('extract exit ' + code))));
  });
}
async function copyDir(src, dst) {
  try {
    return await copyDirInner(src, dst);
  } catch (e) {
    throw new Error((e && e.message) + ' [src=' + src + ' -> dst=' + dst + ']');
  }
}
async function copyDirInner(src, dst) {
  // 极少数情况下旧进程退出时会在目标路径留下同名的临时文件/占位，先清理类型冲突
  for (let k = 0; fs.existsSync(dst) && !fs.statSync(dst).isDirectory() && k < 20; k++) {
    try { fs.unlinkSync(dst); break; } catch (e) { await sleep(300); }
  }
  fs.mkdirSync(dst, { recursive: true });
  let count = 0;
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) count += await copyDir(s, d);
    else {
      for (let k = 0; k < 20; k++) {
        try { fs.copyFileSync(s, d); count++; break; }
        catch (e) {
          if (k === 19) {
            if (sameContent(s, d)) { count++; break; }
            throw e;
          }
          await sleep(300);
        }
      }
    }
  }
  return count;
}
function restart() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const c = spawn(args.exe, [], { cwd: args.target, env, detached: true, stdio: 'ignore', windowsHide: true });
  c.unref();
  log('restarted pid=' + c.pid);
}

(async () => {
  const pids = [Number(args.pid) || 0, ...String(args.pids || '').split(',').map(Number).filter(Boolean)];
  log('updater start pids=' + pids.join(','));
  try {
    const left = await waitPids(pids, 45000);
    log('old processes exited, remaining=' + left.join(','));
    if (!fs.existsSync(args.zip)) throw new Error('zip missing');
    const digest = await shaFile(args.zip);
    if (digest.toLowerCase() !== String(args.sha || '').toLowerCase()) throw new Error('sha256 mismatch');
    const extract = path.join(os.tmpdir(), 'linghuan-extract-' + Date.now());
    fs.mkdirSync(extract, { recursive: true });
    const tar = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'tar.exe');
    await run(fs.existsSync(tar) ? tar : 'tar.exe', ['-xf', args.zip, '-C', extract]);
    const src = path.join(extract, String(args.prefix || '').replace(/[\\/]+$/, ''));
    if (!fs.existsSync(src)) throw new Error('extract prefix missing');
    const count = await copyDir(src, args.target);
    log('copied files=' + count);
    try { fs.rmSync(extract, { recursive: true, force: true }); } catch (e) {}
    try { fs.rmSync(args.zip, { force: true }); } catch (e) {}
    restart();
    log('updater done');
  } catch (e) {
    log('ERROR: ' + ((e && e.message) || e));
    try { restart(); } catch (err) {}
  }
})();
