'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { defaults } = require('./store.cjs');
function isEmpty(state) {
  if (state.migration || Object.keys(state.boards || {}).length || Object.keys(state.sectors || {}).length) return false;
  const r=state.review3;
  if (Object.keys(state.sectorHistory||{}).length || Object.keys(state.sectorRanges||{}).length || (r && (Object.keys(r.dragonDays||{}).length || (r.memberships||[]).length || Object.keys(r.news||{}).length || Object.keys(r.imports||{}).length || Object.keys(r.anomalies||{}).length || Object.keys(r.dragonSeats||{}).length || Object.keys(r.deviations||{}).length || r.reminders))) return false;
  const d = defaults();
  return ['watchlist','quotes','samples','history','market','diary','alerts','events','backtest','strategy','paper','ai'].every(k => JSON.stringify(state[k]) === JSON.stringify(d[k]));
}
function inspect(dir) {
  const root = fs.realpathSync(dir), file = path.join(root, 'workspace.json');
  if (!fs.statSync(file).isFile() || fs.lstatSync(file).isSymbolicLink() || fs.statSync(file).size > 100 * 1024 * 1024) throw Error('旧版 workspace.json 不符合安全导入条件');
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (state.version !== 1 || !Array.isArray(state.watchlist) || typeof state.diary !== 'object' || !state.paper || !state.ai) throw Error('不是兼容的旧版工作台数据目录');
  const bin = path.join(root, 'secrets.bin');
  if (fs.existsSync(bin) && (fs.lstatSync(bin).isSymbolicLink() || !fs.statSync(bin).isFile() || fs.statSync(bin).size > 65536)) throw Error('旧版加密密钥文件异常');
  return { root, state: { ...defaults(), ...state }, hasSecrets: fs.existsSync(bin) };
}
function encryptionProfile(root) {
  // Copy only opaque OS-wrapped keys. Never copy cookies, sessions, preferences or the entire Local State.
  const imported = fs.existsSync(path.join(root,'encryption-profile.json'));
  const names = imported ? ['runtime-import/Local State','Local State','runtime-default/Local State'] : ['Local State','runtime-default/Local State'];
  for (const name of names) {
    const file = path.join(root,name);
    if (!fs.existsSync(file)) continue;
    if (fs.lstatSync(file).isSymbolicLink() || fs.statSync(file).size > 8*1024*1024) throw Error('旧版 Windows 加密配置异常');
    let data;
    try { data = JSON.parse(fs.readFileSync(file,'utf8')); } catch { throw Error('旧版 Local State 不是有效 JSON'); }
    if (typeof data.os_crypt?.encrypted_key !== 'string' || !data.os_crypt.encrypted_key || data.os_crypt.encrypted_key.length > 32768) continue;
    const os_crypt = { encrypted_key: data.os_crypt.encrypted_key };
    if (typeof data.os_crypt.app_bound_encrypted_key === 'string' && data.os_crypt.app_bound_encrypted_key.length <= 32768) os_crypt.app_bound_encrypted_key = data.os_crypt.app_bound_encrypted_key;
    return { os_crypt };
  }
  throw Error('缺少兼容的 Windows 加密配置 Local State；可选择“仅导入数据”并重新填写密钥');
}
function importLocal(dir, target, state, prepareSecrets, includeSecrets = true) {
  if (!isEmpty(state) || fs.existsSync(path.join(target, 'secrets.bin'))) throw Error('新版已有数据或密钥，拒绝合并或覆盖；请使用全新的便携副本');
  const old = inspect(dir);
  if (fs.realpathSync(target).toLowerCase() === old.root.toLowerCase()) throw Error('不能导入自身目录');
  const encrypted = old.hasSecrets && includeSecrets ? fs.readFileSync(path.join(old.root, 'secrets.bin')) : null;
  const cryptProfile = encrypted ? prepareSecrets(encrypted,old.root) : null;
  const runtime = path.join(target,'runtime-import'), marker = path.join(target,'encryption-profile.json');
  if (cryptProfile && (fs.existsSync(runtime) || fs.existsSync(marker))) throw Error('新版已存在导入加密配置，拒绝覆盖');
  const imported = old.state;
  imported.ai = { url: imported.ai.url || '', model: imported.ai.model || '' };
  imported.migration = { at: Date.now(), version: 1, importedSecrets: !!encrypted, pendingRestart: !!cryptProfile, message: cryptProfile ? '旧版数据和必要加密配置已本地导入，请重启以启用密钥；旧文件未修改' : '已本地导入旧版数据；旧文件未修改' };
  const stage = path.join(target, '.migration-staging');
  if (fs.existsSync(stage)) throw Error('存在未完成导入暂存，请保管后移出再重试');
  fs.mkdirSync(stage);
  let copiedSecret = false, copiedProfile = false;
  try {
    fs.writeFileSync(path.join(stage, 'workspace.json'), JSON.stringify(imported));
    if (encrypted) fs.writeFileSync(path.join(stage, 'secrets.bin'), encrypted, { flag: 'wx' });
    if (cryptProfile) { fs.mkdirSync(path.join(stage,'runtime-import')); fs.writeFileSync(path.join(stage,'runtime-import/Local State'),JSON.stringify(cryptProfile)); }
    if (encrypted) { fs.copyFileSync(path.join(stage, 'secrets.bin'), path.join(target, 'secrets.bin'), fs.constants.COPYFILE_EXCL); copiedSecret = true; }
    if (cryptProfile) { fs.renameSync(path.join(stage,'runtime-import'),runtime); copiedProfile = true; fs.writeFileSync(marker,JSON.stringify({ imported: true }),{flag:'wx'}); }
    fs.copyFileSync(path.join(stage, 'workspace.json'), path.join(target, 'workspace.json'));
  } catch (e) {
    fs.writeFileSync(path.join(target, 'workspace.json'), JSON.stringify(state));
    if (copiedSecret) fs.unlinkSync(path.join(target, 'secrets.bin'));
    if (copiedProfile) { fs.rmSync(runtime,{recursive:true,force:true}); if(fs.existsSync(marker))fs.unlinkSync(marker); }
    throw e;
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  return imported;
}
module.exports = { isEmpty, inspect, encryptionProfile, importLocal };
