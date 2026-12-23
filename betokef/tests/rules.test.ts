import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assess, checkInsurance, checkTax, namesMatch, type Context, type DocRow, type Extraction, type Spec } from '../src/domain/rules.ts';
import { disagreements, unsupportedValues } from '../src/services/pdf.ts';
import { dueReminder } from '../src/services/suppliers.ts';
import { parseStatement } from '../src/services/billing.ts';
import { addMonths, isIsraeliId } from '../src/util.ts';
import { price } from '../src/domain/plans.ts';
import { pool } from '../src/db.ts';

const ctx: Context = { today: '2026-12-01', holderNames: ['אופק ניהול נכסים בע"מ'], holderTaxId: null, supplierName: 'אלון חשמל בע"מ', supplierTaxId: '514000001' };
const spec: Spec = { policies: [{ type: 'third_party', minLimit: 4_000_000, codes: ['302', '309'] }], requireTax: false, requireHolder: true, throughEngagement: false, minNoticeDays: 30, otherDocs: [] };
const pol = { type: 'third_party' as const, policyNumber: '77', insurer: null, start: '2026-06-01', end: '2027-05-31', limit: 4_000_000, currency: 'ILS' as const, codes: ['302', '309'], notes: null };
const good: Extraction = { documentKind: 'insurance_certificate', issueDate: null, requesterName: 'אופק ניהול נכסים', requesterTaxId: null, insuredName: 'אלון חשמל', insuredTaxId: '514000001', policies: [pol], cancellationNoticeDays: 30, signed: true, validUntil: null, withholdingRate: null, booksKept: null };
const codes = (x: Extraction, s = spec, c = ctx) => checkInsurance(x, s, c).findings.map((f) => f.code);
const doc = (x: Extraction, over: Partial<DocRow> = {}): DocRow => ({ id: '1', kind: 'insurance', label: null, status: 'checked', extraction: x, findings: [], valid_until: null, ...over });

test('a certificate that meets the requirement passes', () => { const r = checkInsurance(good, spec, ctx); assert.equal(r.verdict, 'pass'); assert.equal(r.validUntil, '2027-05-31'); });
test('each gap is reported', () => {
  assert.deepEqual(codes({ ...good, policies: [{ ...pol, limit: 3_999_999 }] }), ['limit_third_party']);
  assert.deepEqual(codes({ ...good, policies: [{ ...pol, codes: ['302'] }] }), ['codes_third_party']);
  assert.deepEqual(codes({ ...good, policies: [] }), ['missing_third_party']);
  assert.deepEqual(codes({ ...good, policies: [{ ...pol, end: '2026-11-30' }] }), ['expired_third_party']);
  assert.deepEqual(codes({ ...good, policies: [{ ...pol, end: '2026-12-01' }] }), ['expiring_third_party'], 'last day is still valid');
  assert.deepEqual(codes({ ...good, policies: [{ ...pol, start: '2027-01-01' }] }), ['future_third_party']);
  assert.deepEqual(codes({ ...good, policies: [{ ...pol, limit: null }] }), ['limit_unknown_third_party']);
  assert.deepEqual(codes({ ...good, policies: [{ ...pol, currency: 'USD' }] }), ['currency_third_party']);
  assert.deepEqual(codes({ ...good, requesterName: 'חברה אחרת' }), ['holder']);
  assert.deepEqual(codes({ ...good, insuredTaxId: '999999999' }), ['insured_id']);
  assert.deepEqual(codes({ ...good, signed: false }), ['unsigned']);
  assert.deepEqual(codes({ ...good, documentKind: 'consent_to_insure' }), ['consent_only']);
  assert.deepEqual(codes({ ...good, cancellationNoticeDays: 7 }), ['notice']);
});
test('early renewal extends the period only when it also meets the requirement', () => {
  const next = { ...pol, start: '2027-06-01', end: '2028-05-31' };
  assert.equal(checkInsurance({ ...good, policies: [pol, next] }, spec, ctx).validUntil, '2028-05-31');
  assert.equal(checkInsurance({ ...good, policies: [pol, { ...next, limit: 1 }] }, spec, ctx).validUntil, '2027-05-31');
  assert.equal(checkInsurance({ ...good, policies: [pol, { ...next, start: '2027-06-10' }] }, spec, ctx).validUntil, '2027-05-31', 'a gap is not covered');
});
test('separate certificates may satisfy the requirement together, but not one issued to someone else', () => {
  const s = { ...spec, policies: [...spec.policies, { type: 'employers' as const, minLimit: 0, codes: [] }] }, emp = { ...good, policies: [{ ...pol, type: 'employers' as const }] };
  assert.equal(assess(s, ctx, [doc(emp), doc(good)]).status, 'ok');
  assert.equal(assess(s, ctx, [doc({ ...emp, requesterName: 'אחר' }), doc(good)]).status, 'issues');
});
test('supplier status', () => {
  assert.equal(assess(spec, ctx, []).status, 'missing'); assert.equal(assess(null, ctx, []).status, 'none');
  assert.equal(assess(spec, ctx, [doc(good, { status: 'needs_review', extraction: null })]).status, 'review');
  assert.equal(assess(spec, ctx, [doc({ ...good, policies: [{ ...pol, end: '2026-01-01' }] })]).status, 'expired');
  assert.equal(assess(spec, ctx, [doc({ ...good, policies: [{ ...pol, end: '2026-12-20' }] })]).status, 'expiring');
});
test('tax certificate', () => {
  const t: Extraction = { ...good, documentKind: 'tax_certificate', policies: [], validUntil: '2027-03-31', booksKept: true };
  assert.equal(checkTax(t, ctx).verdict, 'pass'); assert.equal(checkTax({ ...t, validUntil: '2026-03-31' }, ctx).findings[0]!.code, 'tax_expired'); assert.equal(checkTax({ ...t, booksKept: false }, ctx).verdict, 'fail'); assert.equal(checkTax({ ...t, validUntil: null }, ctx).verdict, 'fail');
});
test('company names', () => { assert.ok(namesMatch('אופק ניהול נכסים בע"מ', 'אופק ניהול נכסים')); assert.ok(!namesMatch('אופק ניהול', 'אופל ניהול')); assert.ok(!namesMatch('בע"מ', 'כלשהי בע"מ')); });
test('values missing from the PDF text are caught', () => {
  const text = 'צד ג 77 01/06/2026 31/05/2027 4,000,000 ₪ 302 309';
  assert.deepEqual(unsupportedValues(good, text), []);
  assert.deepEqual(unsupportedValues({ ...good, policies: [{ ...pol, codes: ['302', '318'] }] }, text), ['318']);
  assert.deepEqual(unsupportedValues({ ...good, policies: [{ ...pol, end: '2027-06-30' }] }, text), ['2027-06-30']);
  assert.deepEqual(unsupportedValues({ ...good, policies: [{ ...pol, limit: 5_000_000 }] }, text), ['5000000']);
  assert.deepEqual(unsupportedValues({ ...good, policies: [{ ...pol, limit: 400_000 }] }, text), ['400000'], 'a truncated number is not evidence');
});
test('scan readings must agree', () => { assert.deepEqual(disagreements(good, structuredClone(good)), []); assert.equal(disagreements(good, { ...good, policies: [{ ...pol, limit: 1 }] }).length, 1); });
test('reminder schedule', () => {
  const s = { id: 'a', status: 'expiring', next_expiry: '2027-01-01', requested_on: null };
  assert.equal(dueReminder(s, '2026-12-02')?.key, 'exp:a:2027-01-01:30'); assert.equal(dueReminder(s, '2026-12-17')?.key, 'exp:a:2027-01-01:30'); assert.equal(dueReminder(s, '2026-12-18')?.key, 'exp:a:2027-01-01:14'); assert.equal(dueReminder(s, '2026-12-31')?.key, 'exp:a:2027-01-01:1');
  const m = { id: 'a', status: 'missing', next_expiry: null, requested_on: '2026-12-01' }; assert.equal(dueReminder(m, '2026-12-03'), null); assert.equal(dueReminder(m, '2026-12-04')?.key, 'miss:a:2026-12-01:3'); assert.equal(dueReminder({ ...m, requested_on: null }, '2026-12-04'), null, 'never remind before a first request');
});
test('bank statement formats', () => {
  assert.deepEqual(parseStatement('כותרת\nתאריך,תיאור,חובה,זכות\n01/12/2026,"העברה, BT1001",,"1,050.20"\n02/12/26,עמלה,5,\n'), [{ date: '2026-12-01', amount: 105020, description: 'העברה, BT1001' }]);
  assert.throws(() => parseStatement('a,b\n1,2'));
});
test('dates, ids and prices', () => { assert.equal(addMonths('2027-01-31', 1), '2027-02-28'); assert.ok(isIsraeliId('000000018')); assert.ok(!isIsraeliId('123456789')); const p = price('business', 'monthly'); assert.equal(p.net + p.vat, p.total); assert.equal(price('business', 'annual').net, p.net * 10); });
test.after(() => pool.end());
