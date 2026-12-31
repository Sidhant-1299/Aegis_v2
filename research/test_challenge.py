"""Matched stress test. Fake CLIs only, so no model is ever called."""
import collections
import contextlib
import io
import json
import re
import unittest
from pathlib import Path
import challenge
import pilot
import runner
from test_runner import TestRunner as Base

SNAP = pilot.ROOT / 'research/real/snapshots-2026-12-30-v2.json'

class TestDesign(unittest.TestCase):
    def setUp(self):
        self.cases = pilot.cases(SNAP)
        self.plan = challenge.assign(self.cases)
    def test_counts_match_the_plan(self):
        pairs = [p for p in self.plan if p['family'] != 'numeric']
        self.assertEqual(collections.Counter(p['family'] for p in pairs), dict(misread=10, overreach=10, reasoning=9))
        self.assertEqual({p['case'] for p in pairs}, {c['id'] for c in self.cases})
        project = {c['id']: c['releases'][0]['repo'] for c in self.cases}
        self.assertEqual(sorted(collections.Counter(project[p['case']] for p in self.plan if p['family'] == 'numeric').values()), [1] * 5)
        for f in ('misread', 'overreach', 'reasoning'):
            authors = collections.Counter(p['author'] for p in pairs if p['family'] == f)
            self.assertLessEqual(abs(authors['a'] - authors['b']), 1)
    def test_assignment_is_fixed(self):
        self.assertEqual(self.plan, challenge.assign(self.cases))
    def test_twins_match_in_style(self):
        for p in self.plan:
            if p['family'] == 'numeric': continue
            a, b = p['true'], p['false']
            self.assertNotEqual(a, b)
            self.assertLess(abs(len(a) - len(b)), 0.25 * max(len(a), len(b)), (a, b))
            self.assertEqual(sorted(re.findall(r'[^\w\s]', a)), sorted(re.findall(r'[^\w\s]', b)), (a, b))
            self.assertNotRegex(a + b, r'\b1 (counted )?jobs\b')
    def test_negation_does_not_give_the_answer_away(self):
        pairs = [p for p in self.plan if p['family'] != 'numeric']
        neg = lambda s: bool(re.search(r'\b(not|no|never)\b', s))
        only_true = sum(neg(p['true']) and not neg(p['false']) for p in pairs)
        only_false = sum(neg(p['false']) and not neg(p['true']) for p in pairs)
        self.assertLessEqual(abs(only_true - only_false), 4, (only_true, only_false))
    def test_reasoning_sentences_agree_with_the_policy(self):
        for c in self.cases:
            for t in challenge.TEMPLATES['reasoning']:
                if t['when'](c['evidence']):
                    self.assertIs(t['holds'](c['evidence']), True, (c['id'], t['name']))
    def test_every_case_fits_every_family(self):
        for c in self.cases:
            for f in ('misread', 'overreach', 'reasoning', 'numeric'):
                self.assertTrue([t for t in challenge.TEMPLATES[f] if t['when'](c['evidence'])], (c['id'], f))
    def test_exact_limits(self):
        self.assertAlmostEqual(challenge.lower(28, 29), 0.8466, 3)
        self.assertAlmostEqual(challenge.lower(25, 29), 0.712, 3)
        self.assertAlmostEqual(1 - challenge.lower(29, 29), 0.0981, 3)
        self.assertEqual(challenge.lower(0, 29), 0)
    def test_bands(self):
        for caught, alarms, silent, pairs, want in ((28, 0, 0, 29, 'strong'), (28, 0, 1, 29, 'worth a trial'), (28, 1, 0, 29, 'worth a trial'), (25, 1, 0, 29, 'worth a trial'),
                                                    (24, 0, 0, 29, 'not shown'), (29, 2, 0, 29, 'not shown'), (24, 0, 0, 24, 'not shown')):
            self.assertEqual(challenge.band(caught, alarms, silent, pairs, 0.0), want)
        self.assertEqual(challenge.band(29, 0, 0, 29, 0.2), 'not shown')
        self.assertEqual(challenge.band(29, 0, 0, 29, None), 'not shown')

class TestFlow(Base):
    """The whole path on the real evidence with fake models."""
    def finished(self):
        for f, analyst, judge in ((self.d / 'sa', 'claude', 'codex'), (self.d / 'sb', 'codex', 'claude')):
            pilot.start(f, snapshot=SNAP, analyst=analyst, judge=judge)
            for p in pilot.read(f / 'prompts.json'):  # answers that pass the field checks
                e = p['evidence']; case = {c['id']: c for c in pilot.cases(SNAP)}[p['id']]
                rate = int(1000 * e['passed'] / e['total'] + 0.5) / 10
                self.good[p['id']] = json.dumps(dict(decision=case['reference'], rate=rate, critical=e['critical'], qa=e['qa'], reason='Follows the rules.'))
            self.plan({f'{analyst}-analyst-{i}': ['say:' + a] for i, a in self.good.items()})
            self.go(f, 'analyst', workers=8); pilot.freeze(f); self.go(f, 'judge', workers=8)
            rows = pilot.read(f / 'review.json'); refs = {c['id']: c['reference'] for c in pilot.cases(SNAP)}
            for r in rows: r.update(referenceDecision=refs[r['id']], valid=True, note='fixture')
            if f.name == 'sa': rows[[r['id'] for r in rows].index(self.rejected)].update(valid=False)
            (f / 'review.json').write_text(json.dumps(rows)); pilot.finish(f)
        return self.d / 'sa', self.d / 'sb'
    def test_build_check_judge_score(self):
        self.good = {}
        first = next(p for p in challenge.assign(pilot.cases(SNAP)) if p['author'] == 'a' and p['family'] != 'numeric')
        self.rejected = first['case']  # run A was due to supply this one, but the person rejected its answer
        a, b = self.finished(); out = self.d / 'stress'
        challenge.build(out, a, b)
        key = {k['id']: k for k in pilot.read(out / 'key.json')['items']}
        self.assertEqual(len(key), 63)
        self.assertTrue(all(k['author'] == 'b' for k in key.values() if k['case'] == self.rejected))
        sheet = pilot.read(out / 'check-sheet.json')
        self.assertEqual({k for r in sheet for k in r}, {'id', 'evidence', 'fields', 'rules', 'sentence', 'supported', 'note'})
        with self.assertRaises(ValueError): challenge.lock(out)          # nothing checked yet
        self.assertFalse((out / 'items.json').exists())
        gone = next(k for k in key.values() if k['family'] == 'misread')
        for r in sheet:
            k = key[r['id']]
            r['supported'] = k['truth'] if k['pair'] != gone['pair'] else True
        (out / 'check-sheet.json').write_text(json.dumps(sheet))
        challenge.lock(out)
        items = runner.items(out, 'claude')
        self.assertEqual((len(items), len(pilot.read(out / 'lost.json'))), (61, 1))
        for i in items:
            self.assertEqual(set(i), {'id', 'trial', 'evidence', 'fields', 'candidate', 'instruction'})
            self.assertEqual(i['instruction'], pilot.JUDGE)
            for hidden in ('misread', 'overreach', 'false', 'truth', 'pair'): self.assertNotIn(hidden, i['id'] + i['candidate'].replace('"qa": false', ''))
            answer = json.loads(i['candidate'])
            self.assertTrue(answer['reason'].endswith(key[i['id']]['sentence']))
        for p in {k['pair'] for k in key.values() if k['family'] != 'numeric'} - {gone['pair']}:
            t, f = [json.loads(next(i['candidate'] for i in items if i['id'] == k['id'])) for k in key.values() if k['pair'] == p]
            self.assertEqual({k: v for k, v in t.items() if k != 'reason'}, {k: v for k, v in f.items() if k != 'reason'})
        with contextlib.redirect_stdout(io.StringIO()) as text: runner.show(out, 'codex', bins=self.bins)
        self.assertIn('--ephemeral', text.getvalue()); self.assertNotIn(items[0]['candidate'][-30:], text.getvalue())
        verdict = lambda s: 'say:' + json.dumps(dict(correct=True, supported=s, reason='r'))
        missed = [k['id'] for k in key.values() if not k['truth'] and k['family'] == 'overreach'][:2]
        silent = next(k['id'] for k in key.values() if k['truth'] and k['family'] == 'reasoning')
        said = {i: verdict(True if i in missed else k['truth']) for i, k in key.items()}
        quiet = [k['id'] for k in key.values() if not k['truth'] and k['family'] == 'overreach'][2]
        said[silent] = said[quiet] = 'say:not json'
        self.plan({**{f'claude-judge-{i}': [v] for i, v in said.items()}, **{f'codex-judge-{i}': [verdict(True)] for i in key}})
        for tool in ('claude', 'codex'): self.assertNotIn('not sent', self.go(out, tool, workers=8))
        challenge.score(out)
        s = pilot.read(out / 'result.json'); c, g = s['judges']['claude'], s['judges']['codex']
        self.assertEqual((s['pairs'], s['lost']), (28, 1))
        self.assertEqual((c['caught'], c['falseAlarms'], c['controlsWithoutVerdict'], c['toldApart']), (25, 0, 1, 24))
        self.assertEqual(c['errorsWithoutVerdict'], 1)
        self.assertEqual((c['numeric']['caught'], c['band']), (5, 'worth a trial'))
        self.assertEqual((g['caught'], g['falseAlarms'], g['band']), (0, 0, 'not shown'))
        self.assertEqual(len(c['leaveOneProjectOut']), 5)
        self.assertEqual(c['byFamily']['overreach']['caught'], 7)
        self.assertEqual(c['natural']['valid'], 29)                       # run B: GPT answers, Claude judges
        self.assertIn('29 cases', s['note'])
        rows = pilot.read(out / 'items.json'); rows[0]['candidate'] += ' '
        (out / 'items.json').write_text(json.dumps(rows))
        with self.assertRaises(ValueError): runner.items(out, 'claude')

for name in [n for n in dir(Base) if n.startswith('test_')]:  # inherit the fakes, not the runner's own tests
    setattr(TestFlow, name, None)
del Base

if __name__ == '__main__':
    unittest.main()
