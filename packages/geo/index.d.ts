/** One country: ISO 3166-1 alpha-2 code, English name, calling code (no +). */
export type WorldCountry = [code: string, name: string, phoneCode: string];
/** One state, province, region or union territory: its ISO 3166-2 code within the country (without "IN-") and its name. */
export type WorldState = [code: string, name: string];
export interface World {
  /** Where the data came from and when this file was made. */
  source: string;
  countries: WorldCountry[];
  /** Country code -> its states. */
  states: Record<string, WorldState[]>;
  /** Country code -> state code -> city names (sorted). */
  cities: Record<string, Record<string, string[]>>;
}
export function loadWorld(): World;
