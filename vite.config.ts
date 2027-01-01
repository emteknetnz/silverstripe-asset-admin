import { defineConfig } from 'vite';
import { createModuleBuild } from '../../../vite.module';

export default defineConfig(({ mode }) => ({
  ...createModuleBuild({
    root: import.meta.dirname,
    entries: {
      'sections/FilesSection': 'client/src/sections/FilesSection.tsx',
      'fields/FileContentField': 'client/src/fields/FileContentField.tsx',
    },
    cssFileName: 'asset-admin',
    mode,
  }),
}));
