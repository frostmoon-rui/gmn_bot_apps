package com.frostmoonrui.gmnpanel;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.net.URI;

public final class Main extends Activity {
    private WebView view;
    private URI panel;
    private String home;
    private void reset(){
        panel=null;
        view.stopLoading();
        view.loadDataWithBaseURL("https://launcher.invalid/",home,"text/html","utf-8",null);
    }
    private boolean allowed(String url){
        URI target=PanelOrigin.parse(url);
        if(target==null)return false;
        if(panel==null){
            if(!"https://launcher.invalid/".equals(view.getUrl()) || !PanelOrigin.initial(target))return false;
            panel=target;
        }
        return PanelOrigin.same(panel,target);
    }
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        try(InputStream in=getAssets().open("index.html");ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] bytes=new byte[4096];
            int n;
            while((n=in.read(bytes))!=-1)out.write(bytes,0,n);
            home=out.toString("UTF-8");
        }catch(IOException e){finish();return;}
        WebView.setWebContentsDebuggingEnabled(false);
        view=new WebView(this);
        setContentView(view);
        view.setBackgroundColor(0xff0c101b);
        view.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener(){
            public WindowInsets onApplyWindowInsets(View v, WindowInsets w){
                v.setPadding(w.getSystemWindowInsetLeft(),w.getSystemWindowInsetTop(),w.getSystemWindowInsetRight(),w.getSystemWindowInsetBottom());
                return w;
            }
        });
        WebSettings s=view.getSettings();
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setGeolocationEnabled(false);
        s.setSaveFormData(false);
        s.setSafeBrowsingEnabled(true);
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view,false);
        view.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req){
                return !req.isForMainFrame() || !allowed(req.getUrl().toString());
            }
            @Override public void onReceivedError(WebView w,WebResourceRequest req, WebResourceError error){
                if(req.isForMainFrame() && panel!=null){
                    Toast.makeText(Main.this,"Panel unavailable",Toast.LENGTH_LONG).show();
                    reset();
                }
            }
            @Override public void onPageFinished(WebView w,String url){w.clearHistory();}
            @Override public boolean onRenderProcessGone(WebView w,RenderProcessGoneDetail detail){finish();return true;}
        });
        reset();
    }
    @Override public void onBackPressed(){if(panel!=null)reset();else finish();}
    @Override public void onDestroy(){if(view!=null)view.destroy();super.onDestroy();}
}
