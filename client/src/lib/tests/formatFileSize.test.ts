import { expect, test } from 'vitest';
import { formatFileSize } from '../formatFileSize';

// The texts are what File::format_size() of PHP gives
test.each<[number | null | undefined, string]>([
  [0, '0 bytes'],
  [1, '1 bytes'],
  [512, '512 bytes'],
  [1023, '1023 bytes'],
  [1024, '1 KB'],
  [1535, '1 KB'],
  [1536, '2 KB'],
  [12288, '12 KB'],
  [1048575, '1024 KB'],
  [1048576, '1 MB'],
  [1572864, '1.5 MB'],
  [10485759, '10 MB'],
  [11010048, '11 MB'],
  [1073741823, '1024 MB'],
  [1073741824, '1 GB'],
  [1610612736, '1.5 GB'],
  [null, ''],
  [undefined, ''],
])('%s bytes read as "%s"', (bytes, text) => {
  expect(formatFileSize(bytes)).toBe(text);
});
