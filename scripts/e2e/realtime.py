"""Decode the installed realtime-js Phoenix frames at the transport boundary.

Supports JSON v2 array frames and kind-3 JSON broadcast pushes introduced by
realtime-js 2.108; legacy object frames are retained for older lockfiles.
Unknown binary kinds/encodings fail rather than silently acknowledging them.
"""
import json


def decode_frame(raw):
    if isinstance(raw, bytes):
        assert len(raw) >= 7 and raw[0] == 3, 'Unsupported binary realtime frame'
        assert raw[6] == 1, 'Only JSON broadcast payloads are supported'
        position, fields = 7, []
        for size in raw[1:6]:
            assert position + size <= len(raw), 'Truncated realtime frame'
            fields.append(raw[position:position + size].decode('utf-8'))
            position += size
        join_ref, ref, topic, event, metadata = fields
        return dict(join_ref=join_ref, ref=ref, topic=topic, event='broadcast',
            payload={**(json.loads(metadata) if metadata else {}),
                'event': event, 'payload': json.loads(raw[position:])}), True
    data = json.loads(raw)
    if isinstance(data, list):
        assert len(data) == 5, 'Unsupported Phoenix array frame'
        return dict(zip(('join_ref', 'ref', 'topic', 'event', 'payload'), data)), True
    assert isinstance(data, dict), 'Unsupported Phoenix frame'
    return data, False


def reply_frame(data, response, array_format):
    reply = dict(event='phx_reply', topic=data['topic'], ref=data.get('ref'),
        join_ref=data.get('join_ref'), payload={'status': 'ok', 'response': response})
    if array_format:
        return json.dumps([reply[k] for k in ('join_ref', 'ref', 'topic', 'event', 'payload')])
    return json.dumps(reply)
