import { bodyContains } from './client';

const BODY =
  '{"success":true,"message":"Current Tapnob NGN USDT Rate","code":"TAPNOB_NGN_USD_RATE_RETRIEVED","data":{"usdngn":1463}}';

describe('bodyContains', () => {
  it.each([
    'success:true', // the reported case: no quotes
    '"success":true', // exact
    '"success": true', // extra space
    "'success':true", // single quotes
    'Current Tapnob NGN', // plain text with spaces
    'CurrentTapnob', // spaces ignored on both sides
    '"usdngn":1463',
  ])('matches %s', (expected) => {
    expect(bodyContains(BODY, expected)).toBe(true);
  });

  it.each([
    'success:false', // different value
    'Success:true', // case-sensitive
    'success=true', // other punctuation must match
    'usdngn:1464',
    'healthy',
  ])('does not match %s', (expected) => {
    expect(bodyContains(BODY, expected)).toBe(false);
  });

  it('pretty-printed JSON bodies match compact expectations and vice versa', () => {
    const pretty = '{\n  "status": "ok",\n  "db": "up"\n}';
    expect(bodyContains(pretty, '"status":"ok"')).toBe(true);
    expect(bodyContains(pretty, 'status: ok')).toBe(true);
    expect(bodyContains('{"status":"ok"}', '"status": "ok"')).toBe(true);
  });

  it('text that is only spaces or quotes never matches loosely', () => {
    expect(bodyContains('abc', '  ')).toBe(false);
    expect(bodyContains('abc', '""')).toBe(false);
  });
});
