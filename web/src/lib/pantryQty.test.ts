import { describe, expect, it } from 'vitest';
import { INGREDIENT_BY_ID } from '@provisions/shared';
import { formatPantryQty, inputStep, inputUnitLabel, piecesPerUnit, steppedQty, storedQtyFromInput } from './pantryQty';

const eggs = INGREDIENT_BY_ID['eggs-large']!;
const pita = INGREDIENT_BY_ID['pita']!;
const tuna = INGREDIENT_BY_ID['canned-tuna']!;
const greenOnions = INGREDIENT_BY_ID['green-onions']!;
const milk = INGREDIENT_BY_ID['milk-2-percent']!;
const kgItem = Object.values(INGREDIENT_BY_ID).find((i) => i.baseUnit === 'kg')!;


describe('piece-counted pantry items', () => {
  it('reads eggs in eggs and steps one egg at a time', () => {
    expect(piecesPerUnit(eggs)).toBe(12);
    expect(formatPantryQty(2, 'each', eggs)).toBe('24 eggs');
    expect(formatPantryQty(1 / 12, 'each', eggs)).toBe('1 egg');
    expect(inputStep(eggs)).toBeCloseTo(1 / 12, 6);
    expect(steppedQty(1.75, 1, eggs, 'each')).toBeCloseTo(22 / 12, 6);
    expect(steppedQty(1.75, -1, eggs, 'each')).toBeCloseTo(20 / 12, 6);
    expect(steppedQty(1 / 12, -1, eggs, 'each')).toBe(0);
  });

  it('stores typed eggs as cartons and names the form in eggs', () => {
    expect(storedQtyFromInput(21, eggs)).toBeCloseTo(1.75, 6);
    expect(inputUnitLabel(eggs)).toBe('eggs');
  });

  it('counts other piece items whole, with the catalogue plural', () => {
    expect(piecesPerUnit(greenOnions)).toBe(1);
    expect(formatPantryQty(2, 'each', greenOnions)).toBe('2 green onions');
    expect(formatPantryQty(1, 'each', greenOnions)).toBe('1 green onion');
  });

  it('reads pita packs in the pieces inside them', () => {
    expect(formatPantryQty(1, 'each', pita)).toBe('6 pitas');
    expect(steppedQty(1, 1, pita, 'each')).toBeCloseTo(7 / 6, 6);
  });
});

describe('pack and weight pantry items', () => {
  it('reads each items with a label as their noun, plural by count', () => {
    expect(formatPantryQty(1, 'each', tuna)).toBe('1 can');
    expect(formatPantryQty(2, 'each', tuna)).toBe('2 cans');
    expect(formatPantryQty(1.333, 'each', tuna)).toBe('1.33 cans');
    expect(inputUnitLabel(tuna)).toBe('cans');
    expect(inputStep(tuna)).toBe(1);
  });

  it('reads kilograms and litres in grams and millilitres under one unit', () => {
    expect(formatPantryQty(0.5, 'kg', kgItem)).toBe('500 g');
    expect(formatPantryQty(1.5, 'kg', kgItem)).toBe('1.5 kg');
    expect(formatPantryQty(0.25, 'l', milk)).toBe('250 mL');
    expect(formatPantryQty(2, 'l', milk)).toBe('2 L');
    expect(inputStep(kgItem)).toBe(0.25);
    expect(steppedQty(0.25, 1, kgItem, 'kg')).toBe(0.5);
  });

  it('keeps a plain each without a label readable', () => {
    expect(formatPantryQty(3, 'each', undefined)).toBe('3 each');
  });
});
