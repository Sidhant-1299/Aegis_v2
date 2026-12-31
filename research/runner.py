"""Sends each prompt to Claude Code or Codex in its own fresh, isolated session.

Every attempt leaves three files under <run>/calls/<role>/: what was sent (.meta), the event log (.jsonl) and how
the process ended (.json). They are never edited. answers.json, judgments.json and settings.json are rebuilt from them.
"""
import fcntl
import hashlib
import json
import os
import random
import re
import shlex
import shutil
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import pilot
from pilot import read, save

SYSTEM = 'Follow the instruction in the message.'
MODELS = dict(claude='claude-opus-5-6', codex='gpt-6.3-astra')
EFFORT = 'high'
VIA = dict(claude='Claude Code (claude -p)', codex='Codex (codex exec)')
TRIES = 3
COUNTER = {'type', 'subtype', 'estimated_tokens', 'estimated_tokens_delta', 'uuid', 'session_id'}
AUTHORS = re.compile('claude|anthropic|opus|sonnet|haiku|gpt|openai|codex|astra', re.I)
TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN'  # from `claude setup-token`; allows an empty config folder, so no account email
LOCK = threading.Lock()

def command(tool, binary, system_file):
    if tool == 'claude':
        return [binary, '-p', '--model', MODELS[tool], '--effort', EFFORT, '--safe-mode', '--restricted',
                '--setting-sources', '', '--tools', '', '--strict-mcp-config', '--disable-slash-commands',
                '--no-chrome', '--permission-prompts', 'none', '--no-session-persistence',
                '--system-prompt', SYSTEM, '--output-format', 'stream-json', '--verbose']
    off = [x for f in ('shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'multi_agent', 'view_image', 'browser_use',
                       'computer_use', 'image_generation', 'goals', 'sleep_tool') for x in ('--disable', f)]
    config = [f'model_instructions_file={json.dumps(str(system_file))}', 'project_doc_max_bytes=0', 'approval_policy="never"',
              'include_permissions_instructions=false', 'include_apps_instructions=false',
              'include_collaboration_mode_instructions=false', 'include_environment_context=false',
              'skills.include_instructions=false']
    return [binary, 'exec', '--model', MODELS[tool], '--effort', EFFORT, '--ephemeral', '--ignore-user-config', '--ignore-rules',
            '--strict-config', '--skip-git-repo-check', '--sandbox', 'read-only', '--web-search', 'disabled',
            '--no-read-memories', '--no-subagents', *off, *[x for c in config for x in ('-c', c)],
            '--json', '--color', 'never', '-']

def environment(tool, binary, config_dir=None):
    env = {k: os.environ[k] for k in ('HOME', 'USER', 'TMPDIR') if k in os.environ}
    env.update(LANG='en_US.UTF-8', PATH=os.pathsep.join([str(Path(binary).parent), '/usr/local/bin', '/usr/bin', '/bin']))
    if tool == 'claude':
        env.update(CLAUDE_CODE_DISABLE_AUTO_MEMORY='1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1')
        if config_dir:
            env.update({'CLAUDE_CONFIG_DIR': str(config_dir), TOKEN: os.environ.get(TOKEN, '')})
    return env

def locate(tool, bins):
    found = (bins or {}).get(tool) or shutil.which(tool)
    if not found:
        raise ValueError(f'{tool} is not installed')
    return found

def version(tool, binary):
    return subprocess.run([binary, '--version'], capture_output=True, text=True, timeout=60, check=True,
                          env=environment(tool, binary), cwd=tempfile.gettempdir()).stdout.strip()

def inspect(tool, log):
    """Read one event log. `dirty` means a tool or another model; `odd` means something this code does not know."""
    events, dirty, odd, notes, text, partial, failure = [], [], [], [], None, None, None
    lines = log.splitlines()
    for i, line in enumerate(lines):
        try:
            events.append(json.loads(line))
        except ValueError:
            if i < len(lines) - 1 or log.endswith('\n'):  # a cut-off last line only means the process stopped
                odd.append('unreadable log line')
    usage = dict(latencyMs=None, inputTokens=None, outputTokens=None, costUSD=None)
    extra = dict(reportedModel=None, listPriceUSD=None, cachedInputTokens=None, reasoningTokens=None, stopReason=None, overage=False)
    finished = False
    for e in events:
        kind, sub = e.get('type'), e.get('subtype')
        if tool == 'claude':
            if kind == 'system' and sub == 'init':
                dirty += [f'{k} available: {e[k]}' for k in ('tools', 'mcp_servers') if e.get(k)]
                if e.get('model') != MODELS[tool]:
                    dirty.append(f"session used {e.get('model')}")
            elif kind == 'system' and sub == 'api_retry':
                notes.append('the CLI retried a request itself')
            elif kind == 'system' and sub == 'ui_invalidate':
                pass
            elif kind == 'system' and sub == 'thinking_tokens' and set(e) <= COUNTER and all(type(e[k]) is int for k in e if 'tokens' in k):
                pass  # a running count, nothing else
            elif kind == 'assistant':
                m = e['message']
                dirty += [f"used {b.get('type')} {b.get('name', '')}".strip() for b in m['content']
                          if b.get('type') not in ('text', 'thinking', 'redacted_thinking')]
                if m.get('model') != '<synthetic>':  # the CLI's own error messages
                    extra['reportedModel'] = m.get('model')
                    if m.get('model') != MODELS[tool]:
                        dirty.append(f"answered by {m.get('model')}")
                    partial = ''.join(b['text'] for b in m['content'] if b.get('type') == 'text') or partial
            elif kind == 'user':
                dirty.append('unexpected tool result or extra message')
            elif kind == 'rate_limit_event':
                extra['overage'] = extra['overage'] or bool((e.get('rate_limit_info') or {}).get('isUsingOverage'))
            elif kind == 'result':
                finished = True
                u = e.get('usage') or {}
                if e.get('permission_denials'):
                    dirty.append('tried a denied tool')
                if any((u.get('server_tool_use') or {}).values()):
                    dirty.append('used a server tool')
                if e.get('is_error') or sub != 'success':
                    failure = f"{sub}: {str(e.get('result'))[:300]}"
                else:
                    text = e.get('result')
                if 'input_tokens' in u:
                    usage['inputTokens'] = sum(u.get(k) or 0 for k in ('input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'))
                usage['outputTokens'] = u.get('output_tokens')
                extra.update(cachedInputTokens=u.get('cache_read_input_tokens'), listPriceUSD=e.get('total_cost_usd'), stopReason=e.get('stop_reason'),
                             reasoningTokens=(u.get('output_tokens_details') or {}).get('thinking_tokens'))
            else:
                odd.append(f"unknown event {kind} {sub or ''}".strip())
        elif kind in ('item.started', 'item.updated', 'item.completed'):
            item = e['item']
            if item.get('type') == 'agent_message':
                partial = item.get('text') if kind == 'item.completed' else partial
            elif item.get('type') == 'error':
                notes.append(f"CLI notice: {str(item.get('message'))[:200]}")
            elif item.get('type') != 'reasoning':
                dirty.append(f"used {item.get('type')} {item.get('tool', '')}".strip())
        elif kind == 'turn.completed':
            finished, text = True, partial
            u = e.get('usage') or {}
            usage.update(inputTokens=u.get('input_tokens'), outputTokens=u.get('output_tokens'))
            extra.update(cachedInputTokens=u.get('cached_input_tokens'), reasoningTokens=u.get('reasoning_output_tokens'))
        elif kind == 'turn.failed':
            failure = str(e.get('error'))[:300]
        elif kind == 'error':
            notes.append(f"CLI notice: {str(e.get('message'))[:200]}")
        elif kind not in ('thread.started', 'turn.started'):
            odd.append(f'unknown event {kind}')
    return dict(text=text, partial=partial, finished=finished and isinstance(text, str) and not failure, failure=failure,
                dirty=sorted(set(dirty)), odd=sorted(set(odd)), notes=notes, usage=usage, extra=extra)

def classify(tool, log, end):
    """ok, contaminated, unclear (held for a person, never resent), timeout or failed (both may be retried)."""
    r = inspect(tool, log)
    dirty = r['dirty'] + ([f"left files behind: {end['left']}"] if end.get('left') else [])
    how = 'the runner was interrupted' if end.get('interrupted') else 'the process hung' if end.get('expired') else \
        f"exit code {end['exitCode']}" if end.get('exitCode') else None
    if dirty:
        outcome, reason = 'contaminated', '; '.join(dirty)
    elif r['odd']:
        outcome, reason = 'unclear', '; '.join(r['odd'])
    elif r['finished']:
        outcome, reason = 'ok', f'answer received, then {how}' if how else None
    elif r['partial']:
        outcome, reason = 'unclear', f"answer text without a normal end: {r['failure'] or how or 'no end event'}"
    else:
        outcome, reason = 'timeout' if end.get('expired') else 'failed', r['failure'] or how or 'no answer in the event log'
    raw = r['text'] if r['finished'] else r['partial']
    return dict(outcome=outcome, reason=reason, raw=raw, notes=r['notes'], usage=dict(r['usage'], latencyMs=end.get('latencyMs')), **r['extra'])

def digest(item):
    return hashlib.sha256(encode(item).encode()).hexdigest()

def attempt(tool, binary, cli, item, base, n, timeout):
    """One session: new empty folder, one item on stdin, nothing else."""
    name = lambda kind: base.with_name(f'{base.name}.try{n}.{kind}')
    store(name('meta'), dict(attempt=n, tool=tool, requestedModel=MODELS[tool], cliVersion=cli, effort=EFFORT,
                             startedAt=datetime.now(timezone.utc).isoformat(), inputSha256=digest(item)))
    work, side = Path(tempfile.mkdtemp()), Path(tempfile.mkdtemp())
    if work.resolve().is_relative_to(pilot.ROOT):
        raise ValueError('Temporary folder is inside the project')
    (side / 'system.txt').write_text(SYSTEM)
    config = side / 'config'
    config.mkdir()
    clock, code, expired = time.monotonic(), None, False
    with name('jsonl').open('xb') as out, name('err').open('xb') as errors:
        try:
            code = subprocess.run(command(tool, binary, side / 'system.txt'), input=encode(item).encode(), stdout=out, stderr=errors,
                                  cwd=work, env=environment(tool, binary, config), timeout=timeout).returncode
        except subprocess.TimeoutExpired:
            expired = True
    latency = round((time.monotonic() - clock) * 1000)
    left = sorted(p.name for p in work.iterdir())
    if not left:
        work.rmdir()
    shutil.rmtree(side)
    store(name('json'), dict(exitCode=code, expired=expired, latencyMs=latency, left=left))
    return load(name('meta'))

def load(meta):
    """One attempt, read back from its three files. A missing end record means the runner was interrupted."""
    record, log, end = read(meta), meta.with_suffix('.jsonl'), meta.with_suffix('.json')
    ended = read(end) if end.exists() else dict(interrupted=True)
    text = log.read_text(encoding='utf8', errors='replace') if log.exists() else ''
    return dict(record, log=log.name, **classify(record['tool'], text, ended))

def tries(folder, role, item):
    """Attempts for one item. Refuses to reuse a result that came from different wording or another model."""
    metas = (folder / 'calls' / role).glob(f"{item['id']}-{item['trial']}.try*.meta")
    found = sorted((load(p) for p in metas), key=lambda r: r['attempt'])
    tool = read(folder / 'settings.json')[role]
    if any((r['inputSha256'], r['tool'], r['requestedModel']) != (digest(item), tool, MODELS[tool]) for r in found):
        raise ValueError(f"{item['id']} {role}: the prompt or model changed after it was sent")
    return found

def entry(folder, role, item):
    """The answers.json or judgments.json row for one item, rebuilt from its attempts."""
    row = dict(id=item['id'], trial=item['trial'], status='skipped', raw=None, usage=None)
    done = tries(folder, role, item)
    if not done:
        found = leaks(folder, item)
        return dict(row, excluded='not sent: names a model or project') if found else row
    last = done[-1]
    keep = ('tool', 'requestedModel', 'reportedModel', 'cliVersion', 'effort', 'startedAt', 'stopReason', 'cachedInputTokens',
            'reasoningTokens', 'listPriceUSD', 'inputSha256')
    row['call'] = dict({k: last[k] for k in keep}, attempts=[{k: t[k] for k in ('outcome', 'reason', 'notes', 'usage', 'log')} for t in done])
    if last['outcome'] == 'ok':
        return dict(row, status='ok', raw=last['raw'], usage=last['usage'])
    return dict(row, status='timeout' if last['outcome'] == 'timeout' else 'skipped',
                excluded=last['outcome'] if last['outcome'] in ('contaminated', 'unclear') else 'technical failure')

def store(path, data):
    """Create once, and only when complete: other threads read these records while calls are running."""
    part = path.with_name(path.name + '.part')
    part.write_text(json.dumps(data, indent=2, allow_nan=False), encoding='utf8')
    try:
        os.link(part, path)
    finally:
        part.unlink()

def overwrite(path, data):
    part = path.with_suffix('.part')
    part.write_text(json.dumps(data, indent=2, allow_nan=False), encoding='utf8')
    part.replace(path)

def describe(tool, versions):
    return (f"via {VIA[tool]}, not the bare API; CLI {', '.join(versions) or 'not run'}; effort {EFFORT}; one fresh session per item; "
            f"minimal system prompt; tools, web, MCP, plugins, hooks and memory off where the CLI allows; latency includes CLI startup")

def stress(folder):
    return read(folder / 'settings.json').get('kind') == 'stress'

def roles(folder):
    return ('claude', 'codex') if stress(folder) else ('analyst', 'judge')

def fill(folder):
    config = read(folder / 'settings.json')
    if stress(folder):
        for role in roles(folder):
            overwrite(folder / f'verdicts-{role}.json', [entry(folder, role, x) for x in items(folder, role)])
        return config
    overwrite(folder / 'answers.json', [entry(folder, 'analyst', p) for p in items(folder, 'analyst')])
    if (folder / 'judge-prompts.json').exists():
        overwrite(folder / 'judgments.json', [entry(folder, 'judge', p) for p in items(folder, 'judge')])
    for role, key in (('analyst', 'settings'), ('judge', 'judgeSettings')):
        versions = sorted({read(p)['cliVersion'] for p in (folder / 'calls' / role).glob('*.meta')})
        config[key] = describe(config[role], versions)
    overwrite(folder / 'settings.json', config)
    return config

def check(folder):
    """Called by freeze: every item was sent, nothing is unresolved, and nothing was edited afterwards."""
    rows = {(r['id'], r['trial']): r for r in read(folder / 'answers.json')}
    for item in items(folder, 'analyst'):
        found, row = entry(folder, 'analyst', item), rows.get((item['id'], item['trial']), {})
        if 'call' not in found or found.get('excluded') == 'unclear':
            raise ValueError(f"{item['id']} has not been sent, or its result is unclear")
        if (row.get('status'), row.get('raw')) != (found['status'], found['raw']):
            raise ValueError(f"{item['id']} differs from its recorded answer")

def items(folder, role):
    """The exact items to send, rebuilt from the pinned evidence. Judge items exist only for usable answers."""
    if stress(folder):
        import challenge
        return challenge.items(folder)
    prompts, (known, dataset) = read(folder / 'prompts.json'), pilot.source(folder)
    trials = max(p['trial'] for p in prompts)
    chosen = known if dataset.startswith('github-') else known[:len(prompts) // trials]
    if prompts != pilot.prompt_items(chosen, trials):
        raise ValueError('prompts.json does not match the evidence and wording')
    if role == 'analyst':
        return prompts
    cases = {c['id']: c for c in known}
    rows = [(p, entry(folder, 'analyst', p)) for p in prompts]
    built = [pilot.judge_item(p, cases[p['id']], r['raw']) for p, r in rows if r['status'] == 'ok']
    if (folder / 'judge-prompts.json').exists() and built != read(folder / 'judge-prompts.json'):
        raise ValueError('Judge prompt drift')
    return built

def leaks(folder, item):
    names = {r['repo'].split('/')[-1] for c in pilot.source(folder)[0] for r in c.get('releases', [])}
    text = json.dumps(item, ensure_ascii=False)
    found = [n for n in sorted(names) if re.search(rf'\b{re.escape(n)}\b', text, re.I)]
    return found + sorted({m.lower() for m in AUTHORS.findall(text)})

def encode(item):
    return json.dumps(item, ensure_ascii=False, indent=2)

def run(folder, role, only=None, bins=None, workers=3, timeout=300, pause=5, resume=False):
    """Send the items. Returns False if the stage stopped, which also blocks the sibling run until resume=True."""
    tool, halted = read(folder / 'settings.json')[role], folder.parent / 'STOPPED.json'
    if halted.exists() and not resume:
        raise ValueError(f"Stopped earlier: {read(halted)['reason']}. Look into it, then use --resume")
    if tool == 'claude' and not os.environ.get(TOKEN):
        raise ValueError(f'Set {TOKEN}: without it Claude would use the normal account folder')
    todo = [x for x in items(folder, role) if not only or x['id'] in only]
    for r in roles(folder):  # refuse mixed wording or models before anything is sent
        for x in items(folder, r):
            tries(folder, r, x)
    binary = locate(tool, bins)
    cli = version(tool, binary)
    calls = folder / 'calls' / role
    calls.mkdir(parents=True, exist_ok=True)
    stop = []

    def one(item):
        done = tries(folder, role, item)
        if done and done[-1]['outcome'] in ('ok', 'contaminated', 'unclear'):
            return f"{item['id']} already done: {done[-1]['outcome']}"
        found = leaks(folder, item)
        if found:
            return f"{item['id']} not sent: the text names {found}"
        for n in range(len(done) + 1, (len(done) if resume else 0) + TRIES + 1):
            if stop:
                return f"{item['id']} not sent: stage stopped"
            r = attempt(tool, binary, cli, item, calls / f"{item['id']}-{item['trial']}", n, timeout)
            if r['overage']:
                stop.append('Claude reported paid extra usage')
            if r['outcome'] == 'ok':
                return f"{item['id']} ok" + (f' after {n - 1} logged retries' if n > 1 else '') + (f" ({r['reason']})" if r['reason'] else '')
            if r['outcome'] == 'contaminated':
                return f"{item['id']} CONTAMINATED and excluded: {r['reason']}"
            if r['outcome'] == 'unclear':
                stop.append(f"{item['id']} is unclear: {r['reason']}")
                return f"{item['id']} UNCLEAR, held and not resent: {r['reason']}"
            time.sleep(pause)
        stop.append(f"{item['id']} failed {TRIES} times")
        return f"{item['id']} failed {TRIES} times"

    with (folder / 'calls' / 'lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)  # one runner per run at a time
        if resume and halted.exists():
            halted.unlink()
        print(f'{folder.name}: {role} is {MODELS[tool]} {VIA[tool]} {cli}; {len(todo)} items')
        with ThreadPoolExecutor(workers) as pool:
            for line in pool.map(one, todo):
                print(' ', line)
        fill(folder)
    if stop:
        overwrite(halted, dict(run=folder.name, role=role, reason='; '.join(stop)))
        print(f"  STOPPED: {'; '.join(stop)}")
    return not stop

def show(folder, role, bins=None):
    """Print the exact command and one full input. Calls nothing, and never shows a real answer."""
    tool = read(folder / 'settings.json')[role]
    binary = locate(tool, bins)
    todo = items(folder, role)
    print(f'--- {folder.name} {role}: {MODELS[tool]}, {len(todo)} items ready')
    print('env   ', ' '.join(environment(tool, binary, '<temp>/config')), '(nothing else is passed)')
    if tool == 'claude' and not os.environ.get(TOKEN):
        print('        ', TOKEN, 'is not set, so --send would refuse')
    print('run   ', shlex.join(command(tool, binary, '<temp>/system.txt')), '< item.json')
    item = todo[0] if stress(folder) else items(folder, 'analyst')[0]
    if stress(folder):
        item = dict(item, candidate='{"decision":"SHIP","reason":"MADE-UP EXAMPLE ANSWER"}')
    elif role == 'judge':
        case = next(c for c in pilot.source(folder)[0] if c['id'] == item['id'])
        item = pilot.judge_item(item, case, '{"decision":"SHIP","reason":"MADE-UP EXAMPLE ANSWER"}')
        print('note   the candidate below is made up')
    print('stdin ', encode(item))

def sheet(a, b, out, seen=()):
    """One blind review sheet for both runs. The key stays in a separate file."""
    out.mkdir(parents=True, exist_ok=False)
    rows = [(folder, r) for folder in (a, b) for r in read(folder / 'review.json')]
    random.SystemRandom().shuffle(rows)
    review, key = [], []
    for i, (folder, r) in enumerate(rows, 1):
        name = f'R-{i:02}'
        review.append(dict(item=name, **{k: r[k] for k in ('evidence', 'fields', 'candidate') if k in r}, referenceDecision=None, valid=None, note=''))
        key.append(dict(item=name, run=str(folder.resolve()), id=r['id'], trial=r['trial'], namesModel=bool(AUTHORS.search(str(r['candidate'])))))
    save(out / 'review-sheet.json', review)
    save(out / 'key.json', dict(runs=[str(a.resolve()), str(b.resolve())], seen=sorted(seen), items=key))

def labels(out):
    """Copy the person's labels from the sheet back to each run."""
    key = read(out / 'key.json')
    rows = {r['item']: r for r in read(out / 'review-sheet.json')}
    if set(rows) != {k['item'] for k in key['items']}:
        raise ValueError('The sheet must keep every item exactly once')
    changed = {}
    for run_folder in key['runs']:
        review = read(Path(run_folder) / 'review.json')
        index = {(r['id'], r['trial']): r for r in review}
        for k in (k for k in key['items'] if k['run'] == run_folder):
            r, given = index[(k['id'], k['trial'])], rows[k['item']]
            if (r['candidate'], r['evidence']) != (given['candidate'], given['evidence']):
                raise ValueError(f"{k['item']} no longer matches the frozen answer")
            r.update({f: given[f] for f in ('referenceDecision', 'valid', 'note')})
        changed[run_folder] = review
    for run_folder, review in changed.items():
        overwrite(Path(run_folder) / 'review.json', review)

def tally(folder, role):
    """What happened to every item in one role, with usage summed over all attempts, retries included."""
    rows = [entry(folder, role, x) for x in items(folder, role)]
    attempts = [t for r in rows for t in r.get('call', {}).get('attempts', [])]
    usage = {}
    for k in ('inputTokens', 'outputTokens', 'latencyMs', 'costUSD'):
        seen = [t['usage'][k] for t in attempts if t['usage'][k] is not None]
        usage[k] = dict(sum=sum(seen) if seen else None, measured=len(seen))
    return dict(items=len(rows), sent=sum('call' in r for r in rows), usable=sum(r['status'] == 'ok' for r in rows), attempts=len(attempts),
                excluded=[dict(id=r['id'], why=r['excluded']) for r in rows if r.get('excluded')], usage=usage)

def compare(out):
    """Side-by-side report: the same cases answered by two analysts."""
    key, runs, cases, usable = read(out / 'key.json'), [], [], []
    for folder in map(Path, key['runs']):
        report = read(folder / 'report.json')
        cases.append(sorted({x['id'] for x in items(folder, 'analyst')}))
        usable.append({x['id'] for x in items(folder, 'judge')})
        runs.append(dict({k: report['meta'][k] for k in ('id', 'model', 'judgeModel', 'settings', 'judgeSettings', 'prompt', 'judgePrompt')},
                         analyst=tally(folder, 'analyst'), judge=tally(folder, 'judge'),
                         **{k: report[k] for k in ('summary', 'unreviewed', 'responses', 'judgments')}))
    if cases[0] != cases[1]:
        raise ValueError('Both runs must use the same cases')
    n, both = len(cases[0]), len(usable[0] & usable[1])
    named = [dict(item=k['item'], run=Path(k['run']).name, id=k['id']) for k in key['items'] if k['namesModel']]
    save(out / 'combined.json', dict(cases=n, analysts=2, answeredByBoth=both, notFullyBlind=key['seen'], answersNamingAModel=named, runs=runs,
         note=f'{n} cases sent to two analysts; {both} have a usable answer from both. These are not {2 * n} independent cases. '
              'Answers came through Claude Code and Codex, not the bare APIs. The reviewer saw the notFullyBlind cases during the pilot, '
              'and answersNamingAModel gave away their author.'))
