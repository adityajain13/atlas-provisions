import { describe, expect, it } from 'vitest';
import { DEFAULT_SHOPPING_REMINDER, base64ToFile, isAndroidAppUA, parseShoppingReminder, sharedReceiptFile } from './androidApp';

const APP_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120 Mobile AtlasProvisionsApp/1.4 Safari/537.36';
const CHROME_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36';

describe('isAndroidAppUA', () => {
  it('is true for the app WebView and false for a browser or another Atlas app', () => {
    expect(isAndroidAppUA(APP_UA)).toBe(true);
    expect(isAndroidAppUA(CHROME_UA)).toBe(false);
    expect(isAndroidAppUA('Mozilla/5.0 AtlasFinancesApp/1.0')).toBe(false);
  });
});

describe('base64ToFile', () => {
  it('turns base64 into the same bytes, with the name and type given', async () => {
    // 0x00, 0x01 and 0xff: "AAH/" in base64.
    const file = base64ToFile('AAH/', 'receipt.jpg', 'image/jpeg');
    expect(file.name).toBe('receipt.jpg');
    expect(file.type).toBe('image/jpeg');
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([0, 1, 255]);
  });

  it('throws on base64 that cannot be decoded', () => {
    expect(() => base64ToFile('not base64!', 'x.jpg', 'image/jpeg')).toThrow();
  });
});

describe('sharedReceiptFile', () => {
  it('is null when nothing was shared', () => {
    expect(sharedReceiptFile(null)).toBeNull();
    expect(sharedReceiptFile(undefined)).toBeNull();
    expect(sharedReceiptFile('')).toBeNull();
  });

  it('is null for JSON that is not a shared image', () => {
    expect(sharedReceiptFile('{not json')).toBeNull();
    expect(sharedReceiptFile('null')).toBeNull();
    expect(sharedReceiptFile(JSON.stringify({ name: 'a.pdf', mime: 'application/pdf', base64: 'AAH/' }))).toBeNull();
    expect(sharedReceiptFile(JSON.stringify({ name: 'a.jpg', mime: 'image/jpeg' }))).toBeNull();
    expect(sharedReceiptFile(JSON.stringify({ name: 'a.jpg', mime: 'image/jpeg', base64: '' }))).toBeNull();
    expect(sharedReceiptFile(JSON.stringify({ name: 'a.jpg', mime: 'image/jpeg', base64: 'not base64!' }))).toBeNull();
  });

  it('is the File for a shared receipt photo', async () => {
    const file = sharedReceiptFile(JSON.stringify({ name: 'receipt.jpg', mime: 'image/jpeg', base64: 'AAH/' }));
    expect(file).not.toBeNull();
    expect(file!.name).toBe('receipt.jpg');
    expect(file!.type).toBe('image/jpeg');
    expect(file!.size).toBe(3);
  });
});

describe('parseShoppingReminder', () => {
  it('reads a stored reminder as it is', () => {
    expect(parseShoppingReminder('{"enabled":true,"day":5,"time":"17:30"}')).toEqual({ enabled: true, day: 5, time: '17:30' });
  });

  it('gives the defaults when nothing is stored or it cannot be read', () => {
    expect(parseShoppingReminder(null)).toEqual(DEFAULT_SHOPPING_REMINDER);
    expect(parseShoppingReminder('')).toEqual(DEFAULT_SHOPPING_REMINDER);
    expect(parseShoppingReminder('{oops')).toEqual(DEFAULT_SHOPPING_REMINDER);
    expect(parseShoppingReminder('"text"')).toEqual(DEFAULT_SHOPPING_REMINDER);
  });

  it('takes the default for each field that is out of range', () => {
    expect(parseShoppingReminder('{"enabled":"yes","day":7,"time":"25:00"}')).toEqual(DEFAULT_SHOPPING_REMINDER);
    expect(parseShoppingReminder('{"enabled":true,"day":-1,"time":"8:00"}')).toEqual({ enabled: true, day: 0, time: '09:00' });
    expect(parseShoppingReminder('{"enabled":true,"day":2.5,"time":"07:05"}')).toEqual({ enabled: true, day: 0, time: '07:05' });
  });
});
