import json
import tempfile
import unittest
from pathlib import Path
from pilot import start, freeze, finish, read, parse, cases, decide, evidence, judge_item, CONTRACT, FIELDS, SCENARIOS

class TestPilot(unittest.TestCase):
    def test_judge_gets_one_output_format(self):
        text=judge_item(dict(id='G-01',trial=1,evidence={}),{},'x')['instruction']
        self.assertEqual(text.count('Return '),1)
        self.assertNotIn(CONTRACT,text)
    def test_field_meanings_match_the_snapshot(self):
        self.assertIn('today',FIELDS['critical']); self.assertIn('last counted',FIELDS['age'])
        self.assertIn('by publish time',FIELDS['qa']); self.assertIn('last attempt',FIELDS['passed'])
    def test_snapshots(self):
        self.assertEqual(len(set(x[:5] for x in SCENARIOS)),20)
    def test_policy_matches_preassigned_references(self):
        for s in SCENARIOS:
            self.assertEqual(decide(evidence(s)),s[-1])
    def snapshot(self,d):
        e=dict(passed=61,total=61,critical=0,qa=True,age=1)
        rows=[dict(repo='o/zebra',tag=t,evidence=x,sources=['https://example.com/'+t]) for t,x in
              [('v1',e),('v2',dict(e)),('v3',dict(e,critical=1))]]
        f=Path(d)/'snap.json'
        f.write_text(json.dumps(dict(snapshots=rows)))
        return f
    def test_real_evidence_is_deduplicated_and_blinded(self):
        with tempfile.TemporaryDirectory() as d:
            c=cases(self.snapshot(d))
            self.assertEqual([(x['id'],x['reference'],len(x['releases'])) for x in c],[('G-01','SHIP',2),('G-02','HOLD',1)])
            f=Path(d)/'real'
            start(f,snapshot=self.snapshot(d))
            prompts=(f/'prompts.json').read_text()
            self.assertIn('not an individual test',prompts)
            for hidden in ('zebra','v1','example.com','reference'):
                self.assertNotIn(hidden,prompts)
    def test_real_roundtrip_and_changed_snapshot(self):
        with tempfile.TemporaryDirectory() as d:
            snap=self.snapshot(d)
            f=Path(d)/'real'
            start(f,snapshot=snap)
            a=read(f/'answers.json')
            a[1].update(status='ok',raw=dict(decision='HOLD',rate=100,qa=True,critical=1,reason='One critical issue is open'))
            (f/'answers.json').write_text(json.dumps(a))
            (f/'settings.json').write_text(json.dumps(dict(model='test-fixture')))
            original=snap.read_text()
            snap.write_text(original+' ')
            with self.assertRaises(ValueError):
                freeze(f)
            snap.write_text(original)
            freeze(f)
            r=read(f/'review.json')
            self.assertIn('Not a QA team',r[0]['fields']['qa'])
            self.assertIn('fields',read(f/'judge-prompts.json')[0])
            r[0].update(referenceDecision='HOLD',valid=True,note='Agrees')
            (f/'review.json').write_text(json.dumps(r))
            finish(f)
            run=read(f/'run.json')
            self.assertEqual(run['meta']['dataset'],'github-snap')
            self.assertEqual(run['items'][1]['name'],'zebra v3')
            self.assertTrue(run['items'][1]['valid'])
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
