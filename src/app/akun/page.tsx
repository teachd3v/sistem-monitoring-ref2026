'use client';

import { useState } from 'react';
import { ChangePasswordForm } from '@/components/ChangePasswordForm';
import { PageHeader, Section } from '@/components/ui';
import { ROLE_LABELS } from '@/server/auth/permissions';
import { useSession } from '@/lib/session';

export default function AccountPage() {
  const { user, auth, organName } = useSession();
  // Setelah membuat kata sandi pertama kali, penggantian berikutnya wajib menyebut kata sandi lama.
  const [hasPassword, setHasPassword] = useState(auth.hasPassword);
  return (
    <div className="space-y-6">
      <PageHeader title="Akun" description={`${user.displayName} · ${user.email} · ${ROLE_LABELS[user.role]}${user.organId ? ` · ${organName(user.organId)}` : ''}`} />
      <div className="max-w-lg">
        <Section title={hasPassword ? 'Ganti kata sandi' : 'Buat kata sandi'} description="Setelah diganti, login di perangkat lain otomatis dikeluarkan.">
          <ChangePasswordForm askCurrent={hasPassword} email={user.email} onDone={() => setHasPassword(true)} />
        </Section>
      </div>
    </div>
  );
}
