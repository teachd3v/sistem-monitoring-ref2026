'use client';

import { useId, useState } from 'react';
import { MAX_FILE_BYTES, MAX_FILES_PER_KIND } from '@/server/files';
import { formatBytes } from '@/lib/format';
import { Button, Spinner } from './ui';

export interface PickedFile {
  id: string;
  file: File;
  /** URL pratinjau untuk gambar. */
  preview: string | null;
}

const COMPRESSIBLE = /^image\/(jpeg|png|webp)$/;

/** Foto dari kamera ponsel bisa 5–10 MB; diperkecil jadi WebP maks. 1920 px sebelum dikirim. */
async function compressImage(file: File): Promise<File> {
  if (!COMPRESSIBLE.test(file.type)) return file;
  const { default: imageCompression } = await import('browser-image-compression');
  const blob = await imageCompression(file, { maxWidthOrHeight: 1920, maxSizeMB: 1.5, fileType: 'image/webp', initialQuality: 0.8, useWebWorker: true });
  if (blob.size >= file.size) return file;
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp' });
}

export function FileField({
  label,
  hint,
  accept,
  files,
  onChange,
  error,
  required,
}: {
  label: string;
  hint: string;
  accept: string;
  files: PickedFile[];
  onChange: (files: PickedFile[]) => void;
  error?: string;
  required?: boolean;
}) {
  const id = useId();
  const [processing, setProcessing] = useState(false);
  const [localError, setLocalError] = useState('');

  async function add(list: FileList | null) {
    if (!list || list.length === 0) return;
    setLocalError('');
    const incoming = [...list];
    if (files.length + incoming.length > MAX_FILES_PER_KIND) {
      setLocalError(`Maksimal ${MAX_FILES_PER_KIND} berkas. Hapus sebagian dulu.`);
      return;
    }
    setProcessing(true);
    try {
      const picked: PickedFile[] = [];
      for (const original of incoming) {
        const file = await compressImage(original).catch(() => original);
        if (file.size > MAX_FILE_BYTES) {
          setLocalError(`${original.name} lebih dari 10 MB.`);
          continue;
        }
        picked.push({ id: crypto.randomUUID(), file, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null });
      }
      onChange([...files, ...picked]);
    } finally {
      setProcessing(false);
    }
  }

  function remove(target: PickedFile) {
    if (target.preview) URL.revokeObjectURL(target.preview);
    onChange(files.filter(item => item.id !== target.id));
  }

  const message = error || localError;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-slate-800">
        {label}
        {required ? <span className="text-red-700"> *</span> : <span className="font-normal text-slate-500"> (opsional)</span>}
      </label>
      <input
        id={id}
        type="file"
        multiple
        accept={accept}
        disabled={processing}
        aria-describedby={`${id}-hint${message ? ` ${id}-error` : ''}`}
        aria-invalid={message ? true : undefined}
        onChange={event => {
          void add(event.target.files);
          event.target.value = '';
        }}
        className="min-h-11 rounded-lg border border-slate-300 bg-white text-sm file:mr-3 file:min-h-11 file:border-0 file:bg-slate-100 file:px-4 file:py-2 file:font-semibold"
      />
      <p id={`${id}-hint`} className="text-xs text-slate-600">
        {hint} Maksimal {MAX_FILES_PER_KIND} berkas, masing-masing 10 MB.
      </p>
      <div aria-live="polite">
        {processing && (
          <p className="flex items-center gap-2 text-sm text-slate-700">
            <Spinner /> Memperkecil foto…
          </p>
        )}
      </div>
      {message && (
        <p id={`${id}-error`} className="text-sm font-medium text-red-700">
          {message}
        </p>
      )}
      {files.length > 0 && (
        <ul className="mt-1 grid gap-2 sm:grid-cols-2" aria-label={`Berkas ${label.toLowerCase()} terpilih`}>
          {files.map(item => (
            <li key={item.id} className="flex items-center gap-3 rounded-lg border border-slate-200 p-2">
              {item.preview ? (
                <img src={item.preview} alt="" className="size-12 shrink-0 rounded object-cover" />
              ) : (
                <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded bg-slate-100 text-xs font-semibold text-slate-600">
                  {item.file.name.split('.').pop()?.toUpperCase()}
                </span>
              )}
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate font-medium" title={item.file.name}>
                  {item.file.name}
                </span>
                <span className="text-xs text-slate-500">{formatBytes(item.file.size)}</span>
              </span>
              <Button tone="ghost" onClick={() => remove(item)} className="shrink-0 px-2">
                Hapus<span className="sr-only"> {item.file.name}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
