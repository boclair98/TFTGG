const path = require('node:path');
const { version } = require('./package.json');

// Local, unsigned prototype only. No publish provider or credentials are read.
module.exports = {
  appId: 'com.tftgg.desktop',
  productName: 'TFTGG',
  executableName: 'TFTGG',
  directories: {
    app: __dirname,
    output: path.resolve(__dirname, '../../dist-windows', version),
    buildResources: path.join(__dirname, 'build'),
  },
  files: [
    'dist/**',
    'electron/**',
    'package.json',
    '!electron/tests/**',
    '!**/*.map',
    '!**/.env*',
    '!**/.data/**',
    '!**/*.log',
    '!**/*.pem',
    '!**/*.key',
  ],
  asar: true,
  npmRebuild: false,
  allowMissingDependencies: false,
  forceCodeSigning: false,
  publish: null,
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    requestedExecutionLevel: 'asInvoker',
    icon: path.join(__dirname, 'build/icon.ico'),
    signExecutable: false,
  },
  nsis: {
    include: path.join(__dirname, 'build/per-user.nsh'),
    artifactName: 'TFTGG-Setup-${version}.${ext}',
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    packElevateHelper: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    // The install hook starts the tray app with --background; shortcuts open normally.
    runAfterFinish: false,
    deleteAppDataOnUninstall: false,
  },
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
  },
};
