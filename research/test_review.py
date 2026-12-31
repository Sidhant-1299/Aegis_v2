import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
import review

E = dict(passed=66, total=67, critical=0, qa=True, age=2)

class TestReview(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())
        self.rows = [dict(item=f'R-0{i}', evidence=E, fields={}, candidate=c, referenceDecision=None, valid=None, note='')
                     for i, c in enumerate(('{"decision":"HOLD","rate":98.5,"reason":"MARK-ONE"}', 'not json', '[1]'), 1)]
        (self.d / 'review-sheet.json').write_text(json.dumps(self.rows))
    def go(self, said, **kw):
        said, self.out, self.before = iter(said), io.StringIO(), []
        def ask(question):
            self.before.append((question, self.out.getvalue()))
            try: return next(said)
            except StopIteration: raise EOFError
        with contextlib.redirect_stdout(self.out): review.review(self.d, ask=ask, **kw)
        return json.loads(next(self.d.glob('*-sheet.json')).read_text())
    def test_decision_comes_before_the_answer_is_shown(self):
        self.go(['h', 'y'])
        self.assertNotIn('MARK-ONE', self.before[0][1])
        self.assertIn('MARK-ONE', self.before[1][1])
    def test_saves_stops_and_continues(self):
        rows = self.go(['x', 'h', 'y', 'q'])
        self.assertEqual([(r['referenceDecision'], r['valid']) for r in rows], [('HOLD', True), (None, None), (None, None)])
        rows = self.go(['h', 'n', '', 'not JSON', 'h', 'u', 'cannot tell'])
        self.assertEqual([(r['valid'], r['note']) for r in rows], [(True, 'No problem found.'), (False, 'not JSON'), (None, 'cannot tell')])
        self.assertEqual([{k: r[k] for k in ('evidence', 'candidate')} for r in rows], [{k: r[k] for k in ('evidence', 'candidate')} for r in self.rows])
        self.go([]); self.assertEqual(self.before, [])
        self.assertEqual(self.go(['r', 'y', 'y'], redo='R-02')[1]['referenceDecision'], 'REVIEW')
    def test_decision_is_fixed_once_the_answer_was_shown(self):
        self.assertEqual(self.go(['s', 'q'])[0]['referenceDecision'], 'SHIP')
        self.assertIsNone(self.go([])[0]['valid'])
        row = self.go(['n', 'It says HOLD', 'q'])[0]
        self.assertEqual((row['referenceDecision'], row['valid'], row['note']), ('SHIP', False, 'It says HOLD'))
        self.assertIn('already saved: SHIP', self.out.getvalue())
    def test_redo_keeps_the_old_label_until_finished_and_records_a_changed_decision(self):
        first = self.go(['s', 'n', 'It says HOLD', 'q'])
        self.assertEqual(self.go(['h', 'q'], redo='R-01'), first)
        row = self.go(['h', 'y'], redo='R-01')[0]
        self.assertEqual((row['referenceDecision'], row['valid'], row['firstDecision']), ('HOLD', True, 'SHIP'))
    def test_q_stops_at_the_note_too(self):
        self.assertEqual([self.go(['h', 'n', 'q'])[0][k] for k in ('valid', 'note')], [None, ''])
        self.assertEqual(self.go(['n', 'n', 'Wrong rate'])[0]['note'], 'Wrong rate')
    def test_contradictory_yes_needs_confirming(self):
        self.assertEqual(self.go(['s', 'y', 'n', 'n', 'It says HOLD'])[0]['valid'], False)
        self.assertEqual(self.go(['h', 'y', 'y'])[1]['valid'], True)
    def test_differences_from_the_rules_are_listed_by_sheet_name(self):
        self.go(['h', 'y', 's', 'n', 'not JSON', 'h', 'n', 'not JSON'])
        self.assertRegex(self.out.getvalue(), r'differs from the written\s+rules on R-02\.')
    def test_second_window_and_bad_folders_are_refused(self):
        def ask(question):
            with self.assertRaisesRegex(ValueError, 'another window'): review.review(self.d, ask=ask)
            raise EOFError
        with contextlib.redirect_stdout(io.StringIO()): review.review(self.d, ask=ask)
        for redo in ('R-2', ''):
            with self.assertRaisesRegex(ValueError, 'No item'): self.go([], redo=redo)
        with self.assertRaisesRegex(ValueError, 'exactly one sheet'): review.review(self.d / 'none')
    def test_control_codes_are_shown_not_obeyed(self):
        self.rows[0]['candidate'] = json.dumps(dict(decision='HOLD', reason='a\x1b[8mhidden\x1b[0m\nb'))
        (self.d / 'review-sheet.json').write_text(json.dumps(self.rows))
        self.go(['h'])
        self.assertNotIn('\x1b', self.out.getvalue())
        self.assertIn('\\x1b[8mhidden', self.out.getvalue())
    def test_quick_mode_leaves_only_the_reason_to_the_person(self):
        good = dict(decision='HOLD', rate=98.5, critical=0, qa=True, reason='Fine')
        self.rows = [dict(self.rows[0], item=f'R-0{i}', candidate=json.dumps(c)) for i, c in enumerate(
            (good, good, dict(good, rate=98.51), dict(good, qa=1), dict(good, critical=False), dict(good, decision='SHIP')), 1)]
        self.rows[0].update(referenceDecision='SHIP', note='idk')
        (self.d / 'review-sheet.json').write_text(json.dumps(self.rows))
        rows = self.go(['y', 'n', 'Invented cause', 'y', 'y', 'y', 'y'], fast=True)
        self.assertEqual([r['valid'] for r in rows], [True, False, False, False, False, False])
        self.assertEqual((rows[0]['firstDecision'], rows[0]['referenceDecision']), ('SHIP', 'HOLD'))
        self.assertEqual(rows[1]['note'], 'Invented cause')
        self.assertEqual([r['note'].split(' should')[0] for r in rows[2:]], ['Code check: rate', 'Code check: qa', 'Code check: critical', 'Code check: decision'])
        self.assertTrue(all(r['checkedByCode'] for r in rows))
        self.assertNotIn('Your decision differs', self.out.getvalue())
        self.go([], fast=True); self.assertEqual(self.before, [])
    def test_stress_sentences(self):
        (self.d / 'review-sheet.json').unlink()
        (self.d / 'check-sheet.json').write_text(json.dumps([dict(id='G-200', evidence=E, fields={}, rules='', sentence='S.', supported=None, note='')]))
        self.assertEqual(self.go(['u', 'n'])[0]['supported'], False)

if __name__ == '__main__':
    unittest.main()
