// Expo config plugin: signs the release APK with the project's own key (read from environment
// variables set by CI), not the debug key. Android only installs an update when the new APK is
// signed by the same key as the installed app, so this key must never change or be lost.
// Without the variables the release build falls back to the debug key (local tries only).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    let text = mod.modResults.contents;
    if (text.includes('HB_KEYSTORE_PATH')) return mod;
    text = text.replace(
      /signingConfigs \{\s*debug \{/,
      `signingConfigs {
        release {
            if (System.getenv('HB_KEYSTORE_PATH')) {
                storeFile file(System.getenv('HB_KEYSTORE_PATH'))
                storePassword System.getenv('HB_KEYSTORE_PASSWORD')
                keyAlias System.getenv('HB_KEY_ALIAS')
                keyPassword System.getenv('HB_KEY_PASSWORD')
            }
        }
        debug {`,
    );
    text = text.replace(
      /(release \{\s*\/\/ Caution![^\n]*\n[^\n]*\n\s*)signingConfig signingConfigs\.debug/,
      `$1signingConfig System.getenv('HB_KEYSTORE_PATH') ? signingConfigs.release : signingConfigs.debug`,
    );
    mod.modResults.contents = text;
    return mod;
  });
};
