import path from 'node:path';
export default {
  publicDir: '../servo-control/public',
  resolve: {
    alias: [
      {
        find: /^three$/,
        replacement: path.resolve('../servo-control/node_modules/three/build/three.module.js'),
      },
    ],
  },
  build: { target: 'chrome138', chunkSizeWarningLimit: 1400 },
};
