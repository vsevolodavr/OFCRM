import json
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from app.services.access import AccessScope
from app.plugins.llm_assistant import enabled, register_bot_handlers
from app.plugins.llm_assistant.compress import compress_snapshot, snapshot_to_json
from app.plugins.llm_assistant.context import build_snapshot
from app.plugins.llm_assistant.permissions import can_use_ai
from app.plugins.llm_assistant.rate_limit import allow, reset_for_tests


def _scope(**overrides):
    base = dict(
        user_id="user-1",
        telegram_id=111,
        role="admin",
        operator_id=None,
        is_owner=False,
        is_admin=True,
        is_teamlead=False,
        own_team_ids=(),
        visible_team_ids=("team-a",),
        editable_team_ids=("team-a",),
        can_view_all_teams=False,
        can_edit_all_teams=False,
    )
    base.update(overrides)
    return AccessScope(**base)


class EnabledTests(unittest.TestCase):
    @patch("app.plugins.llm_assistant.LLM_ASSISTANT_ENABLED", False)
    def test_register_noop_when_disabled(self):
        add = MagicMock()
        with patch("app.plugins.llm_assistant.enabled", return_value=False):
            register_bot_handlers(add)
        add.assert_not_called()


class PermissionTests(unittest.TestCase):
    @patch("app.plugins.llm_assistant.permissions.LLM_ASSISTANT_ALLOWED_TG_IDS", [])
    @patch("app.plugins.llm_assistant.permissions.resolve_scope")
    @patch("app.plugins.llm_assistant.permissions.pg_one")
    def test_owner_allowed(self, pg_one, resolve_scope):
        pg_one.return_value = {"id": "u1", "telegram_id": 123, "role": "admin"}
        resolve_scope.return_value = _scope(is_owner=True, is_teamlead=False, telegram_id=123)
        self.assertTrue(can_use_ai(123))

    @patch("app.plugins.llm_assistant.permissions.LLM_ASSISTANT_ALLOWED_TG_IDS", [])
    @patch("app.plugins.llm_assistant.permissions.resolve_scope")
    @patch("app.plugins.llm_assistant.permissions.pg_one")
    def test_teamlead_denied(self, pg_one, resolve_scope):
        pg_one.return_value = {"id": "u1", "telegram_id": 456, "role": "admin"}
        resolve_scope.return_value = _scope(is_owner=False, is_teamlead=True, telegram_id=456)
        self.assertFalse(can_use_ai(456))

    @patch("app.plugins.llm_assistant.permissions.LLM_ASSISTANT_ALLOWED_TG_IDS", [])
    @patch("app.plugins.llm_assistant.permissions.resolve_scope")
    @patch("app.plugins.llm_assistant.permissions.pg_one")
    def test_admin_without_teamlead_denied(self, pg_one, resolve_scope):
        pg_one.return_value = {"id": "u1", "telegram_id": 789, "role": "admin"}
        resolve_scope.return_value = _scope(is_owner=False, is_teamlead=False, telegram_id=789)
        self.assertFalse(can_use_ai(789))

    @patch("app.plugins.llm_assistant.permissions.pg_one")
    def test_unknown_user_denied(self, pg_one):
        pg_one.return_value = None
        self.assertFalse(can_use_ai(999))

    @patch("app.plugins.llm_assistant.permissions.LLM_ASSISTANT_ALLOWED_TG_IDS", [8325953717])
    @patch("app.plugins.llm_assistant.permissions.resolve_scope")
    @patch("app.plugins.llm_assistant.permissions.pg_one")
    def test_allowlist_blocks_other_owner(self, pg_one, resolve_scope):
        pg_one.return_value = {"id": "u1", "telegram_id": 456, "role": "admin"}
        resolve_scope.return_value = _scope(is_owner=True, telegram_id=456)
        self.assertFalse(can_use_ai(456))

    @patch("app.plugins.llm_assistant.permissions.LLM_ASSISTANT_ALLOWED_TG_IDS", [8325953717])
    @patch("app.plugins.llm_assistant.permissions.resolve_scope")
    @patch("app.plugins.llm_assistant.permissions.pg_one")
    def test_allowlist_allows_listed_owner(self, pg_one, resolve_scope):
        pg_one.return_value = {"id": "u1", "telegram_id": 8325953717, "role": "admin"}
        resolve_scope.return_value = _scope(is_owner=True, telegram_id=8325953717)
        self.assertTrue(can_use_ai(8325953717))

    @patch("app.plugins.llm_assistant.permissions.resolve_scope")
    @patch("app.plugins.llm_assistant.permissions.pg_one")
    def test_resolve_ai_scope_blocks_teamlead(self, pg_one, resolve_scope):
        from app.plugins.llm_assistant.permissions import resolve_ai_scope

        pg_one.return_value = {"id": "u1", "telegram_id": 456, "role": "admin"}
        resolve_scope.return_value = _scope(is_owner=False, is_teamlead=True, telegram_id=456)
        self.assertEqual(resolve_ai_scope(456), (None, None))


class CompressTests(unittest.TestCase):
    def test_serializes_decimal_values(self):
        payload = {"agency_goal": {"goal_amount": __import__("decimal").Decimal("50000.00")}}
        encoded = snapshot_to_json(payload)
        self.assertIn("50000", encoded)
        payload = {
            "role": "owner",
            "teams": {
                "teams": [{"id": f"t{i}", "photo_url": "x", "telegram_id": 1} for i in range(30)],
            },
        }
        compact = compress_snapshot(payload)
        encoded = snapshot_to_json(compact)
        self.assertNotIn("photo_url", encoded)
        self.assertNotIn("telegram_id", encoded)
        from app.plugins.llm_assistant.compress import MAX_JSON_BYTES

        self.assertLessEqual(len(encoded.encode("utf-8")), MAX_JSON_BYTES)


class SnapshotScopeTests(unittest.TestCase):
    def test_question_needs_snapshot(self):
        from app.plugins.llm_assistant.context import question_needs_snapshot

        self.assertFalse(question_needs_snapshot("а гоголь ?"))
        self.assertTrue(question_needs_snapshot("какой доход у команды"))

    @patch("app.plugins.llm_assistant.context._admin_payroll_pair", return_value=(None, None))
    @patch("app.plugins.llm_assistant.context.get_admin_permissions", return_value={})
    @patch("app.plugins.llm_assistant.context.income_screen_payload")
    @patch("app.plugins.llm_assistant.context.stats_screen_payload")
    @patch("app.plugins.llm_assistant.context.teams_overview_payload")
    def test_teamlead_snapshot_uses_visible_teams(
        self, teams_overview, stats_payload, income_payload, _perms, _payroll
    ):
        teams_overview.return_value = (
            {"ok": True, "teams": [{"id": "team-a", "name": "A"}]},
            200,
        )
        stats_payload.return_value = ({"ok": True, "screen": "stats"}, 200, {})
        income_payload.return_value = ({"ok": True, "screen": "income"}, 200, {})
        scope = _scope(is_teamlead=True, visible_team_ids=("team-a",))
        snap = build_snapshot(scope)
        self.assertEqual(snap["visible_team_ids"], ["team-a"])
        self.assertNotIn("agency_goal", snap)
        teams_overview.assert_called_once()


class MemoryTests(unittest.TestCase):
    def test_history_roundtrip_and_trim(self):
        from app.plugins.llm_assistant.memory import append_turn, clear_session, get_history

        user_data = {}
        append_turn(user_data, user="привет", assistant="здравствуйте")
        append_turn(user_data, user="как дела?", assistant="нормально")
        history = get_history(user_data)
        self.assertEqual(len(history), 4)
        clear_session(user_data)
        self.assertEqual(get_history(user_data), [])

    def test_followup_detection(self):
        from app.plugins.llm_assistant.memory import looks_like_followup

        hist = [{"role": "user", "content": "доход команды"}, {"role": "assistant", "content": "1000"}]
        self.assertTrue(looks_like_followup("а по AIZA?", hist))
        self.assertFalse(looks_like_followup("расскажи про Пушкина", []))


class OpenAIClientTests(unittest.IsolatedAsyncioTestCase):
    @patch("app.plugins.llm_assistant.llm_client.OPENAI_API_KEY", "")
    async def test_llm_client_requires_api_key(self):
        from app.plugins.llm_assistant.llm_client import LLMClientError, complete_chat

        with self.assertRaises(LLMClientError):
            await complete_chat("system", "user")

    @patch("app.plugins.llm_assistant.llm_client.OPENAI_API_KEY", "")
    async def test_web_search_client_requires_api_key(self):
        from app.plugins.llm_assistant.llm_client import LLMClientError, complete_chat_with_web_search

        with self.assertRaises(LLMClientError):
            await complete_chat_with_web_search("system", "user")


class FormatTests(unittest.TestCase):
    def test_prepare_rich_markdown_injects_chart(self):
        from app.plugins.llm_assistant.format import prepare_rich_markdown

        text = 'Отчёт\n```chart\n{"title":"Доход","labels":["A","B"],"values":[1,2]}\n```'
        out = prepare_rich_markdown(text)
        self.assertIn("quickchart.io/chart", out)
        self.assertNotIn("```chart", out)

    def test_prepare_rich_markdown_unwraps_table_fence(self):
        from app.plugins.llm_assistant.format import build_rich_payload, prepare_rich_markdown

        text = (
            "Таблица:\n```markdown\n| ID | Имя |\n| 1 | Анна |\n| 2 | Борис |\n```"
        )
        out = prepare_rich_markdown(text)
        self.assertNotIn("```", out)
        self.assertIn("| ID | Имя |", out)
        payload = build_rich_payload(text)
        self.assertIn("html", payload)
        self.assertIn("<table>", payload["html"])


class RateLimitTests(unittest.TestCase):
    def setUp(self):
        reset_for_tests()

    @patch("app.plugins.llm_assistant.rate_limit.LLM_RATE_LIMIT_PER_MIN", 0)
    def test_rate_limit_can_be_disabled(self):
        self.assertTrue(allow(111))
        self.assertTrue(allow(111))
        self.assertTrue(allow(111))


class HandlerTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        reset_for_tests()

    def _text_update(self, text="как цель?"):
        update = MagicMock()
        update.effective_message = MagicMock()
        update.effective_message.text = text
        update.effective_message.chat_id = 1
        update.effective_message.message_id = 42
        update.effective_message.reply_text = AsyncMock()
        update.effective_user = MagicMock()
        update.effective_user.id = 111
        return update

    def _voice_update(self):
        update = MagicMock()
        update.effective_message = MagicMock()
        update.effective_message.text = None
        update.effective_message.voice = MagicMock()
        update.effective_message.voice.file_id = "voice-file-id"
        update.effective_message.chat_id = 1
        update.effective_message.message_id = 43
        update.effective_message.reply_text = AsyncMock()
        update.effective_user = MagicMock()
        update.effective_user.id = 111
        return update

    def _ctx(self):
        ctx = MagicMock()
        ctx.user_data = {}
        ctx.bot.send_chat_action = AsyncMock()
        ctx.bot.get_file = AsyncMock()
        return ctx

    def test_needs_web_search(self):
        from app.plugins.llm_assistant.handler import _needs_web_search

        self.assertTrue(_needs_web_search("найди в интернете популярность Ганди"))
        self.assertTrue(_needs_web_search("какие сейчас новости по OpenAI"))
        self.assertFalse(_needs_web_search("какой доход у команды"))

    @patch("app.plugins.llm_assistant.handler.LLM_STREAMING_ENABLED", False)
    @patch("app.plugins.llm_assistant.handler.LLM_RICH_ENABLED", True)
    @patch("app.plugins.llm_assistant.handler.RichResponseDeliverer")
    @patch("app.plugins.llm_assistant.handler.complete_chat", new_callable=AsyncMock)
    @patch("app.plugins.llm_assistant.handler.build_snapshot", return_value={})
    @patch("app.plugins.llm_assistant.handler.resolve_ai_scope")
    async def test_handler_returns_model_text(
        self,
        resolve_scope,
        _build_snapshot,
        complete_chat,
        deliverer_cls,
    ):
        from app.plugins.llm_assistant.handler import handle_ai_message

        resolve_scope.return_value = ({"id": "u1"}, _scope(is_owner=True))
        complete_chat.return_value = "Цель агентства: $50k."
        deliverer = AsyncMock()
        deliverer.send_once = AsyncMock(return_value="Цель агентства: $50k.")
        deliverer_cls.return_value = deliverer

        update = MagicMock()
        update.effective_message = MagicMock()
        update.effective_message.text = "как цель?"
        update.effective_message.chat_id = 1
        update.effective_message.message_id = 42
        update.effective_message.reply_text = AsyncMock()
        update.effective_user = MagicMock()
        update.effective_user.id = 111

        ctx = MagicMock()
        ctx.user_data = {}
        ctx.bot.send_chat_action = AsyncMock()

        await handle_ai_message(update, ctx)
        deliverer.send_once.assert_awaited_once()
        update.effective_message.reply_text.assert_not_awaited()
        self.assertEqual(len(ctx.user_data.get("llm_assistant_history") or []), 2)

    @patch("app.plugins.llm_assistant.handler.LLM_RICH_ENABLED", False)
    @patch("app.plugins.llm_assistant.handler.complete_chat", new_callable=AsyncMock)
    @patch("app.plugins.llm_assistant.handler.snapshot_to_json", return_value="{}")
    @patch("app.plugins.llm_assistant.handler.build_snapshot", return_value={})
    @patch("app.plugins.llm_assistant.handler.resolve_ai_scope")
    async def test_handler_llm_fail(
        self,
        resolve_scope,
        _build_snapshot,
        _snapshot_json,
        complete_chat,
    ):
        from app.plugins.llm_assistant.llm_client import LLMClientError
        from app.plugins.llm_assistant.handler import handle_ai_message

        resolve_scope.return_value = ({"id": "u1"}, _scope(is_owner=True))
        complete_chat.side_effect = LLMClientError("down")

        update = MagicMock()
        update.effective_message = MagicMock()
        update.effective_message.text = "как дела?"
        update.effective_message.chat_id = 1
        update.effective_message.message_id = 42
        update.effective_message.reply_text = AsyncMock()
        update.effective_user = MagicMock()
        update.effective_user.id = 111

        ctx = MagicMock()
        ctx.user_data = {}
        ctx.bot.send_chat_action = AsyncMock()

        await handle_ai_message(update, ctx)
        self.assertIn("недоступен", update.effective_message.reply_text.await_args.args[0])

    @patch("app.plugins.llm_assistant.handler.LLM_STREAMING_ENABLED", False)
    @patch("app.plugins.llm_assistant.handler.LLM_RICH_ENABLED", True)
    @patch("app.plugins.llm_assistant.handler.RichResponseDeliverer")
    @patch("app.plugins.llm_assistant.handler.transcribe_voice", new_callable=AsyncMock)
    @patch("app.plugins.llm_assistant.handler.download_voice_bytes", new_callable=AsyncMock)
    @patch("app.plugins.llm_assistant.handler.complete_chat", new_callable=AsyncMock)
    @patch("app.plugins.llm_assistant.handler.snapshot_to_json", return_value="{}")
    @patch("app.plugins.llm_assistant.handler.build_snapshot", return_value={})
    @patch("app.plugins.llm_assistant.handler.resolve_ai_scope")
    async def test_voice_handler_uses_transcription(
        self,
        resolve_scope,
        _build_snapshot,
        _snapshot_json,
        complete_chat,
        download_voice,
        transcribe_voice,
        deliverer_cls,
    ):
        from app.plugins.llm_assistant.handler import handle_ai_voice_message

        resolve_scope.return_value = ({"id": "u1"}, _scope(is_owner=True))
        download_voice.return_value = b"audio"
        transcribe_voice.return_value = "какой доход?"
        complete_chat.return_value = "Доход команды: $10k."
        deliverer = AsyncMock()
        deliverer.send_once = AsyncMock(return_value="Доход команды: $10k.")
        deliverer_cls.return_value = deliverer

        update = self._voice_update()
        ctx = self._ctx()

        await handle_ai_voice_message(update, ctx)
        download_voice.assert_awaited_once()
        transcribe_voice.assert_awaited_once_with(b"audio")
        deliverer.start_thinking.assert_awaited_once()
        deliverer.send_once.assert_awaited_once()
        complete_chat.assert_awaited_once()

    @patch("app.plugins.llm_assistant.handler.transcribe_voice", new_callable=AsyncMock)
    @patch("app.plugins.llm_assistant.handler.download_voice_bytes", new_callable=AsyncMock)
    @patch("app.plugins.llm_assistant.handler.resolve_ai_scope")
    async def test_voice_handler_transcription_fail(
        self,
        resolve_scope,
        download_voice,
        transcribe_voice,
    ):
        from app.plugins.llm_assistant.transcribe import TranscriptionError
        from app.plugins.llm_assistant.handler import handle_ai_voice_message

        resolve_scope.return_value = ({"id": "u1"}, _scope(is_owner=True))
        download_voice.return_value = b"audio"
        transcribe_voice.side_effect = TranscriptionError("api_failed")

        update = self._voice_update()
        ctx = self._ctx()

        await handle_ai_voice_message(update, ctx)
        self.assertIn("распознать", update.effective_message.reply_text.await_args.args[0])


class VoiceFilterTests(unittest.TestCase):
    @patch("app.plugins.llm_assistant.filters.can_use_ai", return_value=True)
    def test_voice_filter_accepts_voice(self, _can_use):
        from app.plugins.llm_assistant.filters import AI_VOICE_ELIGIBLE

        message = MagicMock()
        message.voice = MagicMock()
        message.from_user = MagicMock()
        message.from_user.id = 111
        self.assertTrue(AI_VOICE_ELIGIBLE.filter(message))

    @patch("app.plugins.llm_assistant.filters.can_use_ai", return_value=False)
    def test_voice_filter_denies_non_owner(self, _can_use):
        from app.plugins.llm_assistant.filters import AI_VOICE_ELIGIBLE

        message = MagicMock()
        message.voice = MagicMock()
        message.from_user = MagicMock()
        message.from_user.id = 456
        self.assertFalse(AI_VOICE_ELIGIBLE.filter(message))


class TranscribeTests(unittest.IsolatedAsyncioTestCase):
    @patch("app.plugins.llm_assistant.transcribe.OPENAI_API_KEY", "")
    async def test_transcribe_requires_api_key(self):
        from app.plugins.llm_assistant.transcribe import TranscriptionError, transcribe_voice

        with self.assertRaises(TranscriptionError):
            await transcribe_voice(b"audio")

    @patch("app.plugins.llm_assistant.transcribe.OPENAI_API_KEY", "sk-test")
    @patch("app.plugins.llm_assistant.transcribe.OPENAI_BASE_URL", "https://api.example/v1")
    async def test_transcribe_returns_text(self):
        from app.plugins.llm_assistant.transcribe import transcribe_voice

        response = MagicMock()
        response.raise_for_status = MagicMock()
        response.json.return_value = {"text": " привет "}

        client = MagicMock()
        client.post = AsyncMock(return_value=response)
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=False)

        with patch("app.plugins.llm_assistant.transcribe.httpx.AsyncClient", return_value=client):
            text = await transcribe_voice(b"audio-bytes")

        self.assertEqual(text, "привет")
        client.post.assert_awaited_once()
        call_kwargs = client.post.await_args.kwargs
        self.assertIn("files", call_kwargs)
        self.assertEqual(call_kwargs["data"]["model"], "whisper-1")


if __name__ == "__main__":
    unittest.main()
