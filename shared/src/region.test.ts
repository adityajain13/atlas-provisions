import { describe, expect, it } from 'vitest';
import {
  US_TYPICAL_FACTOR,
  canonicalPostalCode,
  flippLocaleOf,
  normalizeZipCode,
  postalKeyOf,
  regionOf,
  seasonsApply,
  typicalPriceFactor,
} from './region';

describe('normalizeZipCode', () => {
  it('keeps a five-digit ZIP and a ZIP+4 in the stored form', () => {
    expect(normalizeZipCode('90210')).toBe('90210');
    expect(normalizeZipCode(' 90210-1234 ')).toBe('90210-1234');
    expect(normalizeZipCode('90210 1234')).toBe('90210-1234');
  });

  it('rejects anything else', () => {
    expect(normalizeZipCode('9021')).toBeNull();
    expect(normalizeZipCode('902101')).toBeNull();
    expect(normalizeZipCode('90210-123')).toBeNull();
    expect(normalizeZipCode('M5V 2T6')).toBeNull();
  });
});

describe('canonicalPostalCode', () => {
  it('stores a Canadian code with the space, as before, and a ZIP as is', () => {
    expect(canonicalPostalCode('m5v2t6')).toBe('M5V 2T6');
    expect(canonicalPostalCode('90210')).toBe('90210');
    expect(canonicalPostalCode('90210-1234')).toBe('90210-1234');
  });

  it('is null for neither', () => {
    expect(canonicalPostalCode('12')).toBeNull();
    expect(canonicalPostalCode('')).toBeNull();
  });
});

describe('regionOf', () => {
  it('places a Canadian postal code in CA and a ZIP in US', () => {
    expect(regionOf('M5V 2T6')).toBe('CA');
    expect(regionOf('m5v2t6')).toBe('CA');
    expect(regionOf('90210')).toBe('US');
    expect(regionOf('90210-1234')).toBe('US');
  });

  it('is null with no code, or one that is neither', () => {
    expect(regionOf(undefined)).toBeNull();
    expect(regionOf(null)).toBeNull();
    expect(regionOf('')).toBeNull();
    expect(regionOf('1234')).toBeNull();
  });
});

describe('postalKeyOf and the Flipp locale', () => {
  it('keys a Canadian code without the space, and a ZIP by its five digits', () => {
    expect(postalKeyOf('M5V 2T6')).toBe('M5V2T6');
    expect(postalKeyOf('90210-1234')).toBe('90210');
    expect(postalKeyOf('90210')).toBe('90210');
    expect(postalKeyOf(undefined)).toBeNull();
    expect(postalKeyOf('nope')).toBeNull();
  });

  it('asks Flipp for en-us for a US key and en-ca for a Canadian one', () => {
    expect(flippLocaleOf('90210')).toBe('en-us');
    expect(flippLocaleOf('M5V2T6')).toBe('en-ca');
  });
});

describe('typical prices and seasons by region', () => {
  it('scales US typical prices by 0.8 and leaves Canadian ones alone', () => {
    expect(US_TYPICAL_FACTOR).toBe(0.8);
    expect(typicalPriceFactor('90210')).toBe(0.8);
    expect(typicalPriceFactor('M5V 2T6')).toBe(1);
    expect(typicalPriceFactor(undefined)).toBe(1);
  });

  it('turns seasons off for a US household, and keeps the preference for the others', () => {
    expect(seasonsApply({ preferSeasonal: true, postalCode: '90210' })).toBe(false);
    expect(seasonsApply({ preferSeasonal: true, postalCode: 'M5V 2T6' })).toBe(true);
    expect(seasonsApply({ preferSeasonal: true })).toBe(true);
    expect(seasonsApply({ preferSeasonal: false, postalCode: 'M5V 2T6' })).toBe(false);
  });
});
