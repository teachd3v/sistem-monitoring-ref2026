'use client';

import { ActivityForm } from '@/components/ActivityForm';
import { NoAccess } from '@/components/AppShell';
import { PageHeader } from '@/components/ui';
import { useSession } from '@/lib/session';

export default function EventReportPage() {
  const { can, reference } = useSession();
  if (!can('activities:create')) return <NoAccess />;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Lapor event" description={`Event yang dilaksanakan selama ${reference.period.name}.`} />
      <ActivityForm
        endpoint="/api/events"
        submitLabel="Kirim laporan event"
        successTitle={values => `Event "${values.name}" terlapor`}
        fields={[
          { name: 'name', label: 'Nama event', maxLength: 200 },
          { name: 'location', label: 'Lokasi', maxLength: 200, hint: 'Nama tempat atau "Online (Zoom)".' },
          { name: 'heldOn', label: 'Tanggal pelaksanaan', type: 'date' },
          { name: 'picName', label: 'PIC laporan', maxLength: 120 },
          {
            name: 'participants',
            label: 'Peserta',
            type: 'textarea',
            maxLength: 1000,
            hint: 'Awali dengan jumlahnya supaya bisa dihitung, misalnya "120 santri dan 10 guru".',
          },
        ]}
        fileInputs={[{ name: 'documentation', label: 'Foto dokumentasi', accept: 'image/jpeg,image/png,image/webp,application/pdf', hint: 'JPG, PNG, WebP, atau PDF. Foto otomatis diperkecil.' }]}
      />
    </div>
  );
}
