"""Runner tests. Fake CLIs stand in for claude and codex, so no model is ever called."""
import contextlib
import io
import json
import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock
import pilot
import runner

FAKE = '''#!%s
import json,os,sys,time
from pathlib import Path
box=Path(%r); tool=%r
if '--version' in sys.argv:
    print('9.9.9 (fake '+tool+')'); sys.exit()
text=sys.stdin.read(); item=json.loads(text)
role='judge' if 'candidate' in item else 'analyst'
n=len(list(box.glob(f"{tool}-{role}-{item['id']}-*")))+1
(box/f"{tool}-{role}-{item['id']}-{n}").write_text(json.dumps(dict(argv=sys.argv[1:],env=dict(os.environ),cwd=os.getcwd(),files=os.listdir('.'),stdin=text)))
plan=json.loads((box/'plan.json').read_text()).get(f"{tool}-{role}-{item['id']}",[])
do=plan[n-1] if n<=len(plan) else 'ok'
good=json.dumps(dict(correct=True,supported=True,reason='Matches')) if role=='judge' else json.dumps(dict(decision='SHIP',rate=100.0,critical=0,qa=True,reason='FAKE '+tool.upper()[:2]))
if do.startswith('say:'): good=do[4:]
if do=='hang': time.sleep(30)
if do=='crash': print('boom',file=sys.stderr); sys.exit(1)
if do=='litter': Path('note.txt').write_text('x')
out=lambda **e: print(json.dumps(e),flush=True)
if tool=='claude':
    model='claude-other' if do=='othermodel' else 'claude-opus-5-6'
    out(type='system',subtype='init',tools=['Read'] if do=='hastools' else [],mcp_servers=[],model=model)
    if do=='tool': out(type='assistant',message=dict(model=model,content=[dict(type='tool_use',name='Read',input={})]))
    if do=='odd': out(type='tool_use_summary',summary='x')
    if do=='apierror': model='<synthetic>'
    out(type='assistant',message=dict(model=model,content=[dict(type='thinking',thinking=''),dict(type='text',text=good)]))
    if do=='partial': sys.exit(1)
    out(type='rate_limit_event',rate_limit_info=dict(isUsingOverage=do=='overage'))
    out(type='result',subtype='success',is_error=do=='apierror',result=good,permission_denials=[],stop_reason='end_turn',total_cost_usd=0.01,
        usage=dict(input_tokens=5,cache_creation_input_tokens=3,cache_read_input_tokens=2,output_tokens=7))
else:
    out(type='thread.started',thread_id='t'); out(type='turn.started')
    if do=='tool': out(type='item.completed',item=dict(id='i',type='tool_call',tool='exec'))
    if do!='silent': out(type='item.completed',item=dict(id='j',type='agent_message',text=good))
    if do=='partial': sys.exit(1)
    if do=='notokens': out(type='turn.completed')
    else: out(type='turn.completed',usage=dict(input_tokens=10,cached_input_tokens=4,output_tokens=20,reasoning_output_tokens=5))
if do=='late': sys.exit(1)
if do=='linger': time.sleep(30)
'''

class TestRunner(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        env=mock.patch.dict(os.environ,CLAUDE_CODE_OAUTH_TOKEN='dummy-token'); env.start(); self.addCleanup(env.stop)
        self.d=Path(tmp.name); self.box=self.d/'box'; self.box.mkdir(); self.plan({})
        self.bins={}
        for tool in ('claude','codex'):
            p=self.d/tool; p.write_text(FAKE%(sys.executable,str(self.box),tool)); p.chmod(0o755); self.bins[tool]=str(p)
        e=dict(passed=61,total=61,critical=0,qa=True,age=1)
        self.snap=self.d/'snap.json'
        self.snap.write_text(json.dumps(dict(snapshots=[dict(repo='o/zebra',tag=f'v{i}',evidence=dict(e,critical=i),sources=[]) for i in range(4)])))
        self.a,self.b=self.d/'run-a',self.d/'run-b'
        pilot.start(self.a,snapshot=self.snap,analyst='claude',judge='codex')
        pilot.start(self.b,snapshot=self.snap,analyst='codex',judge='claude')
    def plan(self,p): (self.box/'plan.json').write_text(json.dumps(p))
    def go(self,folder,role,only=None,**k):
        out=io.StringIO()
        with contextlib.redirect_stdout(out):
            runner.run(folder,role,only=only,bins=self.bins,**{'pause':0,**k})
        return out.getvalue()
    def seen(self,pattern='*'): return [json.loads(p.read_text()) for p in sorted(self.box.glob(pattern)) if p.name!='plan.json']
    def answers(self,folder): return {x['id']:x for x in pilot.read(folder/'answers.json')}

    def test_each_call_is_fresh_isolated_and_gets_one_item(self):
        with mock.patch.dict(os.environ,dict(CLAUDECODE='1',AWS_PROFILE='x',ANTHROPIC_API_KEY='k',OPENAI_API_KEY='k')):
            self.go(self.a,'analyst'); self.go(self.b,'analyst')
        prompts=pilot.read(self.a/'prompts.json')
        for tool in ('claude','codex'):
            calls=self.seen(tool+'-analyst-*')
            self.assertEqual([json.loads(c['stdin']) for c in calls],prompts)
            self.assertEqual(len({c['cwd'] for c in calls}),4)
            for c in calls:
                self.assertEqual(c['files'],[])
                self.assertFalse(Path(c['cwd']).exists())
                self.assertFalse(Path(c['cwd']).resolve().is_relative_to(pilot.ROOT))
                self.assertLessEqual(set(c['env']),{'HOME','PATH','USER','LANG','TMPDIR','CLAUDE_CODE_DISABLE_AUTO_MEMORY','CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC','LC_CTYPE','CLAUDE_CONFIG_DIR','CLAUDE_CODE_OAUTH_TOKEN','__CF_USER_TEXT_ENCODING'})
                self.assertEqual('CLAUDE_CODE_OAUTH_TOKEN' in c['env'],tool=='claude')
                for hidden in ('zebra','snap.json','run-a','run-b','reference','dummy-token'):
                    self.assertNotIn(hidden,json.dumps(c['stdin']))
                    self.assertNotIn(hidden,json.dumps(c['argv']))
        self.assertIn('--safe-mode',self.seen('claude-*')[0]['argv'])
        self.assertIn('--ephemeral',self.seen('codex-*')[0]['argv'])
    def test_records_exact_text_and_only_measured_numbers(self):
        odd=' {"decision": "SHIP"}\n\n```é'
        self.plan({'claude-analyst-G-01':['say:'+odd],'codex-analyst-G-01':['notokens']})
        self.go(self.a,'analyst',['G-01']); self.go(self.b,'analyst',['G-01'])
        x=self.answers(self.a)['G-01']
        self.assertEqual((x['status'],x['raw']),('ok',odd))
        self.assertEqual((x['usage']['inputTokens'],x['usage']['outputTokens']),(10,7))
        self.assertIsNone(x['usage']['costUSD'])
        self.assertGreater(x['usage']['latencyMs'],0)
        self.assertEqual((x['call']['requestedModel'],x['call']['reportedModel']),('claude-opus-5-6','claude-opus-5-6'))
        self.assertIn('9.9.9',x['call']['cliVersion'])
        y=self.answers(self.b)['G-01']
        self.assertIsNone(y['usage']['inputTokens'])
        self.assertIsNone(y['call']['reportedModel'])
        s=pilot.read(self.a/'settings.json')
        self.assertEqual((s['model'],s['judgeModel']),('claude-opus-5-6','gpt-6.3-astra'))
        self.assertIn('Claude Code',s['settings']); self.assertIn('not the bare API',s['settings'])
        self.assertIn('Codex',s['judgeSettings'])
    def test_malformed_or_wrong_answers_are_never_retried(self):
        self.plan({'claude-analyst-G-01':['say:not json']})
        self.go(self.a,'analyst',['G-01'])
        self.assertEqual(len(self.seen('claude-analyst-G-01-*')),1)
        self.assertEqual(self.answers(self.a)['G-01']['raw'],'not json')
    def test_only_technical_failures_are_retried_and_each_is_logged(self):
        self.plan({'claude-analyst-G-01':['crash','apierror','ok'],'codex-analyst-G-01':['silent','ok'],'codex-analyst-G-02':['hang','ok']})
        self.go(self.a,'analyst',['G-01']); self.go(self.b,'analyst',['G-01','G-02'],timeout=4)
        tries=self.answers(self.a)['G-01']['call']['attempts']
        self.assertEqual([t['outcome'] for t in tries],['failed','failed','ok'])
        self.assertTrue(all(t['reason'] for t in tries[:2]))
        self.assertEqual([t['outcome'] for t in self.answers(self.b)['G-01']['call']['attempts']],['failed','ok'])
        self.assertEqual([t['outcome'] for t in self.answers(self.b)['G-02']['call']['attempts']],['timeout','ok'])
        self.assertEqual(len(list((self.a/'calls/analyst').glob('G-01-1.try*.jsonl'))),3)
    def test_gives_up_after_three_tries_and_stops_the_stage(self):
        self.plan({'claude-analyst-G-01':['crash']*9})
        out=self.go(self.a,'analyst',workers=1)
        self.assertEqual(len(self.seen('claude-*')),3)
        self.assertIn('STOPPED',out)
        self.assertEqual(self.answers(self.a)['G-01']['status'],'skipped')
        with self.assertRaises(ValueError): pilot.freeze(self.a)
        for f in (self.a,self.b):  # the stop also covers the other run
            with self.assertRaises(ValueError): self.go(f,'analyst')
        self.assertEqual(len(self.seen()),3)
        self.go(self.a,'analyst',['G-01'],resume=True,workers=1)
        self.assertEqual(len(self.seen('claude-*')),6)
    def test_tool_use_marks_the_call_contaminated_and_excludes_it(self):
        for how in ('tool','hastools','othermodel','litter'):
            with self.subTest(how):
                f=self.d/('c-'+how); pilot.start(f,snapshot=self.snap,analyst='claude',judge='codex')
                for p in self.box.glob('claude-*'): p.unlink()
                self.plan({'claude-analyst-G-01':[how]})
                out=self.go(f,'analyst',['G-01'])
                x=self.answers(f)['G-01']
                self.assertEqual((x['status'],x['raw'],x['excluded']),('skipped',None,'contaminated'))
                self.assertIn('CONTAMINATED',out)
                self.assertEqual(len(self.seen('claude-analyst-G-01-*')),1)
        self.plan({'codex-analyst-G-01':['tool']})
        self.go(self.b,'analyst',['G-01'])
        self.assertEqual(self.answers(self.b)['G-01']['excluded'],'contaminated')
        self.go(self.b,'judge',['G-01'])
        self.assertEqual(self.seen('claude-judge-*'),[])
    def test_extra_billing_stops_the_stage(self):
        self.plan({'claude-analyst-G-01':['overage']})
        self.assertIn('STOPPED',self.go(self.a,'analyst',workers=1))
        self.assertEqual(len(self.seen('claude-*')),1)
        with self.assertRaises(ValueError): self.go(self.b,'analyst')
    def test_output_never_prints_answers(self):
        self.assertNotIn('FAKE',self.go(self.a,'analyst')+self.go(self.a,'judge'))
    def test_judge_is_not_told_who_wrote_the_answer(self):
        self.plan({'claude-analyst-G-02':['say:{"decision":"HOLD","reason":"As Claude, I hold"}']})
        self.go(self.a,'analyst'); out=self.go(self.a,'judge')
        self.assertIn('G-02 not sent',out)
        calls=self.seen('codex-judge-*')
        self.assertEqual(len(calls),3)
        for c in calls:
            for hidden in ('claude','opus','reference','run-a','zebra'):
                self.assertNotIn(hidden,c['stdin'].lower())
    def test_pilot_then_rest_then_freeze_keeps_the_pilot_judgments(self):
        self.go(self.a,'analyst',['G-01','G-02']); self.go(self.a,'judge',['G-01','G-02'])
        with self.assertRaises(ValueError): pilot.freeze(self.a)
        self.go(self.a,'analyst'); self.assertEqual(len(self.seen('claude-*')),4)
        pilot.freeze(self.a); self.go(self.a,'judge')
        self.assertEqual(len(self.seen('codex-judge-*')),4)
        self.assertEqual([json.loads(c['stdin']) for c in self.seen('codex-judge-*')],pilot.read(self.a/'judge-prompts.json'))
        self.assertEqual({x['status'] for x in pilot.read(self.a/'judgments.json')},{'ok'})
    def test_changed_answer_is_refused(self):
        self.go(self.a,'analyst')
        rows=pilot.read(self.a/'answers.json'); rows[0]['raw']='edited'
        (self.a/'answers.json').write_text(json.dumps(rows))
        with self.assertRaises(ValueError): pilot.freeze(self.a)
    def test_records_are_never_visible_half_written(self):
        box=self.d/'records'; box.mkdir(); stop=threading.Event(); broken=[]
        def watch():
            while not stop.is_set():
                for p in box.glob('*.json'):
                    try: json.loads(p.read_text())
                    except ValueError: broken.append(p.name)
        t=threading.Thread(target=watch); t.start()
        try:
            for i in range(60): runner.store(box/f'{i}.json',dict(raw=['x'*50]*2000))
        finally: stop.set(); t.join()
        self.assertEqual(broken,[])
        with self.assertRaises(FileExistsError): runner.store(box/'0.json',{})
        self.assertEqual(len(list(box.iterdir())),60)
    def test_received_answers_survive_a_bad_exit_or_a_hang(self):
        self.plan({'claude-analyst-G-01':['late'],'codex-analyst-G-01':['late'],'codex-analyst-G-02':['linger']})
        self.go(self.a,'analyst',['G-01']); self.go(self.b,'analyst',['G-01','G-02'],timeout=4)
        for f,i in ((self.a,'G-01'),(self.b,'G-01'),(self.b,'G-02')):
            x=self.answers(f)[i]
            self.assertEqual((x['status'],len(x['call']['attempts'])),('ok',1))
            self.assertTrue(x['call']['attempts'][0]['reason'])
    def test_unclear_results_are_held_not_retried_or_accepted(self):
        for tool,f,how in (('claude',self.a,'odd'),('claude',self.a,'partial'),('codex',self.b,'partial')):
            with self.subTest(tool+how):
                case='G-01' if how=='odd' else 'G-02'
                self.plan({f'{tool}-analyst-{case}':[how]})
                out=self.go(f,'analyst',[case],resume=True)
                x=self.answers(f)[case]
                self.assertEqual((x['status'],x['raw'],x['excluded'],len(x['call']['attempts'])),('skipped',None,'unclear',1))
                self.assertIn('STOPPED',out)
        self.go(self.a,'analyst',resume=True)
        with self.assertRaises(ValueError): pilot.freeze(self.a)
    def test_real_cli_logs_are_understood(self):
        logs=Path(__file__).parent/'fixtures'
        for name,want in (('claude','ok'),('codex','ok'),('codex-tool','contaminated')):
            r=runner.classify(name.split('-')[0],(logs/(name+'.jsonl')).read_text(),dict(exitCode=0,expired=False,left=[],latencyMs=5))
            self.assertEqual((r['outcome'],r['reason'] is None),(want,want=='ok'),name)
            self.assertIn('FAKE OUTPUT',r['raw'])
    def test_only_the_plain_thinking_counter_is_allowed(self):
        log=(Path(__file__).parent/'fixtures/claude.jsonl').read_text(); end=dict(exitCode=0,expired=False,left=[],latencyMs=5)
        event=dict(type='system',subtype='thinking_tokens',estimated_tokens=50,estimated_tokens_delta=50,uuid='u',session_id='s')
        for extra,want in (({},'ok'),(dict(text='x'),'unclear'),(dict(estimated_tokens='x'),'unclear')):
            self.assertEqual(runner.classify('claude',json.dumps(dict(event,**extra))+'\n'+log,end)['outcome'],want)
    def test_extra_prompt_fields_are_refused_before_any_call(self):
        rows=pilot.read(self.a/'prompts.json'); rows[1]['referenceDecision']='HOLD'
        (self.a/'prompts.json').write_text(json.dumps(rows))
        with self.assertRaises(ValueError): self.go(self.a,'analyst',['G-01'])
        self.assertEqual(self.seen(),[])
    def test_changed_wording_after_a_call_is_refused(self):
        self.go(self.a,'analyst'); self.go(self.a,'judge',['G-01'])
        with mock.patch.object(pilot,'JUDGE','new wording'):
            with self.assertRaises(ValueError): self.go(self.a,'judge')
            with self.assertRaises(ValueError): pilot.freeze(self.a)
        self.assertEqual(len(self.seen('codex-judge-*')),1)
    def test_claude_needs_the_isolated_sign_in(self):
        with mock.patch.dict(os.environ): 
            del os.environ['CLAUDE_CODE_OAUTH_TOKEN']
            with self.assertRaises(ValueError): self.go(self.a,'analyst')
        self.assertEqual(self.seen(),[])
    def test_interrupted_calls_are_recovered(self):
        self.go(self.a,'analyst',['G-01','G-02'])
        calls=self.a/'calls/analyst'
        (calls/'G-01-1.try1.json').unlink()                                   # answer arrived, then the runner died
        (calls/'G-02-1.try1.json').unlink(); (calls/'G-02-1.try1.jsonl').write_text('{"type":"sys')  # died mid-answer
        self.go(self.a,'analyst',['G-01','G-02'])
        self.assertEqual(len(self.seen('claude-analyst-G-01-*')),1)
        self.assertIsNone(self.answers(self.a)['G-01']['usage']['latencyMs'])
        self.assertEqual([t['outcome'] for t in self.answers(self.a)['G-02']['call']['attempts']],['failed','ok'])
    def test_author_names_are_spotted_in_any_form(self):
        for text in ('GPT6.3','ClaudeCode','OpenAI','gpt-6'): self.assertTrue(runner.leaks(self.a,dict(candidate=text)),text)
        self.assertEqual(runner.leaks(self.a,pilot.read(self.a/'prompts.json')[0]),[])
    def test_finished_report_names_the_judge_that_ran(self):
        self.go(self.a,'analyst'); pilot.freeze(self.a); self.go(self.a,'judge'); pilot.finish(self.a)
        self.assertIn('9.9.9 (fake codex)',pilot.read(self.a/'report.json')['meta']['judgeSettings'])
    def test_dry_run_never_shows_a_real_answer(self):
        self.go(self.a,'analyst'); out=io.StringIO()
        with contextlib.redirect_stdout(out): runner.show(self.a,'judge',bins=self.bins)
        self.assertNotIn('FAKE',out.getvalue())
    def test_dry_run_calls_nothing(self):
        out=io.StringIO()
        with contextlib.redirect_stdout(out): runner.show(self.a,'analyst',bins=self.bins); runner.show(self.a,'judge',bins=self.bins)
        self.assertEqual(self.seen(),[])
        self.assertNotIn('dummy-token',out.getvalue())
        self.assertIn('CLAUDE_CONFIG_DIR',out.getvalue())
        self.assertIn('--safe-mode',out.getvalue()); self.assertIn('--ephemeral',out.getvalue())
    def test_combined_sheet_is_blind_and_maps_back(self):
        self.plan({'codex-analyst-G-04':['tool']})
        for f in (self.a,self.b):
            self.go(f,'analyst'); pilot.freeze(f); self.go(f,'judge')
        sheet=self.d/'sheet'
        runner.sheet(self.a,self.b,sheet,seen=['G-01'])
        rows=pilot.read(sheet/'review-sheet.json')
        self.assertEqual(len(rows),7)
        self.assertEqual({k for r in rows for k in r},{'item','evidence','fields','candidate','referenceDecision','valid','note'})
        text=(sheet/'review-sheet.json').read_text().lower()
        for hidden in ('claude-opus','gpt-6','run-a','run-b','g-0','zebra','matches'): self.assertNotIn(hidden,text)
        key={x['item']:x for x in pilot.read(sheet/'key.json')['items']}
        for r in rows:
            wrong=r['evidence']['critical']>0
            r.update(referenceDecision='HOLD' if wrong else 'SHIP',valid=not wrong,note='CL' if 'FAKE CL' in r['candidate'] else 'CO')
        (sheet/'review-sheet.json').write_text(json.dumps(rows))
        runner.labels(sheet)
        for f,mark in ((self.a,'CL'),(self.b,'CO')):
            self.assertEqual({r['note'] for r in pilot.read(f/'review.json')},{mark})
            pilot.finish(f)
        runner.compare(sheet)
        c=pilot.read(sheet/'combined.json')
        self.assertEqual((c['cases'],c['analysts']),(4,2))
        self.assertIn('not 8 independent cases',c['note'])
        self.assertEqual(c['answeredByBoth'],3)
        self.assertEqual(c['runs'][1]['analyst']['usage']['inputTokens'],dict(sum=40,measured=4))
        self.assertEqual(c['notFullyBlind'],['G-01'])
        self.assertEqual([len(r['analyst']['excluded']) for r in c['runs']],[0,1])
        self.assertEqual(len(key),7)
        rows[0]['candidate']='edited'; (sheet/'review-sheet.json').write_text(json.dumps(rows))
        with self.assertRaises(ValueError): runner.labels(sheet)

if __name__=='__main__':
    unittest.main()
