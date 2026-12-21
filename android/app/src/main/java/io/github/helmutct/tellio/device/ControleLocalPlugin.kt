package io.github.helmutct.tellio.device

import android.content.Context
import android.media.AudioManager
import android.view.KeyEvent
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.BufferedInputStream
import java.io.File
import java.io.InputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * O servidor do controle pelo celular: entrega UMA página e leva mensagens
 * cifradas até o JS. Ele não sabe o que elas dizem; a chave mora no JS
 * (`src/lib/controle/porteiro.ts`), e é lá que se decide quem entra.
 *
 * Só existe com o app na tela. Recusa o que não for para o próprio endereço
 * (Host e Origin), para uma página da internet não falar com ele pelo navegador
 * de alguém da casa.
 */
@CapacitorPlugin(name = "ControleLocal")
class ControleLocalPlugin : Plugin() {
    private class Espera { val pronto = CountDownLatch(1); @Volatile var status = 504; @Volatile var corpo = "" }

    private val esperas = ConcurrentHashMap<String, Espera>()
    private var servidor: ServerSocket? = null
    private var querido = false

    @PluginMethod
    fun iniciar(call: PluginCall) {
        querido = true
        ligar()
        val r = JSObject()
        r.put("ip", enderecoLocal())
        r.put("porta", servidor?.localPort ?: 0)
        call.resolve(r)
    }

    @PluginMethod
    fun responder(call: PluginCall) {
        val e = esperas.remove(call.getString("id") ?: "")
        if (e != null) {
            e.status = call.getInt("status") ?: 500
            e.corpo = call.getString("corpo") ?: ""
            e.pronto.countDown()
        }
        call.resolve()
    }

    @PluginMethod
    fun tecla(call: PluginCall) {
        val codigo = call.getInt("codigo")
        if (codigo == null || codigo !in PERMITIDAS) { call.reject("tecla"); return }
        activity.runOnUiThread {
            activity.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, codigo))
            activity.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, codigo))
            call.resolve()
        }
    }

    @PluginMethod
    fun volume(call: PluginCall) {
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val sentido = when (call.getInt("sentido")) {
            1 -> AudioManager.ADJUST_RAISE
            -1 -> AudioManager.ADJUST_LOWER
            else -> AudioManager.ADJUST_TOGGLE_MUTE
        }
        try { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, sentido, AudioManager.FLAG_SHOW_UI); call.resolve() }
        catch (e: SecurityException) { call.reject("volume") }
    }

    @PluginMethod
    fun arquivoCopiado(call: PluginCall) {
        val nome = if (call.getString("qual") == "tmdb") "tmdb.txt" else "lista.m3u"
        val r = JSObject()
        r.put("texto", "")
        val f = context.getExternalFilesDir(null)?.let { File(it, nome) }
        try {
            if (f != null && f.isFile) {
                val b = ByteArray(64 * 1024)
                val n = f.inputStream().use { it.read(b) }
                if (n > 0) r.put("texto", String(b, 0, n, Charsets.UTF_8))
                f.delete()
            }
        } catch (e: Exception) { /* sem arquivo legível: segue sem lista */ }
        call.resolve(r)
    }

    override fun handleOnStart() { super.handleOnStart(); if (querido) ligar() }
    override fun handleOnStop() { desligar(); super.handleOnStop() }
    override fun handleOnDestroy() { desligar(); super.handleOnDestroy() }

    @Synchronized
    private fun ligar() {
        if (servidor?.isClosed == false) return
        val s = PORTAS.firstNotNullOfOrNull { porta ->
            try { ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress(porta), 16) } } catch (e: Exception) { null }
        } ?: return
        servidor = s
        val fila = ThreadPoolExecutor(2, 8, 10, TimeUnit.SECONDS, ArrayBlockingQueue(8), ThreadPoolExecutor.AbortPolicy())
        Thread({
            while (!s.isClosed) {
                val c = try { s.accept() } catch (e: Exception) { break }
                try { fila.execute { atender(c) } } catch (e: Exception) { fechar(c) }
            }
            fila.shutdownNow()
        }, "controle-local").apply { isDaemon = true }.start()
    }

    @Synchronized
    private fun desligar() {
        try { servidor?.close() } catch (e: Exception) { /* já fechado */ }
        servidor = null
        esperas.values.forEach { it.pronto.countDown() }
        esperas.clear()
    }

    private fun fechar(c: Socket) { try { c.close() } catch (e: Exception) { /* já fechado */ } }

    private fun atender(c: Socket) {
        try {
            c.soTimeout = 5000
            c.tcpNoDelay = true
            val entra = BufferedInputStream(c.getInputStream())
            val prazo = System.nanoTime() + 10_000_000_000L
            val pedido = linha(entra, prazo).split(' ')
            val cab = HashMap<String, String>()
            while (true) {
                val l = linha(entra, prazo)
                if (l.isEmpty()) break
                if (cab.size > 60) throw IllegalStateException("cabeçalhos")
                val i = l.indexOf(':')
                if (i > 0) cab[l.substring(0, i).trim().lowercase()] = l.substring(i + 1).trim()
            }
            val aqui = "${c.localAddress.hostAddress}:${c.localPort}"
            if (pedido.size < 3 || cab["host"] != aqui) { enviar(c, 421, "", ""); return }
            val caminho = pedido[1].substringBefore('?')
            when {
                pedido[0] == "GET" && caminho == "/" -> enviar(c, 200, pagina(), "text/html; charset=utf-8")
                pedido[0] == "POST" && caminho == "/m" -> mensagem(c, entra, cab, aqui, prazo)
                else -> enviar(c, 404, "", "")
            }
        } catch (e: Exception) { /* cliente torto ou desconectado */ } finally { fechar(c) }
    }

    private fun mensagem(c: Socket, entra: InputStream, cab: Map<String, String>, aqui: String, prazo: Long) {
        val tamanho = cab["content-length"]?.toIntOrNull() ?: -1
        val origem = cab["origin"]
        if (cab["content-type"]?.startsWith("application/json") != true || (origem != null && origem != "http://$aqui")) { enviar(c, 403, "", ""); return }
        if (tamanho !in 1..MAXIMO) { enviar(c, 413, "", ""); return }
        val b = ByteArray(tamanho)
        var lido = 0
        while (lido < tamanho) {
            if (System.nanoTime() > prazo) return
            val n = entra.read(b, lido, tamanho - lido)
            if (n < 0) return
            lido += n
        }
        val id = UUID.randomUUID().toString()
        val espera = Espera()
        esperas[id] = espera
        val p = JSObject()
        p.put("id", id)
        p.put("corpo", String(b, Charsets.UTF_8))
        notifyListeners("pedido", p)
        espera.pronto.await(ESPERA_S, TimeUnit.SECONDS)
        esperas.remove(id)
        enviar(c, espera.status, espera.corpo, "text/plain; charset=utf-8")
    }

    private fun linha(entra: InputStream, prazo: Long): String {
        val b = StringBuilder()
        while (true) {
            if (System.nanoTime() > prazo) throw IllegalStateException("prazo")
            val x = entra.read()
            if (x < 0) throw IllegalStateException("fim")
            if (x == '\n'.code) return b.trimEnd('\r').toString()
            if (b.length > 4096) throw IllegalStateException("linha")
            b.append(x.toChar())
        }
    }

    private fun enviar(c: Socket, status: Int, corpo: String, tipo: String) {
        val b = corpo.toByteArray(Charsets.UTF_8)
        val cab = "HTTP/1.1 $status x\r\nContent-Length: ${b.size}\r\n" +
            (if (tipo.isEmpty()) "" else "Content-Type: $tipo\r\n") +
            "Connection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n" +
            "Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n\r\n"
        c.getOutputStream().apply { write(cab.toByteArray(Charsets.US_ASCII)); write(b); flush() }
    }

    private fun pagina(): String = context.assets.open("public/controle.html").use { it.readBytes().toString(Charsets.UTF_8) }

    /** O endereço na rede de casa. Uma VPN ligada na TV não serve: o celular não a alcança. */
    private fun enderecoLocal(): String? {
        val placas = try { NetworkInterface.getNetworkInterfaces()?.toList() ?: emptyList() } catch (e: Exception) { emptyList() }
        return placas.filter { it.isUp && !it.isLoopback && !it.isPointToPoint }
            .sortedBy { n -> if (n.name.startsWith("eth")) 0 else if (n.name.startsWith("wlan")) 1 else 2 }
            .flatMap { it.inetAddresses.toList() }
            .firstOrNull { it is Inet4Address && it.isSiteLocalAddress }?.hostAddress
    }

    companion object {
        private const val MAXIMO = 64 * 1024
        private const val ESPERA_S = 110L
        private val PORTAS = intArrayOf(8737, 8738, 8739).toList()
        private val PERMITIDAS = setOf(
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_CENTER,
        )
    }
}
