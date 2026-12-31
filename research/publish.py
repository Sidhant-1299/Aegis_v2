"""Make a publishable copy of a finished run with the second judge attached. The original run is not changed.

python3 research/publish.py .local/real-a .local/gemini .local/publish/claude-gpt-1
"""
import json
import shutil
import sys
from pathlib import Path
import gemini_judge
import pilot

def publish(run, second, out):
    out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(run, out, ignore=shutil.ignore_patterns('run.json', 'report.json'))
    pilot.finish(out)
    made = pilot.read(out / 'run.json')
    said = {(v['id'], v['trial']): v for v in pilot.read(second / 'verdicts.json') if v['run'] == run.name}
    if set(said) != {(x['id'], x['trial']) for x in made['items']}:
        raise ValueError('The second judge must have a verdict for every answer')
    made['meta'].update(id=out.name, secondJudgeModel=gemini_judge.MODEL, secondJudgeSettings=f'thinking {gemini_judge.LEVEL}, bare API, no tools')
    for x in made['items']:
        x['secondJudgment'] = {k: v for k, v in said[x['id'], x['trial']].items() if k not in ('run', 'id', 'trial')}
    (out / 'publish.json').write_text(json.dumps(made))
    return made

if __name__ == '__main__':
    made = publish(*map(Path, sys.argv[1:4]))
    print(made['meta']['id'], len(made['items']), 'answers,', sum(x['valid'] is None for x in made['items']), 'not reviewed by a person')
