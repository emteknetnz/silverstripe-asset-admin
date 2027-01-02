import { defineConfig } from 'vite';
import { createModuleBuild } from '../../../vite.module';

export default defineConfig(({ mode }) => ({
  ...createModuleBuild({
    root: import.meta.dirname,
    entries: {
      'dialogs/FileLinkDialog': 'client/src/dialogs/FileLinkDialog.tsx',
      'dialogs/InsertEmbedDialog': 'client/src/dialogs/InsertEmbedDialog.tsx',
      'dialogs/ChooseFilesDialog': 'client/src/dialogs/ChooseFilesDialog.tsx',
      'dialogs/InsertMediaDialog': 'client/src/dialogs/InsertMediaDialog.tsx',
      'sections/FilesSection': 'client/src/sections/FilesSection.tsx',
      'fields/FileContentField': 'client/src/fields/FileContentField.tsx',
      'fields/ProportionConstraintField': 'client/src/fields/ProportionConstraintField.tsx',
    },
    cssFileName: 'asset-admin',
    mode,
  }),
}));
