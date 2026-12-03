(function () {
  var pickPhotos = document.getElementById("pickPhotos");
  var pickDocx = document.getElementById("pickDocx");
  var dropzone = document.getElementById("dropzone");
  var wmOn = document.getElementById("wmOn");
  var wmText = document.getElementById("wmText");
  var scanOn = document.getElementById("scanOn");
  var fileHint = document.getElementById("fileHint");
  var statusEl = document.getElementById("status");
  var progress = document.getElementById("progress");
  var preview = document.getElementById("preview");
  var pageCount = document.getElementById("pageCount");
  var btnDownload = document.getElementById("btnDownload");
  var btnClear = document.getElementById("btnClear");

  var lastBlob = null;
  var lastName = "";
  var busy = false;

  try {
    wmOn.checked = localStorage.getItem("pdfkit.wmOn") === "1";
    wmText.value = localStorage.getItem("pdfkit.wmText") || "";
    var scanSaved = localStorage.getItem("pdfkit.scanOn");
    scanOn.checked = scanSaved == null ? true : scanSaved === "1";
  } catch (e) {}
  syncWm();

  wmOn.addEventListener("change", function () {
    persistWm();
    syncWm();
  });
  wmText.addEventListener("input", persistWm);

  scanOn.addEventListener("change", persistScan);

  function persistWm() {
    try {
      localStorage.setItem("pdfkit.wmOn", wmOn.checked ? "1" : "0");
      localStorage.setItem("pdfkit.wmText", wmText.value || "");
    } catch (e) {}
  }
  function persistScan() {
    try {
      localStorage.setItem("pdfkit.scanOn", scanOn.checked ? "1" : "0");
    } catch (e) {}
  }
  function syncWm() {
    wmText.disabled = !wmOn.checked || busy;
  }

  pickPhotos.addEventListener("change", function () {
    handleFiles(pickPhotos.files, "photo");
    pickPhotos.value = "";
  });
  pickDocx.addEventListener("change", function () {
    handleFiles(pickDocx.files, "docx");
    pickDocx.value = "";
  });

  ["dragenter", "dragover"].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) {
      e.preventDefault();
      dropzone.classList.add("over");
    });
  });
  ["dragleave", "drop"].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) {
      e.preventDefault();
      dropzone.classList.remove("over");
    });
  });
  dropzone.addEventListener("drop", function (e) {
    if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files, "auto");
  });

  document.addEventListener("paste", function (e) {
    if (!e.clipboardData) return;
    var files = [];
    for (var i = 0; i < e.clipboardData.items.length; i++) {
      var it = e.clipboardData.items[i];
      if (it.kind === "file") files.push(it.getAsFile());
    }
    if (files.length) handleFiles(files, "auto");
  });

  btnDownload.addEventListener("click", function () {
    if (!lastBlob) return;
    var a = document.createElement("a");
    a.href = URL.createObjectURL(lastBlob);
    a.download = lastName || "export.pdf";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1500);
  });

  btnClear.addEventListener("click", function () {
    lastBlob = null;
    lastName = "";
    btnDownload.disabled = true;
    preview.innerHTML = '<div class="preview-empty">选择文件后，这里显示每一页</div>';
    pageCount.textContent = "0 页";
    fileHint.textContent = "还没有选择文件";
    statusEl.textContent = "已清空。默认无水印。";
  });

  function listFiles(fileList) {
    var arr = [];
    for (var i = 0; i < fileList.length; i++) arr.push(fileList[i]);
    return arr;
  }

  function isDocx(file) {
    var n = (file.name || "").toLowerCase();
    return n.endsWith(".docx") || file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  function isImage(file) {
    return (file.type || "").indexOf("image/") === 0 || /\.(jpe?g|png|webp|gif|bmp|heic)$/i.test(file.name || "");
  }

  async function handleFiles(fileList, kind) {
    if (busy) return;
    var files = listFiles(fileList).filter(Boolean);
    if (!files.length) return;
    var wm = Convert.watermarkOn();
    try {
      setBusy(true, "正在转换…");
      var pages;
      var name;
      if (kind === "docx" || (kind === "auto" && files.some(isDocx))) {
        var doc = files.filter(isDocx)[0];
        if (!doc) throw new Error("请选择 .docx 文件（老格式 .doc 请先另存）");
        fileHint.textContent = "已选：" + doc.name;
        pages = await Convert.docxToPages(doc, wm);
        name = doc.name.replace(/\.docx$/i, "") + "_" + stamp() + ".pdf";
      } else {
        var photos = files.filter(isImage);
        if (!photos.length) throw new Error("请选择照片或 Word（.docx）");
        fileHint.textContent = "已选 " + photos.length + " 张照片";
        pages = await Convert.photosToPages(photos, wm, Convert.scanOn());
        name = "照片_" + stamp() + ".pdf";
      }
      renderPreview(pages);
      lastBlob = await PdfBuilder.buildPdf(pages);
      lastName = name;
      btnDownload.disabled = false;
      var mark = wm ? "水印「" + wm + "」" : "无水印";
      setBusy(false, "转换完成（" + mark + "），可下载。大小 " + Math.round(lastBlob.size / 1024) + " KB");
    } catch (err) {
      setBusy(false, "转换失败：" + (err && err.message ? err.message : err));
    }
  }

  function renderPreview(pages) {
    preview.innerHTML = "";
    pageCount.textContent = pages.length + " 页";
    pages.forEach(function (p) {
      var wrap = document.createElement("div");
      wrap.className = "sheet" + (p.pw > p.ph ? " landscape" : "");
      var img = document.createElement("img");
      img.alt = "PDF 预览页";
      img.src = p.canvas.toDataURL("image/jpeg", 0.72);
      wrap.appendChild(img);
      preview.appendChild(wrap);
    });
  }

  function setBusy(on, msg) {
    busy = on;
    progress.hidden = !on;
    syncWm();
    if (msg) statusEl.textContent = msg;
  }

  function stamp() {
    var d = new Date();
    function z(n) { return n < 10 ? "0" + n : "" + n; }
    return d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + "_" + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds());
  }
})();
