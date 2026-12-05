package com.wails.app;

import android.util.Log;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.wails.app.BuildConfig;

/**
 * WailsJSBridge provides the JavaScript interface that allows the web frontend
 * to communicate with the Go backend. This is exposed to JavaScript as the
 * `window.wails` object.
 *
 * Similar to iOS's WKScriptMessageHandler but using Android's addJavascriptInterface.
 */
public class WailsJSBridge {
    private static final String TAG = "WailsJSBridge";
    private static final boolean DEBUG = BuildConfig.DEBUG;
    // Pooled threads avoid unbounded thread creation under high call volume.
    private static final ExecutorService executor = Executors.newCachedThreadPool();

    private final MainActivity activity;
    private final WailsBridge bridge;
    private final WebView webView;

    public WailsJSBridge(MainActivity activity, WailsBridge bridge, WebView webView) {
        this.activity = activity;
        this.bridge = bridge;
        this.webView = webView;
    }

    /**
     * Send a message to Go and return the response synchronously.
     * Called from JavaScript: wails.invoke(message)
     *
     * @param message The message to send (JSON string)
     * @return The response from Go (JSON string)
     */
    @JavascriptInterface
    public String invoke(String message) {
        if (DEBUG) Log.d(TAG, "Invoke called: " + message);
        return bridge.handleMessage(message);
    }

    /**
     * Send a message to Go asynchronously.
     * The response will be sent back via a callback.
     * Called from JavaScript: wails.invokeAsync(callbackId, message)
     *
     * @param callbackId The callback ID to use for the response
     * @param message The message to send (JSON string)
     */
    @JavascriptInterface
    public void invokeAsync(final String callbackId, final String payload) {
        if (DEBUG) Log.d(TAG, "InvokeAsync called: " + payload);

        // Handle off the JS thread so we don't block the WebView.
        executor.execute(() -> {
            try {
                String response = bridge.handleRuntimeCall(payload);
                sendCallback(callbackId, response, null);
            } catch (Exception e) {
                Log.e(TAG, "Error in async invoke", e);
                sendCallback(callbackId, null, e.getMessage());
            }
        });
    }

    /**
     * Log a message from JavaScript to Android's logcat
     * Called from JavaScript: wails.log(level, message)
     *
     * @param level The log level (debug, info, warn, error)
     * @param message The message to log
     */
    @JavascriptInterface
    public void log(String level, String message) {
        switch (level.toLowerCase()) {
            case "debug":
                Log.d(TAG + "/JS", message);
                break;
            case "info":
                Log.i(TAG + "/JS", message);
                break;
            case "warn":
                Log.w(TAG + "/JS", message);
                break;
            case "error":
                Log.e(TAG + "/JS", message);
                break;
            default:
                Log.v(TAG + "/JS", message);
                break;
        }
    }

    /**
     * Get the platform name
     * Called from JavaScript: wails.platform()
     *
     * @return "android"
     */
    @JavascriptInterface
    public String platform() {
        return "android";
    }

    /**
     * Check if we're running in debug mode
     * Called from JavaScript: wails.isDebug()
     *
     * @return true if debug build, false otherwise
     */
    @JavascriptInterface
    public boolean isDebug() {
        return BuildConfig.DEBUG;
    }

    /**
     * Atomically drain any file paths queued from an incoming Android View/Send
     * intent so cold-start launches never miss files received before React mounts.
     */
    @JavascriptInterface
    public String consumePendingOpenFiles() {
        return bridge.consumePendingOpenFilesJson();
    }

    @JavascriptInterface
    public void setKeepAwake(boolean enabled) {
        bridge.setKeepAwake(enabled ? 1 : 0);
    }

    @JavascriptInterface
    public void setSystemUi(String theme, boolean immersiveHidden) {
        bridge.setSystemUi(theme != null ? theme : "dark", immersiveHidden);
    }

    @JavascriptInterface
    public void setVolumeKeyPaging(boolean enabled) {
        if (activity != null) {
            activity.setVolumeKeyPagingEnabled(enabled);
        }
    }

    @JavascriptInterface
    public void setOrientationLock(String mode) {
        if (activity != null) {
            activity.setOrientationLock(mode != null ? mode : "auto");
        }
    }

    @JavascriptInterface
    public String getBatteryInfo() {
        return activity != null ? activity.getBatteryInfoJson() : "{\"level\":-1,\"state\":\"unknown\",\"lowPowerMode\":false}";
    }

    @JavascriptInterface
    public void finishApp() {
        bridge.finishActivity();
    }

    @JavascriptInterface
    public String getLibraryRoots() {
        KomaLibraryManager mgr = activity != null ? activity.getLibraryManager() : null;
        return mgr != null ? mgr.getRootsJson() : "[]";
    }

    @JavascriptInterface
    public void addLibraryRoot() {
        KomaLibraryManager mgr = activity != null ? activity.getLibraryManager() : null;
        if (mgr != null) {
            mgr.requestAddRoot();
        }
    }

    @JavascriptInterface
    public String removeLibraryRoot(String treeUri) {
        KomaLibraryManager mgr = activity != null ? activity.getLibraryManager() : null;
        return mgr != null ? mgr.removeRoot(treeUri) : "[]";
    }

    @JavascriptInterface
    public void listLibraryEntries(String requestId, String treeUri, String docId) {
        KomaLibraryManager mgr = activity != null ? activity.getLibraryManager() : null;
        if (mgr != null) {
            mgr.listEntriesAsync(requestId, treeUri, docId);
        }
    }

    @JavascriptInterface
    public void importLibraryEntry(String requestId, String treeUri, String docId, String name, boolean isDir) {
        KomaLibraryManager mgr = activity != null ? activity.getLibraryManager() : null;
        if (mgr != null) {
            mgr.importEntryAsync(requestId, treeUri, docId, name, isDir);
        }
    }

    @JavascriptInterface
    public void cancelImport() {
        if (activity != null) {
            activity.cancelActiveImports();
        }
    }

    @JavascriptInterface
    public String getTempCacheStats() {
        return activity != null ? activity.getTempCacheStatsJson() : "{\"bytes\":0,\"files\":0}";
    }

    @JavascriptInterface
    public String clearTempCache() {
        return activity != null ? activity.clearTempCacheJson() : "{\"bytes\":0,\"files\":0}";
    }

    @JavascriptInterface
    public String getSafeInsets() {
        return activity != null ? activity.getSafeInsetsJson() : "{\"top\":0,\"bottom\":0,\"left\":0,\"right\":0}";
    }

    @JavascriptInterface
    public void exportBackupFile(String filename, String jsonContent) {
        if (activity != null) {
            activity.exportBackupFile(filename, jsonContent);
        }
    }

    /**
     * Send a callback response to JavaScript
     */
    private void sendCallback(String callbackId, String result, String error) {
        final String js;
        if (error != null) {
            js = String.format(
                    "window._wailsAndroidCallback && window._wailsAndroidCallback('%s', null, '%s');",
                    escapeJsString(callbackId),
                    escapeJsString(error)
            );
        } else {
            js = String.format(
                    "window._wailsAndroidCallback && window._wailsAndroidCallback('%s', '%s', null);",
                    escapeJsString(callbackId),
                    escapeJsString(result != null ? result : "")
            );
        }

        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private String escapeJsString(String str) {
        if (str == null) return "";
        return str.replace("\\", "\\\\")
                .replace("'", "\\'")
                .replace("\n", "\\n")
                .replace("\r", "\\r")
                // JS line terminators (U+2028/U+2029) must be escaped too; built via
                // (char) casts so the Java lexer does not reinterpret them as newlines.
                .replace(String.valueOf((char) 0x2028), "\\u2028")
                .replace(String.valueOf((char) 0x2029), "\\u2029");
    }
}
