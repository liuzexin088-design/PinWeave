import fs from 'node:fs/promises';
import path from 'node:path';
import { snapshot, need, DataError, safeName, MAX_FILE } from './io.mjs';

// A case can only refer to supported inputs inside its own directory.
export async function localSnapshot(input) {
  const root=await fs.realpath(path.dirname(path.resolve(input)));
  const file=safeName(path.basename(input));
  const io=snapshot(async name=>{
    need(/\.(eprj3|epcb2|csv|json|ioc)$/i.test(name),'BAD_TYPE','不支持的文件类型 '+name);
    let cursor=root;
    try {
      for (const element of name.split('/')) {
        cursor=path.join(cursor,element);
        const info=await fs.lstat(cursor);
        need(!info.isSymbolicLink(),'LINK','请勿使用链接或联接点 '+name);
      }
      const relative=path.relative(root,await fs.realpath(cursor));
      need(!relative.startsWith('..'+path.sep) && relative!=='..' && !path.isAbsolute(relative),'OUTSIDE','文件不在快照内');
      const st=await fs.stat(cursor);
      need(st.isFile() && st.size<=MAX_FILE,'BAD_FILE','不是普通文件或超过 96 MiB '+name);
      return await fs.readFile(cursor);
    } catch(err) {
      if (err instanceof DataError) throw err;
      throw new DataError('NOT_FOUND','无法读取 '+name+' ('+(err.code||'I/O')+')');
    }
  });
  return {io,file};
}
