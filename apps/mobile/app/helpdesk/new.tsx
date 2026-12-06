import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../src/lib/api';
import { randomId } from '../../src/lib/clock';
import { useFormRules } from '../../src/lib/company-settings';
import { useSession } from '../../src/lib/session';
import type { Article, Category } from '../../src/lib/types';
import { Button, Card, Choice, Field, ListItem, Notice, Screen, Text, useLoad } from '../../src/ui';
import { ModuleGate } from '../../src/ui/kit';
import { extrasBody, extrasComplete, FormExtraInputs, type ExtraValues } from '../../src/ui/form-extras';

function NewCaseBody() {
  const { api } = useSession();
  const router = useRouter();
  const { data: categories, error: loadError } = useLoad(() => api.get<Category[]>('/helpdesk/categories'), [api], undefined, { live: false });
  const [categoryId, setCategoryId] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [articles, setArticles] = useState<Article[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [extra, setExtra] = useState<ExtraValues>({});
  // The Helpdesk question form as the Super Workspace set it up in Form management.
  const form = useFormRules('helpdesk_case');
  const needDescription = form.required('description', true);
  const key = useRef(randomId());
  const category = categories?.find((c) => c.id === categoryId);

  // Suggest help articles that may already answer the question.
  useEffect(() => {
    if (!categoryId) return setArticles([]);
    const t = setTimeout(() => {
      const q = subject.trim().length >= 3 ? `&q=${encodeURIComponent(subject.trim())}` : '';
      api.get<Article[]>(`/helpdesk/articles?categoryId=${categoryId}${q}`).then((a) => setArticles(a.slice(0, 3)), () => setArticles([]));
    }, 400);
    return () => clearTimeout(t);
  }, [api, categoryId, subject]);

  const submit = async () => {
    const errs: Record<string, string> = {};
    if (!categoryId) errs.categoryId = 'Choose what your question is about';
    if (subject.trim().length < 3) errs.subject = 'Write a short subject (at least 3 characters)';
    if (needDescription ? description.trim().length < 10 : description.trim().length > 0 && description.trim().length < 10) errs.description = 'Describe your question (at least 10 characters)';
    if (!extrasComplete(form.extras, extra)) errs.extras = 'Fill in the fields marked *';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    try {
      const c = await api.post<{ id: string }>('/helpdesk/cases', { categoryId, subject: subject.trim(), ...(description.trim() ? { description: description.trim() } : {}), ...(form.show('priority') ? { priority } : {}), ...(form.extras.length ? { formExtras: extrasBody(extra) } : {}) }, key.current);
      router.replace(`/helpdesk/${c.id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not send your question.');
      if (e instanceof ApiError) setErrors(e.fieldErrors);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      {loadError && <Notice tone="danger">{loadError}</Notice>}
      {error && <Notice tone="danger" testID="case-error">{error}</Notice>}
      <Card>
         {categories && <Choice label={form.label('categoryId', 'What is it about?')} help="field.category" value={categoryId} options={categories.map((c) => ({ value: c.id, label: c.name }))} onChange={setCategoryId} />}
        {errors.categoryId && <Text size={13} style={{ color: '#b91c1c' }}>{errors.categoryId}</Text>}
        {category && (
          <Text muted size={13}>
            {`${category.description}${category.firstResponseHours ? ` HR aims to reply within ${category.firstResponseHours} hours.` : ''}${category.confidential ? ' Confidential: only the named HR handlers can see it.' : ''}`}
          </Text>
        )}
        <Field label={form.label('subject', 'Subject')} required info={form.info('subject')} placeholder={form.placeholder('subject')} value={subject} onChangeText={setSubject} maxLength={200} error={errors.subject} />
        {articles.length > 0 && (
          <Notice tone="info">These help articles may answer it already:</Notice>
        )}
        {articles.map((a) => (
          <ListItem key={a.id} title={a.title} subtitle={a.excerpt} />
        ))}
        {form.show('description') && <Field label={form.label('description', 'Your question')} required={needDescription} info={form.info('description')} hint={form.hint('description')} placeholder={form.placeholder('description')} value={description} onChangeText={setDescription} multiline maxLength={5000} error={errors.description} />}
        {form.show('priority') && <Choice label={form.label('priority', 'How urgent is it?')} help="field.priority" value={priority} onChange={setPriority} options={[{ value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }, { value: 'urgent', label: 'Urgent' }]} />}
        <FormExtraInputs extras={form.extras} values={extra} onChange={setExtra} errors={errors} />
        {errors.extras && <Text size={13} style={{ color: '#b91c1c' }}>{errors.extras}</Text>}
        <Button title="Send to HR" onPress={submit} busy={busy} testID="send-case" />
      </Card>
    </Screen>
  );
}

export default function NewCase() {
  return (
    <ModuleGate module="help" feature="cases">
      <NewCaseBody />
    </ModuleGate>
  );
}
