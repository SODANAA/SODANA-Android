package com.sodana.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {
    private static final int FILE_REQUEST = 4102;
    private static final String MONITOR_URL = "https://sodanaa.github.io/SODANA-Android/monitor.js?v=95";

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private volatile String monitorScript;
    private volatile boolean monitorLoading;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(true);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                String host = Uri.parse(url).getHost();
                if (isTsetmcHost(host)) injectMonitor(view);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if ((host != null && (host.equals("github.io") || host.endsWith(".github.io")
                        || host.equals("tsetmc.com") || host.endsWith(".tsetmc.com")))) {
                    return false;
                }
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_REQUEST);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        setContentView(webView);
        if (savedInstanceState == null) {
            webView.loadUrl("https://sodanaa.github.io/SODANA-Android/");
        } else {
            webView.restoreState(savedInstanceState);
        }
    }

    private boolean isTsetmcHost(String host) {
        return host != null && (host.equals("old.tsetmc.com") || host.equals("tsetmc.com")
                || host.endsWith(".tsetmc.com"));
    }

    private void injectMonitor(final WebView view) {
        String cached = monitorScript;
        if (cached != null) {
            runMonitor(view, cached);
            return;
        }
        synchronized (this) {
            if (monitorLoading) return;
            monitorLoading = true;
        }

        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(MONITOR_URL).openConnection();
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(20000);
                connection.setRequestMethod("GET");
                connection.setRequestProperty("Cache-Control", "no-cache");

                StringBuilder builder = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(connection.getInputStream(), "UTF-8"))) {
                    String line;
                    while ((line = reader.readLine()) != null) builder.append(line).append('\n');
                }
                final String script = builder.toString();
                monitorScript = script;
                runOnUiThread(() -> {
                    Uri current = Uri.parse(view.getUrl() == null ? "" : view.getUrl());
                    if (isTsetmcHost(current.getHost())) runMonitor(view, script);
                });
            } catch (Exception e) {
                Log.e("SODANA", "Could not load monitor script", e);
            } finally {
                if (connection != null) connection.disconnect();
                monitorLoading = false;
            }
        }).start();
    }

    private void runMonitor(WebView view, String script) {
        view.evaluateJavascript("eval(" + JSONObject.quote(script) + ")", null);
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_REQUEST) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
                fileCallback = null;
            }
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onDestroy() {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        webView.destroy();
        super.onDestroy();
    }
}
