const KILOBYTE = 1024;
const MEGABYTE = KILOBYTE * 1024;
const GIGABYTE = MEGABYTE * 1024;

/** A size in bytes as `File::format_size()` of PHP writes it, empty for no size */
export const formatFileSize = (bytes: number | null | undefined): string => {
  if (bytes === null || bytes === undefined) {
    return '';
  }
  if (bytes < KILOBYTE) {
    return `${bytes} bytes`;
  }
  if (bytes < MEGABYTE) {
    return `${Math.round(bytes / KILOBYTE)} KB`;
  }
  if (bytes < MEGABYTE * 10) {
    return `${Math.round((bytes / MEGABYTE) * 10) / 10} MB`;
  }
  if (bytes < GIGABYTE) {
    return `${Math.round(bytes / MEGABYTE)} MB`;
  }
  return `${Math.round((bytes / GIGABYTE) * 10) / 10} GB`;
};
