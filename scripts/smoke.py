"""Run after npm run package, with the local test-reviewer and challenge imported."""
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from pathlib import Path
import base64, subprocess, time, json
url="http://127.0.0.1:4173"
secret=Path(".local/test-reviewer.secret").read_text()
auth="Basic "+base64.b64encode(("test-reviewer:"+secret).encode()).decode()
def request(path,expected,login=True,data=None):
    req=Request(url+path,data=data,headers={"Content-Type":"application/json"})
    if login:
        req.add_header("Authorization",auth)
    try:
        res=urlopen(req,timeout=4)
    except HTTPError as error:
        res=error
    assert res.status==expected,(path,res.status)
    assert "no-store" in res.headers["Cache-Control"]
    return res.read()
for i in range(2):
    server=subprocess.Popen(["node","scripts/private.mjs"])
    try:
        time.sleep(1)
        assert server.poll() is None
        run="/api/runs/challenge-v1"
        for p in ["/","/app.js","/style.css","/api/runs",run,run+"/cases/R-241","/results.json"]:
            request(p,401,False)
            if p!="/results.json":
                request(p,200)
        request("/api/evaluate",401,False,b"{}")
        if i==0:
            before=request(run,200)
            item=json.loads(before)["rows"][0]
            item["evidence"]["critical"]=0
            assert json.loads(request("/api/evaluate",200,True,json.dumps(item).encode()))["expected"]=="HOLD"
        assert request(run,200)==before
    finally:
        server.terminate()
        server.wait()
print("Access checks and restart passed")
