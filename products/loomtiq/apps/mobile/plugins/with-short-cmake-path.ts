import { withProjectBuildGradle, type ConfigPlugin } from 'expo/config-plugins';

const blockMarker = '// loomtiq: short CMake build path for expo-modules-core';

// The CMake build folder of expo-modules-core sits inside the long pnpm path on Windows, so Ninja
// stops with "manifest 'build.ninja' still dirty after 100 tries". A short folder under the user
// home avoids that. The block goes into the generated android/build.gradle, never into node_modules.
const shortCmakePathBlock = `
${blockMarker}
subprojects { subproject ->
  subproject.plugins.withId('com.android.library') {
    if (subproject.name == 'expo-modules-core') {
      def shortBuildPath = "\${System.getProperty('user.home')}/lq-cxx/expo-modules-core".replace('\\\\', '/')
      subproject.android.externalNativeBuild.cmake.buildStagingDirectory = new File(shortBuildPath)
    }
  }
}
`;

const withShortCmakePath: ConfigPlugin = (config) =>
  withProjectBuildGradle(config, (buildGradleConfig) => {
    const { language, contents } = buildGradleConfig.modResults;
    if (language !== 'groovy') {
      throw new Error(`with-short-cmake-path needs a Groovy android/build.gradle, got ${language}`);
    }
    if (!contents.includes(blockMarker)) {
      buildGradleConfig.modResults.contents = contents + shortCmakePathBlock;
    }
    return buildGradleConfig;
  });

export default withShortCmakePath;
