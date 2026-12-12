"""A fake service you can switch off. Run: uvicorn scripts.demo_target:app --port 9100"""
from fastapi import FastAPI, Response

app = FastAPI()
state = {"up": True}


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
