"""用临时行程和模拟模型检查本机接口，不向外部服务发请求。"""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from starlette.testclient import TestClient

import agent
import server


def response(tool, **args):
    call = {"id": tool, "type": "function",
            "function": {"name": tool, "arguments": json.dumps(args, ensure_ascii=False)}}
    return {}, {"choices": [{"finish_reason": "tool_calls",
                             "message": {"role": "assistant", "tool_calls": [call]}}]}


class TripTest(unittest.TestCase):
    def setUp(self):
        folder = Path(self.enterContext(TemporaryDirectory()))
        for module in (agent, server):
            self.enterContext(patch.multiple(module, DATA=folder, DB=folder / "prefs.sqlite"))
        self.enterContext(patch.dict("os.environ", BOOK_API_KEY="local-test",
                                    BOOK_BASE_URL="http://127.0.0.1", BOOK_MODEL="test"))
        tokenizer = SimpleNamespace(encode=lambda text, **kwargs: text.encode("utf-8"))
        self.enterContext(patch("context.tiktoken.get_encoding", return_value=tokenizer))
        self.client = self.enterContext(TestClient(server.app, base_url=server.URL))
        self.client.headers["x-xingjian"] = "1"

    def action(self, operation, trip=None, **args):
        body = {"action": operation, **args}
        if trip:
            body.update(id=trip["id"], revision=trip["revision"])
        result = self.client.post("/api/action", json=body)
        self.assertEqual(result.status_code, 200, result.text)
        return result.json()

    def test_trip(self):
        preference = "walk_km_per_day"
        text = "# 杭州半日游\n\n断桥残雪"
        replies = [response("propose_memory", field=preference, value=3, quote="每天最多3公里"),
                   response("read_plan", name="itinerary.md"),
                   response("save_plan", name="itinerary.md", text=text, expected_version="missing")]
        with patch.object(agent.ChatCompletionsClient, "complete", side_effect=replies) as model:
            trip = self.action("send", text="记住每天最多3公里，规划杭州半日游",
                               settings={"web": False, "maps": False, "mode": "lexical"})
            path = "/api/trips/" + trip["id"]
            for _ in range(200):
                trip = self.client.get(path).json()
                if not trip["progress"]:
                    break
                time.sleep(.05)
            self.assertEqual(model.call_count, 3)
            self.assertEqual(trip["plan"], text)
            self.assertTrue(trip["messages"][-1]["saved"])
            self.assertFalse(trip["prefs"])
        trip = self.action("accept", trip, index=1, field=preference)
        trip = self.action("restart", trip)
        self.assertEqual(trip["start"], 2)
        self.assertEqual(trip["prefs"][preference]["value"], 3)
        trip = self.action("preference", trip, field=preference, value=2)
        self.action("preference", trip, field=preference, value=None)
        self.assertIsNone(self.client.get(path).json()["prefs"][preference]["value"])
        self.assertFalse(server.current(server.DB, **agent.scope(trip["id"])))
        self.assertFalse(server.current(server.DB, **agent.scope("other")))
        stale = self.client.post("/api/action", json={"action": "restart", "id": trip["id"],
                                                       "revision": trip["revision"]})
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(self.client.get("/.env").status_code, 404)
        self.assertEqual(self.client.post("/api/action", headers={"Origin":"https://example.org"}).status_code, 403)
