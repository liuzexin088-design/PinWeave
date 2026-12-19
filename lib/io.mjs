// All inputs are snapshots. Only explicitly requested, project-relative files are read.
export class DataError extends Error {
  constructor(code, message) { super(message); this.name = 'DataError'; this.code = code; }
}
export function need(condition, code, msg) {
  if (!condition) throw new DataError(code, msg);
}
export const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
export const order = (a,b) => String(a).localeCompare(String(b),'en',{numeric:true}) ||
  (a < b ? -1 : a > b ? 1 : 0);
export function token(x, what) {
  need(typeof x === 'string' && x.trim() === x && !!x && x.length <= 240 &&
    !/[\x00-\x1f\x7f]/.test(x),'BAD_FIELD',what+' 必须是非空文本，不得含首尾空白或控制字符');
  return x;
}
export function safeName(path) {
  token(path,'相对路径');
  need(!/[\\:*?"<>|]/.test(path) && path.split('/').every(s =>
    !!s && s !== '.' && s !== '..' && !/[. ]$/.test(s) &&
    !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)),
    'UNSAFE_PATH','请使用快照内的相对路径（分隔符 /），禁止绝对路径、上级目录和保留名称');
  return path;
}
export function sibling(path,file) {
  return safeName(path.slice(0,path.lastIndexOf('/')+1)+file);
}
export function readJSON(text, where) {
  try { return JSON.parse(text); }
  catch { throw new DataError('BAD_JSON',where+' 的 JSON 无法解析'); }
}
export const bytes = s => new TextEncoder().encode(s);
export async function sha256(data) {
  need(globalThis.crypto?.subtle,'HASH_UNAVAILABLE','此环境无法计算 SHA-256，请改用新版浏览器打开离线文件或 Node.js 20+');
  const out = await globalThis.crypto.subtle.digest('SHA-256',data);
  return Array.from(new Uint8Array(out), x=>x.toString(16).padStart(2,'0')).join('');
}
export const MAX_FILE = 96*1024*1024;
export function snapshot(loader) {
  const contents = new Map(), files = new Map();
  let total=0;
  async function read(path) {
    const raw=await loader(path);
    need(raw instanceof Uint8Array,'NOT_FOUND','缺少文件 '+path);
    const limit=/\.epcb2$/i.test(path) ? MAX_FILE : 8*1024*1024;
    total+=raw.length;
    need(raw.length<=limit && total<=256*1024*1024,'TOO_LARGE','输入文件超限 '+path);
    const hash=await sha256(raw);
    let text;
    try { text=new TextDecoder('utf-8',{fatal:true}).decode(raw); }
    catch { throw new DataError('ENCODING',path+' 需要 UTF-8 编码'); }
    need(!text.includes('\0'),'BINARY',path+' 不是文本文件');
    files.set(path,{path,bytes:raw.length,sha256:hash});
    return text;
  }
  return {
    text(path) {
      safeName(path);
      if (!contents.has(path)) contents.set(path,read(path));
      return contents.get(path);
    },
    async json(path) { return readJSON(await this.text(path),path); },
    files() { return [...files.values()].sort((a,b)=>order(a.path,b.path)); }
  };
}
