/* Build a multi-page PDF by embedding one JPEG per page. */
(function (global) {
  function concat(parts) {
    let total = 0;
    for (let i = 0; i < parts.length; i++) total += parts[i].length;
    const out = new Uint8Array(total);
    let o = 0;
    for (let i = 0; i < parts.length; i++) {
      out.set(parts[i], o);
      o += parts[i].length;
    }
    return out;
  }

  function ascii(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
    return out;
  }

  function canvasToJpeg(canvas, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) { reject(new Error("无法导出图片")); return; }
        blob.arrayBuffer().then(function (buf) { resolve(new Uint8Array(buf)); }).catch(reject);
      }, "image/jpeg", quality || 0.92);
    });
  }

  async function buildPdf(pages) {
    if (!pages || !pages.length) throw new Error("没有可导出的页面");
    const images = [];
    for (let i = 0; i < pages.length; i++) {
      images.push(await canvasToJpeg(pages[i].canvas, 0.92));
    }

    const encoder = ascii;
    const objs = [];
    objs[0] = null;
    objs[1] = encoder("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

    const kids = [];
    const pageIds = [];
    const imgIds = [];
    for (let i = 0; i < pages.length; i++) {
      pageIds.push(3 + i * 2);
      imgIds.push(4 + i * 2);
      kids.push(pageIds[i] + " 0 R");
    }
    objs[2] = encoder("2 0 obj\n<< /Type /Pages /Count " + pages.length + " /Kids [" + kids.join(" ") + "] >>\nendobj\n");

    for (let i = 0; i < pages.length; i++) {
      const pw = pages[i].pw;
      const ph = pages[i].ph;
      const pageId = pageIds[i];
      const imgId = imgIds[i];
      const content = "q\n" + pw + " 0 0 " + ph + " 0 0 cm\n/Im" + i + " Do\nQ\n";
      const contentId = 3 + pages.length * 2 + i;
      objs[pageId] = encoder(
        pageId + " 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pw + " " + ph +
        "] /Resources << /XObject << /Im" + i + " " + imgId + " 0 R >> >> /Contents " + contentId + " 0 R >>\nendobj\n"
      );
      const jpeg = images[i];
      const w = pages[i].canvas.width;
      const h = pages[i].canvas.height;
      objs[imgId] = concat([
        encoder(imgId + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + w + " /Height " + h +
          " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + jpeg.length + " >>\nstream\n"),
        jpeg,
        encoder("\nendstream\nendobj\n")
      ]);
      objs[contentId] = encoder(
        contentId + " 0 obj\n<< /Length " + content.length + " >>\nstream\n" + content + "endstream\nendobj\n"
      );
    }

    const header = encoder("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    const parts = [header];
    const offsets = [0];
    let pos = header.length;
    const maxId = objs.length - 1;
    for (let i = 1; i <= maxId; i++) {
      if (!objs[i]) objs[i] = encoder(i + " 0 obj\n<< >>\nendobj\n");
      offsets[i] = pos;
      parts.push(objs[i]);
      pos += objs[i].length;
    }
    const xrefPos = pos;
    let xref = "xref\n0 " + (maxId + 1) + "\n0000000000 65535 f \n";
    for (let i = 1; i <= maxId; i++) {
      xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    }
    const xrefBytes = encoder(xref);
    parts.push(xrefBytes);
    pos += xrefBytes.length;
    const trailer = encoder("trailer\n<< /Size " + (maxId + 1) + " /Root 1 0 R >>\nstartxref\n" + xrefPos + "\n%%EOF\n");
    parts.push(trailer);
    return new Blob([concat(parts)], { type: "application/pdf" });
  }

  global.PdfBuilder = { buildPdf: buildPdf };
})(window);
