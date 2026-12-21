package io.github.helmutct.tellio.device

import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Authoritative Android-TV-vs-phone signal, bridged to JS.
 *
 * WHY THIS EXISTS: the web bundle this app ships (`build:web`, same as the
 * PWA) decides "is this a TV?" purely from browser touch/pointer heuristics
 * (`webShell/deviceClass.ts`'s `isRealTv()`/`isTouchMobile()`/
 * `hasNativeTextInput()`). Those heuristics work fine in an ARBITRARY
 * browser tab, but inside Android's own WebView they're unreliable: Chromium
 * on Android almost universally reports touch capability
 * (`navigator.maxTouchPoints`/`pointer: coarse`) even on Android TV / Google
 * TV boxes that have no touchscreen at all and are driven entirely by a
 * D-pad remote. Left unfixed, EVERY native Android build — phone or real TV
 * hardware — gets misclassified as "touch mobile", which silently disables
 * the TV pairing flow, the channel-preview panel, the on-screen D-pad search
 * keyboard, and the fixed 1920x1080 TV canvas (see `webShell/Stage.tsx`),
 * replacing all of them with the phone/PWA experience even on a real TV.
 *
 * `UiModeManager.getCurrentModeType()` is the OS's own authoritative answer
 * (Android sets `UI_MODE_TYPE_TELEVISION` on real TV/Google TV hardware
 * regardless of what the WebView reports) — no heuristics needed. JS reads
 * this once at boot via `src/lib/androidTv.ts`'s `detectAndroidTv()` and
 * feeds it into `deviceClass.ts` as an override that short-circuits the
 * browser heuristics, exactly the same way `hasTizenAvplay()` already does
 * for Tizen.
 */
@CapacitorPlugin(name = "AndroidTvInfo")
class AndroidTvInfoPlugin : Plugin() {
    @PluginMethod
    fun isTv(call: PluginCall) {
        val uiModeManager = context.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
        // Fire TV: a Amazon manda conferir este recurso; o modo de TV fica como a outra prova.
        val pm = context.packageManager
        val isTv = uiModeManager?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
            pm.hasSystemFeature("amazon.hardware.fire_tv") ||
            pm.hasSystemFeature(android.content.pm.PackageManager.FEATURE_LEANBACK)
        val ret = JSObject()
        ret.put("isTv", isTv)
        call.resolve(ret)
    }
}
