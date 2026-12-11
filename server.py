"""行笺 · 单用户本机服务，监听回环地址。"""
import asyncio
import json
import re
import sys
import time
import uuid
import webbrowser

from markdown_it import MarkdownIt
from starlette.applications import Starlette
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import FileResponse, JSONResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles
import uvicorn

from agent import DATA, DB, MODES, ROOT, plan, scope, services
from context import ContextBudgetExceeded
from memory import current
from memory_review import MemoryReview
from model_client import APIError

PORT = 8765
URL = f"http://127.0.0.1:{PORT}"
jobs = {}
md = MarkdownIt("commonmark", {"html": False}).enable("table").disable("image")


def new_trip():
    trip = uuid.uuid4().hex
    (DATA / trip).mkdir()
    return {"id": trip, "title": "新行程", "messages": [], "revision": 0, "start": 0}


def store(trip):
    folder = DATA / trip["id"]
    trip["updated"] = time.time()
    trip["revision"] += 1
    temp = folder / "trip.tmp"
    temp.write_text(json.dumps(trip, ensure_ascii=False, indent=2), encoding="utf8")
    temp.replace(folder / "trip.json")


def read(trip_id):
    if not isinstance(trip_id, str) or not re.fullmatch("[0-9a-f]{32}", trip_id):
        raise ValueError("行程编号无效")
    path = DATA / trip_id / "trip.json"
    if not path.is_file():
        raise ValueError("找不到该行程")
    return json.loads(path.read_text("utf8"))


def trip_view(trip):
    trip_id = trip["id"]
    prefs = current(DB, **scope(trip_id), include_retracted=True)
    path = DATA / trip_id / "itinerary.md"
    text = path.read_text("utf8") if path.is_file() else ""
    # 仅显示原文与工具摘要，不把服务配置或模型推理过程送到前端。
    messages = [{**m, "html": md.render(m["text"]) if m["role"] == "assistant" else ""}
                for m in trip["messages"]]
    job = jobs.get(trip_id)
    if not job and messages and messages[-1]["role"] == "user":
        messages.append({"role": "error", "text": "上次任务中断，可检查行程单或重试。"})
    return {**trip, "messages": messages, "prefs": prefs, "plan": text, "planHtml": md.render(text),
            "progress": job["progress"] if job else None}


async def run_turn(trip, task, settings):
    trip_id = trip["id"]
    def report(label, steps):
        jobs[trip_id]["progress"] = {"label": label, "steps": list(steps)}

    history = [{"role": m["role"], "content": m["text"]}
               for m in trip["messages"][trip["start"]:-1] if m["role"] in ("user", "assistant")]
    try:
        answer = await plan(trip_id, history, task, settings, report)
    except APIError as exc:
        answer = {"role": "error", "text": str(exc)}
    except ContextBudgetExceeded:
        answer = {"role": "error", "text": "本轮材料超出上下文预算，请将行程分天规划。"}
    except Exception as exc:
        print("本轮中断", type(exc).__name__, flush=True)
        answer = {"role": "error", "text": "本轮未完成，请检查网络或缩小规划范围后重试。已写入的内容可在行程单查看。"}
    try:
        trip["messages"].append(answer)
        if answer.get("saved") and not trip.get("named"):
            heading = answer["text"].strip().splitlines()[0].strip("#* ")
            if heading:
                trip["title"] = heading[:36]
        store(trip)
    finally:
        jobs.pop(trip_id, None)


def change_preference(trip, body):
    field = body["field"]
    review = MemoryReview(DB, scope(trip["id"]), "")
    if body["action"] == "preference":
        value = body["value"]
        if isinstance(value, list) and any(not isinstance(x, str) for x in value):
            raise ValueError("请填写有效的旅行兴趣")
        quote = "旅行偏好面板 · " + ("撤回" if value is None else json.dumps(value, ensure_ascii=False))
        review.user_text = quote
        result = review.propose(field, value, quote)
        if not result["ok"]:
            raise ValueError("偏好字段不支持")
        if field in review.pending:
            review.accept(field)
    else:
        index = body["index"]
        if type(index) is not int or not 0 <= index < len(trip["messages"]):
            raise ValueError("候选已失效")
        pending = trip["messages"][index].get("pending", [])
        proposal = next((x for x in pending if x["field"] == field), None)
        if not proposal:
            raise ValueError("候选已处理")
        if body["action"] == "accept":
            review.pending[field] = proposal
            review.accept(field)
        pending.remove(proposal)
    if body["action"] != "dismiss":
        for m in trip["messages"]:
            if m.get("pending"):
                m["pending"] = [x for x in m["pending"] if x["field"] != field]


async def index(request):
    return FileResponse(ROOT / "static/index.html")


async def overview(request):
    trips = []
    for file in DATA.glob("*/trip.json"):
        trip = read(file.parent.name)
        trips.append({k: trip[k] for k in ("id", "title", "updated")})
    return JSONResponse({"trips": sorted(trips, key=lambda t: -t["updated"]), "services": services()})


async def get_trip(request):
    try:
        trip = read(request.path_params["trip_id"])
    except ValueError:
        return JSONResponse({"error": "行程不存在"}, 404)
    return JSONResponse(trip_view(trip))


async def action(request):
    try:
        body = await request.json()
        kind = body["action"]
        if kind == "send":
            task = body["text"].strip()
            if not task or len(task) > 5000:
                raise ValueError("请输入 1 到 5000 字的旅行需求")
            settings = body["settings"]
            if settings["mode"] not in MODES or any(type(settings[k]) is not bool for k in ("maps", "web")):
                raise ValueError("工具设置无效")
            if not services()["ready"]:
                raise ValueError("请先在 .env 配置模型服务，然后重启行笺")
        if body.get("id"):
            trip = read(body["id"])
            if trip["id"] in jobs or body.get("revision") != trip["revision"]:
                return JSONResponse({"error": "行程正在更新，请刷新后再试"}, 409)
        elif kind in ("send", "preference"):
            trip = new_trip()
        else:
            raise ValueError("请先选择行程")
        if kind == "send":
            if not trip["messages"]:
                trip["title"] = task[:22]
            for m in trip["messages"]:
                m.pop("pending", None)
            trip["messages"].append({"role": "user", "text": task})
        elif kind in ("preference", "accept", "dismiss"):
            change_preference(trip, body)
        elif kind == "rename":
            title = body["title"].strip()
            if not 1 <= len(title) <= 48:
                raise ValueError("请输入 1 到 48 字的标题")
            trip.update(title=title, named=True)
        elif kind == "restart":
            trip["start"] = len(trip["messages"])
            for m in trip["messages"]:
                m.pop("pending", None)
        else:
            raise ValueError("未知操作")
        store(trip)
        if kind == "send":
            jobs[trip["id"]] = {"progress": {"label": "准备出发…", "steps": []},
                                "task": asyncio.create_task(run_turn(trip, task, settings))}
        return JSONResponse(trip_view(trip))
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, 400)
    except (KeyError, IndexError, TypeError, AttributeError):
        return JSONResponse({"error": "请求格式不正确"}, 400)


app = Starlette(routes=[
    Route("/", index), Route("/api/overview", overview),
    Route("/api/trips/{trip_id}", get_trip),
    Route("/api/action", action, methods=["POST"]),
    Mount("/static", StaticFiles(directory=ROOT / "static")),
])


async def local_only(request, call_next):
    host = request.headers.get("host")
    if host not in (f"127.0.0.1:{PORT}", f"localhost:{PORT}"):
        return JSONResponse({"error": "仅限本机访问"}, 403)
    if request.method == "POST" and (
            request.headers.get("origin") not in (None, "http://" + host)
            or request.headers.get("x-xingjian") != "1"):
        return JSONResponse({"error": "请从行笺网页操作"}, 403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store" if request.url.path.startswith("/api/") else "no-cache"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self' 'unsafe-inline'; "
        "frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


app.add_middleware(BaseHTTPMiddleware, dispatch=local_only)


if __name__ == "__main__":
    if "--open" in sys.argv:
        import threading
        threading.Timer(1.4, webbrowser.open, args=[URL]).start()
    print("行笺 · " + URL, flush=True)
    uvicorn.run(app, host="127.0.0.1", port=PORT, access_log=False, log_level="warning")
