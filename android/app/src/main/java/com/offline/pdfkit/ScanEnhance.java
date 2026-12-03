package com.offline.pdfkit;

import android.graphics.Bitmap;
import android.graphics.Color;

/**
 * 文档照片增强：去阴影、纸面拉白、裁掉桌面黑边。
 * 目标接近 WPS「扫描件」观感——纸是白的，尽量看不出手机拍的。
 */
final class ScanEnhance {
    private ScanEnhance() {}

    static Bitmap apply(Bitmap src) {
        if (src == null) return null;
        Bitmap bmp = src.getConfig() == Bitmap.Config.ARGB_8888 && src.isMutable()
                ? src
                : src.copy(Bitmap.Config.ARGB_8888, true);
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        if (w < 8 || h < 8) return bmp;

        int[] px = new int[w * h];
        bmp.getPixels(px, 0, w, 0, 0, w, h);

        int[] lum = new int[w * h];
        for (int i = 0; i < px.length; i++) {
            int c = px[i];
            int r = (c >> 16) & 255;
            int g = (c >> 8) & 255;
            int b = c & 255;
            lum[i] = (r * 30 + g * 59 + b * 11) / 100;
        }

        // 大约 32–96 像素一格，保证一格里既有纸也有字，局部最亮才是纸面
        int cell = Math.max(32, Math.min(96, Math.min(w, h) / 16));
        int sw = Math.max(8, w / cell);
        int sh = Math.max(8, h / cell);
        int[] small = downsampleMax(lum, w, h, sw, sh);
        boxBlur(small, sw, sh, 3);
        int[] bg = upsample(small, sw, sh, w, h);

        int[] flat = new int[w * h];
        for (int i = 0; i < px.length; i++) {
            int c = px[i];
            int origR = (c >> 16) & 255;
            int origG = (c >> 8) & 255;
            int origB = c & 255;
            int origL = lum[i];
            int bgi = bg[i] < 16 ? 16 : bg[i];
            int norm = origL * 255 / bgi;
            if (norm > 255) norm = 255;
            int r, g, b;
            if (norm < 150) {
                // 字、线、印章：保留原稿，稍微压一点对比
                r = origR;
                g = origG;
                b = origB;
            } else {
                // 纸面：去掉阴影和发黄，拉到白纸
                float paper = (norm - 150) / 105f;
                if (paper < 0f) paper = 0f;
                if (paper > 1f) paper = 1f;
                paper = 0.75f + 0.25f * paper;
                r = clamp((int) (origR * 255f / bgi));
                g = clamp((int) (origG * 255f / bgi));
                b = clamp((int) (origB * 255f / bgi));
                r = clamp((int) (r + (255 - r) * paper));
                g = clamp((int) (g + (255 - g) * paper));
                b = clamp((int) (b + (255 - b) * paper));
            }
            px[i] = Color.argb(255, r, g, b);
            flat[i] = (r * 30 + g * 59 + b * 11) / 100;
        }

        int[] box = findPaper(flat, w, h);
        if (box != null) {
            Bitmap cropped = Bitmap.createBitmap(px, box[0] + box[1] * w, w, box[2], box[3], Bitmap.Config.ARGB_8888);
            if (bmp != src) bmp.recycle();
            return cropped;
        }
        bmp.setPixels(px, 0, w, 0, 0, w, h);
        return bmp;
    }

    private static int[] findPaper(int[] lum, int w, int h) {
        int thr = percentile(lum, 42);
        if (thr < 150) thr = 150;
        int minX = w;
        int minY = h;
        int maxX = -1;
        int maxY = -1;
        int count = 0;
        for (int y = 0; y < h; y++) {
            int row = y * w;
            for (int x = 0; x < w; x++) {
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
        int bw = maxX - minX + 1;
        int bh = maxY - minY + 1;
        float area = (bw * (float) bh) / (w * (float) h);
        float fill = count / (float) (w * h);
        if (area > 0.97f || area < 0.28f || fill < 0.18f) return null;
        // 往里收，去掉桌边黑框，不额外留白边
        int insetX = Math.max(1, w / 140);
        int insetY = Math.max(1, h / 140);
        minX = Math.max(0, Math.min(maxX - 32, minX + insetX));
        minY = Math.max(0, Math.min(maxY - 32, minY + insetY));
        maxX = Math.min(w - 1, Math.max(minX + 32, maxX - insetX));
        maxY = Math.min(h - 1, Math.max(minY + 32, maxY - insetY));
        bw = maxX - minX + 1;
        bh = maxY - minY + 1;
        if (bw < 32 || bh < 32) return null;
        return new int[]{minX, minY, bw, bh};
    }

    private static int[] downsampleMax(int[] lum, int w, int h, int sw, int sh) {
        int[] out = new int[sw * sh];
        for (int sy = 0; sy < sh; sy++) {
            int y0 = sy * h / sh;
            int y1 = (sy + 1) * h / sh;
            if (y1 <= y0) y1 = y0 + 1;
            for (int sx = 0; sx < sw; sx++) {
                int x0 = sx * w / sw;
                int x1 = (sx + 1) * w / sw;
                if (x1 <= x0) x1 = x0 + 1;
                int max = 0;
                for (int y = y0; y < y1; y++) {
                    int row = y * w;
                    for (int x = x0; x < x1; x++) {
                        int v = lum[row + x];
                        if (v > max) max = v;
                    }
                }
                out[sy * sw + sx] = max;
            }
        }
        return out;
    }

    private static void boxBlur(int[] img, int w, int h, int passes) {
        int[] tmp = new int[w * h];
        for (int p = 0; p < passes; p++) {
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    int sum = 0;
                    int n = 0;
                    for (int dy = -1; dy <= 1; dy++) {
                        int yy = y + dy;
                        if (yy < 0 || yy >= h) continue;
                        int row = yy * w;
                        for (int dx = -1; dx <= 1; dx++) {
                            int xx = x + dx;
                            if (xx < 0 || xx >= w) continue;
                            sum += img[row + xx];
                            n++;
                        }
                    }
                    tmp[y * w + x] = sum / n;
                }
            }
            System.arraycopy(tmp, 0, img, 0, img.length);
        }
    }

    private static int[] upsample(int[] small, int sw, int sh, int w, int h) {
        int[] out = new int[w * h];
        for (int y = 0; y < h; y++) {
            float fy = (y + 0.5f) * sh / h - 0.5f;
            int y0 = (int) Math.floor(fy);
            int y1 = y0 + 1;
            float ty = fy - y0;
            if (y0 < 0) { y0 = 0; ty = 0; }
            if (y1 >= sh) y1 = sh - 1;
            for (int x = 0; x < w; x++) {
                float fx = (x + 0.5f) * sw / w - 0.5f;
                int x0 = (int) Math.floor(fx);
                int x1 = x0 + 1;
                float tx = fx - x0;
                if (x0 < 0) { x0 = 0; tx = 0; }
                if (x1 >= sw) x1 = sw - 1;
                int a = small[y0 * sw + x0];
                int b = small[y0 * sw + x1];
                int c = small[y1 * sw + x0];
                int d = small[y1 * sw + x1];
                float top = a + (b - a) * tx;
                float bot = c + (d - c) * tx;
                out[y * w + x] = (int) (top + (bot - top) * ty);
            }
        }
        return out;
    }

    private static int percentile(int[] values, int p) {
        int[] hist = new int[256];
        for (int v : values) {
            if (v < 0) v = 0;
            if (v > 255) v = 255;
            hist[v]++;
        }
        int target = (int) ((p / 100.0) * values.length);
        int acc = 0;
        for (int i = 0; i < 256; i++) {
            acc += hist[i];
            if (acc >= target) return i;
        }
        return 255;
    }

    private static int clamp(int v) {
        if (v < 0) return 0;
        if (v > 255) return 255;
        return v;
    }
}
