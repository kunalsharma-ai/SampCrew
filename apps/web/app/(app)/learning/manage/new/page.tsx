import { Alert } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { LearningAccessView, LearningOptions, StudioSettings } from '../../types';
import { ModuleEditor } from '../module-editor';

export const metadata: Metadata = { title: 'New course' };

export default async function NewModulePage() {
  const [options, access, studio] = await Promise.all([load<LearningOptions>('/learning/options'), load<LearningAccessView>('/learning/access'), load<StudioSettings>('/learning/settings')]);
  if (!access.caps.create) return <Alert tone="warning">Your Super Workspace has not let your HR Workspace create courses.</Alert>;
  return <ModuleEditor options={options} access={access} initial={null} studio={{ defaults: studio.settings.defaults, ai: { available: studio.ai.questions, reason: studio.ai.reason } }} />;
}
