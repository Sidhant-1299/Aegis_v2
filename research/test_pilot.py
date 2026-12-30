import json
import tempfile
import unittest
from pathlib import Path
from pilot import start, freeze, finish, read, parse, SCENARIOS

class TestPilot(unittest.TestCase):
    def test_snapshots(self):
        self.assertEqual(len(set(x[:5] for x in SCENARIOS)),20)
    def test_uncertainty(self):
        self.assertEqual(parse(dict(status='ok',raw=dict(correct=True,supported=None,reason='Unclear')),True)['status'],'uncertain')
        self.assertEqual(parse(dict(status='ok',raw='{'))['status'],'malformed')
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/'fixture'
            start(f,20,2)
            with self.assertRaises(FileExistsError):
                start(f)
            a=read(f/'answers.json')
            self.assertEqual(len(a),40)
            a[0].update(status='ok',raw=dict(decision='HOLD',rate=99.8,qa=True,critical=1,reason='Critical defect'),usage=dict(latencyMs=12))
            a[1].update(status='timeout')
            a[2].update(status='ok',raw='{')
            (f/'answers.json').write_text(json.dumps(a))
            (f/'settings.json').write_text(json.dumps(dict(model='test-fixture',judgeModel='test-fixture')))
            freeze(f)
            for name in ['prompts','judge-prompts','review']:
                for x in read(f/(name+'.json')):
                    self.assertNotIn('expected',x)
                    self.assertNotIn('accepted',x)
                    self.assertIsNone(x.get('valid'))
            reviews=read(f/'review.json')
            for r in reviews:
                if r['id']=='P-01':
                    r.update(referenceDecision='HOLD',valid=True,note='All fields agree')
            (f/'review.json').write_text(json.dumps(reviews))
            j=read(f/'judgments.json')
            j[0].update(status='ok',raw=dict(correct=True,supported=True,reason='Critical count is one'))
            (f/'judgments.json').write_text(json.dumps(j))
            finish(f)
            report=read(f/'report.json')
            self.assertEqual(report['unreviewed'],39)
            self.assertTrue(report['rows'][0]['hybrid'])
            self.assertEqual(report['responses']['timeout'],1)
            self.assertEqual(report['responses']['malformed'],1)
            self.assertEqual(report['analyst']['latencyMs']['mean'],12)
            self.assertIsNone(report['summary'][0]['faRate'])
            with self.assertRaises(FileExistsError):
                finish(f)
