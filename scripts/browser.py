"""Run from the repo root, with Next or the private simulator running if specified."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import json,sys,shutil
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=__import__('os').getenv('CHROME_BIN'))
 for url in sys.argv[1:] or [Path('dist/index.html').resolve().as_uri()]:
  auth=dict(username='test-reviewer',password=Path('.local/test-reviewer.secret').read_text()) if ':4173' in url else None
  ctx=b.new_context(viewport={'width':1300,'height':960})
  page=ctx.new_page()
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(url)
  if auth:
   expect(page).to_have_url(url.rstrip('/')+'/login')
   page.get_by_label('Username').fill(auth['username']);page.get_by_label('Access code').fill(auth['password'])
   page.get_by_role('button',name='Sign in').click();expect(page).to_have_url(url.rstrip('/')+'/')
  def click(t):page.get_by_role('button',name=t,exact=True).click()
  def has(t):expect(page.get_by_text(t,exact=True).first).to_be_visible()
  has('Response rejected')
  if Path('.local').exists():page.screenshot(path='.local/demo.png')
  click('Edit JSON')
  box=page.get_by_label('Agent response JSON')
  box.fill('{');click('Run checks');has('Invalid JSON. Check the quotes and commas.')
  box.fill(json.dumps(dict(decision='HOLD',rate=99.8,qa=True,critical=1,reason='One unresolved critical defect blocks rollout.')))
  click('Run checks');has('Structured checks passed');has('HOLD · Blocked')
  click('Benchmark')
  with page.expect_download() as event:click('Export results')
  report=json.load(open(event.value.path()))
  assert report['rows'][0]['response']['decision']=='SHIP'
  assert [x['falseAccepts'] for x in report['summary'][:3]]==[10,4,2]
  for k,t in [('259','QA record'),('260','Missing evidence')]:
   click('Inspect R-'+k);has(t);has('Structured checks passed');click('Benchmark')
  page.set_viewport_size({'width':390,'height':844})
  for button in ['Case review','Benchmark','Method']:
   click(button);assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),button
  assert not errors,errors
  print('Passed',url)
  ctx.close()
 b.close()
