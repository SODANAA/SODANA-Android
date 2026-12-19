package com.sodana.app;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.view.Gravity;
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
import android.widget.Button;
import android.widget.FrameLayout;
import android.util.Log;
import android.webkit.SslErrorHandler;
import android.net.http.SslError;
import android.webkit.ConsoleMessage;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
public class MainActivity extends Activity {
 private static final int FILE_REQUEST=4102, EXPORT_REQUEST=4103;
 private static final String HOME_URL="file:///android_asset/sodana/index.html";
 private static final String CHANNEL_ID="sodana_alerts";
 private WebView webView;
 private FrameLayout appFrame;
 private Button homeButton;
 private ValueCallback<Uri[]> fileCallback;
 private String runtimeScript,contentScript,backgroundScript,pendingFilterToken,pendingExportJson;
 private boolean fileChooserAllowed=false;
 private final Handler handler=new Handler(Looper.getMainLooper());
 @Override protected void onCreate(Bundle state){
  super.onCreate(state);
  runtimeScript=readAsset("sodana/extension/runtime.js");
  backgroundScript=readAsset("sodana/extension/background.js");
  contentScript=readAsset("sodana/extension/content.js");
  createNotificationChannel();
  webView=new WebView(this);
  appFrame=new FrameLayout(this);
  appFrame.addView(webView,new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT));
  homeButton=new Button(this);
  homeButton.setText("بازگشت به صفحه اصلی");
  homeButton.setTextSize(12);
  homeButton.setAllCaps(false);
  homeButton.setVisibility(android.view.View.GONE);
  FrameLayout.LayoutParams homeParams=new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT,ViewGroup.LayoutParams.WRAP_CONTENT,Gravity.TOP|Gravity.START);
  homeParams.topMargin=(int)(10*getResources().getDisplayMetrics().density);
  homeParams.leftMargin=(int)(10*getResources().getDisplayMetrics().density);
  appFrame.addView(homeButton,homeParams);
  homeButton.setOnClickListener(new android.view.View.OnClickListener(){
   @Override public void onClick(android.view.View v){
    pendingFilterToken="";
    webView.loadUrl(HOME_URL);
   }
  });
  WebSettings settings=webView.getSettings();
  settings.setJavaScriptEnabled(true);
  String userAgent=settings.getUserAgentString();
  if(userAgent!=null)settings.setUserAgentString(userAgent.replace("; wv","").replace("Version/4.0 ",""));
  settings.setDatabaseEnabled(true);
  settings.setJavaScriptCanOpenWindowsAutomatically(true);
  settings.setDomStorageEnabled(true);
  settings.setAllowFileAccess(true);
  settings.setAllowContentAccess(true);
  settings.setMediaPlaybackRequiresUserGesture(false);
  settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
  CookieManager cm=CookieManager.getInstance();cm.setAcceptCookie(true);cm.setAcceptThirdPartyCookies(webView,true);
  webView.addJavascriptInterface(new AndroidBridge(),"SodanaAndroid");
  webView.setWebViewClient(new WebViewClient(){
   @Override public void onPageFinished(WebView view,String url){
    super.onPageFinished(view,url);
    Uri pageUri=Uri.parse(url);String host=pageUri.getHost();String fragment=pageUri.getFragment();
    if(homeButton!=null)homeButton.setVisibility(isTsetmcHost(host)?android.view.View.VISIBLE:android.view.View.GONE);
    if(fragment!=null&&fragment.startsWith("tsw="))pendingFilterToken=fragment.substring(4);
    if(isTsetmcHost(host)){
     if(runtimeScript.isEmpty()||backgroundScript.isEmpty()||contentScript.isEmpty()){
      Toast.makeText(MainActivity.this,"فایل‌های موتور پایش داخل برنامه ناقص هستند.",Toast.LENGTH_LONG).show();
      return;
     }
     view.evaluateJavascript("window.__tswAndroidTsetmcContext=true;",null);
     String inject="(function(){"+
      "var errors=[];"+
      "try{if(!window.__sodanaRuntimeLoaded){eval("+org.json.JSONObject.quote(runtimeScript)+");window.__sodanaRuntimeLoaded=true;}}catch(e){errors.push('runtime: '+(e.message||e));console.error('SODANA runtime injection failed',e);}"+
      "try{if(!window.__sodanaBackgroundLoaded){eval("+org.json.JSONObject.quote(backgroundScript)+");window.__sodanaBackgroundLoaded=true;}}catch(e){errors.push('background: '+(e.message||e));console.error('SODANA background injection failed',e);}"+
      "try{if(!window.__sodanaContentLoaded){eval("+org.json.JSONObject.quote(contentScript)+");window.__sodanaContentLoaded=true;}}catch(e){errors.push('content: '+(e.message||e));console.error('SODANA content injection failed',e);}"+
      "window.__sodanaExtensionLoaded=!!(window.__sodanaRuntimeLoaded&&window.__sodanaBackgroundLoaded&&window.__sodanaContentLoaded);"+
      "window.__sodanaExtensionError=errors.join(' | ');"+
      "return JSON.stringify({loaded:window.__sodanaExtensionLoaded,error:window.__sodanaExtensionError,host:location.host,ready:document.readyState});"+
      "})();";
     view.evaluateJavascript(inject,new android.webkit.ValueCallback<String>(){
      @Override public void onReceiveValue(String result){
       Log.i("SODANA-TSETMC","Injection result: "+result);
       if(pendingFilterToken!=null&&!pendingFilterToken.isEmpty()){
        String token=pendingFilterToken;
        String boot="(function(){try{var t="+org.json.JSONObject.quote(token)+";if(window.__sodanaBootToken===t)return 'already-started';window.__sodanaBootToken=t;var b=t.replace(/-/g,'+').replace(/_/g,'/');while(b.length%4)b+='=';var raw=decodeURIComponent(escape(atob(b)));var fs=JSON.parse(raw);if(!window.__sodanaExtensionLoaded)return 'extension-not-loaded: '+(window.__sodanaExtensionError||'unknown');if(!window.chrome||!chrome.runtime)return 'runtime-missing';chrome.runtime.sendMessage({type:'START_MULTI_MONITOR',filters:fs}).then(function(r){window.__sodanaStartResult=r;console.log('SODANA start result',r);if(!r||!r.ok)alert('شروع پایش انجام نشد: '+(r&&r.error||'پاسخ نامعتبر'));}).catch(function(e){window.__sodanaStartResult={ok:false,error:String(e)};alert('ارتباط پایش برقرار نشد: '+(e.message||e));});return 'start-message-sent';}catch(e){console.error('SODANA bootstrap failed',e);return 'bootstrap-error: '+(e.message||e);}})();";
        view.evaluateJavascript(boot,new android.webkit.ValueCallback<String>(){
         @Override public void onReceiveValue(String bootResult){
          Log.i("SODANA-TSETMC","Start result: "+bootResult);
          if(bootResult!=null&&(bootResult.contains("extension-not-loaded")||bootResult.contains("runtime-missing")||bootResult.contains("bootstrap-error"))){
           Toast.makeText(MainActivity.this,"راه‌اندازی پایش ناموفق بود: "+bootResult,Toast.LENGTH_LONG).show();
          }
         }
        });
       }
      }
     });
    }
   }
   @Override public void onReceivedError(WebView view,WebResourceRequest request,android.webkit.WebResourceError error){
    super.onReceivedError(view,request,error);
    if(request.isForMainFrame()){
     String message="خطای ارتباط با TSETMC ("+error.getErrorCode()+"): "+error.getDescription();
     Log.e("SODANA-TSETMC",message);
     Toast.makeText(MainActivity.this,message,Toast.LENGTH_LONG).show();
    }
   }
   @Override public void onReceivedHttpError(WebView view,WebResourceRequest request,android.webkit.WebResourceResponse response){
    super.onReceivedHttpError(view,request,response);
    if(request.isForMainFrame()){
     String message="پاسخ سایت TSETMC: HTTP "+response.getStatusCode();
     Log.e("SODANA-TSETMC",message);
     Toast.makeText(MainActivity.this,message,Toast.LENGTH_LONG).show();
    }
   }
   @Override public void onReceivedSslError(WebView view,SslErrorHandler handler,SslError error){
    Log.e("SODANA-TSETMC","SSL error: "+error);
    Toast.makeText(MainActivity.this,"خطای گواهی امنیتی اتصال TSETMC: "+error,Toast.LENGTH_LONG).show();
    handler.cancel();
   }
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return handleNavigation(request.getUrl());}
   @SuppressWarnings("deprecation") @Override public boolean shouldOverrideUrlLoading(WebView view,String url){return handleNavigation(Uri.parse(url));}
  });
  webView.setDownloadListener(new DownloadListener(){
   @Override public void onDownloadStart(String url,String userAgent,String contentDisposition,String mimeType,long contentLength){
    Toast.makeText(MainActivity.this,"دانلود خودکار صفحه متوقف شد.",Toast.LENGTH_LONG).show();
   }
  });
  webView.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onConsoleMessage(ConsoleMessage message){Log.d("SODANA-WebView",message.message()+" -- "+message.sourceId()+":"+message.lineNumber());return true;}
   @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
    if(!fileChooserAllowed){callback.onReceiveValue(null);return true;}
    fileChooserAllowed=false;
    if(fileCallback!=null)fileCallback.onReceiveValue(null);fileCallback=callback;
    try{startActivityForResult(params.createIntent(),FILE_REQUEST);return true;}
    catch(Exception e){fileCallback=null;callback.onReceiveValue(null);return true;}
   }
  });
  setContentView(appFrame);
  if(state==null)webView.loadUrl(HOME_URL);else{webView.restoreState(state);if(webView.getUrl()==null)webView.loadUrl(HOME_URL);}
 }
 private class AndroidBridge {
  @JavascriptInterface public void allowFileChooser(){fileChooserAllowed=true;}
  @JavascriptInterface public void openTsetmc(final String token){
   pendingFilterToken=token==null?"":token.replaceAll("[^A-Za-z0-9_\\-]","");
   fileChooserAllowed=false;
   if(!pendingFilterToken.isEmpty()){
    Intent keepAlive=new Intent(MainActivity.this,MonitorKeepAliveService.class);
    if(Build.VERSION.SDK_INT>=26)startForegroundService(keepAlive);else startService(keepAlive);
   }
   runOnUiThread(new Runnable(){public void run(){
    String target="https://old.tsetmc.com/Loader.aspx?ParTree=15131F";
    webView.loadUrl(target);
   }});
  }
  @JavascriptInterface public void openUrl(final String url){
   runOnUiThread(new Runnable(){public void run(){try{Uri u=Uri.parse(url);startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception ignored){}}});
  }
  @JavascriptInterface public void stopMonitoring(){
   runOnUiThread(new Runnable(){public void run(){
    stopService(new Intent(MainActivity.this,MonitorKeepAliveService.class));
    webView.evaluateJavascript("try{if(window.chrome&&chrome.runtime)chrome.runtime.sendMessage({type:'STOP_MULTI_MONITOR'});}catch(e){}",null);
    handler.postDelayed(new Runnable(){public void run(){pendingFilterToken="";webView.loadUrl(HOME_URL);}},250);
   }});
  }
  @JavascriptInterface public void playAlert(){
   runOnUiThread(new Runnable(){public void run(){
    final ToneGenerator tg=new ToneGenerator(AudioManager.STREAM_NOTIFICATION,100);
    final int[] tones={ToneGenerator.TONE_PROP_BEEP,ToneGenerator.TONE_PROP_ACK,ToneGenerator.TONE_PROP_BEEP,ToneGenerator.TONE_PROP_ACK,ToneGenerator.TONE_PROP_BEEP};
    for(int i=0;i<tones.length;i++){final int n=i;handler.postDelayed(new Runnable(){public void run(){tg.startTone(tones[n],190);if(n==tones.length-1)handler.postDelayed(new Runnable(){public void run(){tg.release();}},250);}},i*300);}
   }});
  }
  @JavascriptInterface public void showNotification(final String id,final String title,final String message,final String insCode,final String symbol){
   runOnUiThread(new Runnable(){public void run(){
    try{
     String target=insCode!=null&&insCode.matches("[0-9]{8,25}")?"https://www.tsetmc.com/instInfo/"+insCode:"https://www.tsetmc.com/";
     Intent open=new Intent(Intent.ACTION_VIEW,Uri.parse(target));
     int flags=PendingIntent.FLAG_UPDATE_CURRENT;
     if(Build.VERSION.SDK_INT>=23)flags|=PendingIntent.FLAG_IMMUTABLE;
     PendingIntent click=PendingIntent.getActivity(MainActivity.this,id.hashCode(),open,flags);
     Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(MainActivity.this,CHANNEL_ID):new Notification.Builder(MainActivity.this);
     b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title).setContentText(message).setStyle(new Notification.BigTextStyle().bigText(message)).setAutoCancel(true).setContentIntent(click);
     NotificationManager nm=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);nm.notify(id.hashCode(),b.build());
    }catch(Exception e){Toast.makeText(MainActivity.this,message,Toast.LENGTH_LONG).show();}
   }});
  }
  @JavascriptInterface public void exportBackup(final String json){
   runOnUiThread(new Runnable(){public void run(){
    pendingExportJson=json;
    Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("application/json");i.putExtra(Intent.EXTRA_TITLE,"tsetmc-smart-watch-backup.json");
    try{startActivityForResult(i,EXPORT_REQUEST);}catch(Exception e){Toast.makeText(MainActivity.this,"ذخیره فایل پشتیبان ممکن نشد.",Toast.LENGTH_LONG).show();}
   }});
  }
 }
 private void createNotificationChannel(){
  if(Build.VERSION.SDK_INT>=26){NotificationChannel c=new NotificationChannel(CHANNEL_ID,"هشدارهای SODANA",NotificationManager.IMPORTANCE_HIGH);c.setDescription("هشدار ورود و خروج نمادها");((NotificationManager)getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(c);}
 }
 private boolean handleNavigation(Uri uri){
  String scheme=uri.getScheme(),host=uri.getHost();
  if(isTsetmcHost(host)){String fragment=uri.getFragment();if(fragment!=null&&fragment.startsWith("tsw="))pendingFilterToken=fragment.substring(4);return false;}
  if("file".equals(scheme)||"about".equals(scheme))return false;
  if(host!=null&&(host.equals("github.io")||host.endsWith(".github.io")))return false;
  try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(Exception ignored){}
  return true;
 }
 private boolean isTsetmcHost(String host){return host!=null&&(host.equals("old.tsetmc.com")||host.equals("tsetmc.com")||host.endsWith(".tsetmc.com"));}
 private String readAsset(String path){
  StringBuilder b=new StringBuilder();
  try(InputStream in=getAssets().open(path);BufferedReader r=new BufferedReader(new InputStreamReader(in,"UTF-8"))){String line;while((line=r.readLine())!=null)b.append(line).append('\n');}
  catch(Exception e){return "";}return b.toString();
 }
 @Override public void onBackPressed(){if(webView.canGoBack())webView.goBack();else super.onBackPressed();}
 @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
  super.onActivityResult(requestCode,resultCode,data);
  if(requestCode==FILE_REQUEST&&fileCallback!=null){fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode,data));fileCallback=null;return;}
  if(requestCode==EXPORT_REQUEST&&resultCode==RESULT_OK&&data!=null&&data.getData()!=null&&pendingExportJson!=null){
   try{OutputStream out=getContentResolver().openOutputStream(data.getData());out.write(pendingExportJson.getBytes("UTF-8"));out.close();Toast.makeText(this,"فایل پشتیبان ذخیره شد.",Toast.LENGTH_LONG).show();}
   catch(Exception e){Toast.makeText(this,"ذخیره فایل ناموفق بود.",Toast.LENGTH_LONG).show();}
   pendingExportJson=null;
  }
 }
 @Override protected void onSaveInstanceState(Bundle out){webView.saveState(out);super.onSaveInstanceState(out);}
 @Override protected void onDestroy(){if(fileCallback!=null)fileCallback.onReceiveValue(null);if(webView!=null)webView.destroy();super.onDestroy();}
}