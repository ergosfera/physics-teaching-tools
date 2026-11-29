package net.ergosfera.physicscalculator;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Physics Calculator for Android: the phone calculator page (page/calculator.html, with the engine
 * from the web calculator in engine.js, both copied into the app's assets at build time) in a
 * full-screen WebView. Works offline; the app has no internet permission. The page keeps its own
 * history and settings in localStorage, so they survive a restart.
 */
public class MainActivity extends Activity {
    private static final String PAGE = "file:///android_asset/calculator.html";

    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.background));   // no white flash before the page draws
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100);            // the layout is sized in CSS; the phone's font size would break it
        s.setAllowFileAccess(false);   // assets still load; nothing else on the phone is reachable
        s.setAllowContentAccess(false);

        web.setWebViewClient(new WebViewClient() {
            // Any outside link opens in the browser, never inside the app
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri.toString().startsWith("file:///android_asset/")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (ActivityNotFoundException ignored) { }
                return true;
            }
        });

        web.loadUrl(PAGE);
    }

    // Back: the page closes its settings sheet or returns to the keys first; otherwise leave the app
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        web.evaluateJavascript("window.pcBack ? window.pcBack() : 0",
            v -> { if (!"1".equals(v)) super.onBackPressed(); });
    }
}
