import versionManifest from '../../version.json';

export const APP_VERSION_INFO = {
  appName: versionManifest.appName,
  author: versionManifest.author,
  version: versionManifest.version,
  displayVersion: versionManifest.displayVersion,
  buildKitVersion: versionManifest.buildKitVersion,
  buildNumber: versionManifest.buildNumber,
  channel: versionManifest.channel,
  releaseDate: versionManifest.releaseDate,
} as const;
