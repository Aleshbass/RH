import base64
import unittest
from typing import Any, Dict, List

from _support import MockServer, Recorded, Responder, referral

import rehabify
from rehabify.types import Referral


def paged_referrals(total: int):  # type: ignore[no-untyped-def]
    items: List[Dict[str, Any]] = [referral(id="ref_{}".format(i + 1)) for i in range(total)]

    def handler(req: Recorded, res: Responder, n: int) -> None:
        limit = int(req.query.get("limit", "25"))
        offset = int(base64.urlsafe_b64decode(req.query["cursor"]).decode()) if req.query.get("cursor") else 0
        has_more = offset + limit < total
        res.send(
            200,
            {
                "object": "list",
                "data": items[offset : offset + limit],
                "has_more": has_more,
                "next_cursor": base64.urlsafe_b64encode(str(offset + limit).encode()).decode() if has_more else None,
            },
        )

    return handler


class PaginationTests(unittest.TestCase):
    def serve(self, handler):  # type: ignore[no-untyped-def]
        server = MockServer(handler)
        self.addCleanup(server.close)
        return server

    def test_single_page(self) -> None:
        server = self.serve(paged_referrals(7))
        page = server.client().referrals.list(limit=3, status="received")
        self.assertIsInstance(page, rehabify.ListObject)
        self.assertEqual(page.object, "list")
        self.assertEqual(len(page.data), 3)
        self.assertIsInstance(page.data[0], Referral)
        self.assertTrue(page.has_more)
        self.assertIsInstance(page.next_cursor, str)
        assert page.last_response is not None
        self.assertEqual(page.last_response.status_code, 200)
        self.assertEqual(len(server.requests), 1)

    def test_auto_paging_iter_walks_every_page(self) -> None:
        server = self.serve(paged_referrals(7))
        ids = [r.id for r in server.client().referrals.list(limit=3, status="received").auto_paging_iter()]
        self.assertEqual(ids, ["ref_{}".format(i) for i in range(1, 8)])
        self.assertEqual(len(server.requests), 3)
        self.assertNotIn("cursor", server.requests[0].query)
        self.assertIn("cursor", server.requests[1].query)
        for req in server.requests:
            self.assertEqual(req.query["limit"], "3")
            self.assertEqual(req.query["status"], "received")

    def test_list_auto_paging(self) -> None:
        server = self.serve(paged_referrals(5))
        items = list(server.client().referrals.list_auto_paging(limit=2))
        self.assertEqual(len(items), 5)
        self.assertTrue(all(isinstance(r, Referral) for r in items))
        self.assertEqual(len(server.requests), 3)

    def test_lazy_fetching(self) -> None:
        server = self.serve(paged_referrals(10))
        iterator = server.client().referrals.list_auto_paging(limit=2)
        self.assertEqual([next(iterator).id for _ in range(3)], ["ref_1", "ref_2", "ref_3"])
        self.assertEqual(len(server.requests), 2)

    def test_single_page_endpoints_stop(self) -> None:
        server = self.serve(
            lambda req, res, n: res.send(
                200, {"object": "list", "data": [{"object": "session", "id": "s1"}, {"object": "session", "id": "s2"}], "has_more": True, "next_cursor": None}
            )
        )
        ids = [s.id for s in server.client().sessions.list(limit=2).auto_paging_iter()]
        self.assertEqual(ids, ["s1", "s2"])
        self.assertEqual(len(server.requests), 1)

    def test_commissions_and_links(self) -> None:
        def handler(req: Recorded, res: Responder, n: int) -> None:
            obj = "commission" if req.path.endswith("commissions") else "referral_link"
            if not req.query.get("cursor"):
                res.send(200, {"object": "list", "data": [{"object": obj, "id": obj + "_1"}], "has_more": True, "next_cursor": "25"})
            else:
                res.send(200, {"object": "list", "data": [{"object": obj, "id": obj + "_2"}], "has_more": False, "next_cursor": None})

        server = self.serve(handler)
        client = server.client()
        self.assertEqual([c.id for c in client.commissions.list_auto_paging(limit=1)], ["commission_1", "commission_2"])
        self.assertEqual([l.id for l in client.referral_links.list_auto_paging(limit=1)], ["referral_link_1", "referral_link_2"])
        self.assertEqual(server.requests[1].query["cursor"], "25")

    def test_first_page_error(self) -> None:
        server = self.serve(
            lambda req, res, n: res.error(400, "invalid_request_error", "invalid_parameter", "limit must be an integer between 1 and 100.", param="limit")
        )
        with self.assertRaises(rehabify.InvalidRequestError) as ctx:
            server.client().referrals.list(limit=500)
        self.assertEqual(ctx.exception.param, "limit")


if __name__ == "__main__":
    unittest.main()
