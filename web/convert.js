(function (global) {
  var PAGE_W = 595;
  var PAGE_H = 842;
  var PHOTO_MARGIN = 18;
  var DOC_MARGIN = 54;
  var SCALE = 2; // 预览 / 导出清晰度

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

  async function photosToPages(files, wm) {
    var pages = [];
    for (var i = 0; i < files.length; i++) {
      var img = await loadImageFile(files[i]);
      var landscape = img.naturalWidth > img.naturalHeight;
      var pw = landscape ? PAGE_H : PAGE_W;
      var ph = landscape ? PAGE_W : PAGE_H;
      var page = pageCanvas(pw, ph);
      var maxW = pw - PHOTO_MARGIN * 2;
      var maxH = ph - PHOTO_MARGIN * 2;
      var scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
      var dw = img.naturalWidth * scale;
      var dh = img.naturalHeight * scale;
      var left = (pw - dw) / 2;
      var top = (ph - dh) / 2;
      page.ctx.drawImage(img, left, top, dw, dh);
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
    photosToPages: photosToPages,
    docxToPages: docxToPages
  };
})(window);
