package net.ergosfera.physicscalculator;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Physics Calculator for Android: the web calculator (notebook_calculator.html, copied into the
 * app's assets at build time) in a full-screen WebView. Works offline; the app has no internet
 * permission. The Java side only adds what a browser would otherwise do: picking images for the
 * notebook, saving the notebook as a PNG, and the Back button.
 */
public class MainActivity extends Activity {
    private static final String PAGE = "file:///android_asset/notebook_calculator.html";
    private static final int PICK_IMAGES = 1;

    private WebView web;
    private ValueCallback<Uri[]> pendingPick;

    // The page saves its PNG by clicking a link with a data: URL and a download name.
    // A WebView ignores that, so the click is passed to saveImage() below.
    private static final String SAVE_SHIM =
        "(function(){if(window.__pcShim)return;window.__pcShim=1;" +
        "var click=HTMLAnchorElement.prototype.click;" +
        "HTMLAnchorElement.prototype.click=function(){" +
        "if(this.download&&this.href.indexOf('data:')===0){PhysicsCalculator.saveImage(this.download,this.href);return;}" +
        "return click.call(this);};})();";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100);            // the layout is sized in CSS; the phone's font size would break it
        s.setAllowFileAccess(false);   // assets still load; nothing else on the phone is reachable
        s.setAllowContentAccess(false);

        web.addJavascriptInterface(new Bridge(), "PhysicsCalculator");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript(SAVE_SHIM, null);
            }

            // Any outside link opens in the browser, never inside the app
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri.toString().startsWith("file:///android_asset/")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (ActivityNotFoundException ignored) { }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // The notebook's 📷 button: choose one or more pictures to draw on
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingPick != null) pendingPick.onReceiveValue(null);
                pendingPick = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("image/*");
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(Intent.createChooser(pick, "Choose pictures"), PICK_IMAGES);
                } catch (ActivityNotFoundException e) {
                    pendingPick = null;
                    return false;
                }
                return true;
            }
        });

        if (state != null) web.restoreState(state);
        if (web.getUrl() == null) web.loadUrl(PAGE);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK_IMAGES || pendingPick == null) { super.onActivityResult(request, result, data); return; }
        Uri[] picked = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                picked = new Uri[n];
                for (int i = 0; i < n; i++) picked[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                picked = new Uri[] { data.getData() };
            }
        }
        pendingPick.onReceiveValue(picked);
        pendingPick = null;
    }

    // Back: from the notebook, return to the calculator; from the calculator, leave the app
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        web.evaluateJavascript(
            "(function(){if(document.body.classList.contains('show-nb')){document.getElementById('view-btn').click();return 1;}return 0;})()",
            v -> { if (!"1".equals(v)) super.onBackPressed(); });
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    /** Called from the page (on a background thread). */
    private class Bridge {
        @JavascriptInterface
        public void saveImage(String name, String dataUrl) {
            String message;
            try {
                int comma = dataUrl.indexOf(',');
                if (!dataUrl.startsWith("data:image/png;base64,") || comma < 0) throw new IllegalArgumentException("not a PNG");
                byte[] png = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
                String file = name.replaceAll("[^A-Za-z0-9._-]", "_");
                message = "Saved to " + save(file, png);
            } catch (Exception e) {
                message = "Couldn't save the picture: " + e.getMessage();
            }
            String shown = message;
            runOnUiThread(() -> Toast.makeText(MainActivity.this, shown, Toast.LENGTH_LONG).show());
        }
    }

    /** Saves into Pictures/Physics Calculator (Android 10+), or the app's own pictures folder before that. */
    private String save(String file, byte[] png) throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Images.Media.DISPLAY_NAME, file);
            v.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Physics Calculator");
            Uri uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
            if (uri == null) throw new IllegalStateException("no picture storage");
            try (OutputStream out = getContentResolver().openOutputStream(uri)) { out.write(png); }
            return "Pictures/Physics Calculator";
        }
        File dir = getExternalFilesDir(Environment.DIRECTORY_PICTURES);
        if (dir == null) throw new IllegalStateException("no picture storage");
        File f = new File(dir, file);
        try (FileOutputStream out = new FileOutputStream(f)) { out.write(png); }
        return f.getAbsolutePath();
    }
}
