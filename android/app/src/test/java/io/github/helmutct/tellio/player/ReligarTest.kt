package io.github.helmutct.tellio.player

import androidx.media3.common.PlaybackException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReligarTest {
    private val caiu = PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED

    @Test
    fun filmeQueJaCarregouReconectaAntesDoErro() {
        assertEquals(1_000L, Religar.espera(aoVivo = false, jaCarregou = true, codigo = caiu, tentativas = 0))
        assertEquals(6_000L, Religar.espera(aoVivo = false, jaCarregou = true, codigo = caiu, tentativas = 2))
    }

    @Test
    fun depoisDaUltimaTentativaMostraOErro() {
        assertNull(Religar.espera(aoVivo = false, jaCarregou = true, codigo = caiu, tentativas = Religar.ESPERAS_MS.size))
    }

    @Test
    fun oProvedorRecusandoAVoltaTambemReconecta() {
        // 403 ou 509 enquanto o provedor ainda conta a conexão antiga.
        assertEquals(1_000L, Religar.espera(false, true, PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS, 0))
    }

    @Test
    fun aPrimeiraAberturaDeixaACadeiaDeEnderecosDecidir() {
        assertNull(Religar.espera(aoVivo = false, jaCarregou = false, codigo = caiu, tentativas = 0))
    }

    @Test
    fun oCanalAoVivoNaoReconectaAqui() {
        assertNull(Religar.espera(aoVivo = true, jaCarregou = true, codigo = caiu, tentativas = 0))
    }

    @Test
    fun arquivoQueNaoExisteOuFormatoNaoReconectam() {
        assertNull(Religar.espera(false, true, PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND, 0))
        assertNull(Religar.espera(false, true, PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED, 0))
    }

    @Test
    fun pausadoOVigiaNaoConta() {
        assertFalse(Religar.vigiar(carregando = true, querTocar = false))
        assertTrue(Religar.vigiar(carregando = true, querTocar = true))
        assertFalse(Religar.vigiar(carregando = false, querTocar = true))
    }
}
