"""Throwaway local Postgres for tests."""
import shutil
import socket
import subprocess
import tempfile
from contextlib import contextmanager


@contextmanager
def temp_postgres():
    directory = tempfile.mkdtemp(prefix="bb-pg-")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    run = lambda *args: subprocess.run(args, check=True, capture_output=True)
    run("initdb", "-D", directory, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C")
    run("pg_ctl", "-D", directory, "-o", f"-p {port} -h 127.0.0.1 -k ''", "-l", f"{directory}/log", "-w", "start")
    try:
        yield f"postgresql://postgres@127.0.0.1:{port}/postgres"
    finally:
        subprocess.run(["pg_ctl", "-D", directory, "-m", "immediate", "stop"], capture_output=True)
        shutil.rmtree(directory, ignore_errors=True)
