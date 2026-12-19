"""Ping check: command construction and output parsing (no real pinging)."""
import subprocess

from app.checker import _ping_command, perform_ping_check


class FakeCompleted:
    def __init__(self, returncode=0, stdout="", stderr=""):
        self.returncode = returncode
        self.stdout = stdout
        self.stderr = stderr


def runner_returning(completed):
    def run(cmd, **kwargs):
        return completed
    return run


def test_windows_reply_parses_latency():
    out = "Reply from 1.1.1.1: bytes=32 time=12ms TTL=55"
    outcome = perform_ping_check("1.1.1.1", runner=runner_returning(FakeCompleted(0, out)))
    assert outcome.is_up and outcome.latency_ms == 12.0


def test_linux_reply_parses_decimal_latency():
    out = "64 bytes from 1.1.1.1: icmp_seq=1 ttl=55 time=12.3 ms"
    outcome = perform_ping_check("1.1.1.1", runner=runner_returning(FakeCompleted(0, out)))
    assert outcome.is_up and outcome.latency_ms == 12.3


def test_sub_millisecond_reply():
    out = "Reply from 127.0.0.1: bytes=32 time<1ms TTL=128"
    outcome = perform_ping_check("127.0.0.1", runner=runner_returning(FakeCompleted(0, out)))
    assert outcome.is_up and outcome.latency_ms == 1.0


def test_timeout_is_down():
    out = "Request timed out."
    outcome = perform_ping_check("10.255.255.1", runner=runner_returning(FakeCompleted(1, out)))
    assert not outcome.is_up and "Timed out" in outcome.error_message


def test_unknown_host_is_dns_error():
    out = "Ping request could not find host nope.invalid."
    outcome = perform_ping_check("nope.invalid", runner=runner_returning(FakeCompleted(1, "", out)))
    assert not outcome.is_up and "DNS" in outcome.error_message


def test_unreachable_is_down():
    out = "Reply from 192.168.1.1: Destination host unreachable."
    outcome = perform_ping_check("192.168.1.99", runner=runner_returning(FakeCompleted(1, out)))
    assert not outcome.is_up and "unreachable" in outcome.error_message


def test_missing_ping_binary_never_raises():
    def run(cmd, **kwargs):
        raise FileNotFoundError
    outcome = perform_ping_check("1.1.1.1", runner=run)
    assert not outcome.is_up and "not available" in outcome.error_message


def test_subprocess_timeout_never_raises():
    def run(cmd, **kwargs):
        raise subprocess.TimeoutExpired(cmd, 10)
    outcome = perform_ping_check("1.1.1.1", runner=run)
    assert not outcome.is_up and "Timed out" in outcome.error_message


def test_ping_command_has_single_count():
    cmd = _ping_command("example.com", 5)
    assert cmd[0] == "ping" and cmd[-1] == "example.com"
    assert "1" in cmd
