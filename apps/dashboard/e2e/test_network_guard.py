"""Exercise fail-closed routing without needing to launch a browser."""
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

from dashboard_suite import Harness


class NetworkGuardTests(unittest.TestCase):
    def setUp(self):
        self.harness = Harness.__new__(Harness)
        self.harness.origin = 'http://127.0.0.1:4179'
        self.harness.mock = SimpleNamespace(origin='http://127.0.0.1:54329')
        self.harness.errors = []
        self.harness.console = []

    def route(self, url):
        route = Mock()
        route.request.url = url
        self.harness.http_guard(route)
        return route

    def test_only_exact_owned_loopback_origins_pass(self):
        for url in ('http://127.0.0.1:4179/src/main.tsx', 'http://127.0.0.1:54329/rest/v1/pods'):
            self.route(url).continue_.assert_called_once()
        for url in ('https://dwgifesmojknuwjgdxgc.supabase.co/rest/v1/pods',
                    'http://127.0.0.1:9999/rest/v1/pods', 'https://example.com/asset.png'):
            self.route(url).abort.assert_called_once_with('blockedbyclient')
        self.assertEqual(len(self.harness.errors), 3)

    def test_font_fixture_never_goes_to_network(self):
        route = self.route('https://fonts.googleapis.com/css2?family=Figtree')
        route.fulfill.assert_called_once()
        route.continue_.assert_not_called()
        self.assertEqual(self.harness.errors, [])

    def test_production_websocket_is_closed_without_connecting(self):
        ws = Mock(url='wss://dwgifesmojknuwjgdxgc.supabase.co/realtime/v1/websocket')
        self.harness.websocket(ws)
        ws.close.assert_called_once()
        ws.connect_to_server.assert_not_called()
        self.assertIn('Blocked outside WebSocket', self.harness.errors[0])

    def test_unexpected_console_errors_are_not_silenced(self):
        self.harness.on_console(SimpleNamespace(type='error', text='Unexpected app error'))
        self.harness.on_console(SimpleNamespace(type='warning', text='Warning: React invariant'))
        self.assertEqual(len(self.harness.errors), 2)

    def test_transport_noise_is_only_ignored_while_offline(self):
        noise = 'console error: Fetch API cannot load http://127.0.0.1:54329/rest/v1/pods due to access control checks.'
        self.harness.report(noise)
        self.assertEqual(len(self.harness.errors), 1, 'Online transport failures must still fail the case')
        self.harness._set_offline = Mock()
        self.harness.set_offline(True)
        self.harness._set_offline.assert_called_once_with(True)
        for text in (noise, 'pageerror: TypeError: Load failed', 'console error: TypeError: Failed to fetch',
                     'console error: Failed to load resource: net::ERR_INTERNET_DISCONNECTED'):
            self.harness.report(text)
        self.harness.report('console error: Unexpected app error while offline')
        self.assertEqual(len(self.harness.errors), 2, 'Only transport aborts are attributed to the offline window')
        self.harness.set_offline(False)
        self.assertTrue(self.harness.offline_noise_expected(), 'Reconnect keeps a short grace window')
        self.harness.offline_grace_until = 0
        self.harness.report(noise)
        self.assertEqual(len(self.harness.errors), 3)


if __name__ == '__main__':
    unittest.main()
