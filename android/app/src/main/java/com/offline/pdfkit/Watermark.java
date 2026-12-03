package com.offline.pdfkit;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;

/**
 * 可选文字水印。文本为空时不绘制（默认无水印）。
 * 斜向平铺、低透明度，盖在页面内容之上。
 */
final class Watermark {
    private Watermark() {}

    static boolean enabled(String text) {
        return text != null && text.trim().length() > 0;
    }

    static String normalize(String text) {
        return enabled(text) ? text.trim() : "";
    }

    static void draw(Canvas canvas, int pageW, int pageH, String raw) {
        if (!enabled(raw) || canvas == null || pageW <= 0 || pageH <= 0) return;
        String text = raw.trim();
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(0xFF4B5563);
        paint.setAlpha(36);
        float size = Math.max(16f, Math.min(pageW, pageH) / 13f);
        paint.setTextSize(size);
        paint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        paint.setTextAlign(Paint.Align.CENTER);
        float stepX = paint.measureText(text) + size * 1.8f;
        float stepY = size * 3.4f;
        if (stepX < 48f) stepX = 48f;
        canvas.save();
        canvas.translate(pageW / 2f, pageH / 2f);
        canvas.rotate(-32f);
        float span = Math.max(pageW, pageH) * 1.4f;
        for (float y = -span; y <= span; y += stepY) {
            for (float x = -span; x <= span; x += stepX) {
                canvas.drawText(text, x, y, paint);
            }
        }
        canvas.restore();
    }
}
