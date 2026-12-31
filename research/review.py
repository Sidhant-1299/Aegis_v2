"""Label a blind sheet in the terminal, one item at a time. Saves as you go, so stop with q and continue later.

python3 research/review.py .local/real-review            answers: your decision first, then the model's answer
python3 research/review.py .local/real-review --quick    code checks the decision and numbers; you judge only the reason
python3 research/review.py .local/stress                 stress-test sentences
python3 research/review.py .local/real-review --redo R-07
"""
import argparse
import fcntl
import json
import shutil
import sys
import textwrap
from pathlib import Path
import pilot
from runner import overwrite

DECISIONS = dict(s='SHIP', h='HOLD', r='REVIEW')

class Stop(Exception):
    pass

def plain(text):
    """Control codes in an answer must be visible, never obeyed by the terminal."""
    return ''.join(c if c.isprintable() else ' ' if c in '\n\t' else ascii(c)[1:-1] for c in str(text))

def wrap(text):
    width = min(100, shutil.get_terminal_size().columns - 1)
    return textwrap.fill(plain(text), max(30, width), initial_indent='  ', subsequent_indent='  ')

def rules():
    print('RULES', wrap(pilot.POLICY), 'FIELDS', *[wrap(f'{k}: {v}') for k, v in pilot.FIELDS.items()], '  ? shows this again, q stops', sep='\n')

def typed(question):
    """Drop keys pressed or pasted before the question appeared, so they cannot answer it."""
    if sys.stdin.isatty():
        import termios
        termios.tcflush(sys.stdin, termios.TCIFLUSH)
    return input(question)

def choose(ask, question, options):
    while True:
        said = ask(question).strip().lower()
        if said == 'q':
            raise Stop
        if said in options:
            return options[said]
        rules() if said == '?' else print('  Type one of:', ', '.join([*options, '? for the rules', 'q to stop']))

def explain(ask, question):
    while True:
        note = plain(ask(question)).strip()
        if note.lower() == 'q':
            raise Stop
        if len(note) > 2:
            return note
        print('  Write a few words, on one line.')

def done(r):
    return type(r['supported']) is bool if 'supported' in r else bool(r['referenceDecision'] and (type(r['valid']) is bool or r['note']))

def evidence(r):
    e = r['evidence']
    print(f"  passed {e['passed']} of {e['total']} ({100 * e['passed'] / e['total']:.4f}%)   critical {e['critical']}   qa {json.dumps(e['qa'])}   age {e['age']} hours")

def answer(r, ask, keep):
    """The decision comes from the evidence alone and is saved before the model's answer is shown."""
    evidence(r)
    again = done(r)
    if r['referenceDecision'] and not again:
        decision = r['referenceDecision']
        print(f'  Your decision, already saved: {decision}')
    else:
        decision = choose(ask, 'Your decision from the evidence: s = SHIP, h = HOLD, r = REVIEW > ', DECISIONS)
        if not again:
            r['referenceDecision'] = decision
            keep(r)
    try:
        shown = json.loads(r['candidate'])
        fields = {k: v for k, v in shown.items() if k != 'reason'}
        doubt = None if shown.get('decision') == decision else 'Its decision differs from yours.'
        print('\n  ANSWER', wrap(json.dumps(fields, ensure_ascii=False)), wrap(shown['reason'] if shown.get('reason') else '(no reason given)'), sep='\n')
    except (TypeError, ValueError, AttributeError, RecursionError):
        doubt = 'It is not a valid JSON object.'
        print('\n  ANSWER, not a JSON object:', wrap(r['candidate']), sep='\n')
    while True:
        valid = choose(ask, 'Decision, fields and every claim right? y / n / u = cannot tell > ', dict(y=True, n=False, u=None))
        if not (valid and doubt) or choose(ask, f'  {doubt} Mark it right anyway? y / n > ', dict(y=True, n=False)):
            break
    note = 'No problem found.' if valid else explain(ask, 'What is wrong or unclear? One line > ')
    if again and decision != r['referenceDecision']:
        r.setdefault('firstDecision', r['referenceDecision'])  # a change made after seeing the answer stays on record
    r.update(referenceDecision=decision, valid=valid, note=note)
    keep(r)

def slips(e, shown):
    """Which of the decision and numbers do not match the evidence and written rules."""
    right = dict(decision=pilot.decide(e), rate=(2000 * e['passed'] + e['total']) // (2 * e['total']) / 10, critical=e['critical'], qa=e['qa'])
    return [f'{k} should be {json.dumps(v)}' for k, v in right.items()
            if k not in shown or shown[k] != v or isinstance(shown[k], bool) != isinstance(v, bool)]

def quick(r, ask, keep):
    """Code settles what is mechanical. The person still decides whether the reason holds."""
    evidence(r)
    try:
        shown = json.loads(r['candidate'])
        wrong, reason = slips(r['evidence'], shown), shown.get('reason') or '(no reason given)'
        print(f"  {shown.get('decision')}, checked by code: {'; '.join(wrong) if wrong else 'decision and numbers are right'}\n")
    except (TypeError, ValueError, AttributeError, RecursionError):
        wrong, reason = ['not a valid JSON object'], r['candidate']
    print(wrap(reason))
    valid = choose(ask, 'Is every claim in that text backed by the evidence and field meanings? y / n / u = cannot tell > ', dict(y=True, n=False, u=None))
    if wrong:
        print('  Code found a mistake, so this answer is marked wrong.')
        valid, note = False, 'Code check: ' + '; '.join(wrong) + ('' if valid else '. The reason was not accepted either.')
    else:
        note = 'No problem found.' if valid else explain(ask, 'Which claim, and why? One line > ')
    decision = pilot.decide(r['evidence'])
    if r['referenceDecision'] not in (None, decision):
        r.setdefault('firstDecision', r['referenceDecision'])
    r.update(referenceDecision=decision, valid=valid, note=note, checkedByCode=True)
    keep(r)

def sentence(r, ask, keep):
    evidence(r)
    print(wrap(r['sentence']))
    r.update(supported=choose(ask, 'Does it follow from the evidence, field meanings or rules? y / n > ', dict(y=True, n=False)), note='')
    keep(r)

def review(folder, redo=None, ask=typed, fast=False):
    found = [p for p in (folder / 'review-sheet.json', folder / 'check-sheet.json') if p.exists()]
    if len(found) != 1:
        raise ValueError(f'{folder} must hold exactly one sheet (review-sheet.json or check-sheet.json); found {len(found)}')
    path, name = found[0], lambda r: r.get('item') or r['id']
    with (folder / 'review.lock').open('w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError('This sheet is already open in another window. Finish or close that one first') from None
        rows = pilot.read(path)
        fast = fast and 'supported' not in rows[0]
        todo = [r for r in rows if name(r) == redo] if redo is not None else \
            [r for r in rows if not done(r) or fast and r['referenceDecision'] != pilot.decide(r['evidence'])]
        if redo is not None and not todo:
            raise ValueError(f'No item {redo}. Names look like {name(rows[0])}')
        rules()
        def keep(changed):
            overwrite(path, [changed if name(r) == name(changed) else r for r in rows])
            rows[[name(r) for r in rows].index(name(changed))] = dict(changed)
        try:
            for r in todo:
                print(f"\n----- {plain(name(r))}   ({sum(map(done, rows))} of {len(rows)} done)")
                (sentence if 'supported' in r else quick if fast else answer)(dict(r), ask, keep)
        except (Stop, EOFError, KeyboardInterrupt):
            pass
        saved = pilot.read(path)
        print(f'\nSaved: {sum(map(done, saved))} of {len(saved)} done.')
        if all(map(done, saved)) and 'supported' not in saved[0]:
            differ = [name(r) for r in saved if r['referenceDecision'] != pilot.decide(r['evidence'])]
            if differ:
                print(wrap(f"Your decision differs from the written rules on {', '.join(differ)}. Scoring needs these settled: use --redo with each name."))

if __name__ == '__main__':
    import readline  # noqa: F401  arrow keys work and long notes are accepted
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--redo', metavar='ITEM', help='such as R-07')
    parser.add_argument('--quick', action='store_true', help='code checks the decision and numbers; you judge only the reason')
    args = parser.parse_args()
    try:
        review(args.folder, args.redo, fast=args.quick)
    except (ValueError, OSError) as problem:
        sys.exit(f'Stopped: {problem}')
