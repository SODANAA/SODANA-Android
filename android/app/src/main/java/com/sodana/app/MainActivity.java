package com.sodana.app;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebSettings;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.widget.Toast;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
public class MainActivity extends Activity {
 private static final int FILE_REQUEST=4102;
 private static final String HOME_URL="file:///android_asset/sodana/index.html";
 private WebView webView;
 private ValueCallback<Uri[]> fileCallback;
 private String monitorScript;
 private String pendingFilterToken;
 private boolean fileChooserAllowed=false;
 @Override protected void onCreate(Bundle state){
  super.onCreate(state); monitorScript=readAsset("sodana/monitor.js");
  webView=new WebView(this);
  webView.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT));
  webView.getSettings().setJavaScriptEnabled(true);
  WebSettings settings=webView.getSettings();
  // Present a normal mobile Chrome identity instead of Android WebView; legacy TSETMC
  // can serve a reduced page to embedded browsers, which omits its filter controls.
  String userAgent=settings.getUserAgentString();
  if(userAgent!=null) settings.setUserAgentString(userAgent.replace("; wv","").replace("Version/4.0 ",""));
  settings.setDatabaseEnabled(true);
  settings.setJavaScriptCanOpenWindowsAutomatically(true);
  CookieManager cookieManager=CookieManager.getInstance();
  cookieManager.setAcceptCookie(true);
  cookieManager.setAcceptThirdPartyCookies(webView,true);
  // The legacy TSETMC filter page still loads some resources over HTTP.
  // Android 7 WebView blocks mixed content by default, leaving its filter DOM empty.
  webView.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
  webView.addJavascriptInterface(new AndroidBridge(),"SodanaAndroid");
  settings.setDomStorageEnabled(true);
  settings.setAllowFileAccess(true);
  settings.setMediaPlaybackRequiresUserGesture(true);
  webView.setWebViewClient(new WebViewClient(){
   @Override public void onPageFinished(WebView view,String url){
    super.onPageFinished(view,url); String host=Uri.parse(url).getHost();
    if(isTsetmcHost(host)&&monitorScript!=null&&!monitorScript.isEmpty()) {
     view.evaluateJavascript("window.__tswAndroidTsetmcContext=true;",null);
     if(pendingFilterToken!=null&&!pendingFilterToken.isEmpty())
      view.evaluateJavascript("window.__tswFilterToken="+org.json.JSONObject.quote(pendingFilterToken)+";",null);
     view.evaluateJavascript("eval("+org.json.JSONObject.quote(monitorScript)+")",null);
    }
   }
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return handleNavigation(request.getUrl());}
   @SuppressWarnings("deprecation") @Override public boolean shouldOverrideUrlLoading(WebView view,String url){return handleNavigation(Uri.parse(url));}
  });
  // Never hand unexpected TSETMC navigation/download responses to Android's Downloads app.
  // This keeps the monitoring flow inside this WebView instead of abandoning the app.
  webView.setDownloadListener(new DownloadListener(){
   @Override public void onDownloadStart(String url,String userAgent,String contentDisposition,String mimeType,long contentLength){
    Toast.makeText(MainActivity.this,"صفحهٔ TSETMC پاسخ دانلود فرستاد؛ برای جلوگیری از خروج ناخواسته، دانلود خودکار متوقف شد.",Toast.LENGTH_LONG).show();
   }
  });
  webView.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
    if(!fileChooserAllowed){callback.onReceiveValue(null);return true;}
    fileChooserAllowed=false;
    if(fileCallback!=null)fileCallback.onReceiveValue(null); fileCallback=callback;
    try{startActivityForResult(params.createIntent(),FILE_REQUEST);return true;}
    catch(Exception e){fileCallback=null;callback.onReceiveValue(null);return true;}
   }
  });
  setContentView(webView);
  if(state==null)webView.loadUrl(HOME_URL);else{webView.restoreState(state);if(webView.getUrl()==null)webView.loadUrl(HOME_URL);}
 }
 private class AndroidBridge {
  @JavascriptInterface public void allowFileChooser(){fileChooserAllowed=true;}
  @JavascriptInterface public void openTsetmc(final String token){
   pendingFilterToken=(token==null?"":token.replaceAll("[^A-Za-z0-9_\\-]",""));
   // Never let a stale import permission open Downloads during monitoring.
   fileChooserAllowed=false;
   runOnUiThread(new Runnable(){ public void run(){
    String target="https://old.tsetmc.com/Loader.aspx?ParTree=15131F";
    if(pendingFilterToken!=null&&!pendingFilterToken.isEmpty()) target+="#tsw="+pendingFilterToken;
    webView.loadUrl(target);
   }});
  }
 }
 private boolean handleNavigation(Uri uri){
  String scheme=uri.getScheme(),host=uri.getHost();
  if(isTsetmcHost(host)) {
   String fragment=uri.getFragment();
   if(fragment!=null&&fragment.startsWith("tsw=")) pendingFilterToken=fragment.substring(4);
   return false;
  }
  if("file".equals(scheme)||"about".equals(scheme))return false;
  if(host!=null&&(host.equals("github.io")||host.endsWith(".github.io")))return false;
  try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(Exception ignored){}
  return true;
 }
 private boolean isTsetmcHost(String host){return host!=null&&(host.equals("old.tsetmc.com")||host.equals("tsetmc.com")||host.endsWith(".tsetmc.com"));}
 private String readAsset(String path){
  StringBuilder b=new StringBuilder();
  try(InputStream in=getAssets().open(path);BufferedReader r=new BufferedReader(new InputStreamReader(in,"UTF-8"))){
   String line;while((line=r.readLine())!=null)b.append(line).append('\n');
  }catch(Exception e){return "";} return b.toString();
 }
 @Override public void onBackPressed(){if(webView.canGoBack())webView.goBack();else super.onBackPressed();}
 @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
  super.onActivityResult(requestCode,resultCode,data);
  if(requestCode==FILE_REQUEST&&fileCallback!=null){fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode,data));fileCallback=null;}
 }
 @Override protected void onSaveInstanceState(Bundle out){webView.saveState(out);super.onSaveInstanceState(out);}
 @Override protected void onDestroy(){if(fileCallback!=null)fileCallback.onReceiveValue(null);if(webView!=null)webView.destroy();super.onDestroy();}
}