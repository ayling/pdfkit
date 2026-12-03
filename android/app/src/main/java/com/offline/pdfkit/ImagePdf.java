package com.offline.pdfkit;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.content.ContentResolver;

import java.io.OutputStream;
import java.util.List;

/**
 * 照片 → PDF。思路对齐 GitHub josch/img2pdf：
     * 一张照片一页，铺满 A4，不留边框（超出部分裁掉）。
     * scan=true 时做文档增强：去阴影、纸面拉白、裁桌边。
     * 水印可选：文本为空则不加。
     */
final class ImagePdf {
    // A4 @ 72dpi
    static final int PAGE_W = 595;
    static final int PAGE_H = 842;

    private ImagePdf() {}

    static void convert(ContentResolver cr, List<Uri> images, OutputStream out) throws Exception {
        convert(cr, images, out, "", true);
    }

    static void convert(ContentResolver cr, List<Uri> images, OutputStream out, String watermark) throws Exception {
        convert(cr, images, out, watermark, true);
    }

    static void convert(ContentResolver cr, List<Uri> images, OutputStream out, String watermark, boolean scan) throws Exception {
        if (images == null || images.isEmpty()) {
            throw new IllegalArgumentException("请先选择照片");
        }
        PdfDocument pdf = new PdfDocument();
        try {
            int index = 0;
            for (Uri uri : images) {
                Bitmap bmp = ImageLoader.decode(cr, uri, 4096);
                if (bmp == null) {
                    throw new IllegalArgumentException("无法解码第 " + (index + 1) + " 张照片");
                }
                if (scan) {
                    Bitmap enhanced = ScanEnhance.apply(bmp);
                    if (enhanced != bmp) bmp.recycle();
                    bmp = enhanced;
                }
                try {
                    boolean landscape = bmp.getWidth() > bmp.getHeight();
                    int pw = landscape ? PAGE_H : PAGE_W;
                    int ph = landscape ? PAGE_W : PAGE_H;
                    PdfDocument.PageInfo info = new PdfDocument.PageInfo.Builder(pw, ph, index + 1).create();
                    PdfDocument.Page page = pdf.startPage(info);
                    Canvas canvas = page.getCanvas();
                    canvas.drawColor(Color.WHITE);
                    // 铺满页面：按较长边缩放，超出裁掉，不留白边
                    float scale = Math.max(pw / (float) bmp.getWidth(), ph / (float) bmp.getHeight());
                    float dw = bmp.getWidth() * scale;
                    float dh = bmp.getHeight() * scale;
                    float left = (pw - dw) / 2f;
                    float top = (ph - dh) / 2f;
                    Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                    canvas.drawBitmap(bmp, null, new RectF(left, top, left + dw, top + dh), paint);
                    Watermark.draw(canvas, pw, ph, watermark);
                    pdf.finishPage(page);
                } finally {
                    bmp.recycle();
                }
                index++;
            }
            pdf.writeTo(out);
        } finally {
            pdf.close();
        }
    }
}
