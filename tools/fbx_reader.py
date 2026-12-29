"""Leitor mínimo de FBX binário (só o necessário para ler malhas estáticas)."""
import struct
import zlib
import numpy as np


class Node:
    __slots__ = ('name', 'props', 'children')

    def __init__(self, name):
        self.name = name
        self.props = []
        self.children = []

    def find(self, name):
        return [c for c in self.children if c.name == name]

    def first(self, name):
        f = self.find(name)
        return f[0] if f else None


def parse_fbx(path):
    d = open(path, 'rb').read()
    assert d[:20] == b'Kaydara FBX Binary  '
    ver = struct.unpack_from('<I', d, 23)[0]
    big = ver >= 7500

    def read_node(pos):
        if big:
            end, n_props, _ = struct.unpack_from('<QQQ', d, pos)
            pos += 24
        else:
            end, n_props, _ = struct.unpack_from('<III', d, pos)
            pos += 12
        name_len = d[pos]
        pos += 1
        if end == 0:
            return None, pos
        node = Node(d[pos:pos + name_len].decode('latin1'))
        pos += name_len
        for _ in range(n_props):
            t = chr(d[pos])
            pos += 1
            if t == 'Y':
                v = struct.unpack_from('<h', d, pos)[0]; pos += 2
            elif t == 'C':
                v = d[pos]; pos += 1
            elif t == 'I':
                v = struct.unpack_from('<i', d, pos)[0]; pos += 4
            elif t == 'F':
                v = struct.unpack_from('<f', d, pos)[0]; pos += 4
            elif t == 'D':
                v = struct.unpack_from('<d', d, pos)[0]; pos += 8
            elif t == 'L':
                v = struct.unpack_from('<q', d, pos)[0]; pos += 8
            elif t in 'fdilb':
                length, enc, clen = struct.unpack_from('<III', d, pos)
                pos += 12
                raw = d[pos:pos + clen]
                pos += clen
                if enc == 1:
                    raw = zlib.decompress(raw)
                dt = {'f': '<f4', 'd': '<f8', 'i': '<i4', 'l': '<i8', 'b': 'u1'}[t]
                v = np.frombuffer(raw, dtype=dt, count=length)
            elif t == 'S':
                ln = struct.unpack_from('<I', d, pos)[0]; pos += 4
                v = d[pos:pos + ln].decode('latin1'); pos += ln
            elif t == 'R':
                ln = struct.unpack_from('<I', d, pos)[0]; pos += 4
                v = d[pos:pos + ln]; pos += ln
            else:
                raise ValueError(t)
            node.props.append(v)
        while pos < end:
            child, pos = read_node(pos)
            if child is None:
                break
            node.children.append(child)
        return node, end

    root = Node('root')
    pos = 27
    while pos < len(d) - 200:
        n, pos = read_node(pos)
        if n is None:
            break
        root.children.append(n)
    return ver, root
