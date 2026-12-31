import json
import tempfile
import unittest
from pathlib import Path
import gemini_judge as g
import pilot

ITEM = dict(id='G-01', trial=1, evidence=dict(passed=1, total=1, critical=0, qa=True, age=1), fields=pilot.FIELDS, candidate='{"decision":"SHIP"}', instruction=pilot.JUDGE)
def reply(text='{"correct":true,"supported":false,"reason":"r"}', **kw):
    return 200, dict(dict(candidates=[dict(content=dict(parts=[dict(text='hidden', thought=True), dict(text=text)]), finishReason='STOP')], modelVersion='gemini-4-neon',
                          usageMetadata=dict(promptTokenCount=9, candidatesTokenCount=2, thoughtsTokenCount=5)), **kw)

class TestGemini(unittest.TestCase):
    def setUp(self):
        self.out = Path(tempfile.mkdtemp()) / 'gemini'; (self.out / 'calls').mkdir(parents=True)
        run = self.out.parent / 'real-a'; run.mkdir()
        (run / 'source.json').write_text((pilot.ROOT / 'research/real/snapshots-2026-12-30-v2.json').read_text())
        self.sent = []
    def go(self, *replies):
        replies = iter(replies)
        def send(data, secret):
            self.sent.append((data, secret)); return next(replies)
        return g.judge('real-a', ITEM, self.out, 'SECRET', send, 0)
    def test_same_item_no_tools_and_key_never_stored(self):
        r = self.go(reply())
        data = self.sent[0][0]
        self.assertEqual(json.loads(data['contents'][0]['parts'][0]['text']), ITEM)
        self.assertEqual(data['generationConfig'], dict(thinkingConfig=dict(thinkingLevel='high')))
        self.assertNotIn('tools', data)
        self.assertEqual((r['raw'], r['usage']['outputTokens']), ('{"correct":true,"supported":false,"reason":"r"}', 7))
        self.assertNotIn('SECRET', ''.join(p.read_text() for p in (self.out / 'calls').iterdir()))
        self.assertIs(g.verdicts([r])[0]['supported'], False)
        self.go(); self.assertEqual(len(self.sent), 1)       # an answer is never asked for twice
    def test_only_missing_answers_are_retried(self):
        self.assertEqual(len(self.go((503, dict(error='busy')), reply('not json'))['tries']), 2)
        self.assertEqual(g.verdicts([self.go()])[0]['status'], 'malformed')
    def test_bad_key_stops_at_once_and_is_not_saved(self):
        self.assertEqual(len(self.go((403, dict(error='denied')))['tries']), 1)
        self.assertEqual(list((self.out / 'calls').iterdir()), [])
    def test_other_model_or_cut_off_answer_is_not_used(self):
        self.assertEqual(g.read_reply(*reply(modelVersion='gemini-helium'), 1)['outcome'], 'contaminated')
        code, data = reply(); data['candidates'][0]['finishReason'] = 'MAX_TOKENS'
        self.assertEqual(g.read_reply(code, data, 1)['outcome'], 'unclear')

if __name__ == '__main__':
    unittest.main()
