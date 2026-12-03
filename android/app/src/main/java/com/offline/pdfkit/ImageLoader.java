package com.offline.pdfkit;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.util.Size;

import java.io.IOException;

final class ImageLoader {
    private ImageLoader() {}

    static Bitmap decode(ContentResolver cr, Uri uri, int maxSide) throws IOException {
        ImageDecoder.Source src = ImageDecoder.createSource(cr, uri);
        return ImageDecoder.decodeBitmap(src, new ImageDecoder.OnHeaderDecodedListener() {
            @Override
            public void onHeaderDecoded(ImageDecoder decoder, ImageDecoder.ImageInfo info, ImageDecoder.Source source) {
                decoder.setMutableRequired(false);
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                Size size = info.getSize();
                int w = size.getWidth();
                int h = size.getHeight();
                int longest = Math.max(w, h);
                if (longest > maxSide && longest > 0) {
                    float scale = maxSide / (float) longest;
                    decoder.setTargetSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
                }
            }
        });
    }
}
