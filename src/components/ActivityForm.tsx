'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { MAX_FORM_BYTES } from '@/server/files';
import { ApiError, apiPostForm, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { FileField, type PickedFile } from './FileField';
import { Alert, Button, SelectField, TextAreaField, TextField } from './ui';

export interface TextInput {
  name: string;
  label: string;
  type?: 'text' | 'date' | 'textarea';
  maxLength?: number;
  hint?: string;
  placeholder?: string;
}

export interface FileInput {
  name: string;
  label: string;
  accept: string;
  hint: string;
}

type Submit = { status: 'idle' } | { status: 'busy' } | { status: 'error'; message: string; fields: Record<string, string> } | { status: 'done'; title: string };

/**
 * Formulir laporan event/kemitraan. Isian teks dikirim sebagai multipart bersama
 * berkasnya; server memeriksa ulang semuanya.
 */
export function ActivityForm({
  endpoint,
  fields,
  fileInputs,
  submitLabel,
  successTitle,
  intro,
}: {
  endpoint: string;
  fields: TextInput[];
  fileInputs: FileInput[];
  submitLabel: string;
  successTitle: (values: Record<string, string>) => string;
  intro?: ReactNode;
}) {
  const { reference, user, can } = useSession();
  // Viewer hanya boleh melapor untuk organnya sendiri (dicek juga di server).
  const fixedOrgan = user.role === 'viewer' ? user.organId : null;
  const emptyValues = () => Object.fromEntries([...fields.map(field => [field.name, '']), ['organId', fixedOrgan ?? '']]);
  const [values, setValues] = useState<Record<string, string>>(emptyValues);
  const [files, setFiles] = useState<Record<string, PickedFile[]>>({});
  const [submit, setSubmit] = useState<Submit>({ status: 'idle' });
  const formRef = useRef<HTMLFormElement>(null);
  const today = new Date().toLocaleDateString('en-CA');

  useEffect(() => {
    if (submit.status !== 'error') return;
    const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? formRef.current?.querySelector<HTMLElement>('[role="alert"]');
    target?.focus();
  }, [submit]);

  if (!can('activities:create')) return null;

  const fieldErrors = submit.status === 'error' ? submit.fields : {};
  const set = (name: string) => (event: { target: { value: string } }) => setValues(current => ({ ...current, [name]: event.target.value }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (submit.status === 'busy') return;

    const missing = Object.fromEntries(
      [...fields.map(field => field.name), 'organId'].filter(name => !values[name]?.trim()).map(name => [name, 'Wajib diisi.']),
    );
    if (Object.keys(missing).length > 0) {
      setSubmit({ status: 'error', message: 'Ada isian wajib yang masih kosong.', fields: missing });
      return;
    }
    const totalBytes = Object.values(files).flat().reduce((sum, item) => sum + item.file.size, 0);
    if (totalBytes > MAX_FORM_BYTES) {
      setSubmit({ status: 'error', message: 'Total berkas lebih dari 40 MB. Kurangi jumlah berkas.', fields: {} });
      return;
    }

    const form = new FormData();
    for (const [name, value] of Object.entries(values)) form.set(name, value.trim());
    for (const [name, list] of Object.entries(files)) for (const item of list) form.append(name, item.file, item.file.name);

    setSubmit({ status: 'busy' });
    try {
      await apiPostForm(endpoint, form);
      for (const item of Object.values(files).flat()) if (item.preview) URL.revokeObjectURL(item.preview);
      setSubmit({ status: 'done', title: successTitle(values) });
      setValues(emptyValues());
      setFiles({});
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      setSubmit({ status: 'error', message: errorMessage(error), fields: error instanceof ApiError ? error.fields : {} });
    }
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-6">
      <div aria-live="polite">
        {submit.status === 'done' && (
          <Alert tone="success" title={submit.title}>
            Laporan tersimpan dan tampil di{' '}
            <Link href="/dashboard" className="font-semibold underline">
              dashboard
            </Link>
            . Formulir sudah dikosongkan untuk laporan berikutnya.
          </Alert>
        )}
      </div>
      {submit.status === 'error' && (
        <Alert tone="error" title="Laporan belum terkirim">
          {submit.message}
        </Alert>
      )}
      {intro}

      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 sm:p-5">
        {fields.map(field =>
          field.type === 'textarea' ? (
            <div key={field.name} className="sm:col-span-2">
              <TextAreaField
                label={field.label}
                required
                hint={field.hint}
                placeholder={field.placeholder}
                maxLength={field.maxLength}
                value={values[field.name]}
                error={fieldErrors[field.name]}
                onChange={set(field.name)}
              />
            </div>
          ) : (
            <TextField
              key={field.name}
              label={field.label}
              required
              type={field.type ?? 'text'}
              hint={field.hint}
              placeholder={field.placeholder}
              maxLength={field.maxLength}
              min={field.type === 'date' ? reference.period.startsOn : undefined}
              max={field.type === 'date' ? today : undefined}
              value={values[field.name]}
              error={fieldErrors[field.name]}
              onChange={set(field.name)}
            />
          ),
        )}
        {fixedOrgan ? (
          <div className="text-sm">
            <p className="font-medium text-slate-800">Organ</p>
            <p className="mt-1.5 rounded-lg bg-slate-100 px-3 py-2">{reference.organs.find(organ => organ.id === fixedOrgan)?.name}</p>
          </div>
        ) : (
          <SelectField
            label="Organ"
            required
            value={values.organId}
            placeholder="Pilih organ pelaksana"
            error={fieldErrors.organId}
            options={reference.organs.map(organ => ({ value: organ.id, label: organ.name }))}
            onChange={set('organId')}
          />
        )}
      </div>

      <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        {fileInputs.map(input => (
          <FileField
            key={input.name}
            label={input.label}
            hint={input.hint}
            accept={input.accept}
            files={files[input.name] ?? []}
            error={fieldErrors[input.name]}
            onChange={list => setFiles(current => ({ ...current, [input.name]: list }))}
          />
        ))}
      </div>

      <div className="flex justify-end">
        <Button type="submit" tone="primary" busy={submit.status === 'busy'} busyLabel="Mengirim laporan…">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
