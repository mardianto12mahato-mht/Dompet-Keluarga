package id.keluarga.keuangan;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends AppCompatActivity {

    private static final String APP_ENTRY_URL = "https://appassets.androidplatform.net/assets/www/index.html";

    private WebView webView;
    private ValueCallback<Uri[]> fileUploadCallback;
    private ActivityResultLauncher<Intent> fileChooserLauncher;
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private long lastBackPressMs = 0L;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF064E3B);
        webView = new WebView(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);

        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return windowInsets;
        });

        fileChooserLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    if (fileUploadCallback == null) return;
                    Uri[] uris = null;
                    if (result.getResultCode() == Activity.RESULT_OK) {
                        Intent data = result.getData();
                        if (data != null && data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                            ClipData clip = data.getClipData();
                            List<Uri> list = new ArrayList<>();
                            for (int i = 0; i < clip.getItemCount(); i++) {
                                Uri u = clip.getItemAt(i).getUri();
                                if (u != null) list.add(u);
                            }
                            uris = list.toArray(new Uri[0]);
                        } else if (data != null && data.getData() != null) {
                            uris = new Uri[]{ data.getData() };
                        }
                    }
                    fileUploadCallback.onReceiveValue(uris);
                    fileUploadCallback = null;
                }
        );

        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setSupportMultipleWindows(false);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClientCompat() {
            @Nullable
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && "appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())) {
                    return assetLoader.shouldInterceptRequest(uri);
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(@NonNull WebView view, @NonNull WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && "appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())) {
                    return false;
                }
                if (uri != null && ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) { }
                    return true;
                }
                return false;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (fileUploadCallback != null) {
                    fileUploadCallback.onReceiveValue(null);
                    fileUploadCallback = null;
                }
                fileUploadCallback = filePathCallback;

                Intent contentIntent = new Intent(Intent.ACTION_GET_CONTENT);
                contentIntent.addCategory(Intent.CATEGORY_OPENABLE);
                contentIntent.setType("*/*");
                if (fileChooserParams != null && fileChooserParams.getAcceptTypes() != null) {
                    String[] accepts = fileChooserParams.getAcceptTypes();
                    if (accepts.length > 0 && accepts[0] != null && !accepts[0].trim().isEmpty()) {
                        String a = accepts[0].trim();
                        if (!a.startsWith(".")) contentIntent.setType(a);
                    }
                }

                try {
                    fileChooserLauncher.launch(Intent.createChooser(contentIntent, "Pilih File Cadangan (.json)"));
                    return true;
                } catch (Exception e) {
                    fileUploadCallback = null;
                    Toast.makeText(MainActivity.this, "Gagal membuka pemilih file.", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){ return (window.handleAndroidBackPress && window.handleAndroidBackPress()) ? 'true' : 'false'; })()",
                        val -> {
                            if ("\"true\"".equals(val) || "true".equals(val)) return;
                            long now = System.currentTimeMillis();
                            if (now - lastBackPressMs < 2000L) {
                                finish();
                            } else {
                                lastBackPressMs = now;
                                Toast.makeText(MainActivity.this, "Tekan sekali lagi untuk keluar dari Dompet Keluarga", Toast.LENGTH_SHORT).show();
                            }
                        }
                );
            }
        });

        webView.loadUrl(APP_ENTRY_URL);
    }

    @Override
    protected void onDestroy() {
        if (fileUploadCallback != null) {
            fileUploadCallback.onReceiveValue(null);
            fileUploadCallback = null;
        }
        ioExecutor.shutdownNow();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    public class AndroidBridge {

        @JavascriptInterface
        public void printCurrentPage(final String jobName, final String orientation, final String paper) {
            runOnUiThread(() -> {
                if (webView == null) return;
                try {
                    PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (printManager == null) {
                        Toast.makeText(MainActivity.this, "Layanan cetak Android tidak tersedia.", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    String safeJob = (jobName != null && !jobName.trim().isEmpty())
                            ? jobName.trim()
                            : "Laporan_Dompet_Keluarga";
                    PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(safeJob);

                    boolean isLandscape = "landscape".equalsIgnoreCase(orientation);
                    PrintAttributes.MediaSize baseSize = PrintAttributes.MediaSize.ISO_A4;
                    PrintAttributes.MediaSize mediaSize = isLandscape
                            ? baseSize.asLandscape()
                            : baseSize.asPortrait();

                    PrintAttributes attrs = new PrintAttributes.Builder()
                            .setMediaSize(mediaSize)
                            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                            .build();

                    printManager.print(safeJob, adapter, attrs);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Gagal membuka dialog cetak: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void saveBase64File(final String base64Data, final String filename, final String mimeType) {
            if (base64Data == null || base64Data.isEmpty()) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Isi file kosong.", Toast.LENGTH_SHORT).show());
                return;
            }
            ioExecutor.execute(() -> {
                try {
                    byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                    String rawName = (filename != null && !filename.trim().isEmpty()) ? filename.trim() : "Dompet_Keluarga.csv";
                    String safeName = rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
                    String mime = (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType.trim() : "application/octet-stream";

                    String savedLocationText;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues cv = new ContentValues();
                        cv.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                        cv.put(MediaStore.Downloads.MIME_TYPE, mime);
                        cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/DompetKeluarga");
                        ContentResolver resolver = getContentResolver();
                        Uri dlUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                        if (dlUri != null) {
                            try (OutputStream os = resolver.openOutputStream(dlUri)) {
                                if (os != null) os.write(bytes);
                            }
                        }
                        savedLocationText = "Tersimpan di Download/DompetKeluarga/" + safeName;
                    } else {
                        File extDir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                        if (extDir != null && !extDir.exists()) extDir.mkdirs();
                        File extFile = new File(extDir != null ? extDir : getFilesDir(), safeName);
                        try (FileOutputStream fos = new FileOutputStream(extFile)) {
                            fos.write(bytes);
                        }
                        savedLocationText = "Tersimpan: " + extFile.getName();
                    }

                    File sharedDir = new File(getCacheDir(), "shared");
                    if (!sharedDir.exists()) sharedDir.mkdirs();
                    File sharedFile = new File(sharedDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(sharedFile)) {
                        fos.write(bytes);
                    }
                    Uri shareUri = FileProvider.getUriForFile(
                            MainActivity.this,
                            getPackageName() + ".fileprovider",
                            sharedFile
                    );

                    final String toastMsg = savedLocationText;
                    runOnUiThread(() -> {
                        Toast.makeText(MainActivity.this, toastMsg, Toast.LENGTH_LONG).show();
                        try {
                            Intent shareIntent = new Intent(Intent.ACTION_SEND);
                            shareIntent.setType(mime);
                            shareIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
                            shareIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
                            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            startActivity(Intent.createChooser(shareIntent, "Buka / Bagikan " + safeName));
                        } catch (Exception ignored) { }
                    });
                } catch (Exception e) {
                    final String errMsg = e.getMessage();
                    runOnUiThread(() -> Toast.makeText(
                            MainActivity.this,
                            "Gagal menyimpan file: " + errMsg,
                            Toast.LENGTH_LONG
                    ).show());
                }
            });
        }
    }
}
