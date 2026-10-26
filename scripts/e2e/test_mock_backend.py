"""Guard and HTTP fixture contract tests; no claim of testing production RLS."""
import json
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from scripts.e2e.mock_backend import MockServer, ORG_A, ORG_B, POD_A, TOKEN, EXP_A


class MockBackendContractTests(unittest.TestCase):
    def setUp(self):
        self.mock = MockServer(port=0).__enter__()
        self.addCleanup(self.mock.__exit__)
        self.token = self.mock.backend.session()['access_token']

    def request(self, path, method='GET', data=None, authenticated=True):
        headers = {'Content-Type': 'application/json'}
        if authenticated:
            headers['Authorization'] = 'Bearer ' + self.token
        req = Request(self.mock.origin + path, method=method, headers=headers,
            data=json.dumps(data).encode() if data is not None else None)
        try:
            with urlopen(req, timeout=3) as response:
                return json.load(response)
        except HTTPError as error:
            error.close()
            raise

    def test_filtered_reads_do_not_hide_missing_client_scope(self):
        all_rows = self.request('/rest/v1/pods')
        self.assertEqual({r['organization_id'] for r in all_rows}, {ORG_A, ORG_B})
        rows = self.request('/rest/v1/pods?organization_id=eq.' + ORG_A)
        self.assertEqual([r['id'] for r in rows], [POD_A])

    def test_missing_auth_and_unknown_endpoints_fail_closed(self):
        for path, authenticated in [('/rest/v1/pods', False), ('/functions/v1/not-supported', True)]:
            with self.assertRaises(HTTPError) as error:
                self.request(path, authenticated=authenticated)
            self.assertEqual(error.exception.code, 500)
        self.assertEqual(len(self.mock.backend.errors), 2)

    def test_device_retirement_null_filter_excludes_history(self):
        devices = self.mock.backend.tables['pod_devices']
        active = devices[0]
        active['retired_at'] = None
        retired = {**active, 'id': 'retired-device', 'retired_at': '2026-10-13T00:00:00Z'}
        devices.append(retired)
        rows = self.request('/rest/v1/pod_devices?organization_id=eq.' + ORG_A + '&retired_at=is.null')
        self.assertEqual([row['id'] for row in rows], [active['id']])
        history = self.request('/rest/v1/pod_devices?organization_id=eq.' + ORG_A + '&retired_at=not.is.null')
        self.assertEqual([row['id'] for row in history], [retired['id']])

    def test_tenant_mutation_and_unknown_operator_fail_closed(self):
        with self.assertRaises(HTTPError) as error:
            self.request('/rest/v1/pods?id=eq.' + POD_A, 'PATCH', {'organization_id': ORG_B})
        self.assertEqual(error.exception.code, 403)
        with self.assertRaises(HTTPError):
            self.request('/rest/v1/pods?name=unsupported.Alpha')
        self.assertEqual(self.mock.backend.tables['pods'][0]['organization_id'], ORG_A)

    def test_cross_tenant_insert_is_a_403_rejection_not_an_internal_error(self):
        self.mock.backend.reset(memberships=(ORG_A,))
        self.token = self.mock.backend.session()['access_token']
        with self.assertRaises(HTTPError) as error:
            self.request('/rest/v1/pod_device_commands', 'POST',
                dict(device_id='rogue-device', organization_id=ORG_B, command='launch'))
        self.assertEqual(error.exception.code, 403)
        self.assertEqual(len(self.mock.backend.rejections), 1)
        self.assertEqual(self.mock.backend.errors, [])
        self.assertFalse([c for c in self.mock.backend.tables['pod_device_commands'] if c['organization_id'] == ORG_B])

    def test_postgrest_columns_query_param_accepted(self):
        path = '/rest/v1/pod_device_commands?columns=%22device_id%22,%22organization_id%22,%22command%22&select=id'
        payload = [dict(device_id=self.mock.backend.tables['pod_devices'][0]['id'],
            organization_id=ORG_A, command='play')]
        req = Request(self.mock.origin + path, method='POST', data=json.dumps(payload).encode(),
            headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + self.token})
        with urlopen(req, timeout=3) as response:
            self.assertEqual(response.status, 201)
            rows = json.load(response)
        self.assertEqual(len(rows), 1)
        self.assertTrue(rows[0]['id'])
        self.assertEqual(self.mock.backend.errors, [])

    def test_booking_and_idempotent_checkin_use_persisted_result(self):
        booking = self.request('/functions/v1/book-slot', 'POST', dict(token=TOKEN,
            experience_id=EXP_A, timeslot='10:00-10:20', guest_name='Fixture Guest',
            guest_email='fixture@example.test'), authenticated=False)['booking']
        data = dict(booking_code=booking['booking_code'], organization_id=ORG_A)
        first = self.request('/functions/v1/checkin-booking', 'POST', data)
        second = self.request('/functions/v1/checkin-booking', 'POST', data)
        self.assertFalse(first['already_checked_in'])
        self.assertTrue(second['already_checked_in'])
        self.assertEqual(first['booking']['checked_in_at'], second['booking']['checked_in_at'])
        with self.assertRaises(HTTPError):
            self.request('/functions/v1/checkin-booking', 'POST', {**data, 'organization_id': ORG_B})


if __name__ == '__main__':
    unittest.main()
