// Дописывает в AndroidManifest.xml права, без которых в WebView не работают
// геолокация и определение сети. Запускается после `npx cap add android`.
import { readFileSync, writeFileSync } from 'node:fs';

const path = 'android/app/src/main/AndroidManifest.xml';
let xml = readFileSync(path, 'utf8');

const wanted = [
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_NETWORK_STATE',
];

const missing = wanted.filter((p) => !xml.includes(`"${p}"`));
if (missing.length) {
  const lines = missing.map((p) => `    <uses-permission android:name="${p}" />`).join('\n');
  xml = xml.replace(/(<manifest[^>]*>)/, `$1\n${lines}`);
  writeFileSync(path, xml);
  console.log('добавлены права:', missing.join(', '));
} else {
  console.log('права уже на месте');
}
