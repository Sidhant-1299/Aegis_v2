import unittest
from capture import checks_at, open_at, verdict_at, when

T=when('2026-12-10T12:00:00Z')
BEFORE,LATER,AFTER='2026-12-10T10:00:00Z','2026-12-10T11:00:00Z','2026-12-10T13:00:00Z'
def run(name,done,result,suite=1):
    return dict(name=name,completed_at=done,conclusion=result,check_suite=dict(id=suite))
def review(user,at,state):
    return dict(user=dict(id=user),submitted_at=at,state=state)

class TestCapture(unittest.TestCase):
    def test_rerun_after_publication_keeps_the_earlier_attempt(self):
        kept,late=checks_at([run('a',BEFORE,'failure'),run('a',AFTER,'success'),run('b',AFTER,'success')],T)
        self.assertEqual([(r['name'],r['conclusion']) for r in kept],[('a','failure')])
        self.assertEqual(late,1)
    def test_latest_attempt_before_publication_wins_per_suite(self):
        kept,_=checks_at([run('a',LATER,'success'),run('a',BEFORE,'failure'),run('a',BEFORE,'failure',2)],T)
        self.assertEqual(sorted(r['conclusion'] for r in kept),['failure','success'])
    def test_reviews_after_publication_are_ignored(self):
        self.assertIsNone(verdict_at([review(1,AFTER,'APPROVED')],T))
        self.assertTrue(verdict_at([review(1,BEFORE,'CHANGES_REQUESTED'),review(1,LATER,'APPROVED'),review(1,AFTER,'CHANGES_REQUESTED')],T))
        self.assertFalse(verdict_at([review(1,BEFORE,'APPROVED'),review(2,BEFORE,'CHANGES_REQUESTED')],T))
    def test_issue_state_follows_close_and_reopen_events(self):
        e=lambda at,kind:dict(created_at=at,event=kind)
        self.assertTrue(open_at([],T))
        self.assertFalse(open_at([e(BEFORE,'closed'),e(AFTER,'reopened')],T))
        self.assertTrue(open_at([e(BEFORE,'closed'),e(LATER,'reopened'),e(AFTER,'closed')],T))
        self.assertTrue(open_at([e(BEFORE,'labeled'),e(AFTER,'closed')],T))

if __name__=='__main__':
    unittest.main()
