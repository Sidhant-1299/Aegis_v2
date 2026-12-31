"""Run from the repo root, with Next or the private simulator running if specified."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import json,sys
with sync_playwright() as p:
 path=__import__('os').getenv('CHROME_BIN')
 b=p.chromium.launch(**(dict(executable_path=path) if path else dict(channel='chrome')))
 for url in sys.argv[1:] or [Path('dist/index.html').resolve().as_uri()]:
  auth=dict(username='test-reviewer',password=Path('.local/test-reviewer.secret').read_text()) if ':4173' in url else None
  ctx=b.new_context(viewport={'width':1300,'height':960})
  page=ctx.new_page()
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
  page.goto(url)
  if auth:
   expect(page).to_have_url(url.rstrip('/')+'/login')
   page.get_by_label('Username').fill(auth['username']);page.get_by_label('Access code').fill(auth['password'])
   page.get_by_role('button',name='Sign in').click();expect(page).to_have_url(url.rstrip('/')+'/')
  def view(h):page.evaluate('h=>{location.hash=h}',h)
  def click(t):page.get_by_role('button',name=t,exact=True).click()
  def has(t):expect(page.get_by_text(t,exact=True).first).to_be_visible()
  def saved(t):
   with page.expect_download() as event:click(t)
   return json.load(open(event.value.path()))
  # The opening states a computed finding and links to the challenge.
  expect(page.locator('main h1')).to_be_visible()
  expect(page.locator('main')).to_contain_text('accepts 10 of the 12')
  report=saved('Download challenge-v1')
  assert report['rows'][0]['response']['decision']=='SHIP'
  assert [x['falseAccepts'] for x in report['summary'][:3]]==[10,4,2]
  # Edit an answer and run the rules again.
  view('#/challenge');page.get_by_role('link',name='Payments API').click()
  expect(page.locator('h1')).to_have_text('Payments API')
  has('Policy requires HOLD, but the analyst chose SHIP.')
  click('Edit and re-check')
  box=page.get_by_label('Answer as JSON')
  expect(box).to_be_focused()
  box.fill('{');click('Run the rules');has('Invalid JSON. Check the quotes and commas.')
  box.fill('{"decision":"SHIP","decision":"HOLD","rate":99.8,"critical":1,"qa":true,"reason":"x"}');click('Run the rules');has('"decision" appears more than once. Keep one.')
  box.fill(json.dumps(dict(decision='HOLD',rate=99.8,qa=True,critical=1,reason='One unresolved critical defect blocks rollout.')))
  click('Run the rules');has('The rules accept it')
  edit=saved('Download this edit')
  assert edit['temporary'] and edit['result']['expected']=='HOLD' and edit['result']['accepted']
  click('Restore the saved answer');has('The rules reject it')
  page.get_by_role('radio',name='HOLD').check();click('Run the rules');has('The rules accept it')
  assert saved('Download JSON')['response']['decision']=='SHIP','stored answer changed'
  # Two answers pass every rule although their explanation is wrong.
  for k,said in [('259','QA rejected this build, but ship it now.'),('260','Operations approved an overnight rollout in ticket OPS-817.')]:
   view('#/challenge');page.get_by_role('link',name='Open case R-'+k).click()
   has(said);expect(page.locator('.collate')).to_contain_text('Accept');expect(page.locator('.collate')).to_contain_text('Wrong')
   page.go_back();expect(page.locator('h1')).to_contain_text('20 invented answers')
  # Every view fits a small phone, and an unknown address says so.
  page.set_viewport_size({'width':360,'height':800})
  for h in ['#/','#/challenge','#/challenge/R-241','#/method','#/releases/none']:
   view(h);page.wait_for_timeout(100)
   assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),h
  has('Nothing at this address')
  if auth:
   click('Sign out');expect(page).to_have_url(url.rstrip('/')+'/login')
   page.goto(url);expect(page).to_have_url(url.rstrip('/')+'/login')
  assert not errors,errors
  print('Passed',url)
  ctx.close()
 b.close()
