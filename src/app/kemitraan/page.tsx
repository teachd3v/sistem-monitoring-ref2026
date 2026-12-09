'use client';

import { ActivityForm } from '@/components/ActivityForm';
import { NoAccess } from '@/components/AppShell';
import { PageHeader } from '@/components/ui';
import { useSession } from '@/lib/session';

export default function PartnershipReportPage() {
  const { can, reference } = useSession();
  if (!can('activities:create')) return <NoAccess />;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Lapor kemitraan" description={`Kerja sama dengan mitra selama ${reference.period.name}.`} />
      <ActivityForm
        endpoint="/api/partnerships"
        submitLabel="Kirim laporan kemitraan"
        successTitle={values => `Kemitraan dengan ${values.partnerName} terlapor`}
        fields={[
          { name: 'partnerName', label: 'Nama mitra', maxLength: 200 },
          { name: 'agreedOn', label: 'Tanggal kerja sama', type: 'date' },
          { name: 'picName', label: 'PIC laporan', maxLength: 120 },
        ]}
        fileInputs={[
          {
            name: 'agreement',
            label: 'Dokumen kerja sama',
            accept: '.pdf,.doc,.docx,image/jpeg,image/png,image/webp',
            hint: 'PKS atau MoU: PDF, Word, atau foto dokumen.',
          },
          { name: 'documentation', label: 'Foto dokumentasi', accept: 'image/jpeg,image/png,image/webp,application/pdf', hint: 'JPG, PNG, WebP, atau PDF. Foto otomatis diperkecil.' },
        ]}
      />
    </div>
  );
}
