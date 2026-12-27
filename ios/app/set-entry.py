"""Make an app start at another function than main: set-entry.py <binary> <symbol>. (RoboVM has no option for the linker's -e.)"""
import struct, subprocess, sys
path, symbol = sys.argv[1:3]
address = next(int(l.split()[0], 16) for l in subprocess.check_output(['nm', path], text=True).splitlines() if l.split()[1:] == ['T', '_' + symbol])
with open(path, 'r+b') as f:
    data = f.read(1 << 16)
    magic, _, _, _, count = struct.unpack_from('<5I', data)
    assert magic == 0xFEEDFACF, 'not a 64-bit Mach-O file'
    at, base, entry = 32, None, None
    for _ in range(count):
        cmd, size = struct.unpack_from('<2I', data, at)
        if cmd == 0x19 and data[at + 8:at + 24].rstrip(b'\0') == b'__TEXT': base = struct.unpack_from('<Q', data, at + 24)[0]
        if cmd == 0x80000028: entry = at + 8
        at += size
    f.seek(entry)
    f.write(struct.pack('<Q', address - base))
print(f'starts at {symbol}')
