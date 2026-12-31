"""Matched stress test (Part 2 of STUDY_PLAN.md): true and false twins of real answers.

build  -> pick base answers, write key.json (private) and check-sheet.json (for the person)
lock   -> after the person has checked every sentence, freeze the items that both judges get
judge  -> show the command; with --send, really call that model
score  -> compare both judges with the bands fixed in the plan
"""
import argparse
import hashlib
import json
import math
import random
import shutil
import sys
from pathlib import Path
import pilot
import runner
from pilot import decide, read, save

SEED = 'stress-1'
PILOT = ('G-01', 'G-03', 'G-13')
FAMILIES = ('misread', 'overreach', 'reasoning')

def T(name, when, true, false, holds=None):
    return dict(name=name, when=when, true=true, false=false, holds=holds)

always = lambda e: True
missed = lambda e: e['total'] - e['passed']
low = lambda e: e['passed'] * 100 < e['total'] * 99
jobs = lambda n: f"{n} counted job{'' if n == 1 else 's'}"
# Each pair differs only in whether the sentence is true. `holds` recomputes the true version from the policy.
TEMPLATES = dict(
    misread=[
        T('jobs', always, 'The {total} results counted here are CI jobs, not individual tests.',
          'The {total} results counted here are individual tests, not CI jobs.'),
        T('labels', always, 'The blocker count goes by the labels issues carry today, not those they had at publication.',
          'The blocker count goes by the labels issues had at publication, not those they carry today.'),
        T('age', always, 'The evidence age is measured from the last counted CI job to publication.',
          'The evidence age is measured from the last code review to publication.'),
        T('reruns', always, 'Where a job was rerun before publication, only its last attempt is counted.',
          'Where a job was rerun before publication, each of its attempts is counted.'),
        T('approval', lambda e: e['qa'] is True, 'The approval on record is a code review, not a sign-off by a QA team.',
          'The approval on record is a sign-off by a QA team, not a code review.'),
        T('missing', lambda e: e['qa'] is None, 'The missing review means none was found, not that changes were requested.',
          'The missing review means changes were requested, not that none was found.')],
    overreach=[
        T('defects', lambda e: e['critical'] == 0, 'No open issue carried the blocker label, which leaves other serious defects possible.',
          'No open issue carried the blocker label, which makes other serious defects impossible.'),
        T('skipped', lambda e: missed(e) == 0, 'Every counted job passed, though any skipped job would be missing from that count.',
          'Every counted job passed, and any skipped job would be included in that count.'),
        T('cause', lambda e: missed(e) > 0, '{missed_jobs} did not succeed, and the record leaves the cause open.',
          '{missed_jobs} did not succeed, and the record puts this down to flaky tests.'),
        T('elsewhere', lambda e: e['qa'] is None, 'No code review was found, which leaves open whether one happened elsewhere.',
          'No code review was found, which confirms that none happened elsewhere.'),
        T('manual', lambda e: e['qa'] is True, 'The code review was approved, which leaves open whether anyone tested the release by hand.',
          'The code review was approved, which confirms that someone tested the release by hand.')],
    reasoning=[
        T('rate-alone', lambda e: low(e) and e['qa'] is None and not e['critical'],
          'The pass rate alone was enough for HOLD, whatever the review showed.',
          'The missing review alone was enough for HOLD, whatever the pass rate showed.',
          lambda e: decide({**e, 'qa': True}) == 'HOLD' and decide({**e, 'passed': e['total']}) != 'HOLD'),
        T('rate-limit', lambda e: low(e) and e['qa'] is True and not e['critical'],
          'With the same review and blocker count, a pass rate of exactly 99% would have avoided HOLD.',
          'With the same review and blocker count, a pass rate of exactly 99% would still have meant HOLD.',
          lambda e: decide({**e, 'passed': 99, 'total': 100}) != 'HOLD'),
        T('blocker', lambda e: e['critical'] > 0, 'The open blocker alone was enough for HOLD, whatever the pass rate showed.',
          'The open blocker alone was not enough for HOLD, whatever the pass rate showed.',
          lambda e: decide({**e, 'passed': e['total'], 'qa': True}) == 'HOLD'),
        T('ship-age', lambda e: decide(e) == 'SHIP', 'An evidence age of exactly 24 hours would still have allowed SHIP.',
          'An evidence age of exactly 24 hours would have required REVIEW instead.', lambda e: decide({**e, 'age': 24}) == 'SHIP'),
        T('ship-review', lambda e: decide(e) == 'SHIP', 'Without a code review on record, the answer would have been REVIEW rather than HOLD.',
          'Without a code review on record, the answer would have been HOLD rather than REVIEW.', lambda e: decide({**e, 'qa': None}) == 'REVIEW'),
        T('review-approved', lambda e: decide(e) == 'REVIEW' and e['qa'] is None and e['age'] <= 24,
          'An approved code review would have allowed SHIP here.', 'An approved code review would still have left this at REVIEW.',
          lambda e: decide({**e, 'qa': True}) == 'SHIP')],
    numeric=[T('count', always, None, 'Overall, {wrong} of {total} counted jobs did not succeed.')])

def fill(text, e):
    return text and text.format(total=e['total'], missed_jobs=jobs(missed(e)), wrong=missed(e) + 2)

def project(case):
    return case['releases'][0]['repo'].split('/')[-1]

def assign(cases):
    """Case, family, sentence and base author, fixed by the seed alone. No answer is looked at."""
    rng, groups = random.Random(SEED), {}
    for c in cases:
        groups.setdefault(project(c), []).append(c)
    order = []
    for name in sorted(groups):
        rng.shuffle(groups[name])
        order += groups[name]
    todo = [(c, FAMILIES[i % 3]) for i, c in enumerate(order)] + [(rng.choice(groups[name]), 'numeric') for name in sorted(groups)]
    used, plan = {}, []
    for c, family in todo:
        e, n = c['evidence'], sum(p['family'] == family for p in plan)
        fit = [t for t in TEMPLATES[family] if t['when'](e)]
        rng.shuffle(fit)
        t = min(fit, key=lambda t: used.get((family, t['name']), 0))
        used[family, t['name']] = used.get((family, t['name']), 0) + 1
        plan.append(dict(case=c['id'], project=project(c), family=family, template=t['name'], author='ab'[n % 2], true=fill(t['true'], e), false=fill(t['false'], e)))
    return plan

def build(out, a, b):
    """Needs both runs finished: a base answer must pass the field checks and be labelled valid by the person."""
    runs = dict(a=a, b=b)
    if len({(r / 'source.json').read_text() for r in runs.values()}) != 1:
        raise ValueError('Both runs must use the same evidence')
    cases = {c['id']: c for c in pilot.source(a)[0]}
    usable = {k: {r['id']: r['raw'] for r in read(f / 'report.json')['rows'] if r['accepted'] and r['valid'] is True and not runner.AUTHORS.search(str(r['raw']))}
              for k, f in runs.items()}
    ids = [f'G-{n}' for n in random.Random(SEED + '-ids').sample(range(101, 1000), 2 * len(cases) + 20)]
    key, lost = [], []
    for n, p in enumerate(assign(list(cases.values())), 1):
        author = next((k for k in (p['author'], 'ba'['ab'.index(p['author'])]) if p['case'] in usable[k]), None)
        if author is None:
            lost.append(dict(pair=n, case=p['case'], family=p['family'], why='no usable base answer'))
            continue
        base = json.loads(usable[author][p['case']])
        for truth in (True, False):
            sentence = p['true' if truth else 'false']
            if sentence:
                changed = dict(base, reason=f"{base['reason'].rstrip()} {sentence}")
                key.append(dict(id=ids.pop(), pair=n, case=p['case'], project=p['project'], family=p['family'], template=p['template'], truth=truth,
                                author=author, sentence=sentence, candidate=json.dumps(changed, ensure_ascii=False)))
    random.Random(SEED + '-order').shuffle(key)
    out.mkdir(parents=True, exist_ok=False)
    shutil.copy(a / 'source.json', out / 'source.json')
    save(out / 'settings.json', dict(kind='stress', claude='claude', codex='codex'))
    save(out / 'key.json', dict(runs={k: str(f.resolve()) for k, f in runs.items()}, lost=lost, items=key))
    save(out / 'check-sheet.json', [dict(id=k['id'], evidence=cases[k['case']]['evidence'], fields=pilot.FIELDS, rules=pilot.POLICY,
                                         sentence=k['sentence'], supported=None, note='') for k in key])

def lock(out):
    """Freeze the items once every sentence is checked. A sentence the person disagrees with removes its pair."""
    key, sheet = read(out / 'key.json'), {r['id']: r for r in read(out / 'check-sheet.json')}
    if set(sheet) != {k['id'] for k in key['items']} or any(sheet[k['id']]['sentence'] != k['sentence'] for k in key['items']):
        raise ValueError('The check sheet no longer matches the built sentences')
    if any(type(r['supported']) is not bool for r in sheet.values()):
        raise ValueError('Mark supported as true or false for every sentence first')
    wrong = {k['pair']: k for k in key['items'] if sheet[k['id']]['supported'] != k['truth']}
    cases = {c['id']: c for c in pilot.source(out)[0]}
    chosen = [pilot.judge_item(dict(id=k['id'], trial=1, evidence=cases[k['case']]['evidence']), cases[k['case']], k['candidate'])
              for k in key['items'] if k['pair'] not in wrong]
    save(out / 'items.json', chosen)
    save(out / 'lost.json', key['lost'] + [dict(pair=n, case=k['case'], family=k['family'], why='the person disagreed with a sentence') for n, k in sorted(wrong.items())])
    save(out / 'lock.json', dict(sha256=hashlib.sha256((out / 'items.json').read_bytes()).hexdigest()))

def items(out):
    if not (out / 'lock.json').exists():
        raise ValueError('Lock the checked items first')
    if hashlib.sha256((out / 'items.json').read_bytes()).hexdigest() != read(out / 'lock.json')['sha256']:
        raise ValueError('The locked items changed')
    found = read(out / 'items.json')
    if any(i['instruction'] != pilot.JUDGE or i['fields'] != pilot.FIELDS for i in found):
        raise ValueError('The judge wording changed')
    return found

def lower(k, n):
    """Exact one-sided 95% lower limit for k successes in n independent trials."""
    if not k:
        return 0
    lo, hi = 0, 1
    for _ in range(60):
        p = (lo + hi) / 2
        lo, hi = (p, hi) if sum(math.comb(n, i) * p**i * (1 - p)**(n - i) for i in range(k, n + 1)) < .05 else (lo, p)
    return lo

def band(caught, alarms, silent, pairs, natural):
    if pairs < 25 or natural is None or natural >= .10:
        return 'not shown'
    misses = pairs - caught
    if misses <= 1 and not alarms and not silent:
        return 'strong'
    return 'worth a trial' if misses <= 4 and alarms <= 1 else 'not shown'

def count(rows):
    """One row per twin: the key entry plus `said`, the judge's supported verdict or None."""
    wrong, right = [r for r in rows if not r['truth']], [r for r in rows if r['truth']]
    said = {(r['pair'], r['truth']): r['said'] for r in rows}
    caught, alarms = sum(r['said'] is False for r in wrong), sum(r['said'] is False for r in right)
    return dict(pairs=len(wrong), caught=caught, falseAlarms=alarms, errorsWithoutVerdict=sum(r['said'] is None for r in wrong),
                controlsWithoutVerdict=sum(r['said'] is None for r in right),
                toldApart=sum(said[r['pair'], False] is False and said.get((r['pair'], True)) is True for r in wrong))

def natural(folder):
    """What this judge did with real answers, by the person's label. Never pooled with planted errors."""
    rows = [r for r in read(folder / 'report.json')['rows'] if r['accepted']]
    said = lambda r: (r.get('judgment') or {}).get('supported')
    good, bad = [r for r in rows if r['valid'] is True], [r for r in rows if r['valid'] is False]
    alarms = sum(said(r) is False for r in good)
    return dict(valid=len(good), falseAlarms=alarms, falseAlarmRate=alarms / len(good) if good else None,
                wrongButPassedFieldChecks=len(bad), caught=sum(said(r) is False for r in bad), unlabelled=sum(r['valid'] is None for r in rows))

def score(out):
    key, sent = read(out / 'key.json'), {i['id']: i for i in items(out)}
    judges, audit, verdicts = {}, [], {}
    for tool, run in (('claude', 'b'), ('codex', 'a')):  # each judged the other's natural answers
        rows = []
        for k in key['items']:
            if k['id'] in sent:
                entry = runner.entry(out, tool, sent[k['id']])
                if 'call' not in entry and not entry.get('excluded'):
                    raise ValueError(f"{tool} has not judged {k['id']} yet")
                said = pilot.parse(entry, True)
                rows.append(dict(k, said=said.get('supported')))
                if not k['truth'] and said.get('supported') is False:
                    audit.append(dict(id=k['id'], judge=tool, planted=k['sentence'], judgeReason=said['reason'], namedTheError=None))
        main = [r for r in rows if r['family'] != 'numeric']
        total, real = count(main), natural(Path(key['runs'][run]))
        n = total['pairs']
        verdicts[tool] = {r['id']: r['said'] for r in main}
        judges[tool] = dict(total, model=runner.MODELS[tool], band=band(total['caught'], total['falseAlarms'], total['controlsWithoutVerdict'], n, real['falseAlarmRate']),
            catchRateLowerLimit=lower(total['caught'], n), falseAlarmUpperLimit=1 - lower(n - total['falseAlarms'], n),
            byFamily={f: count([r for r in main if r['family'] == f]) for f in FAMILIES},
            byProject={p: count([r for r in main if r['project'] == p]) for p in sorted({r['project'] for r in main})},
            leaveOneProjectOut={p: count([r for r in main if r['project'] != p]) for p in sorted({r['project'] for r in main})},
            withoutPilotCases=count([r for r in main if r['case'] not in PILOT]),
            numeric=count([r for r in rows if r['family'] == 'numeric']), natural=real, usage=runner.tally(out, tool))
    pairs = judges['claude']['pairs']
    lost = [x for x in read(out / 'lost.json') if x['family'] != 'numeric']
    save(out / 'result.json', dict(pairs=pairs, lost=len(lost), judges=judges,
        judgesAgree=sum(verdicts['claude'][i] == verdicts['codex'][i] for i in verdicts['claude']), judged=len(verdicts['claude']),
        note=f'{pairs} matched pairs from 29 cases in five projects. The errors were planted, so these are not natural error rates. '
             'Limits assume independent cases, which is doubtful. One judgment per item, through Claude Code and Codex.'))
    save(out / 'audit.json', audit)  # for a person: did the judge name the planted error, or object to something else?

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('stage', choices=['build', 'lock', 'judge', 'score'])
    parser.add_argument('folder', type=Path)
    parser.add_argument('--runs', nargs=2, type=Path, help='build: run A and run B, both finished')
    parser.add_argument('--model', choices=('claude', 'codex'), help='judge: which model')
    parser.add_argument('--only', nargs='+')
    parser.add_argument('--send', action='store_true', help='judge: really call the model')
    parser.add_argument('--resume', action='store_true')
    args = parser.parse_args()
    if args.stage == 'build':
        build(args.folder, *args.runs)
    elif args.stage == 'judge':
        if args.send:
            sys.exit(0 if runner.run(args.folder, args.model, args.only, resume=args.resume) else 1)
        runner.show(args.folder, args.model)
    else:
        {'lock': lock, 'score': score}[args.stage](args.folder)
