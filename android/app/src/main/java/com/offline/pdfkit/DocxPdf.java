package com.offline.pdfkit;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;

import org.xmlpull.v1.XmlPullParser;
import org.xmlpull.v1.XmlPullParserFactory;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Word(.docx) → PDF。解析思路对齐 GitHub mwilliamson/mammoth：
 * 读 document.xml / 关系 / 样式，抽出段落、标题、表格、内嵌图，
     * 再用系统字体排到 PdfDocument。纯本地。
     * 水印可选：文本为空则不加。
     * 复杂版式（文本框、修订、SmartArt）会简化，不等于 Word 打印预览 1:1。
     */
final class DocxPdf {
    static final int PAGE_W = 595;
    static final int PAGE_H = 842;
    static final float MARGIN = 54f;

    private DocxPdf() {}

    static void convert(ContentResolver cr, Uri docx, File cacheDir, OutputStream out) throws Exception {
        convert(cr, docx, cacheDir, out, "");
    }

    static void convert(ContentResolver cr, Uri docx, File cacheDir, OutputStream out, String watermark) throws Exception {
        File tmp = File.createTempFile("docx-", ".docx", cacheDir);
        try {
            copy(cr.openInputStream(docx), tmp);
            ZipFile zip = new ZipFile(tmp);
            try {
                Map<String, String> rels = parseRels(readZip(zip, "word/_rels/document.xml.rels"));
                Map<String, Integer> headingLevel = parseHeadingStyles(readZip(zip, "word/styles.xml"));
                List<Block> blocks = parseDocument(readZip(zip, "word/document.xml"), rels, headingLevel, zip);
                render(blocks, out, watermark);
            } finally {
                zip.close();
            }
        } finally {
            // noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    private static void render(List<Block> blocks, OutputStream out, String watermark) throws Exception {
        PdfDocument pdf = new PdfDocument();
        try {
            LayoutState state = new LayoutState(pdf, watermark);
            state.newPage();
            for (Block block : blocks) {
                if (block.type == Block.IMAGE) {
                    state.drawImage(block.image);
                } else {
                    state.drawParagraph(block);
                }
            }
            state.finish();
            pdf.writeTo(out);
        } finally {
            pdf.close();
        }
    }

    private static final class LayoutState {
        final PdfDocument pdf;
        final String watermark;
        final float contentWidth = PAGE_W - MARGIN * 2;
        PdfDocument.Page page;
        Canvas canvas;
        float y;
        int pageNo;

        LayoutState(PdfDocument pdf, String watermark) {
            this.pdf = pdf;
            this.watermark = watermark;
        }

        void stampAndFinishPage() {
            if (page == null) return;
            Watermark.draw(canvas, PAGE_W, PAGE_H, watermark);
            pdf.finishPage(page);
            page = null;
        }

        void newPage() {
            stampAndFinishPage();
            pageNo++;
            page = pdf.startPage(new PdfDocument.PageInfo.Builder(PAGE_W, PAGE_H, pageNo).create());
            canvas = page.getCanvas();
            canvas.drawColor(Color.WHITE);
            y = MARGIN;
        }

        void finish() {
            stampAndFinishPage();
        }

        void drawParagraph(Block block) {
            if (block.pageBreakBefore && y > MARGIN + 1) newPage();
            String text = block.text == null ? "" : block.text;
            if (text.length() == 0) {
                y += block.fontSize * 0.6f;
                return;
            }
            TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            paint.setColor(block.color);
            paint.setTextSize(block.fontSize);
            paint.setTypeface(block.bold
                    ? Typeface.create(Typeface.SERIF, Typeface.BOLD)
                    : Typeface.create(Typeface.SERIF, Typeface.NORMAL));
            paint.setUnderlineText(block.underline);
            Layout.Alignment align = Layout.Alignment.ALIGN_NORMAL;
            if (block.align == 1) align = Layout.Alignment.ALIGN_CENTER;
            if (block.align == 2) align = Layout.Alignment.ALIGN_OPPOSITE;
            StaticLayout layout = StaticLayout.Builder
                    .obtain(text, 0, text.length(), paint, (int) contentWidth)
                    .setAlignment(align)
                    .setLineSpacing(2f, 1.12f)
                    .setIncludePad(false)
                    .build();
            int remaining = 0;
            while (remaining < layout.getLineCount()) {
                float available = PAGE_H - MARGIN - y;
                if (available < block.fontSize * 1.4f) {
                    newPage();
                    available = PAGE_H - MARGIN - y;
                }
                int startLine = remaining;
                int endLine = startLine;
                while (endLine < layout.getLineCount()) {
                    float h = layout.getLineBottom(endLine) - layout.getLineTop(startLine);
                    if (h > available && endLine > startLine) break;
                    endLine++;
                }
                if (endLine == startLine) endLine = startLine + 1;
                canvas.save();
                canvas.translate(MARGIN, y - layout.getLineTop(startLine));
                canvas.clipRect(0, layout.getLineTop(startLine), contentWidth, layout.getLineBottom(endLine - 1));
                layout.draw(canvas);
                canvas.restore();
                y += layout.getLineBottom(endLine - 1) - layout.getLineTop(startLine);
                remaining = endLine;
                if (remaining < layout.getLineCount()) newPage();
            }
            y += Math.max(6, block.fontSize * 0.35f);
        }

        void drawImage(Bitmap bmp) {
            if (bmp == null) return;
            try {
                float maxW = contentWidth;
                float maxH = PAGE_H - MARGIN * 2;
                float scale = Math.min(maxW / bmp.getWidth(), maxH / bmp.getHeight());
                if (scale > 1f) scale = 1f;
                float dw = bmp.getWidth() * scale;
                float dh = bmp.getHeight() * scale;
                if (y + dh > PAGE_H - MARGIN) newPage();
                float left = MARGIN + (contentWidth - dw) / 2f;
                Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                canvas.drawBitmap(bmp, null, new RectF(left, y, left + dw, y + dh), paint);
                y += dh + 10;
            } finally {
                bmp.recycle();
            }
        }
    }

    static final class Block {
        static final int TEXT = 0;
        static final int IMAGE = 1;
        int type = TEXT;
        String text = "";
        boolean bold;
        boolean underline;
        float fontSize = 11f;
        int align;
        int color = 0xFF222222;
        boolean pageBreakBefore;
        Bitmap image;
    }

    private static final class Para {
        final StringBuilder text = new StringBuilder();
        boolean bold;
        boolean underline;
        float fontSize = 11f;
        int align;
        int color = 0xFF222222;
        boolean pageBreak;
        boolean list;
        String styleId;
    }

    private static List<Block> parseDocument(byte[] xml, Map<String, String> rels,
                                            Map<String, Integer> headingLevel, ZipFile zip) throws Exception {
        List<Block> blocks = new ArrayList<Block>();
        if (xml == null || xml.length == 0) {
            throw new IllegalArgumentException("不是有效的 Word 文档（缺少 document.xml）");
        }
        XmlPullParser p = newParser();
        p.setInput(new ByteArrayInputStream(xml), "UTF-8");

        Para para = null;
        boolean inTableRow = false;
        StringBuilder row = null;
        String cellSep = "";
        boolean runBold = false;
        boolean runUnderline = false;
        float runSize = -1;

        int event;
        while ((event = p.next()) != XmlPullParser.END_DOCUMENT) {
            if (event != XmlPullParser.START_TAG && event != XmlPullParser.END_TAG) continue;
            String name = local(p);
            if (name.length() == 0) continue;
            if (event == XmlPullParser.START_TAG) {
                if (name.equals("tr")) {
                    inTableRow = true;
                    row = new StringBuilder();
                    cellSep = "";
                } else if (name.equals("tc") && row != null) {
                    row.append(cellSep);
                    cellSep = "  |  ";
                } else if (name.equals("p")) {
                    para = new Para();
                } else if (name.equals("pStyle") && para != null) {
                    para.styleId = val(p);
                    applyStyle(para, headingLevel);
                } else if (name.equals("jc") && para != null) {
                    String v = val(p);
                    if ("center".equals(v)) para.align = 1;
                    else if ("right".equals(v) || "end".equals(v)) para.align = 2;
                } else if ((name.equals("numPr") || name.equals("ilvl")) && para != null) {
                    para.list = true;
                } else if (name.equals("r")) {
                    runBold = false;
                    runUnderline = false;
                    runSize = -1;
                } else if (name.equals("b")) {
                    String v = val(p);
                    runBold = v == null || (!"0".equals(v) && !"false".equalsIgnoreCase(v));
                } else if (name.equals("u")) {
                    runUnderline = true;
                } else if (name.equals("sz") || name.equals("szCs")) {
                    try {
                        runSize = Integer.parseInt(val(p)) / 2f;
                    } catch (Exception ignored) {
                    }
                } else if (name.equals("color")) {
                    if (para != null) para.color = parseColor(val(p), para.color);
                } else if (name.equals("t") && para != null) {
                    if (p.next() == XmlPullParser.TEXT) {
                        if (runBold) para.bold = true;
                        if (runUnderline) para.underline = true;
                        if (runSize > 0) para.fontSize = Math.max(para.fontSize, runSize);
                        para.text.append(p.getText());
                    }
                } else if (name.equals("tab") && para != null) {
                    para.text.append("    ");
                } else if (name.equals("br") && para != null) {
                    String type = attr(p, "type");
                    if ("page".equals(type)) para.pageBreak = true;
                    else para.text.append("\n");
                } else if (name.equals("blip")) {
                    String rid = attr(p, "embed");
                    Bitmap img = loadImage(zip, rels.get(rid));
                    if (img != null) {
                        Block b = new Block();
                        b.type = Block.IMAGE;
                        b.image = img;
                        blocks.add(b);
                    }
                }
            } else {
                if (name.equals("p") && para != null) {
                    if (inTableRow && row != null) {
                        String t = para.text.toString().trim();
                        if (t.length() > 0) row.append(t);
                    } else {
                        emitPara(blocks, para);
                    }
                    para = null;
                } else if (name.equals("tr") && row != null) {
                    Block b = new Block();
                    b.text = row.toString();
                    b.fontSize = 10f;
                    b.bold = false;
                    if (b.text.trim().length() > 0) blocks.add(b);
                    row = null;
                    inTableRow = false;
                }
            }
        }
        if (blocks.isEmpty()) {
            throw new IllegalArgumentException("文档里没有可导出的正文");
        }
        return blocks;
    }

    private static void applyStyle(Para para, Map<String, Integer> headingLevel) {
        if (para.styleId == null) return;
        Integer lv = headingLevel.get(para.styleId);
        if (lv != null) {
            para.bold = true;
            int n = lv.intValue();
            if (n <= 0) {
                para.fontSize = 24f;
                para.align = 1;
            } else if (n == 1) para.fontSize = 20f;
            else if (n == 2) para.fontSize = 16f;
            else para.fontSize = 13.5f;
            return;
        }
        String low = para.styleId.toLowerCase(Locale.US);
        if (low.contains("title") || low.contains("标题")) {
            para.bold = true;
            para.fontSize = 24f;
            para.align = 1;
        }
    }

    private static void emitPara(List<Block> blocks, Para para) {
        String raw = para.text.toString();
        String trimmed = raw.trim();
        if (trimmed.length() == 0 && !para.pageBreak) {
            if (raw.length() > 0) {
                Block spacer = new Block();
                spacer.fontSize = para.fontSize;
                spacer.text = "";
                blocks.add(spacer);
            }
            return;
        }
        Block b = new Block();
        b.pageBreakBefore = para.pageBreak;
        b.bold = para.bold;
        b.underline = para.underline;
        b.fontSize = para.fontSize;
        b.align = para.align;
        b.color = para.color;
        if (para.list && trimmed.length() > 0) b.text = "•  " + trimmed;
        else b.text = raw.replaceAll("[\\t\\x0B\\f\\r]+", " ");
        blocks.add(b);
    }

    private static Bitmap loadImage(ZipFile zip, String target) {
        if (target == null || target.length() == 0) return null;
        String path = target;
        if (path.startsWith("/")) path = path.substring(1);
        if (path.startsWith("../")) path = path.substring(3);
        if (!path.startsWith("word/")) path = "word/" + path;
        byte[] data = readZip(zip, path);
        if (data == null) {
            data = readZip(zip, "word/media/" + target.substring(target.lastIndexOf('/') + 1));
        }
        if (data == null) return null;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, opts);
        int longest = Math.max(opts.outWidth, opts.outHeight);
        opts.inJustDecodeBounds = false;
        opts.inSampleSize = 1;
        while (longest / opts.inSampleSize > 2048) opts.inSampleSize *= 2;
        return BitmapFactory.decodeByteArray(data, 0, data.length, opts);
    }

    private static Map<String, String> parseRels(byte[] xml) throws Exception {
        Map<String, String> map = new HashMap<String, String>();
        if (xml == null) return map;
        XmlPullParser p = newParser();
        p.setInput(new ByteArrayInputStream(xml), "UTF-8");
        int event;
        while ((event = p.next()) != XmlPullParser.END_DOCUMENT) {
            if (event == XmlPullParser.START_TAG && "Relationship".equals(local(p))) {
                String id = attr(p, "Id");
                String target = attr(p, "Target");
                if (id != null && target != null) map.put(id, target);
            }
        }
        return map;
    }

    private static Map<String, Integer> parseHeadingStyles(byte[] xml) throws Exception {
        Map<String, Integer> map = new HashMap<String, Integer>();
        if (xml == null) return map;
        XmlPullParser p = newParser();
        p.setInput(new ByteArrayInputStream(xml), "UTF-8");
        String styleId = null;
        int event;
        while ((event = p.next()) != XmlPullParser.END_DOCUMENT) {
            if (event == XmlPullParser.START_TAG) {
                String name = local(p);
                if ("style".equals(name)) {
                    styleId = attr(p, "styleId");
                } else if ("name".equals(name) && styleId != null) {
                    String v = val(p);
                    if (v != null) {
                        String low = v.toLowerCase(Locale.US);
                        if (low.startsWith("heading") || low.startsWith("标题")) {
                            int lv = 1;
                            String digits = low.replaceAll("[^0-9]", "");
                            if (digits.length() > 0) {
                                try { lv = Integer.parseInt(digits); } catch (Exception ignored) {}
                            }
                            map.put(styleId, Integer.valueOf(lv));
                        } else if ("title".equals(low) || "标题".equals(v)) {
                            map.put(styleId, Integer.valueOf(0));
                        }
                    }
                } else if ("outlineLvl".equals(name) && styleId != null && !map.containsKey(styleId)) {
                    try {
                        map.put(styleId, Integer.valueOf(Integer.parseInt(val(p)) + 1));
                    } catch (Exception ignored) {
                    }
                }
            } else if (event == XmlPullParser.END_TAG && "style".equals(local(p))) {
                styleId = null;
            }
        }
        return map;
    }

    private static XmlPullParser newParser() throws Exception {
        XmlPullParserFactory f = XmlPullParserFactory.newInstance();
        f.setNamespaceAware(true);
        return f.newPullParser();
    }

    private static String local(XmlPullParser p) {
        String n = p.getName();
        if (n == null) return "";
        int c = n.indexOf(':');
        return c >= 0 ? n.substring(c + 1) : n;
    }

    private static String attr(XmlPullParser p, String name) {
        String v = p.getAttributeValue(null, name);
        if (v != null) return v;
        for (int i = 0; i < p.getAttributeCount(); i++) {
            String an = p.getAttributeName(i);
            int c = an.indexOf(':');
            String local = c >= 0 ? an.substring(c + 1) : an;
            if (name.equals(local)) return p.getAttributeValue(i);
        }
        return null;
    }

    private static String val(XmlPullParser p) {
        return attr(p, "val");
    }

    private static int parseColor(String hex, int fallback) {
        if (hex == null || hex.length() < 6 || "auto".equalsIgnoreCase(hex)) return fallback;
        try {
            return 0xFF000000 | Integer.parseInt(hex.substring(0, 6), 16);
        } catch (Exception e) {
            return fallback;
        }
    }

    private static byte[] readZip(ZipFile zip, String name) {
        if (name == null) return null;
        ZipEntry e = zip.getEntry(name);
        if (e == null) return null;
        InputStream in = null;
        try {
            in = zip.getInputStream(e);
            return readAll(in);
        } catch (Exception ex) {
            return null;
        } finally {
            if (in != null) try { in.close(); } catch (Exception ignored) {}
        }
    }

    private static void copy(InputStream in, File dest) throws Exception {
        if (in == null) throw new IllegalArgumentException("无法读取 Word 文件");
        FileOutputStream out = new FileOutputStream(dest);
        try {
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } finally {
            in.close();
            out.close();
        }
    }

    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[16 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        return bos.toByteArray();
    }
}
