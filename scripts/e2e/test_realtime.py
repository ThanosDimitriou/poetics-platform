import json
import unittest

from scripts.e2e.realtime import decode_frame, reply_frame


class RealtimeFrameTests(unittest.TestCase):
    def test_phoenix_join_and_reply_preserve_refs(self):
        frame = ['1', '2', 'realtime:pods:alpha', 'phx_join', {'config': {'private': True}}]
        decoded, array_format = decode_frame(json.dumps(frame))
        self.assertEqual(decoded['payload']['config']['private'], True)
        self.assertEqual(json.loads(reply_frame(decoded, {}, array_format)),
            ['1', '2', 'realtime:pods:alpha', 'phx_reply', {'status': 'ok', 'response': {}}])

    def test_binary_broadcast_extracts_durable_id(self):
        # Wire format from version-pinned realtime-js Serializer._encodeUserBroadcastPush.
        fields = [b'1', b'2', b'realtime:pods:alpha', b'command_hint', b'']
        hint = {'id': 'durable-id', 'device_id': 'device-id', 'command': 'stop', 'payload': {}}
        frame = bytes([3, *map(len, fields), 1]) + b''.join(fields) + json.dumps(hint).encode()
        decoded, array_format = decode_frame(frame)
        self.assertTrue(array_format)
        self.assertEqual(decoded['event'], 'broadcast')
        self.assertEqual(decoded['payload']['event'], 'command_hint')
        self.assertEqual(decoded['payload']['payload'], hint)

    def test_unknown_frames_fail_closed(self):
        for raw in (bytes([9, 0, 0, 0, 0, 0, 1]), b'\x03', '[1, 2]'):
            with self.assertRaises(AssertionError):
                decode_frame(raw)


if __name__ == '__main__':
    unittest.main()
