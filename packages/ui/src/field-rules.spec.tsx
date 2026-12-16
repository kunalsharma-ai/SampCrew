import { resolveFieldSettings } from '@crew/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Field, FormFieldRules } from './components/form';

/**
 * The goal dialog lost what was typed when its Form management rules arrived after it opened: the field's input was
 * wrapped only once rules with settings existed, so React re-created it. The wrapper is now always there.
 */
describe('Field keeps the same structure before and after its rules arrive', () => {
  const shape = (html: string) => html.replace(/ id="[^"]*"| for="[^"]*"| aria-[a-z]+="[^"]*"| (required|maxLength|placeholder)(="[^"]*")?/g, '').replace(/<label[^>]*>.*?<\/label>/, '');
  const field = (rules: Parameters<typeof FormFieldRules>[0]['rules']) => renderToStaticMarkup(
    <FormFieldRules rules={rules}>
      <Field fieldKey="title" label="Goal">{(p) => <input name="title" {...p} />}</Field>
    </FormFieldRules>,
  );

  it('wraps the input the same way with no rules, rules without settings and rules with settings', () => {
    const none = field(null);
    const plain = field({ title: { visible: true, required: true } });
    const withSettings = field({ title: { visible: true, required: true, settings: resolveFieldSettings('title', null) } });
    expect(none).toContain('class="contents"');
    expect(shape(plain)).toBe(shape(none));
    expect(shape(withSettings)).toBe(shape(none));
  });
});
