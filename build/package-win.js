// Builds the Windows app into dist/HA Quick Panel-win32-x64 and zips it.
// Run with:  npm run build
const { packager } = require('@electron/packager');
const path = require('path');
const { execSync } = require('child_process');

(async () => {
  const root = path.join(__dirname, '..');
  const onWindows = process.platform === 'win32';
  const [out] = await packager({
    dir: root,
    out: path.join(root, 'dist'),
    name: 'HA Quick Panel',
    executableName: 'HA Quick Panel',
    platform: 'win32',
    arch: 'x64',
    overwrite: true,
    asar: true,
    prune: true,
    // the .exe's own icon can only be stamped when building on Windows (or with Wine)
    icon: onWindows ? path.join(root, 'src', 'icon.ico') : undefined,
    ignore: [/^\/dist/, /^\/build/, /^\/\.git/, /^\/node_modules/, /\.zip$/, /README\.md$/],   // no runtime dependencies: everything the app needs is in src/
    appCopyright: 'Personal use',
    win32metadata: { CompanyName: 'Home', FileDescription: 'HA Quick Panel', ProductName: 'HA Quick Panel' }
  });
  console.log('Built:', out);
  const zip = path.join(root, 'dist', 'HA-Quick-Panel-win-x64.zip');
  if (onWindows) execSync(`powershell -NoProfile -Command "Compress-Archive -Force -Path '${out}\\*' -DestinationPath '${zip}'"`, { stdio: 'inherit' });
  else execSync(`cd "${path.dirname(out)}" && rm -f "${zip}" && zip -9 -qr "${zip}" "${path.basename(out)}"`, { stdio: 'inherit' });
  console.log('Zipped:', zip);
})().catch(e => { console.error(e); process.exit(1); });
