(function (global) {
  var PAGE_W = 595;
  var PAGE_H = 842;
  var DOC_MARGIN = 54;
  var SCALE = 2; // 预览 / 导出清晰度

  function scanOn() {
    var box = document.getElementById("scanOn");
    return !box || box.checked;
  }

  function clamp(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v;
  }

  function percentile(values, p) {
    var hist = new Array(256);
    var i;
    for (i = 0; i < 256; i++) hist[i] = 0;
    for (i = 0; i < values.length; i++) {
      var v = values[i] | 0;
      if (v < 0) v = 0;
      if (v > 255) v = 255;
      hist[v]++;
    }
    var target = (p / 100) * values.length;
    var acc = 0;
    for (i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= target) return i;
    }
    return 255;
  }

  function downsampleMax(lum, w, h, sw, sh) {
    var out = new Uint8Array(sw * sh);
    var sy, sx, y, x;
    for (sy = 0; sy < sh; sy++) {
      var y0 = Math.floor(sy * h / sh);
      var y1 = Math.floor((sy + 1) * h / sh);
      if (y1 <= y0) y1 = y0 + 1;
      for (sx = 0; sx < sw; sx++) {
        var x0 = Math.floor(sx * w / sw);
        var x1 = Math.floor((sx + 1) * w / sw);
        if (x1 <= x0) x1 = x0 + 1;
        var max = 0;
        for (y = y0; y < y1; y++) {
          var row = y * w;
          for (x = x0; x < x1; x++) {
            var v = lum[row + x];
            if (v > max) max = v;
          }
        }
        out[sy * sw + sx] = max;
      }
    }
    return out;
  }

  function boxBlur(img, w, h, passes) {
    var tmp = new Uint16Array(w * h);
    var p, y, x, dy, dx;
    for (p = 0; p < passes; p++) {
      for (y = 0; y < h; y++) {
        for (x = 0; x < w; x++) {
          var sum = 0;
          var n = 0;
          for (dy = -1; dy <= 1; dy++) {
            var yy = y + dy;
            if (yy < 0 || yy >= h) continue;
            var row = yy * w;
            for (dx = -1; dx <= 1; dx++) {
              var xx = x + dx;
              if (xx < 0 || xx >= w) continue;
              sum += img[row + xx];
              n++;
            }
          }
          tmp[y * w + x] = (sum / n) | 0;
        }
      }
      for (var i = 0; i < img.length; i++) img[i] = tmp[i];
    }
  }

  function upsample(small, sw, sh, w, h) {
    var out = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) {
      var fy = (y + 0.5) * sh / h - 0.5;
      var y0 = Math.floor(fy);
      var y1 = y0 + 1;
      var ty = fy - y0;
      if (y0 < 0) { y0 = 0; ty = 0; }
      if (y1 >= sh) y1 = sh - 1;
      for (var x = 0; x < w; x++) {
        var fx = (x + 0.5) * sw / w - 0.5;
        var x0 = Math.floor(fx);
        var x1 = x0 + 1;
        var tx = fx - x0;
        if (x0 < 0) { x0 = 0; tx = 0; }
        if (x1 >= sw) x1 = sw - 1;
        var a = small[y0 * sw + x0];
        var b = small[y0 * sw + x1];
        var c = small[y1 * sw + x0];
        var d = small[y1 * sw + x1];
        var top = a + (b - a) * tx;
        var bot = c + (d - c) * tx;
        out[y * w + x] = (top + (bot - top) * ty) | 0;
      }
    }
    return out;
  }

  function findPaper(lum, w, h) {
    var thr = percentile(lum, 42);
    if (thr < 150) thr = 150;
    var minX = w, minY = h, maxX = -1, maxY = -1, count = 0;
    for (var y = 0; y < h; y++) {
      var row = y * w;
      for (var x = 0; x < w; x++) {
        if (lum[row + x] >= thr) {
          count++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX) return null;
    var bw = maxX - minX + 1;
    var bh = maxY - minY + 1;
    var area = (bw * bh) / (w * h);
    var fill = count / (w * h);
    if (area > 0.97 || area < 0.28 || fill < 0.18) return null;
    var insetX = Math.max(1, (w / 140) | 0);
    var insetY = Math.max(1, (h / 140) | 0);
    minX = Math.max(0, Math.min(maxX - 32, minX + insetX));
    minY = Math.max(0, Math.min(maxY - 32, minY + insetY));
    maxX = Math.min(w - 1, Math.max(minX + 32, maxX - insetX));
    maxY = Math.min(h - 1, Math.max(minY + 32, maxY - insetY));
    bw = maxX - minX + 1;
    bh = maxY - minY + 1;
    if (bw < 32 || bh < 32) return null;
    return { x: minX, y: minY, w: bw, h: bh };
  }

  function enhanceImage(img) {
    var maxSide = 2200;
    var iw = img.naturalWidth || img.width;
    var ih = img.naturalHeight || img.height;
    var scale = Math.min(1, maxSide / Math.max(iw, ih));
    var w = Math.max(8, Math.round(iw * scale));
    var h = Math.max(8, Math.round(ih * scale));
    var canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    var image = ctx.getImageData(0, 0, w, h);
    var data = image.data;
    var n = w * h;
    var lum = new Uint8Array(n);
    var i, p;
    for (i = 0, p = 0; i < n; i++, p += 4) {
      lum[i] = (data[p] * 30 + data[p + 1] * 59 + data[p + 2] * 11) / 100;
    }
    var cell = Math.max(32, Math.min(96, Math.min(w, h) / 16));
    var sw = Math.max(8, (w / cell) | 0);
    var sh = Math.max(8, (h / cell) | 0);
    var small = downsampleMax(lum, w, h, sw, sh);
    boxBlur(small, sw, sh, 3);
    var bg = upsample(small, sw, sh, w, h);
    var flat = new Uint8Array(n);
    for (i = 0, p = 0; i < n; i++, p += 4) {
      var origR = data[p];
      var origG = data[p + 1];
      var origB = data[p + 2];
      var origL = lum[i];
      var bgi2 = bg[i] < 16 ? 16 : bg[i];
      var norm = origL * 255 / bgi2;
      if (norm > 255) norm = 255;
      var r, g, b;
      if (norm < 150) {
        r = origR; g = origG; b = origB;
      } else {
        var paper = (norm - 150) / 105;
        if (paper < 0) paper = 0;
        if (paper > 1) paper = 1;
        paper = 0.75 + 0.25 * paper;
        r = clamp((origR * 255 / bgi2) | 0);
        g = clamp((origG * 255 / bgi2) | 0);
        b = clamp((origB * 255 / bgi2) | 0);
        r = clamp((r + (255 - r) * paper) | 0);
        g = clamp((g + (255 - g) * paper) | 0);
        b = clamp((b + (255 - b) * paper) | 0);
      }
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      flat[i] = (r * 30 + g * 59 + b * 11) / 100;
    }
    ctx.putImageData(image, 0, 0);
    var box = findPaper(flat, w, h);
    if (box) {
      var cut = document.createElement("canvas");
      cut.width = box.w;
      cut.height = box.h;
      cut.getContext("2d").drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
      return cut;
    }
    return canvas;
  }

  function watermarkOn() {
    var box = document.getElementById("wmOn");
    var input = document.getElementById("wmText");
    if (!box || !box.checked || !input) return "";
    return (input.value || "").trim();
  }

  function drawWatermark(ctx, pw, ph, text) {
    if (!text) return;
    ctx.save();
    ctx.translate(pw / 2, ph / 2);
    ctx.rotate((-32 * Math.PI) / 180);
    var size = Math.max(16, Math.min(pw, ph) / 13);
    ctx.font = "bold " + size + "px sans-serif";
    ctx.fillStyle = "rgba(75,85,99,0.16)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    var stepX = Math.max(48, ctx.measureText(text).width + size * 1.8);
    var stepY = size * 3.4;
    var span = Math.max(pw, ph) * 1.4;
    for (var y = -span; y <= span; y += stepY) {
      for (var x = -span; x <= span; x += stepX) {
        ctx.fillText(text, x, y);
      }
    }
    ctx.restore();
  }

  function pageCanvas(pw, ph) {
    var c = document.createElement("canvas");
    c.width = Math.round(pw * SCALE);
    c.height = Math.round(ph * SCALE);
    var ctx = c.getContext("2d");
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, pw, ph);
    return { canvas: c, ctx: ctx, pw: pw, ph: ph };
  }

  function loadImageFile(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("无法解码照片：" + file.name));
      };
      img.src = url;
    });
  }

  async function photosToPages(files, wm, scan) {
    var pages = [];
    for (var i = 0; i < files.length; i++) {
      var img = await loadImageFile(files[i]);
      var source = scan ? enhanceImage(img) : img;
      var iw = source.width || source.naturalWidth;
      var ih = source.height || source.naturalHeight;
      var landscape = iw > ih;
      var pw = landscape ? PAGE_H : PAGE_W;
      var ph = landscape ? PAGE_W : PAGE_H;
      var page = pageCanvas(pw, ph);
      var scale = Math.max(pw / iw, ph / ih);
      var dw = iw * scale;
      var dh = ih * scale;
      var left = (pw - dw) / 2;
      var top = (ph - dh) / 2;
      page.ctx.drawImage(source, left, top, dw, dh);
      drawWatermark(page.ctx, pw, ph, wm);
      pages.push(page);
    }
    if (!pages.length) throw new Error("请先选择照片");
    return pages;
  }

  function localName(tag) {
    if (!tag) return "";
    var i = tag.indexOf(":");
    return i >= 0 ? tag.slice(i + 1) : tag;
  }

  function attr(el, name) {
    if (el.getAttribute(name)) return el.getAttribute(name);
    if (el.getAttribute("w:" + name)) return el.getAttribute("w:" + name);
    if (el.getAttribute("r:" + name)) return el.getAttribute("r:" + name);
    for (var i = 0; i < el.attributes.length; i++) {
      var a = el.attributes[i];
      if (localName(a.name) === name) return a.value;
    }
    return null;
  }

  function parseXml(text) {
    return new DOMParser().parseFromString(text, "application/xml");
  }

  function parseRels(xmlText) {
    var map = {};
    if (!xmlText) return map;
    var doc = parseXml(xmlText);
    var nodes = doc.getElementsByTagName("*");
    for (var i = 0; i < nodes.length; i++) {
      if (localName(nodes[i].tagName) === "Relationship") {
        var id = attr(nodes[i], "Id");
        var target = attr(nodes[i], "Target");
        if (id && target) map[id] = target;
      }
    }
    return map;
  }

  function parseHeadingStyles(xmlText) {
    var map = {};
    if (!xmlText) return map;
    var doc = parseXml(xmlText);
    var styles = [];
    var nodes = doc.getElementsByTagName("*");
    for (var i = 0; i < nodes.length; i++) {
      if (localName(nodes[i].tagName) === "style") styles.push(nodes[i]);
    }
    for (var s = 0; s < styles.length; s++) {
      var style = styles[s];
      var styleId = attr(style, "styleId");
      if (!styleId) continue;
      var kids = style.getElementsByTagName("*");
      for (var k = 0; k < kids.length; k++) {
        var n = localName(kids[k].tagName);
        if (n === "name") {
          var v = attr(kids[k], "val") || "";
          var low = v.toLowerCase();
          if (low.indexOf("heading") === 0 || v.indexOf("标题") === 0) {
            var digits = low.replace(/[^0-9]/g, "");
            map[styleId] = digits ? parseInt(digits, 10) : 1;
          } else if (low === "title" || v === "标题") {
            map[styleId] = 0;
          }
        } else if (n === "outlineLvl" && map[styleId] == null) {
          var lv = parseInt(attr(kids[k], "val") || "0", 10);
          if (!isNaN(lv)) map[styleId] = lv + 1;
        }
      }
    }
    return map;
  }

  function applyStyle(para, headingLevel) {
    if (!para.styleId) return;
    var lv = headingLevel[para.styleId];
    if (lv != null) {
      para.bold = true;
      if (lv <= 0) { para.fontSize = 24; para.align = "center"; }
      else if (lv === 1) para.fontSize = 20;
      else if (lv === 2) para.fontSize = 16;
      else para.fontSize = 13.5;
      return;
    }
    var low = para.styleId.toLowerCase();
    if (low.indexOf("title") >= 0 || para.styleId.indexOf("标题") >= 0) {
      para.bold = true;
      para.fontSize = 24;
      para.align = "center";
    }
  }

  function valBool(v) {
    return v == null || (v !== "0" && String(v).toLowerCase() !== "false");
  }

  function parseColor(hex, fallback) {
    if (!hex || hex.length < 6 || hex.toLowerCase() === "auto") return fallback;
    if (!/^[0-9a-fA-F]{6}/.test(hex)) return fallback;
    return "#" + hex.slice(0, 6);
  }

  function parseDocument(xmlText) {
    var doc = parseXml(xmlText);
    if (doc.querySelector("parsererror")) throw new Error("Word 文档 XML 无法解析");
    return doc;
  }

  function walkBody(root, rels, headingLevel) {
    var blocks = [];
    function walk(node, state) {
      if (node.nodeType !== 1) return;
      var name = localName(node.tagName);
      if (name === "tr") {
        var cells = [];
        var tcs = [];
        collectByName(node, "tc", tcs);
        for (var i = 0; i < tcs.length; i++) {
          cells.push(textOf(tcs[i]).trim());
        }
        var line = cells.join("  |  ");
        if (line.trim()) blocks.push({ type: "text", text: line, fontSize: 10, bold: false, align: "left", color: "#222222" });
        return;
      }
      if (name === "p") {
        var para = {
          text: "",
          bold: false,
          underline: false,
          fontSize: 11,
          align: "left",
          color: "#222222",
          pageBreak: false,
          list: false,
          styleId: null
        };
        fillPara(node, para, headingLevel, rels, blocks);
        emitPara(blocks, para);
        return;
      }
      if (name === "blip") {
        var rid = attr(node, "embed");
        if (rid) blocks.push({ type: "image", rid: rid });
      }
      var kids = node.childNodes;
      for (var k = 0; k < kids.length; k++) walk(kids[k], state);
    }
    walk(root, {});
    return blocks;
  }

  function collectByName(root, local, out) {
    var kids = root.childNodes;
    for (var i = 0; i < kids.length; i++) {
      var n = kids[i];
      if (n.nodeType !== 1) continue;
      if (localName(n.tagName) === local) out.push(n);
      else collectByName(n, local, out);
    }
  }

  function textOf(el) {
    var t = "";
    var nodes = el.getElementsByTagName("*");
    for (var i = 0; i < nodes.length; i++) {
      if (localName(nodes[i].tagName) === "t") t += nodes[i].textContent || "";
    }
    return t;
  }

  function fillPara(p, para, headingLevel, rels, blocks) {
    function visit(el) {
      if (el.nodeType !== 1) return;
      var name = localName(el.tagName);
      if (name === "pStyle") {
        para.styleId = attr(el, "val");
        applyStyle(para, headingLevel);
      } else if (name === "jc") {
        var v = attr(el, "val");
        if (v === "center") para.align = "center";
        else if (v === "right" || v === "end") para.align = "right";
      } else if (name === "numPr" || name === "ilvl") {
        para.list = true;
      } else if (name === "b") {
        if (valBool(attr(el, "val"))) para.bold = true;
      } else if (name === "u") {
        para.underline = true;
      } else if (name === "sz" || name === "szCs") {
        var sz = parseInt(attr(el, "val") || "0", 10);
        if (sz > 0) para.fontSize = Math.max(para.fontSize, sz / 2);
      } else if (name === "color") {
        para.color = parseColor(attr(el, "val"), para.color);
      } else if (name === "t") {
        para.text += el.textContent || "";
      } else if (name === "tab") {
        para.text += "    ";
      } else if (name === "br") {
        if (attr(el, "type") === "page") para.pageBreak = true;
        else para.text += "\n";
      } else if (name === "blip") {
        var rid = attr(el, "embed");
        if (rid) blocks.push({ type: "image", rid: rid });
      }
      var kids = el.childNodes;
      for (var i = 0; i < kids.length; i++) visit(kids[i]);
    }
    visit(p);
  }

  function emitPara(blocks, para) {
    var raw = para.text || "";
    var trimmed = raw.trim();
    if (!trimmed && !para.pageBreak) {
      if (raw.length) blocks.push({ type: "text", text: "", fontSize: para.fontSize, bold: false, align: "left", color: "#222" });
      return;
    }
    blocks.push({
      type: "text",
      text: para.list && trimmed ? "•  " + trimmed : raw.replace(/[\t\x0B\f\r]+/g, " "),
      fontSize: para.fontSize,
      bold: para.bold,
      underline: para.underline,
      align: para.align,
      color: para.color,
      pageBreak: para.pageBreak
    });
  }

  function wrapLines(ctx, text, maxW) {
    if (!text) return [""];
    var paragraphs = String(text).split("\n");
    var lines = [];
    for (var p = 0; p < paragraphs.length; p++) {
      var str = paragraphs[p];
      if (!str) { lines.push(""); continue; }
      var current = "";
      var chars = Array.from(str);
      for (var i = 0; i < chars.length; i++) {
        var trial = current + chars[i];
        if (ctx.measureText(trial).width > maxW && current) {
          lines.push(current);
          current = chars[i];
        } else current = trial;
      }
      if (current) lines.push(current);
    }
    return lines.length ? lines : [""];
  }

  async function blobFromZip(files, path) {
    var data = files[path];
    if (!data) return null;
    var lower = path.toLowerCase();
    var mime = "image/jpeg";
    if (lower.endsWith(".png")) mime = "image/png";
    else if (lower.endsWith(".gif")) mime = "image/gif";
    else if (lower.endsWith(".webp")) mime = "image/webp";
    return URL.createObjectURL(new Blob([data], { type: mime }));
  }

  function resolveImagePath(target) {
    if (!target) return null;
    var path = target;
    if (path.charAt(0) === "/") path = path.slice(1);
    if (path.indexOf("../") === 0) path = path.slice(3);
    if (path.indexOf("word/") !== 0) path = "word/" + path;
    return path;
  }

  async function loadZipImage(files, target) {
    var path = resolveImagePath(target);
    var url = await blobFromZip(files, path);
    if (!url && target) {
      var name = target.split("/").pop();
      url = await blobFromZip(files, "word/media/" + name);
    }
    if (!url) return null;
    return await new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  async function docxToPages(file, wm) {
    var buf = await file.arrayBuffer();
    var files = await ZipReader.readZip(buf);
    var documentXml = ZipReader.text(files, "word/document.xml");
    if (!documentXml) throw new Error("不是有效的 Word 文档（缺少 document.xml）");
    var rels = parseRels(ZipReader.text(files, "word/_rels/document.xml.rels"));
    var headingLevel = parseHeadingStyles(ZipReader.text(files, "word/styles.xml"));
    var parsed = parseDocument(documentXml);
    var blocks = walkBody(parsed.documentElement, rels, headingLevel);
    if (!blocks.length) throw new Error("文档里没有可导出的正文");

    var pages = [];
    var page = null;
    var y = 0;
    var contentW = PAGE_W - DOC_MARGIN * 2;

    function stamp(p) {
      drawWatermark(p.ctx, PAGE_W, PAGE_H, wm);
    }
    function newPage() {
      if (page) {
        stamp(page);
        pages.push(page);
      }
      page = pageCanvas(PAGE_W, PAGE_H);
      y = DOC_MARGIN;
    }
    newPage();

    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      if (b.type === "image") {
        var img = await loadZipImage(files, rels[b.rid]);
        if (!img) continue;
        var maxW = contentW;
        var maxH = PAGE_H - DOC_MARGIN * 2;
        var scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
        var dw = img.naturalWidth * scale;
        var dh = img.naturalHeight * scale;
        if (y + dh > PAGE_H - DOC_MARGIN) newPage();
        var left = DOC_MARGIN + (contentW - dw) / 2;
        page.ctx.drawImage(img, left, y, dw, dh);
        y += dh + 10;
        continue;
      }
      if (b.pageBreak && y > DOC_MARGIN + 1) newPage();
      var text = b.text || "";
      if (!text) {
        y += (b.fontSize || 11) * 0.6;
        continue;
      }
      var ctx = page.ctx;
      ctx.font = (b.bold ? "bold " : "normal ") + (b.fontSize || 11) + "px serif";
      ctx.fillStyle = b.color || "#222222";
      ctx.textBaseline = "top";
      var lines = wrapLines(ctx, text, contentW);
      var lineH = (b.fontSize || 11) * 1.28;
      for (var li = 0; li < lines.length; li++) {
        if (y + lineH > PAGE_H - DOC_MARGIN) newPage();
        ctx = page.ctx;
        ctx.font = (b.bold ? "bold " : "normal ") + (b.fontSize || 11) + "px serif";
        ctx.fillStyle = b.color || "#222222";
        ctx.textBaseline = "top";
        var line = lines[li];
        var x = DOC_MARGIN;
        if (b.align === "center") {
          ctx.textAlign = "center";
          x = PAGE_W / 2;
        } else if (b.align === "right") {
          ctx.textAlign = "right";
          x = PAGE_W - DOC_MARGIN;
        } else {
          ctx.textAlign = "left";
        }
        ctx.fillText(line, x, y);
        if (b.underline) {
          var w = ctx.measureText(line).width;
          var ux = b.align === "center" ? x - w / 2 : b.align === "right" ? x - w : x;
          ctx.beginPath();
          ctx.moveTo(ux, y + lineH - 2);
          ctx.lineTo(ux + w, y + lineH - 2);
          ctx.strokeStyle = b.color || "#222";
          ctx.stroke();
        }
        y += lineH;
      }
      y += Math.max(6, (b.fontSize || 11) * 0.35);
    }
    if (page) {
      stamp(page);
      pages.push(page);
    }
    return pages;
  }

  global.Convert = {
    watermarkOn: watermarkOn,
    scanOn: scanOn,
    photosToPages: photosToPages,
    docxToPages: docxToPages
  };
})(window);
