import { Alert } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { LearningAccessView, LearningOptions, PermissionRow, StudioSettings } from '../../types';
import { CategoriesCard, PermissionsGrid } from './settings-parts';
import { CertificateDesignCard, LearningSettingsCard } from './studio-settings';

export const metadata: Metadata = { title: 'Learning settings' };

export default async function LearningSettingsPage() {
  const access = await load<LearningAccessView>('/learning/access');
  if (access.level !== 'super') return <Alert tone="warning">Only the Super Workspace changes Learning settings.</Alert>;
  const [rows, options, studio] = await Promise.all([
    load<PermissionRow[]>('/learning/permissions'),
    load<LearningOptions>('/learning/options'),
    load<StudioSettings>('/learning/settings'),
  ]);
  return (
    <div className="grid gap-4">
      <LearningSettingsCard studio={studio} />
      <CertificateDesignCard studio={studio} />
      <PermissionsGrid rows={rows} />
      <CategoriesCard predefined={options.categories} custom={options.customCategories} />
    </div>
  );
}
