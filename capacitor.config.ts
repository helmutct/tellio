import type { CapacitorConfig } from '@capacitor/cli';

/**
 * O mesmo `dist-web/` na Android TV e no celular.
 *
 * `http` e não `https`: a página é servida de dentro do aparelho, e muito
 * provedor só fala http. Numa página https o WebView bloquearia as capas e os
 * pedidos dele. `http://localhost` continua sendo contexto seguro.
 */
const config: CapacitorConfig = {
  appId: 'io.github.helmutct.tellio',
  appName: 'Tellio',
  webDir: 'dist-web',
  server: { androidScheme: 'http' },
  android: { backgroundColor: '#09090b' },
};

export default config;
