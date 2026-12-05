"""M4 fixture benchmark reports observed metrics, never fake real-Windows claims."""
import pytest
from benchmarks.run import run_suite


@pytest.mark.asyncio
async def test_m4_mock_suite_contracts():
    report = await run_suite(2)
    assert report["benchmark"] == "PIKO_M4_MOCK_UIA"
    assert report["real_windows"] is False
    assert report["real_ollama"] is False
    assert report["cases"] == report["passed"] == 10, report["scenarios"]
    assert report["pass_rate"] == 1
    assert all(row["contract_passed"] for row in report["scenarios"])
    assert all(row["evidence_events"] > 0 for row in report["scenarios"])
