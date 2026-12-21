package io.github.helmutct.tellio;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.WebView;
import androidx.annotation.OptIn;
import com.getcapacitor.BridgeActivity;
import io.github.helmutct.tellio.device.AndroidTvInfoPlugin;
import io.github.helmutct.tellio.device.ControleLocalPlugin;
import io.github.helmutct.tellio.player.ExoPlayerPlugin;

public class MainActivity extends BridgeActivity {
    // ExoPlayerPlugin is annotated `@UnstableApi` because Media3 marks the
    // decoder/track-selection surface it uses as opt-in at ERROR severity —
    // so merely REFERENCING the class here has to accept that opt-in too, or
    // `lintRelease` fails the build. Scoped to this method rather than the
    // class (or suppressed project-wide via `lintOptions`) so a future
    // unstable-API use somewhere else still gets flagged.
    @OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ExoPlayerPlugin.class);
        registerPlugin(AndroidTvInfoPlugin.class);
        registerPlugin(ControleLocalPlugin.class);
        super.onCreate(savedInstanceState);
        // Belt-and-suspenders fix for the gray letterbox bars seen around 16:9
        // video on a portrait screen (ExoPlayer's PlayerView is intentionally
        // TRANSPARENT — see ExoPlayerPlugin.kt — so whatever is drawn behind it
        // shows through in the letterbox area). `AppTheme.NoActionBarLaunch`'s
        // `android:windowBackground` override was not reliably taking effect —
        // this activity keeps that theme (derived from androidx
        // core-splashscreen's `Theme.SplashScreen`) for its entire lifetime
        // without ever calling `installSplashScreen()`/switching themes, and
        // that library's own theme resolution kept winning over our style
        // override, leaving the decor view's real background at some
        // default dark-gray (#303030) instead of the app's actual near-black
        // brand color. Setting it directly on the window bypasses that theme
        // ambiguity entirely.
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.parseColor("#09090b")));

        // A tela só fica acesa enquanto há vídeo andando: ver `telaAcesa` no
        // ExoPlayerPlugin. Com o app parado, a proteção de tela da TV funciona.
    }

    // Android TV / Google TV has no touchscreen, so Capacitor's OWN focus
    // request (Bridge.java's `webView.requestFocusFromTouch()`, wired only to
    // a `WebViewListener` touch callback) never fires there — the WebView is
    // created and rendered but never actually GAINS keyboard focus. With
    // nothing focused, every D-pad KeyEvent the system delivers to this
    // Activity's window has no view to hand it to, so the whole app was
    // silently unusable from a real remote (confirmed 2026-07-22: a friend's
    // Android TV showed the app rendering fine but the remote did nothing at
    // all). This is a real-device-only bug — the emulator/a touch-tested
    // phone never surfaces it, because a touch event on either would have
    // already triggered Capacitor's own focus path once.
    //
    // Fixed by explicitly requesting WebView focus every time the Activity
    // resumes.
    @Override
    public void onResume() {
        super.onResume();
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.setFocusable(true);
            webView.setFocusableInTouchMode(true);
            webView.requestFocus();
        }
    }

    // Belt-and-suspenders: on some Android TV OEM builds the system's initial
    // key-event routing can still miss the WebView on the very first D-pad
    // press after boot (before `onResume`'s requestFocus has settled). If a
    // key ever reaches this Activity without the WebView already holding
    // focus, force focus and let the system re-deliver the event normally
    // (returning false) rather than swallowing it.
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null && !webView.hasFocus()) {
            webView.requestFocus();
        }
        return super.dispatchKeyEvent(event);
    }
}
