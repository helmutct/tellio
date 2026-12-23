package io.github.helmutct.tellio.player

import androidx.media3.common.PlaybackException

/**
 * Quando a rede falha no meio de um filme, o player reconecta no mesmo ponto
 * antes de mostrar a tela de erro.
 *
 * Por que existe: pausar e voltar depois é o caso comum. Nesse tempo o provedor
 * derruba a conexão parada, ou o próprio app a solta quando entra o protetor de
 * tela (ver `handleOnStop`). A volta precisa de uma conexão nova, e o provedor
 * às vezes recusa a primeira (ainda conta a antiga) ou demora a responder. Sem
 * isto, esse primeiro tropeço virava "Não foi possível reproduzir este título".
 */
internal object Religar {
    /** Espera antes de cada nova tentativa. Acabou a lista, mostra o erro. */
    val ESPERAS_MS = longArrayOf(1_000L, 3_000L, 6_000L)

    private val DE_REDE = setOf(
        PlaybackException.ERROR_CODE_IO_UNSPECIFIED,
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,
        PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS,
    )

    /**
     * Quanto esperar antes de reconectar, ou null para mostrar o erro.
     *
     * Só filme ou episódio que já carregou. No canal ao vivo e na primeira
     * abertura quem decide é a cadeia de endereços do `androidExo.ts`, que
     * precisa do erro logo para tentar o próximo endereço.
     */
    fun espera(aoVivo: Boolean, jaCarregou: Boolean, codigo: Int, tentativas: Int): Long? {
        if (aoVivo || !jaCarregou || codigo !in DE_REDE) return null
        return ESPERAS_MS.getOrNull(tentativas)
    }

    /**
     * O vigia do carregamento só conta enquanto a pessoa quer o vídeo andando.
     * Pausado, carregar devagar não atrasa nada: antes ele contava os 20 s
     * assim mesmo e trocava a pausa por uma tela de erro.
     */
    fun vigiar(carregando: Boolean, querTocar: Boolean): Boolean = carregando && querTocar
}
