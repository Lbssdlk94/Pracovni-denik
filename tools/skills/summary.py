"""Run Node's spec reporter locally. Preserve diagnostics on any non-clean run."""
import re
import subprocess
import sys
from collections import Counter


def compact(data):
    lines = data.splitlines(keepends=True)
    keys = [b'tests', b'suites', b'pass', b'fail', b'cancelled', b'skipped', b'todo', b'duration_ms']
    stats = [line for line in lines if line.startswith(tuple("ℹ ".encode()+k+b" " for k in keys))]
    if len(stats) != len(keys):
        return data
    values = {}
    for key, line in zip(keys, stats):
        match = re.fullmatch("ℹ ".encode() + key + rb' ([0-9]+(?:\.[0-9]+)?)', line.strip())
        if not match:
            return data
        values[key] = float(match[1])
    if not values[b'tests'] or values[b'pass'] != values[b'tests'] or any(values[k] for k in keys[3:7]):
        return data
    # Retain warnings, custom application output, and the original counters.
    output = []
    repeats = Counter()
    for line in lines:
        if line.lstrip().startswith("✔ ".encode()):
            continue
        if re.match(rb'^\(node:\d+\) \[MODULE_TYPELESS_PACKAGE_JSON\] Warning: Module type of file:', line):
            # Summarize the known module-format diagnostic across test processes.
            key = b'MODULE_TYPELESS_PACKAGE_JSON'
        elif line.startswith((b'Reparsing as ES module because module syntax was detected.',
                              b'To eliminate this warning, add "type": "module"',
                              b'(Use `node --trace-warnings')):
            key = line
        else:
            output.append(line)
            continue
        repeats[key] += 1
        if repeats[key] == 1:
            output.append(line)
    count = sum(x-1 for x in repeats.values())
    if count:
        output.append(f'Node: {count} repeated module-warning lines omitted.\n'.encode())
    return b''.join(output)


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit("Pass the Node test files as arguments")
    result = subprocess.run(['node', '--test', '--test-reporter=spec', *sys.argv[1:]], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    sys.stdout.buffer.write(result.stdout if result.returncode else compact(result.stdout))
    sys.exit(result.returncode if result.returncode >= 0 else 128-result.returncode)
