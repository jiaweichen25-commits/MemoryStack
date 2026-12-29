/**
 * Configurazione di Capacitor, che impacchetta l'app web (la cartella dist/ creata da `npm run build`) come app Android.
 * `appId` è l'identificativo del pacchetto sul telefono; `appName` il nome sotto l'icona.
 * Dopo ogni `npm run build`, `npx cap sync android` copia il sito aggiornato nel progetto android/.
 * loggingBehavior 'none': senza, l'APK di debug scriverebbe nel log di Android tutto ciò che la pagina passa a un plugin, anche la password del backup.
 * I messaggi della pagina si leggono comunque dalla console di Chrome collegata al telefono.
 * LocalNotifications.smallIcon: l'icona degli avvisi nella barra di stato (android/app/src/main/res/drawable/ic_stat_important.xml); quelli delle periodiche ne hanno una loro, scelta in src/platform/reminders.ts.
 */
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.memorystack.app',
  appName: 'MemoryStack',
  webDir: 'dist',
  loggingBehavior: 'none',
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_important',
    },
  },
};

export default config;
