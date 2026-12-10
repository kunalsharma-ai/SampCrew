'use client';
import { phoneError } from '@crew/contracts';
import { Alert, Button, Dialog, Field, GeoAddressFields, type GeoPart, Input, Select, Textarea } from '@crew/ui';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { ActionResult } from '@/lib/api';

export interface FieldDef {
  name: string;
  label: string;
  /** 'tel' is checked as a phone number (the same rules as the API) before the form is sent. */
  type?: 'text' | 'number' | 'select' | 'textarea' | 'time' | 'date' | 'tel' | 'geo';
  /**
   * type 'geo': Country > State > City > postal code from the predefined list (10 December 2026), stored under these
   * field names (leave one out to hide that part). The country is sent as its ISO code.
   */
  geo?: { country: string; state?: string; city?: string; postalCode?: string; required?: ('country' | 'state' | 'city' | 'postalCode')[] };
  options?: { value: string; label: string }[];
  required?: boolean;
  /** Empty value is sent as null (clears the field) instead of being omitted. */
  nullable?: boolean;
  hint?: string;
  placeholder?: string;
  half?: boolean;
  step?: string;
  /** Shown but not editable (locked registered information); the field is not sent. */
  readOnly?: boolean;
}

/** Dialog form driven by field definitions; posts through a server action and shows API validation errors inline. */
export function ResourceDialog({ open, onClose, title, description, fields, initial, submitLabel, onSubmit }: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  fields: FieldDef[];
  initial?: Record<string, unknown>;
  submitLabel: string;
  onSubmit: (values: Record<string, unknown>) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [geoProblems, setGeoProblems] = useState<Record<string, string>>({});

  return (
    <Dialog
      open={open}
      onClose={() => {
        setError(null);
        setFe({});
        onClose();
      }}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="resource-form" loading={pending}>{submitLabel}</Button>
        </>
      }
    >
      <form
        id="resource-form"
        className="grid grid-cols-2 gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const values: Record<string, unknown> = {};
          for (const def of fields) {
            if (def.readOnly) continue;
            if (def.type === 'geo' && def.geo) {
              for (const name of [def.geo.country, def.geo.state, def.geo.city, def.geo.postalCode]) {
                if (!name) continue;
                const raw = String(f.get(name) ?? '').trim();
                if (raw) values[name] = raw;
                else if (initial && initial[name]) values[name] = '';
              }
              continue;
            }
            const raw = String(f.get(def.name) ?? '').trim();
            if (raw === '') {
              if (def.nullable && initial) values[def.name] = null;
              continue;
            }
            values[def.name] = def.type === 'number' ? Number(raw) : raw;
          }
          setError(null);
          setFe({});
          const bad = { ...Object.fromEntries(fields.filter((d) => d.type === 'tel').map((d) => [d.name, phoneError(String(values[d.name] ?? ''))]).filter((x): x is [string, string] => !!x[1])), ...geoProblems };
          if (Object.keys(bad).length) { setFe(bad); return; }
          start(async () => {
            const r = await onSubmit(values);
            if (r.ok) {
              onClose();
              router.refresh();
            } else {
              setError(r.message);
              setFe(r.fieldErrors ?? {});
            }
          });
        }}
      >
        {error && <Alert tone="danger" className="col-span-2">{error}</Alert>}
        {fields.map((def) => {
          const value = initial?.[def.name];
          const dv = value === null || value === undefined ? '' : String(value);
          if (def.type === 'geo' && def.geo) {
            return <GeoDialogFields key={def.name} def={def} geo={def.geo} initial={initial} errors={fe} onProblems={setGeoProblems} />;
          }
          if (def.readOnly) {
            const shown = def.type === 'select' ? (def.options?.find((o) => o.value === dv)?.label ?? dv) : dv;
            return (
              <Field key={def.name} label={def.label} hint={def.hint ?? 'Locked: registered information. Ask SAMPLEDGE support to correct it.'} className={def.half ? 'col-span-2 sm:col-span-1' : 'col-span-2'}>
                {(p) => <Input {...p} value={shown} readOnly aria-readonly="true" data-locked="true" className="cursor-not-allowed bg-bg-subtle text-fg-muted" />}
              </Field>
            );
          }
          return (
            <Field key={def.name} label={def.label} hint={def.hint} error={fe[def.name]} required={def.required} className={def.half ? 'col-span-2 sm:col-span-1' : 'col-span-2'}>
              {(p) =>
                def.type === 'select' ? (
                  <Select {...p} name={def.name} defaultValue={dv} required={def.required}>
                    {!def.required && <option value="">None</option>}
                    {def.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                ) : def.type === 'textarea' ? (
                  <Textarea {...p} name={def.name} defaultValue={dv} placeholder={def.placeholder} />
                ) : def.type === 'tel' ? (
                  <Input {...p} name={def.name} type="tel" inputMode="tel" autoComplete="off" maxLength={40} defaultValue={dv} required={def.required} placeholder={def.placeholder ?? '+91 98201 23456'} />
                ) : (
                  <Input {...p} name={def.name} type={def.type === 'number' || def.type === 'time' || def.type === 'date' ? def.type : 'text'} step={def.step} defaultValue={dv} required={def.required} placeholder={def.placeholder} />
                )
              }
            </Field>
          );
        })}
      </form>
    </Dialog>
  );
}

/** The address part of a ResourceDialog: controlled dropdowns, sent through hidden inputs with the form. */
function GeoDialogFields({ def, geo, initial, errors, onProblems }: { def: FieldDef; geo: NonNullable<FieldDef['geo']>; initial?: Record<string, unknown>; errors: Record<string, string>; onProblems: (p: Record<string, string>) => void }) {
  const at = (name?: string) => (name && initial?.[name] != null ? String(initial[name]) : '');
  const [v, setV] = useState({ country: at(geo.country), state: at(geo.state), city: at(geo.city), postalCode: at(geo.postalCode) });
  const names: Record<GeoPart, string | undefined> = { country: geo.country, state: geo.state, city: geo.city, postalCode: geo.postalCode };
  const cls = 'col-span-2 sm:col-span-1';
  return (
    <>
      {(Object.entries(names) as [GeoPart, string | undefined][]).map(([k, n]) => (n ? <input key={k} type="hidden" name={n} value={v[k]} /> : null))}
      <GeoAddressFields
        countryAs="code" testId={`geo-${def.name}`} value={v} onChange={setV}
        onProblems={(p) => onProblems(Object.fromEntries(Object.entries(p).map(([k, m]) => [names[k as GeoPart] ?? k, m!])))}
        errors={Object.fromEntries((Object.entries(names) as [GeoPart, string | undefined][]).map(([k, n]) => [k, n ? errors[n] : undefined]))}
        fields={Object.fromEntries((Object.entries(names) as [GeoPart, string | undefined][]).map(([k, n]) => [k, n ? { className: cls, required: geo.required?.includes(k) } : false]))}
      />
    </>
  );
}
