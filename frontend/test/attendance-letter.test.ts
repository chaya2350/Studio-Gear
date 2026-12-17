import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceLetterHtml, attendanceLetterParagraphs } from '../src/app/utils/attendance-letter.ts';

const base = {
  category: 'kodesh' as const,
  studentName: 'רחל <כהן>',
  className: 'א2',
  attendancePct: 72,
  requiredPct: 85,
  issuedDate: '2027-01-20',
  seminaryName: 'הסמינר',
};

test('each letter type has its own wording with the attendance numbers', () => {
  const warning = attendanceLetterParagraphs({ ...base, letterType: 'warning' }).join(' ');
  const reprimand = attendanceLetterParagraphs({ ...base, letterType: 'reprimand' }).join(' ');
  const final = attendanceLetterParagraphs({ ...base, letterType: 'final' }).join(' ');
  assert.match(warning, /72%.*85%/);
  assert.match(reprimand, /למרות הפניות הקודמות/);
  assert.match(final, /התראה אחרונה/);
});

test('letter html escapes the student name and shows title and date', () => {
  const html = attendanceLetterHtml({ ...base, letterType: 'warning', note: 'נא <b>להגיע</b>' });
  assert.ok(html.includes('רחל &lt;כהן&gt;'));
  assert.ok(html.includes('נא &lt;b&gt;להגיע&lt;/b&gt;'));
  assert.ok(html.includes('הנדון: מכתב התרעה — נוכחות בשיעורי הקודש'));
  assert.ok(html.includes('20/01/2027'));
});

test('letter without numbers still reads well', () => {
  const [first] = attendanceLetterParagraphs({ ...base, letterType: 'warning', category: 'overall', attendancePct: null, requiredPct: null });
  assert.equal(first, 'ממעקב הנוכחות עולה כי נעדרת מהשיעורים יותר מהמותר.');
});

test('a letter about one lesson names the lesson', () => {
  const data = { ...base, letterType: 'warning' as const, category: 'subject' as const, subject: 'חומש', attendancePct: 50 };
  assert.ok(attendanceLetterHtml(data).includes('הנדון: מכתב התרעה — נוכחות בשיעור חומש'));
  assert.match(attendanceLetterParagraphs(data)[0], /נעדרת משיעור חומש.*50%/);
});
