package com.sodana.app

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.view.ViewGroup
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    @Volatile private var monitorScript: String? = null
    @Volatile private var monitorLoading = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = true
            settings.mediaPlaybackRequiresUserGesture = true
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView, url: String) {
                    super.onPageFinished(view, url)
                    val host = Uri.parse(url).host.orEmpty()
                    if (host == "old.tsetmc.com" || host == "tsetmc.com" || host.endsWith(".tsetmc.com")) {
                        injectMonitor(view)
                    }
                }

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val host = request.url.host.orEmpty()
                    return if (host == "github.io" || host.endsWith(".github.io") ||
                        host == "tsetmc.com" || host.endsWith(".tsetmc.com")) {
                        false
                    } else {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                        true
                    }
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView,
                    callback: ValueCallback<Array<Uri>>,
                    params: FileChooserParams
                ): Boolean {
                    fileCallback?.onReceiveValue(null)
                    fileCallback = callback
                    return try {
                        startActivityForResult(params.createIntent(), FILE_REQUEST)
                        true
                    } catch (_: Exception) {
                        fileCallback = null
                        false
                    }
                }
            }
        }
        setContentView(webView)
        if (savedInstanceState == null) {
            webView.loadUrl("https://sodanaa.github.io/SODANA-Android/")
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    // Download the monitor in native code, then execute it in the TSETMC WebView.
    // This avoids relying on Chrome bookmarks or a page-created external script tag.
    private fun injectMonitor(view: WebView) {
        val cached = monitorScript
        if (cached != null) {
            runMonitor(view, cached)
            return
        }
        synchronized(this) {
            if (monitorLoading) return
            monitorLoading = true
        }
        Thread {
            var connection: HttpURLConnection? = null
            try {
                connection = (URL(MONITOR_URL) .openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15000
                    readTimeout = 20000
                    requestMethod = "GET"
                    setRequestProperty("Cache-Control", "no-cache")
                }
                val script = connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                monitorScript = script
                runOnUiThread {
                    val host = Uri.parse(view.url.orEmpty()).host.orEmpty()
                    if (host == "old.tsetmc.com" || host == "tsetmc.com" || host.endsWith(".tsetmc.com")) {
                        runMonitor(view, script)
                    }
                }
            } catch (e: Exception) {
                Log.e("SODANA", "Could not load monitor script", e)
            } finally {
                connection?.disconnect()
                monitorLoading = false
            }
        }.start()
    }

    private fun runMonitor(view: WebView, script: String) {
        // Quote the source as a JS string so newlines and quotes remain safe.
        view.evaluateJavascript("eval(" + JSONObject.quote(script) + ")", null)
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == FILE_REQUEST) {
            fileCallback?.onReceiveValue(
                WebChromeClient.FileChooserParams.parseResult(resultCode, data)
            )
            fileCallback = null
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        fileCallback?.onReceiveValue(null)
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val FILE_REQUEST = 4102
        private const val MONITOR_URL = "https://sodanaa.github.io/SODANA-Android/monitor.js?v=95"
    }
}
