import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approvalBackgroundUrl, approvalSigners, DEFAULT_APPROVAL_BACKGROUND, signaturesHtml,
} from '../src/app/pages/approvals/approval-print-assets.ts';

const assetUrl = (path: string) => `https://studio.local${path}`;

test('prints every chosen signature in order, with an empty space where no image was uploaded', () => {
  const type = {
    signers: [
      { id: 3, title: 'מחנכת הכיתה', image_url: '/api/approval-signers/3/image?v=a' },
      { id: 1, title: 'המנהלת <b>', image_url: null },
    ],
  };
  const html = signaturesHtml(type, assetUrl);
  assert.ok(html.indexOf('מחנכת הכיתה') < html.indexOf('המנהלת'));
  assert.match(html, /src="https:\/\/studio\.local\/api\/approval-signers\/3\/image\?v=a"/);
  assert.match(html, /ap-sig-space/);
  assert.match(html, /המנהלת &lt;b&gt;/);
  assert.equal(approvalSigners(type).length, 2);
});

test('an approval type without signatures prints none, and without a background uses the default blank', () => {
  assert.equal(signaturesHtml({ signers: [] }, assetUrl), '');
  assert.equal(signaturesHtml(null, assetUrl), '');
  assert.deepEqual(approvalSigners(undefined), []);
  assert.equal(approvalBackgroundUrl({ background_url: null }), DEFAULT_APPROVAL_BACKGROUND);
  assert.equal(approvalBackgroundUrl({ background_url: '/api/approval-types/4/background?v=b' }), '/api/approval-types/4/background?v=b');
});
