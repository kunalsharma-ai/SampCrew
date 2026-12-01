import { Alert } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { IssuedCertificate, LearningAccessView } from '../../types';
import { CertificateList } from './certificate-list';

export const metadata: Metadata = { title: 'Certificates' };

export default async function CertificatesPage() {
  const access = await load<LearningAccessView>('/learning/access');
  if (!access.caps.reports) return <Alert tone="warning">Your Super Workspace has not let your HR Workspace see learning reports and certificates.</Alert>;
  const list = await load<{ canRevoke: boolean; items: IssuedCertificate[] }>('/learning/certificates');
  return <CertificateList items={list.items} canRevoke={list.canRevoke} />;
}
