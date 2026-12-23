package io.github.helmutct.tellio.player

import android.graphics.Color
import android.util.DisplayMetrics
import android.view.Gravity
import android.view.LayoutInflater
import android.widget.FrameLayout
import io.github.helmutct.tellio.R
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.TrackSelectionParameters
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.PlayerView
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager
import okhttp3.OkHttpClient

/**
 * ExoPlayerPlugin — native media engine for Android TV / Google TV, mirroring
 * the role Tizen's `webapis.avplay` plays in `avplay.ts`.
 *
 * WHY THIS EXISTS: a WebView is still the Chromium engine — CORS and
 * mixed-content (http://, CORS-less HLS segments) are blocked exactly like a
 * desktop browser, which is why a plain browser tab cannot play most provider streams.
 * ExoPlayer, running as
 * a plain Android media engine OUTSIDE the WebView's network sandbox, is not
 * subject to those browser rules — it fetches the ORIGIN stream directly, at
 * zero relay/CDN cost, same as AVPlay on Tizen. `createPlayer.ts` picks this
 * engine over `BrowserVideoPlayer` whenever this plugin is present (i.e. we
 * are running inside the Capacitor Android shell, not a plain browser tab).
 *
 * The `PlayerView` (a `TextureView` under the hood — see native_player_view.xml
 * — not the default `SurfaceView`, specifically to avoid the black/gray flash
 * a SurfaceView causes when its buffer is resized on every rotation) is
 * inserted BEHIND the Capacitor `WebView` in the activity's content view,
 * exactly like the AVPlay video plane sits behind the Tizen UI — React draws
 * all UI/overlays on top in HTML/CSS; this native layer only ever shows
 * decoded video.
 *
 * `setDisplayRect` receives coordinates in the app's fixed 1920×1080 LOGICAL
 * canvas (the same coordinate space `avplay.ts` uses raw on Tizen, where the
 * panel's physical pixels happen to line up 1:1) — but Android device screens
 * vary, so here we DO scale logical→physical using the real display metrics
 * (unlike Tizen, where scaling was proven to be unnecessary/harmful).
 */
@UnstableApi
@CapacitorPlugin(name = "ExoPlayerNative")
class ExoPlayerPlugin : Plugin() {
    private var player: ExoPlayer? = null
    private var playerView: PlayerView? = null
    private var trackSelector: DefaultTrackSelector? = null
    private var timeUpdateRunnable: Runnable? = null
    // Automatic audio-track failover (mirrors avplay.ts's tryAudioFailover / browserVideo.ts's
    // tryAudioFailover): a decoder-unsupported error is very often ONE bad audio track (DTS/
    // E-AC3/TrueHD the device can't decode) on an otherwise-fine stream, not a dead source —
    // without this, ExoPlayer had NO recovery beyond surfacing 'error' straight to JS, which
    // would escalate to the NEXT URL in the fallback chain (possibly the bunny.net proxy)
    // even though simply picking a different audio track would have fixed it for free.
    private val triedAudioGroupIds = mutableSetOf<TrackGroup>()

    // BUFFERING-STALL WATCHDOG: unlike Tizen (avplay.ts's `watchdog`/`prepareWatchdog`) and
    // Web (browserVideo.ts's equivalents), ExoPlayer had NO bound on how long it may sit in
    // STATE_BUFFERING. OkHttp's connect/read timeouts (see insecureOkHttpClient below) catch a
    // dead socket, but NOT a source that trickles just enough bytes to keep the read alive
    // without ever satisfying playback (a starved/misbehaving live origin, a corrupt segment
    // index, a stuck DRM/license round-trip) — that leaves the user staring at an infinite
    // spinner with no auto-recovery. Mirrors Tizen/web's pattern: arm on entering BUFFERING,
    // clear on leaving it; on fire, emit the same 'error' status androidExo.ts already
    // escalates to the next fallback-chain URL for (see wireEvents' `phase === 'error'`
    // branch) — no JS change needed, this reuses the existing safety net.
    private var bufferWatchdog: Runnable? = null
    private val BUFFERING_TIMEOUT_MS = 20_000L

    // Reconexão do filme quando a rede cai no meio (ver Religar.kt).
    private var jaCarregou = false
    private var tentativasDeReligar = 0
    private var religar: Runnable? = null

    // Last logical (1920x1080-space) rect requested by JS via setDisplayRect —
    // re-applied automatically (with FRESH displayMetrics) whenever the root
    // content view's own size actually changes (see the OnLayoutChangeListener
    // in ensurePlayer()). This is what makes rotation handling reliable without
    // any JS-side guessed setTimeout: we react to Android's own confirmation
    // that the new physical dimensions are already in effect, instead of
    // racing the rotation transition.
    private var lastRectX = 0.0
    private var lastRectY = 0.0
    private var lastRectW = 1920.0
    private var lastRectH = 1080.0

    private val handler by lazy { android.os.Handler(android.os.Looper.getMainLooper()) }

    // Every user brings their OWN IPTV source (self-hosted panels, resellers,
    // free/community lists, ...) and a large share of them serve HTTPS with a
    // self-signed, expired, or hostname-mismatched certificate — completely
    // routine for this ecosystem (the same reason TiviMate/other IPTV clients
    // ship this exact bypass). Standard `HttpsURLConnection`/Chromium TLS
    // validation rejects those outright with no override available in a
    // browser context, which is why the WEB/Tizen builds must fall back to
    // the bunny.net relay whenever a source's cert is bad. Here on Android,
    // ExoPlayer's networking is our own OkHttpClient instance — scoped
    // entirely to media fetches — so we can safely relax TLS verification
    // JUST for it, without touching the JVM-wide defaults (HttpsURLConnection
    // .setDefaultSSLSocketFactory) que o resto do app usa.
    // The WebView's own Chromium network stack is a completely separate
    // engine, wholly unaffected by this — it always keeps normal cert
    // validation.
    // Net effect: on Android, EVERY user's IPTV source plays via ExoPlayer's
    // direct origin fetch — zero bunny.net relay cost, regardless of that
    // source's certificate hygiene — matching the "direct-first" design already
    // in place for the happy path (see this file's class doc comment).
    private val insecureOkHttpClient: OkHttpClient by lazy {
        val trustAllCerts = arrayOf<X509TrustManager>(
            object : X509TrustManager {
                override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {}
                override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {}
                override fun getAcceptedIssuers(): Array<X509Certificate> = arrayOf()
            },
        )
        val sslContext = SSLContext.getInstance("TLS").apply {
            init(null, trustAllCerts, SecureRandom())
        }
        OkHttpClient.Builder()
            .sslSocketFactory(sslContext.socketFactory, trustAllCerts[0])
            .hostnameVerifier { _, _ -> true }
            // IPTV origins are frequently overloaded/flaky shared panels — a
            // generous connect timeout plus one automatic retry avoids a
            // spurious hard failure turning into a user-visible error for a
            // connection that would have succeeded a second later.
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }

    /** Shared factory for every ExoPlayer HTTP data source this plugin creates —
     *  see `insecureOkHttpClient` above for why OkHttp (not the platform
     *  `DefaultHttpDataSource`) is used, and why that's safe here. */
    private fun httpDataSourceFactory(userAgent: String?, headers: Map<String, String>?): OkHttpDataSource.Factory {
        val factory = OkHttpDataSource.Factory(insecureOkHttpClient)
            .setUserAgent(userAgent ?: "Mozilla/5.0 (compatible; Tellio-Android/1.0)")
        if (headers != null) factory.setDefaultRequestProperties(headers)
        return factory
    }

    // --- lifecycle -------------------------------------------------------

    @PluginMethod
    fun mount(call: PluginCall) {
        activity.runOnUiThread {
            ensurePlayer()
            call.resolve()
        }
    }

    private fun ensurePlayer() {
        if (player != null) return
        val selector = DefaultTrackSelector(context)
        trackSelector = selector

        val dataSourceFactory = httpDataSourceFactory(null, null)

        val exo = ExoPlayer.Builder(context)
            .setTrackSelector(selector)
            .setMediaSourceFactory(DefaultMediaSourceFactory(context).setDataSourceFactory(dataSourceFactory))
            .build()
        exo.addListener(playerListener)
        player = exo

        val view = (LayoutInflater.from(context).inflate(R.layout.native_player_view, null) as PlayerView).apply {
            // NOT transparent: media3's AspectRatioFrameLayout (exo_content_frame)
            // resizes its children — including the built-in black "exo_shutter"
            // view — to the aspect-ratio-corrected video rect, NOT the full frame.
            // That means the letterbox bars (above/below a 16:9 video on a taller
            // screen) are only ever painted by whatever sits BEHIND this PlayerView
            // — which, despite the activity window background being set to the
            // app's near-black brand color, was empirically observed (via adb
            // screenshots + exact pixel sampling) to show a stray mid-gray
            // (#303030) instead, likely from a theme/decor-view layer this app
            // doesn't fully control. Painting the PlayerView itself solid black
            // sidesteps that ambiguity entirely and guarantees black letterboxing
            // regardless of what's underneath (the opaque video surface on top is
            // unaffected either way).
            setBackgroundColor(Color.BLACK)
            this.player = exo
        }
        playerView = view

        // Insert the video surface BEHIND the WebView (index 0) so HTML/CSS UI
        // always draws on top — same layering as the Tizen AVPlay video plane.
        val root = activity.findViewById<FrameLayout>(android.R.id.content)
        val lp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT,
            Gravity.TOP or Gravity.START,
        )
        // Na prévia do canal o vídeo ocupa um canto; em volta aparece isto.
        root.setBackgroundColor(Color.rgb(9, 9, 11))
        root.addView(view, 0, lp)
        bridge.webView.setBackgroundColor(Color.TRANSPARENT)

        // Re-snap the video plane to the CURRENT screen size whenever root's own
        // bounds actually change (rotation, foldable fold/unfold, multi-window
        // resize, ...). This fires only once Android has already committed the
        // new layout/displayMetrics, so — unlike a JS-side resize/orientation-
        // change listener racing the transition with a guessed debounce delay —
        // there is no stale-metrics window and nothing to tune/guess.
        root.addOnLayoutChangeListener { _, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom ->
            val sizeChanged = (right - left != oldRight - oldLeft) || (bottom - top != oldBottom - oldTop)
            if (sizeChanged) applyDisplayRect(lastRectX, lastRectY, lastRectW, lastRectH)
        }
    }

    @PluginMethod
    fun setDisplayRect(call: PluginCall) {
        val x = call.getDouble("x") ?: 0.0
        val y = call.getDouble("y") ?: 0.0
        val w = call.getDouble("w") ?: 1920.0
        val h = call.getDouble("h") ?: 1080.0
        lastRectX = x
        lastRectY = y
        lastRectW = w
        lastRectH = h
        activity.runOnUiThread {
            applyDisplayRect(x, y, w, h)
            call.resolve()
        }
    }

    private fun applyDisplayRect(x: Double, y: Double, w: Double, h: Double) {
        val view = playerView ?: return
        val dm: DisplayMetrics = context.resources.displayMetrics
        // Logical canvas is a fixed 1920x1080 — scale to the real screen.
        val scaleX = dm.widthPixels / 1920.0
        val scaleY = dm.heightPixels / 1080.0
        val lp = FrameLayout.LayoutParams(
            (w * scaleX).toInt().coerceAtLeast(1),
            (h * scaleY).toInt().coerceAtLeast(1),
        )
        lp.leftMargin = (x * scaleX).toInt()
        lp.topMargin = (y * scaleY).toInt()
        lp.gravity = Gravity.TOP or Gravity.START
        view.layoutParams = lp
    }

    // --- fora da tela -------------------------------------------------------

    private var aoVivo = false
    private var saiuDaTela = false

    /** Apertou Home ou abriu outro app: o vídeo para e devolve a conexão, porque o
     *  provedor costuma permitir uma só. */
    override fun handleOnStop() {
        super.handleOnStop()
        val exo = player ?: return
        val religando = religar != null
        if (!religando && exo.playbackState != Player.STATE_READY && exo.playbackState != Player.STATE_BUFFERING) return
        // Uma reconexão marcada não roda com o app fora da tela: a volta já prepara.
        cancelarReligar()
        saiuDaTela = true
        clearBufferWatchdog()
        if (!aoVivo) exo.playWhenReady = false
        exo.stop()
    }

    /** De volta: o canal segue ao vivo; o filme espera pausado onde estava. */
    override fun handleOnStart() {
        super.handleOnStart()
        if (!saiuDaTela) return
        saiuDaTela = false
        tentativasDeReligar = 0
        player?.prepare()
    }

    /** A TV só fica sem proteção de tela enquanto há vídeo andando. */
    private fun telaAcesa(sim: Boolean) {
        val f = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        activity?.window?.let { if (sim) it.addFlags(f) else it.clearFlags(f) }
    }

    // --- playback ----------------------------------------------------------

    @PluginMethod
    fun play(call: PluginCall) {
        val src = call.getString("src")
        if (src.isNullOrEmpty()) {
            call.reject("missing src")
            return
        }
        val startAtMs = milis(call, "startAtMs")
        val live = call.getBoolean("live") ?: false
        val headers = call.getObject("headers")

        activity.runOnUiThread {
            ensurePlayer()
            val exo = player ?: return@runOnUiThread call.reject("player unavailable")
            triedAudioGroupIds.clear()
            aoVivo = live
            saiuDaTela = false
            jaCarregou = false
            tentativasDeReligar = 0
            cancelarReligar()
            clearBufferWatchdog() // fresh play() supersedes any watchdog armed for the previous source

            if (headers != null) {
                val map = HashMap<String, String>()
                headers.keys().forEach { k -> map[k] = headers.getString(k) ?: "" }
                // Re-create the media source factory with per-play headers (referer/UA
                // some IPTV origins require) — cheap; ExoPlayer instance itself is reused.
                val dsf = httpDataSourceFactory(map["User-Agent"], map)
                exo.setMediaSource(
                    DefaultMediaSourceFactory(context).setDataSourceFactory(dsf)
                        .createMediaSource(MediaItem.fromUri(src)),
                )
            } else {
                exo.setMediaItem(MediaItem.fromUri(src))
            }
            exo.prepare()
            if (startAtMs > 0) exo.seekTo(startAtMs)
            exo.playWhenReady = true
            startTimeUpdates()
            call.resolve()
        }
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        activity.runOnUiThread { player?.pause(); call.resolve() }
    }

    @PluginMethod
    fun resume(call: PluginCall) {
        activity.runOnUiThread { player?.play(); call.resolve() }
    }

    @PluginMethod
    fun isPaused(call: PluginCall) {
        // ExoPlayer requires ALL access (even reads) from the thread it was created
        // on (the UI thread — see ensurePlayer/play). Capacitor invokes @PluginMethod
        // handlers on a background "CapacitorPlugins" thread by default, so touching
        // `player` here directly throws IllegalStateException("Player is accessed on
        // the wrong thread") and crashes the app. Must hop to the UI thread first.
        activity.runOnUiThread {
            val ret = JSObject()
            ret.put("paused", player?.playWhenReady?.not() ?: true)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        activity.runOnUiThread {
            saiuDaTela = false
            cancelarReligar()
            player?.stop()
            stopTimeUpdates()
            telaAcesa(false)
            clearBufferWatchdog()
            call.resolve()
        }
    }

    @PluginMethod
    fun restart(call: PluginCall) {
        activity.runOnUiThread {
            player?.let { it.seekTo(0); it.playWhenReady = true }
            call.resolve()
        }
    }

    @PluginMethod
    fun retry(call: PluginCall) {
        activity.runOnUiThread {
            cancelarReligar()
            tentativasDeReligar = 0
            player?.prepare()
            call.resolve()
        }
    }

    /** `getLong` devolve nulo para número pequeno, que o JSON entrega como Integer. */
    private fun milis(call: PluginCall, nome: String): Long = (call.data.opt(nome) as? Number)?.toLong() ?: 0L

    @PluginMethod
    fun seek(call: PluginCall) {
        val ms = milis(call, "ms")
        activity.runOnUiThread { player?.seekTo(ms); call.resolve() }
    }

    @PluginMethod
    fun durationMs(call: PluginCall) {
        // Same wrong-thread hazard as isPaused() above — see comment there.
        activity.runOnUiThread {
            val ret = JSObject()
            val d = player?.duration ?: C.TIME_UNSET
            ret.put("durationMs", if (d == C.TIME_UNSET) 0L else d)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun destroy(call: PluginCall) {
        activity.runOnUiThread {
            stopTimeUpdates()
            clearBufferWatchdog()
            cancelarReligar()
            player?.removeListener(playerListener)
            player?.release()
            player = null
            playerView?.let { (activity.findViewById<FrameLayout>(android.R.id.content)).removeView(it) }
            playerView = null
            trackSelector = null
            call.resolve()
        }
    }

    // --- tracks --------------------------------------------------------------

    @PluginMethod
    fun tracks(call: PluginCall) {
        // Same wrong-thread hazard as isPaused()/durationMs() above.
        activity.runOnUiThread {
            val exo = player
            val audio = JSArray()
            val text = JSArray()
            exo?.currentTracks?.groups?.forEachIndexed { groupIndex, group ->
                for (i in 0 until group.length) {
                    val fmt = group.getTrackFormat(i)
                    val entry = JSObject()
                    entry.put("index", groupIndex * 1000 + i) // stable composite index
                    entry.put("label", fmt.label ?: "")
                    entry.put("lang", fmt.language ?: "")
                    entry.put("selected", group.isTrackSelected(i))
                    when (group.type) {
                        C.TRACK_TYPE_AUDIO -> audio.put(entry)
                        C.TRACK_TYPE_TEXT -> text.put(entry)
                        else -> {}
                    }
                }
            }
            val ret = JSObject()
            ret.put("audio", audio)
            ret.put("text", text)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun setAudioTrack(call: PluginCall) {
        setTrackOverride(call, C.TRACK_TYPE_AUDIO)
    }

    @PluginMethod
    fun setTextTrack(call: PluginCall) {
        setTrackOverride(call, C.TRACK_TYPE_TEXT)
    }

    @PluginMethod
    fun disableSubtitles(call: PluginCall) {
        activity.runOnUiThread {
            player?.trackSelectionParameters = player?.trackSelectionParameters
                ?.buildUpon()
                ?.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                ?.build() ?: TrackSelectionParameters.DEFAULT
            call.resolve()
        }
    }

    private fun setTrackOverride(call: PluginCall, type: Int) {
        val index = call.getInt("index") ?: -1
        val groupIndex = index / 1000
        val trackIndex = index % 1000
        activity.runOnUiThread {
            val exo = player ?: return@runOnUiThread call.resolve()
            val groups = exo.currentTracks.groups
            if (groupIndex < 0 || groupIndex >= groups.size) return@runOnUiThread call.resolve()
            val group = groups[groupIndex]
            val override = TrackSelectionOverride(group.mediaTrackGroup, listOf(trackIndex))
            exo.trackSelectionParameters = exo.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(type, false)
                .setOverrideForType(override)
                .build()
            call.resolve()
        }
    }

    // --- aspect --------------------------------------------------------------

    @PluginMethod
    fun setAspect(call: PluginCall) {
        val mode = call.getString("mode") ?: "fit"
        activity.runOnUiThread {
            playerView?.resizeMode = when (mode) {
                "fill" -> androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FILL
                "zoom" -> androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                else -> androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FIT
            }
            call.resolve()
        }
    }

    // --- time updates + status events -----------------------------------------

    private fun startTimeUpdates() {
        stopTimeUpdates()
        val r = object : Runnable {
            override fun run() {
                val exo = player
                if (exo != null) {
                    val ev = JSObject()
                    ev.put("currentMs", exo.currentPosition)
                    notifyListeners("timeUpdate", ev)
                    handler.postDelayed(this, 500)
                }
            }
        }
        timeUpdateRunnable = r
        handler.postDelayed(r, 500)
    }

    private fun stopTimeUpdates() {
        timeUpdateRunnable?.let { handler.removeCallbacks(it) }
        timeUpdateRunnable = null
    }

    /** Arm on entering STATE_BUFFERING while the user wants playback (see `vigiarSeTocando`);
     *  re-verifies when the timer fires (a legit fast recovery, or a pause, between arm and
     *  fire must not be misreported). A film that already loaded reconnects instead. */
    private fun armBufferWatchdog() {
        clearBufferWatchdog()
        val r = Runnable {
            bufferWatchdog = null
            val exo = player ?: return@Runnable
            if (!Religar.vigiar(exo.playbackState == Player.STATE_BUFFERING, exo.playWhenReady)) return@Runnable
            // Filme travado no meio: uma conexão nova costuma destravar.
            if (tentarReligar(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT, "ERROR_CODE_BUFFERING_TIMEOUT")) return@Runnable
            val ev = JSObject()
            ev.put("phase", "error")
            ev.put("errorCode", "connection")
            ev.put("detail", "buffering timeout: no playable data after ${BUFFERING_TIMEOUT_MS}ms")
            notifyListeners("status", ev)
        }
        bufferWatchdog = r
        handler.postDelayed(r, BUFFERING_TIMEOUT_MS)
    }

    private fun clearBufferWatchdog() {
        bufferWatchdog?.let { handler.removeCallbacks(it) }
        bufferWatchdog = null
    }

    /** Arma o vigia só se o vídeo está carregando E a pessoa quer vê-lo andar. */
    private fun vigiarSeTocando() {
        val exo = player ?: return
        if (Religar.vigiar(exo.playbackState == Player.STATE_BUFFERING, exo.playWhenReady)) armBufferWatchdog()
        else clearBufferWatchdog()
    }

    /** Marca uma reconexão no mesmo ponto, se `Religar` deixar. Devolve false
     *  quando é hora de mostrar o erro. No log vai só o nome do erro: o
     *  endereço do vídeo leva usuário e senha da lista. */
    private fun tentarReligar(codigo: Int, nome: String): Boolean {
        val exo = player ?: return false
        val espera = Religar.espera(aoVivo, jaCarregou, codigo, tentativasDeReligar) ?: return false
        tentativasDeReligar += 1
        cancelarReligar()
        clearBufferWatchdog()
        android.util.Log.w("TellioPlayer", "rede caiu ($nome); reconectando em $espera ms, tentativa $tentativasDeReligar")
        // A tela mostra que está carregando, e não um quadro parado sem explicação.
        val ev = JSObject()
        ev.put("phase", "buffering")
        ev.put("paused", !exo.playWhenReady)
        notifyListeners("status", ev)
        val r = Runnable {
            religar = null
            val p = player ?: return@Runnable
            // Voltou sozinho enquanto esperava: derrubar agora só faria carregar de novo.
            if (p.playbackState == Player.STATE_READY || p.playbackState == Player.STATE_ENDED) return@Runnable
            if (p.playbackState != Player.STATE_IDLE) p.stop()
            p.prepare()
        }
        religar = r
        handler.postDelayed(r, espera)
        return true
    }

    private fun cancelarReligar() {
        religar?.let { handler.removeCallbacks(it) }
        religar = null
    }

    /** Fase e pausa são coisas diferentes: enquanto carrega depois de um salto o
     *  vídeo não anda, mas ninguém pausou. Antes a tela dizia "pausado" aí. */
    private fun avisar() {
        val exo = player ?: return
        val ev = JSObject()
        ev.put("phase", when {
            exo.playbackState == Player.STATE_BUFFERING -> "buffering"
            exo.playWhenReady -> "playing"
            else -> "paused"
        })
        ev.put("paused", !exo.playWhenReady)
        telaAcesa(exo.playWhenReady)
        notifyListeners("status", ev)
    }

    private val playerListener = object : Player.Listener {
        override fun onPlaybackStateChanged(state: Int) {
            when (state) {
                Player.STATE_BUFFERING -> { vigiarSeTocando(); avisar() }
                Player.STATE_READY -> {
                    clearBufferWatchdog()
                    jaCarregou = true
                    tentativasDeReligar = 0
                    avisar()
                }
                Player.STATE_ENDED -> { clearBufferWatchdog(); telaAcesa(false); notifyListeners("ended", JSObject()) }
                Player.STATE_IDLE -> clearBufferWatchdog()
            }
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            val estado = player?.playbackState
            // Pausou carregando: o vigia para. Voltou a tocar ainda carregando: conta de novo.
            vigiarSeTocando()
            if (estado == Player.STATE_READY || estado == Player.STATE_BUFFERING) avisar()
        }

        override fun onPlayerError(error: PlaybackException) {
            clearBufferWatchdog()
            // A decoder failure is often ONE unsupported audio track, not a dead source —
            // try a sibling audio track before surfacing the error to JS (which would
            // otherwise escalate straight to the next URL / the bunny.net proxy fallback).
            val isDecoderFailure = error.errorCode == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED
                || error.errorCode == PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED
            if (isDecoderFailure && tryNextAudioTrack()) return
            if (tentarReligar(error.errorCode, error.errorCodeName)) return

            val ev = JSObject()
            ev.put("phase", "error")
            // Coarse classification — good enough for the shared PlayerErrorCode
            // union; a finer ladder (HTTP-status-aware) can follow once this
            // path is validated on real Android TV hardware.
            val code = when (error.errorCode) {
                PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
                PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> "connection"
                PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS,
                PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND -> "unreachable"
                PlaybackException.ERROR_CODE_DECODER_INIT_FAILED,
                PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED -> "codec"
                else -> "generic"
            }
            ev.put("errorCode", code)
            ev.put("detail", error.message ?: error.errorCodeName)
            notifyListeners("status", ev)
        }

        /** Switch to a sibling AUDIO track group not yet tried this play() and re-prepare
         *  (a player that hit onPlayerError sits in STATE_IDLE — prepare() is required to
         *  resume, same as retry()). Returns false (nothing to try) if every audio group
         *  has already failed, so the caller falls through to the normal error path. */
        private fun tryNextAudioTrack(): Boolean {
            val exo = player ?: return false
            val audioGroups = exo.currentTracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
            if (audioGroups.size < 2) return false
            val current = audioGroups.firstOrNull { it.isSelected }
            if (current != null) triedAudioGroupIds.add(current.mediaTrackGroup)
            val next = audioGroups.firstOrNull { it.mediaTrackGroup !in triedAudioGroupIds } ?: return false
            val override = TrackSelectionOverride(next.mediaTrackGroup, listOf(0))
            exo.trackSelectionParameters = exo.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, false)
                .setOverrideForType(override)
                .build()
            exo.prepare()
            return true
        }

        override fun onTracksChanged(tracks: Tracks) {
            notifyListeners("tracksChanged", JSObject())
        }
    }
}
