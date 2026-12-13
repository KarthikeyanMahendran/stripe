"""A fake service you can switch off, which also receives client alerts.
Run: uvicorn scripts.demo_target:app --port 9100"""
from fastapi import FastAPI, Request, Response

app = FastAPI()
state = {"up": True}
received: list[dict] = []


@app.get("/health")
def health(response: Response):
    response.status_code = 200 if state["up"] else 503
    return state


@app.post("/down")
def down():
    state["up"] = False
    return state


@app.post("/up")
def up():
    state["up"] = True
    return state


@app.post("/alerts")
async def receive_alert(request: Request):
    received.append({"signature": request.headers.get("breachback-signature"), "body": (await request.body()).decode()})
    return {"ok": True}


@app.get("/alerts")
def list_alerts():
    return received
