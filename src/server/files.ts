// Deteksi jenis berkas dari isi (magic bytes), bukan dari nama atau Content-Type kiriman browser.

export interface FileKind {
  contentType: string;
  extension: string;
}

const KINDS = {
  jpeg: { contentType: 'image/jpeg', extension: 'jpg' },
  png: { contentType: 'image/png', extension: 'png' },
  webp: { contentType: 'image/webp', extension: 'webp' },
  pdf: { contentType: 'application/pdf', extension: 'pdf' },
  docx: { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', extension: 'docx' },
  doc: { contentType: 'application/msword', extension: 'doc' },
} satisfies Record<string, FileKind>;

export type FileKindName = keyof typeof KINDS;

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((value, index) => bytes[offset + index] === value);

export function sniffFileKind(bytes: Uint8Array, fileName = ''): FileKindName | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp';
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf';
  // DOCX adalah arsip ZIP; nama berkas dipakai untuk membedakannya dari ZIP lain.
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && /\.docx$/i.test(fileName)) return 'docx';
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) && /\.doc$/i.test(fileName)) return 'doc';
  return null;
}

export function fileKind(name: FileKindName): FileKind {
  return KINDS[name];
}

export const DOCUMENTATION_KINDS: FileKindName[] = ['jpeg', 'png', 'webp', 'pdf'];
export const AGREEMENT_KINDS: FileKindName[] = ['pdf', 'docx', 'doc', 'jpeg', 'png', 'webp'];
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_KIND = 10;
/** Batas satu kiriman formulir, supaya muat di memori Worker (128 MB). */
export const MAX_FORM_BYTES = 40 * 1024 * 1024;
