"""Fleet simulator contract tests against the loopback mock queue; no hardware or Supabase claims."""
import argparse
from pathlib import Path
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import fleet_simulator  # noqa: E402
from e2e.mock_backend import ORG_A, ORG_B  # noqa: E402
from fleet_simulator import LIFECYCLE, percentile, positive, require, run_fleet_simulation  # noqa: E402

LEGACY_KEYS = ('scope', 'clients', 'inserts', 'verified_reads', 'unique_command_ids', 'seconds',
    'mock_insert_mean_ms', 'mock_insert_max_ms', 'status', 'limitations')


class FleetSimulationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result = run_fleet_simulation(pods=4, rounds=5)

    def test_every_command_is_inserted_read_back_and_unique(self):
        self.assertEqual(self.result['clients'], 4)
        self.assertEqual(self.result['inserts'], 20)
        self.assertEqual(self.result['verified_reads'], 20)
        self.assertEqual(self.result['unique_command_ids'], 20)
        self.assertEqual(self.result['status'], 'passed')

    def test_legacy_keys_remain_present(self):
        for key in LEGACY_KEYS:
            self.assertIn(key, self.result)
        self.assertGreater(self.result['seconds'], 0)
        self.assertGreaterEqual(self.result['mock_insert_max_ms'], self.result['mock_insert_mean_ms'])

    def test_latency_percentiles_are_ordered_and_bounded_by_max(self):
        p50, p95, p99 = (self.result[f'mock_insert_p{level}_ms'] for level in (50, 95, 99))
        for value in (p50, p95, p99):
            self.assertIsInstance(value, float)
            self.assertGreater(value, 0)
        self.assertLessEqual(p50, p95)
        self.assertLessEqual(p95, p99)
        self.assertLessEqual(p99, self.result['mock_insert_max_ms'])
        self.assertGreater(self.result['throughput_commands_per_sec'], 0)

    def test_command_breakdown_covers_full_lifecycle(self):
        breakdown = self.result['command_breakdown']
        self.assertEqual(set(breakdown), set(LIFECYCLE))
        self.assertEqual(self.result['lifecycle'], list(LIFECYCLE))
        # 5 rounds per pod cycle through all 5 lifecycle commands exactly once; 4 pods each.
        self.assertEqual(breakdown, {command: 4 for command in LIFECYCLE})
        self.assertEqual(sum(breakdown.values()), self.result['inserts'])

    def test_tenant_isolation_verified(self):
        self.assertIs(self.result['tenant_isolation_verified'], True)
        self.assertEqual(self.result['leaked_commands'], 0)

    def test_session_is_scoped_to_org_a_only(self):
        self.assertEqual(self.result['session_memberships'], [ORG_A])
        self.assertNotIn(ORG_B, self.result['session_memberships'])

    def test_adversarial_cross_tenant_post_is_rejected_with_403(self):
        self.assertIs(self.result['adversarial_cross_tenant_rejected'], True)
        self.assertEqual(self.result['adversarial_cross_tenant_status'], 403)
        self.assertIn('Cross-tenant 403 comes from the mock membership check, not Postgres RLS policies',
            self.result['limitations'])


class ValidationHelperTests(unittest.TestCase):
    def test_require_raises_runtime_error_so_python_O_cannot_strip_checks(self):
        require(True, 'never raised')
        with self.assertRaisesRegex(RuntimeError, 'boom'):
            require(False, 'boom')

    def test_no_bare_assert_statements_in_fleet_simulator(self):
        source = Path(fleet_simulator.__file__).read_text()
        self.assertFalse(any(line.lstrip().startswith('assert ') for line in source.splitlines()))

    def test_validation_survives_optimized_bytecode(self):
        completed = subprocess.run([sys.executable, '-O', '-c',
            'import fleet_simulator as f\n'
            'try:\n    f.require(False, "stripped?")\nexcept RuntimeError:\n    print("kept")'],
            cwd=Path(fleet_simulator.__file__).parent, capture_output=True, text=True, timeout=30)
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertEqual(completed.stdout.strip(), 'kept')


class ArgumentAndMathTests(unittest.TestCase):
    def test_positive_accepts_integers_greater_than_zero(self):
        self.assertEqual(positive('1'), 1)
        self.assertEqual(positive('16'), 16)

    def test_positive_rejects_zero_and_negatives(self):
        for value in ('0', '-1', '-16'):
            with self.assertRaises(argparse.ArgumentTypeError):
                positive(value)

    def test_positive_rejects_non_integers(self):
        with self.assertRaises(ValueError):
            positive('sixteen')

    def test_nearest_rank_percentile(self):
        values = [5.0, 1.0, 3.0, 2.0, 4.0]
        self.assertEqual(percentile(values, 0.50), 3.0)
        self.assertEqual(percentile(values, 0.95), 5.0)
        self.assertEqual(percentile(values, 0.99), 5.0)
        self.assertEqual(percentile([7.5], 0.99), 7.5)


if __name__ == '__main__':
    unittest.main()
