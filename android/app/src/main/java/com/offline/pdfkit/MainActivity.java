package com.offline.pdfkit;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.Locale;

/**
 * 本地转换：照片 / Word(.docx) → PDF。
 * 默认无水印；打开开关后可自定义文字水印。
 * 转换参考 GitHub josch/img2pdf、mwilliamson/mammoth 的做法，
 * 输出走系统 PdfDocument，文件不出本机。
 */
public class MainActivity extends Activity {
    private static final int REQ_PHOTOS = 1;
    private static final int REQ_DOCX = 2;
    private static final String PREF = "pdfkit";
    private static final String PREF_WM_ON = "wm_on";
    private static final String PREF_WM_TEXT = "wm_text";
    private static final String PREF_SCAN = "scan_on";

    private TextView status;
    private TextView fileHint;
    private ProgressBar progress;
    private Button btnPhotos;
    private Button btnWord;
    private Button btnShare;
    private Switch wmSwitch;
    private EditText wmInput;
    private Switch scanSwitch;
    private Uri lastPdf;
    private String lastName;
    private boolean busy;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(buildUi());
        handleSendIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleSendIntent(intent);
    }

    private View buildUi() {
        int pad = dp(20);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xFFF4F6FA);
        root.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("转 PDF");
        title.setTextColor(0xFF111827);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));

        TextView sub = new TextView(this);
        sub.setText("照片、Word 在手机里直接转成 PDF，不上传。拍文件默认做成白纸扫描件。");
        sub.setTextColor(0xFF4B5563);
        sub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        sub.setPadding(0, dp(6), 0, dp(18));

        btnPhotos = actionButton("照片转 PDF", "拍文件：去阴影、纸面拉白，尽量看不出拍照痕迹", 0xFF1F6FEB);
        btnWord = actionButton("Word 转 PDF", "选择 .docx，正文、标题、表格、图片会带上", 0xFF0F766E);
        btnShare = new Button(this);
        btnShare.setText("打开 / 分享刚生成的 PDF");
        btnShare.setAllCaps(false);
        btnShare.setEnabled(false);
        btnShare.setTextColor(0xFF1F2937);
        btnShare.setBackground(round(0xFFFFFFFF, 0xFFD1D5DB));
        LinearLayout.LayoutParams shareLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(48));
        shareLp.topMargin = dp(10);
        btnShare.setLayoutParams(shareLp);

        LinearLayout scanBox = new LinearLayout(this);
        scanBox.setOrientation(LinearLayout.VERTICAL);
        scanBox.setPadding(dp(14), dp(12), dp(14), dp(12));
        scanBox.setBackground(round(0xFFFFFFFF, 0xFFE5E7EB));
        LinearLayout.LayoutParams scanLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        scanLp.topMargin = dp(16);
        scanBox.setLayoutParams(scanLp);

        scanSwitch = new Switch(this);
        scanSwitch.setText("扫描增强（去阴影、纸面拉白）");
        scanSwitch.setTextColor(0xFF111827);
        scanSwitch.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        scanSwitch.setChecked(getSharedPreferences(PREF, MODE_PRIVATE).getBoolean(PREF_SCAN, true));
        TextView scanHint = new TextView(this);
        scanHint.setText("适合拍文件。关掉则按原图导出。");
        scanHint.setTextColor(0xFF6B7280);
        scanHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        scanHint.setPadding(0, dp(6), 0, 0);
        scanSwitch.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
            @Override public void onCheckedChanged(android.widget.CompoundButton buttonView, boolean isChecked) {
                persistScan();
            }
        });
        scanBox.addView(scanSwitch);
        scanBox.addView(scanHint);

        LinearLayout wmBox = new LinearLayout(this);
        wmBox.setOrientation(LinearLayout.VERTICAL);
        wmBox.setPadding(dp(14), dp(12), dp(14), dp(12));
        wmBox.setBackground(round(0xFFFFFFFF, 0xFFE5E7EB));
        LinearLayout.LayoutParams wmLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        wmLp.topMargin = dp(12);
        wmBox.setLayoutParams(wmLp);

        wmSwitch = new Switch(this);
        wmSwitch.setText("添加文字水印");
        wmSwitch.setTextColor(0xFF111827);
        wmSwitch.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        wmSwitch.setChecked(getSharedPreferences(PREF, MODE_PRIVATE).getBoolean(PREF_WM_ON, false));

        wmInput = new EditText(this);
        wmInput.setHint("自定义水印，例如：内部资料 仅供查阅");
        wmInput.setText(getSharedPreferences(PREF, MODE_PRIVATE).getString(PREF_WM_TEXT, ""));
        wmInput.setSingleLine(true);
        wmInput.setTextColor(0xFF111827);
        wmInput.setHintTextColor(0xFF9CA3AF);
        wmInput.setBackground(round(0xFFF9FAFB, 0xFFD1D5DB));
        wmInput.setPadding(dp(12), dp(10), dp(12), dp(10));
        LinearLayout.LayoutParams inLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        inLp.topMargin = dp(10);
        wmInput.setLayoutParams(inLp);
        syncWatermarkUi();
        wmSwitch.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
            @Override public void onCheckedChanged(android.widget.CompoundButton buttonView, boolean isChecked) {
                persistWatermark();
                syncWatermarkUi();
            }
        });

        wmBox.addView(wmSwitch);
        wmBox.addView(wmInput);

        fileHint = new TextView(this);
        fileHint.setText("还没有选择文件");
        fileHint.setTextColor(0xFF374151);
        fileHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        fileHint.setPadding(0, dp(16), 0, dp(8));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);
        progress.setVisibility(View.GONE);
        progress.setProgressTintList(ColorStateList.valueOf(0xFF1F6FEB));

        status = new TextView(this);
        status.setText("拍文件默认做成白纸扫描件。默认无水印。Word 复杂排版会简化。");
        status.setTextColor(0xFF6B7280);
        status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        status.setPadding(0, dp(8), 0, 0);

        TextView credit = new TextView(this);
        credit.setText("扫描增强：估计纸面光照后去阴影、把背景拉到白纸色。水印仅在打开开关并填写文字时才会加上。");
        credit.setTextColor(0xFF9CA3AF);
        credit.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        credit.setPadding(0, dp(24), 0, 0);

        btnPhotos.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { pickPhotos(); }
        });
        btnWord.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { pickDocx(); }
        });
        btnShare.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { shareLast(); }
        });

        root.addView(title);
        root.addView(sub);
        root.addView(btnPhotos);
        LinearLayout.LayoutParams gap = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(12));
        root.addView(spacer(12));
        root.addView(btnWord);
        root.addView(scanBox);
        root.addView(wmBox);
        root.addView(btnShare);
        root.addView(fileHint);
        root.addView(progress);
        root.addView(status);
        root.addView(credit);

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(root);
        return scroll;
    }

    private View spacer(int h) {
        View v = new View(this);
        v.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(h)));
        return v;
    }

    private Button actionButton(String title, String desc, int color) {
        Button b = new Button(this);
        b.setText(title + "\n" + desc);
        b.setAllCaps(false);
        b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        b.setPadding(dp(16), dp(14), dp(16), dp(14));
        b.setTextColor(Color.WHITE);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        b.setBackground(round(color, color));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        b.setMinHeight(dp(72));
        b.setLayoutParams(lp);
        return b;
    }

    private GradientDrawable round(int fill, int stroke) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(dp(14));
        d.setStroke(dp(1), stroke);
        return d;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void pickPhotos() {
        if (busy) return;
        Intent i = new Intent(Intent.ACTION_GET_CONTENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("image/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(Intent.createChooser(i, "选择照片"), REQ_PHOTOS);
    }

    private void pickDocx() {
        if (busy) return;
        Intent i = new Intent(Intent.ACTION_GET_CONTENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
        i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                "application/msword",
                "application/octet-stream"
        });
        startActivityForResult(Intent.createChooser(i, "选择 Word 文档"), REQ_DOCX);
    }

    private void handleSendIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            String type = intent.getType();
            if (uri == null) return;
            if (type != null && type.startsWith("image/")) {
                ArrayList<Uri> list = new ArrayList<Uri>();
                list.add(uri);
                convertPhotos(list);
            } else {
                convertDocx(uri, displayName(uri));
            }
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null && !list.isEmpty()) convertPhotos(list);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (resultCode != RESULT_OK || data == null) return;
        if (requestCode == REQ_PHOTOS) {
            ArrayList<Uri> list = collectUris(data);
            if (list.isEmpty()) {
                toast("没有选到照片");
                return;
            }
            convertPhotos(list);
        } else if (requestCode == REQ_DOCX) {
            Uri uri = data.getData();
            if (uri == null) {
                toast("没有选到文档");
                return;
            }
            convertDocx(uri, displayName(uri));
        }
    }

    private ArrayList<Uri> collectUris(Intent data) {
        ArrayList<Uri> list = new ArrayList<Uri>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) list.add(u);
            }
        } else if (data.getData() != null) {
            list.add(data.getData());
        }
        return list;
    }

    private void convertPhotos(final ArrayList<Uri> images) {
        setBusy(true, "正在把 " + images.size() + " 张照片写成 PDF…");
        fileHint.setText("已选 " + images.size() + " 张照片");
        persistWatermark();
        persistScan();
        final String wm = currentWatermark();
        final boolean scan = scanSwitch == null || scanSwitch.isChecked();
        final String name = "扫描_" + stamp() + ".pdf";
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    ImagePdf.convert(getContentResolver(), images, bos, wm, scan);
                    finishOk(name, bos.toByteArray(), wm);
                } catch (Exception e) {
                    fail(e);
                }
            }
        }, "img2pdf").start();
    }

    private void convertDocx(final Uri uri, final String srcName) {
        setBusy(true, "正在解析 Word 并导出 PDF…");
        fileHint.setText("已选：" + (srcName == null ? "文档.docx" : srcName));
        String base = srcName == null ? "文档" : srcName;
        if (base.toLowerCase(Locale.US).endsWith(".docx") || base.toLowerCase(Locale.US).endsWith(".doc")) {
            base = base.substring(0, base.lastIndexOf('.'));
        }
        persistWatermark();
        final String wm = currentWatermark();
        final String name = base + "_" + stamp() + ".pdf";
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    DocxPdf.convert(getContentResolver(), uri, getCacheDir(), bos, wm);
                    finishOk(name, bos.toByteArray(), wm);
                } catch (Exception e) {
                    fail(e);
                }
            }
        }, "docx2pdf").start();
    }

    private void finishOk(final String name, final byte[] pdf, final String wm) {
        try {
            final Uri saved = PdfStore.save(this, name, pdf);
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    lastPdf = saved;
                    lastName = name;
                    String mark = Watermark.enabled(wm) ? "水印「" + wm + "」" : "无水印";
                    setBusy(false, "已保存到下载目录（" + mark + "）：" + name + "\n大小 " + (pdf.length / 1024) + " KB");
                    btnShare.setEnabled(true);
                    toast("转换完成");
                }
            });
        } catch (final Exception e) {
            fail(e);
        }
    }

    private String currentWatermark() {
        if (wmSwitch == null || !wmSwitch.isChecked()) return "";
        return Watermark.normalize(wmInput.getText().toString());
    }

    private void persistWatermark() {
        getSharedPreferences(PREF, MODE_PRIVATE).edit()
                .putBoolean(PREF_WM_ON, wmSwitch != null && wmSwitch.isChecked())
                .putString(PREF_WM_TEXT, wmInput == null ? "" : wmInput.getText().toString())
                .apply();
    }

    private void persistScan() {
        getSharedPreferences(PREF, MODE_PRIVATE).edit()
                .putBoolean(PREF_SCAN, scanSwitch == null || scanSwitch.isChecked())
                .apply();
    }

    private void syncWatermarkUi() {
        boolean on = wmSwitch != null && wmSwitch.isChecked();
        if (wmInput != null) {
            wmInput.setEnabled(on && !busy);
            wmInput.setAlpha(on ? 1f : 0.45f);
        }
    }

    private void fail(final Exception e) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                setBusy(false, "转换失败：" + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
                toast("转换失败");
            }
        });
    }

    private void setBusy(boolean on, String msg) {
        busy = on;
        btnPhotos.setEnabled(!on);
        btnWord.setEnabled(!on);
        if (wmSwitch != null) wmSwitch.setEnabled(!on);
        if (scanSwitch != null) scanSwitch.setEnabled(!on);
        syncWatermarkUi();
        progress.setVisibility(on ? View.VISIBLE : View.GONE);
        if (msg != null) status.setText(msg);
    }

    private void shareLast() {
        if (lastPdf == null) return;
        Intent view = new Intent(Intent.ACTION_VIEW);
        view.setDataAndType(lastPdf, "application/pdf");
        view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent share = new Intent(Intent.ACTION_SEND);
        share.setType("application/pdf");
        share.putExtra(Intent.EXTRA_STREAM, lastPdf);
        share.putExtra(Intent.EXTRA_SUBJECT, lastName);
        share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(view, "打开 PDF");
        chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{share});
        try {
            startActivity(chooser);
        } catch (Exception e) {
            try { startActivity(Intent.createChooser(share, "分享 PDF")); }
            catch (Exception e2) { toast("没有可打开 PDF 的应用"); }
        }
    }

    private String displayName(Uri uri) {
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null && n.length() > 0) return n;
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        return "文档.docx";
    }

    private String stamp() {
        return new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }
}
