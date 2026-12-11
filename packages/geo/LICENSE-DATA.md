# Data sources and licences

`world.json` (countries, states and cities) is made from the
[Countries States Cities Database](https://github.com/dr5hn/countries-states-cities-database) by dr5hn,
as published in the npm package `@countrystatecity/countries` 3.0.1. That database is made available under the
[Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). SampCrew uses only the names and
codes; `scripts/build-world.mjs` shows the exact transformation. Any change made to the list here is also made
available under the ODbL.

The India PIN code prefix table in `packages/contracts/src/geo/india-pin.ts` is derived from the India Post office
list in the npm package `india-pincode-lookup` 1.0.3 (MIT licence), with corrections for states created or merged
after that list was made (Telangana 2014, Ladakh 2019, Dadra and Nagar Haveli and Daman and Diu 2020).

The postal code patterns in `packages/contracts/src/geo/postal-codes.ts` follow the npm package `postcode-validator`
(MIT licence) and the Universal Postal Union addressing guides.
