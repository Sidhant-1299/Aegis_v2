"""Third judge: Gemini reads the same blinded items as the other judges. It wrote none of the answers.

python3 research/gemini_judge.py .local/real-a .local/real-b --out .local/gemini          shows the plan, sends nothing
python3 research/gemini_judge.py .local/real-a .local/real-b --out .local/gemini --send   calls the paid API

This was added after the first plan was fixed, so report it as an addition. It goes through the bare API, unlike the
other two judges. Its verdicts are another model's opinion, not the truth.
"""
import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import pilot
import runner

MODEL, LEVEL, TRIES = 'gemini-4-neon', 'high', 3
URL = f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent'

def key():
    found = re.search(r'^\s*GEMINI_API_KEY\s*=\s*["\']?([^"\'\s]+)', (pilot.ROOT / '.env').read_text(), re.M)
    if not found:
        raise ValueError('GEMINI_API_KEY is empty in .env')
    return found[1]

def body(item):
    text = runner.encode(item)
    return dict(systemInstruction=dict(parts=[dict(text=runner.SYSTEM)]), contents=[dict(role='user', parts=[dict(text=text if isinstance(text, str) else text.decode())])],
                generationConfig=dict(thinkingConfig=dict(thinkingLevel=LEVEL)))

def post(data, secret):
    req = urllib.request.Request(URL, json.dumps(data).encode(), {'Content-Type': 'application/json', 'x-goog-api-key': secret})
    try:
        with urllib.request.urlopen(req, timeout=240) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, dict(error=e.read().decode(errors='replace')[:500])
    except (OSError, ValueError) as e:
        return 0, dict(error=type(e).__name__)

def read_reply(status, data, ms):
    """A received answer is kept whatever it says. Only calls without an answer may be retried."""
    top = (data.get('candidates') or [{}])[0]
    parts = (top.get('content') or {}).get('parts') or []
    raw = ''.join(p['text'] for p in parts if 'text' in p and not p.get('thought'))
    used = data.get('usageMetadata') or {}
    tools = [k for p in parts for k in p if k not in ('text', 'thought', 'thoughtSignature')]
    outcome = 'contaminated' if tools or not (data.get('modelVersion') or MODEL).startswith(MODEL) else \
        'failed' if status != 200 or not raw else 'ok' if top.get('finishReason') == 'STOP' else 'unclear'
    out = [used.get(k) for k in ('candidatesTokenCount', 'thoughtsTokenCount')]
    return dict(outcome=outcome, raw=raw or None, httpStatus=status, finishReason=top.get('finishReason'), modelVersion=data.get('modelVersion'), error=data.get('error'),
                usage=dict(latencyMs=ms, inputTokens=used.get('promptTokenCount'), outputTokens=sum(x or 0 for x in out) if used else None, costUSD=None))

def judge(run, item, out, secret, send=post, pause=5):
    done = out / 'calls' / f"{run}-{item['id']}-{item['trial']}.json"
    if done.exists():
        return pilot.read(done)
    if runner.leaks(out.parent / run, item):
        raise ValueError(f"{run} {item['id']} names a model or project")
    log = []
    for n in range(TRIES):
        start = time.monotonic()
        status, data = send(body(item), secret)
        log.append(dict(read_reply(status, data, round(1000 * (time.monotonic() - start))), response=data))
        if log[-1]['outcome'] != 'failed' or status in (400, 401, 403, 404):
            break
        time.sleep(pause * (n + 1))
    result = dict(run=run, id=item['id'], trial=item['trial'], inputHash=runner.digest(item), model=MODEL, thinkingLevel=LEVEL, tries=log, **{k: log[-1][k] for k in ('outcome', 'raw', 'usage')})
    if result['outcome'] != 'failed':
        runner.store(done, result)
    return result

def verdicts(results):
    return [dict(run=r['run'], id=r['id'], trial=r['trial'], **pilot.parse(dict(status='ok' if r['outcome'] == 'ok' else 'skipped', raw=r['raw'] if r['outcome'] == 'ok' else None, usage=r['usage']), True))
            for r in results]

def main(runs, out, send, workers=6):
    todo = [(f.name, i) for f in runs for i in pilot.read(f / 'judge-prompts.json')]
    print(f'{len(todo)} items to {MODEL}, thinking {LEVEL}, no tools, one new request each')
    if not send:
        return True
    (out / 'calls').mkdir(parents=True, exist_ok=True)
    secret = key()
    first = judge(*todo[0], out, secret)  # prove access before sending the rest
    if first['outcome'] != 'ok':
        print('Stopped after the first call:', first['outcome'], first['tries'][-1]['httpStatus'], str(first['tries'][-1]['error'])[:300])
        return False
    with ThreadPoolExecutor(workers) as pool:
        results = [first, *pool.map(lambda x: judge(*x, out, secret), todo[1:])]
    runner.overwrite(out / 'verdicts.json', verdicts(results))
    odd = [(r['run'], r['id'], r['outcome']) for r in results if r['outcome'] != 'ok']
    print(f"{sum(r['outcome'] == 'ok' for r in results)} of {len(results)} usable; {sum(len(r['tries']) - 1 for r in results)} logged retries; not usable: {odd}")
    return not odd

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('runs', nargs='+', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--send', action='store_true')
    args = parser.parse_args()
    sys.exit(0 if main(args.runs, args.out, args.send) else 1)
