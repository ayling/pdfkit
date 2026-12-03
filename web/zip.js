/* Minimal ZIP reader. Uses DecompressionStream (Chrome / Safari / Firefox). */
(function (global) {
  async function inflateRaw(bytes) {
    if (!bytes || bytes.length === 0) return new Uint8Array(0);
    if (typeof DecompressionStream === "undefined") {
      throw new Error("当前浏览器不支持本地解压 ZIP，请用 Chrome / Edge / Safari / Firefox 打开");
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function findEocd(view) {
    const len = view.byteLength;
    const max = Math.min(len - 22, 65557);
    for (let i = len - 22; i >= len - 22 - max && i >= 0; i--) {
      if (view.getUint32(i, true) === 0x06054b50) return i;
    }
    throw new Error("不是有效的 ZIP / docx");
  }

  function decodeName(bytes, utf8) {
    if (utf8) return new TextDecoder("utf-8").decode(bytes);
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  async function readZip(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const u8 = new Uint8Array(arrayBuffer);
    const eocd = findEocd(view);
    const entries = view.getUint16(eocd + 10, true);
    let off = view.getUint32(eocd + 16, true);
    const files = {};
    for (let n = 0; n < entries; n++) {
      if (view.getUint32(off, true) !== 0x02014b50) throw new Error("ZIP 目录损坏");
      const flag = view.getUint16(off + 8, true);
      const method = view.getUint16(off + 10, true);
      const compSize = view.getUint32(off + 20, true);
      const nameLen = view.getUint16(off + 28, true);
      const extraLen = view.getUint16(off + 30, true);
      const commentLen = view.getUint16(off + 32, true);
      const localOff = view.getUint32(off + 42, true);
      const name = decodeName(u8.subarray(off + 46, off + 46 + nameLen), (flag & 0x800) !== 0);
      const localNameLen = view.getUint16(localOff + 26, true);
      const localExtra = view.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + localNameLen + localExtra;
      const compact = u8.subarray(dataStart, dataStart + compSize);
      let data;
      if (method === 0) data = compact;
      else if (method === 8) data = await inflateRaw(compact);
      else throw new Error("不支持的 ZIP 压缩方式: " + method);
      files[name] = data;
      off += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  function text(files, name) {
    const data = files[name];
    if (!data) return "";
    return new TextDecoder("utf-8").decode(data);
  }

  global.ZipReader = { readZip: readZip, text: text };
})(window);
